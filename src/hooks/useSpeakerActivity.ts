import { useEffect, useRef, useState } from 'react';
import type { JitsiParticipant } from '../services/jitsi/types';

/**
 * Measures real microphone levels from the raw P2P streams. No service or
 * third-party library: one AudioContext, one analyser per audible participant,
 * and a small RAF loop that only reports when a level meaningfully changes.
 */

export interface SpeakerState {
  /** 0..1 audio level per participant id. */
  levels: Record<string, number>;
  /** The loudest audible participant, used by the mobile bubble. */
  activeId: string | null;
  activeName: string | null;
}

const EMPTY: SpeakerState = { levels: {}, activeId: null, activeName: null };

export function useSpeakerActivity(participants: JitsiParticipant[], enabled: boolean): SpeakerState {
  const [state, setState] = useState<SpeakerState>(EMPTY);
  const participantsRef = useRef(participants);
  participantsRef.current = participants;

  // Tracks change identity when peers reconnect; this signature keeps the
  // analysers stable across ordinary React re-renders.
  const signature = participants
    .map((person) => {
      const audio = person.mediaStream?.getAudioTracks() ?? [];
      return `${person.id}:${audio.map((track) => track.id).join(',')}:${person.micOn !== false}`;
    })
    .join('|');

  useEffect(() => {
    if (!enabled || !signature) {
      setState(EMPTY);
      return;
    }

    const AudioContextClass =
      window.AudioContext ||
      (window as typeof window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioContextClass) return;

    let disposed = false;
    let frame = 0;
    let lastPublish = 0;
    const context = new AudioContextClass();
    void context.resume().catch(() => undefined);
    const analysers = new Map<string, AnalyserNode>();
    const buffers = new Map<string, Uint8Array<ArrayBuffer>>();
    const sources: MediaStreamAudioSourceNode[] = [];
    // A silent path to the destination keeps the graph pulled by the audio
    // renderer without playing the analysed streams a second time.
    const sink = context.createGain();
    sink.gain.value = 0;
    sink.connect(context.destination);

    participantsRef.current.forEach((person) => {
      if (person.micOn === false) return;
      const tracks = person.mediaStream?.getAudioTracks() ?? [];
      if (!tracks.length) return;
      try {
        const source = context.createMediaStreamSource(new MediaStream(tracks));
        const analyser = context.createAnalyser();
        analyser.fftSize = 256;
        analyser.smoothingTimeConstant = 0.7;
        source.connect(analyser);
        analyser.connect(sink);
        analysers.set(person.id, analyser);
        buffers.set(person.id, new Uint8Array(new ArrayBuffer(analyser.fftSize)));
        sources.push(source);
      } catch {
        // An ended track or a browser that blocks analysis is simply skipped.
      }
    });

    const tick = (now: number) => {
      if (disposed) return;
      if (now - lastPublish > 90 && analysers.size) {
        lastPublish = now;
        const levels: Record<string, number> = {};
        let activeId: string | null = null;
        let activeName: string | null = null;
        let loudest = 0.035;
        analysers.forEach((analyser, id) => {
          const buffer = buffers.get(id);
          if (!buffer) return;
          analyser.getByteTimeDomainData(buffer);
          let sum = 0;
          for (let i = 0; i < buffer.length; i += 1) {
            const sample = (buffer[i] - 128) / 128;
            sum += sample * sample;
          }
          const level = Math.min(1, Math.sqrt(sum / buffer.length) * 3.2);
          levels[id] = level;
          if (level > loudest) {
            loudest = level;
            activeId = id;
            activeName = participantsRef.current.find((person) => person.id === id)?.displayName ?? null;
          }
        });
        setState({ levels, activeId, activeName });
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);

    return () => {
      disposed = true;
      cancelAnimationFrame(frame);
      sources.forEach((source) => source.disconnect());
      analysers.forEach((analyser) => analyser.disconnect());
      sink.disconnect();
      void context.close().catch(() => undefined);
    };
  }, [enabled, signature]);

  return state;
}
