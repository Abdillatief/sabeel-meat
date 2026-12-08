/**
 * Where the lesson's sound comes out.
 *
 * A student joins and hears the teacher on the phone's loudspeaker. The picker
 * only appears when the browser can actually move the sound (`setSinkId`) and
 * exposes more than one output, so a device without that support looks exactly
 * like before. The choice is remembered for the next lesson.
 */
import { setRemoteAudioSink } from './remoteAudio';

const SINK_KEY = 'sabeel:audio-output';
const DEFAULT_OUTPUT = 'default';

export interface AudioOutput {
  deviceId: string;
  label: string;
}

export function canPickAudioOutput(): boolean {
  return typeof HTMLMediaElement !== 'undefined' && 'setSinkId' in HTMLMediaElement.prototype;
}

export function loadOutputPreference(): string {
  try {
    return localStorage.getItem(SINK_KEY) || DEFAULT_OUTPUT;
  } catch {
    return DEFAULT_OUTPUT;
  }
}

/**
 * Remember `deviceId` and move the lesson audio to it. Resolves false when the
 * browser refused the device (unplugged headset, permissions), in which case the
 * sound stays on the device default instead of going silent.
 */
export async function applyAudioOutput(deviceId: string): Promise<boolean> {
  const wanted = deviceId || DEFAULT_OUTPUT;
  try {
    localStorage.setItem(SINK_KEY, wanted);
  } catch {
    // Storage can be disabled in private mode; the choice still applies now.
  }
  setRemoteAudioSink(wanted);
  if (!canPickAudioOutput()) return false;

  const elements = Array.from(
    document.querySelectorAll<HTMLMediaElement>(
      'audio[data-sabeel-audio="true"], video[data-sabeel-video="true"]'
    )
  ) as Array<HTMLMediaElement & { setSinkId?: (id: string) => Promise<void> }>;

  const results = await Promise.all(
    elements.map(async (element) => {
      if (typeof element.setSinkId !== 'function') return false;
      try {
        await element.setSinkId(wanted);
        return true;
      } catch {
        return false;
      }
    })
  );
  return results.every(Boolean);
}

/**
 * Android hides most outputs from `enumerateDevices`; this opens the system
 * picker (loudspeaker, earpiece, a paired Bluetooth headset) instead.
 */
export function canSelectAudioOutput(): boolean {
  const media = navigator.mediaDevices as
    | (MediaDevices & { selectAudioOutput?: () => Promise<MediaDeviceInfo> })
    | undefined;
  return typeof media?.selectAudioOutput === 'function';
}

export async function promptAudioOutput(): Promise<AudioOutput | null> {
  const media = navigator.mediaDevices as
    | (MediaDevices & { selectAudioOutput?: () => Promise<MediaDeviceInfo> })
    | undefined;
  if (typeof media?.selectAudioOutput !== 'function') return null;
  try {
    const device = await media.selectAudioOutput();
    if (!device?.deviceId) return null;
    return { deviceId: device.deviceId, label: device.label || device.deviceId };
  } catch {
    // The student closed the system sheet; keep the current output.
    return null;
  }
}

/** Outputs the browser currently exposes; the loudspeaker is the default. */
export async function listAudioOutputs(): Promise<AudioOutput[]> {
  if (!navigator.mediaDevices?.enumerateDevices) return [];
  try {
    const devices = await navigator.mediaDevices.enumerateDevices();
    return devices
      .filter((device) => device.kind === 'audiooutput' && Boolean(device.deviceId))
      .map((device, index) => ({
        deviceId: device.deviceId,
        label: device.label || `Speaker ${index + 1}`,
      }));
  } catch {
    return [];
  }
}
