/**
 * Device-side lesson recording. JaaS cloud recording needs a paid 8x8 plan,
 * so the admin recorder here composes the live participant streams locally and
 * saves the file in this browser. Nothing media-related is sent to Firebase.
 */
import type { JitsiParticipant } from './jitsi/types';

export interface LocalRecordingMeta {
  id: string;
  room: string;
  startedAt: number;
  endedAt: number;
  durationMs: number;
  size: number;
  mimeType: string;
}

interface StoredRecording extends LocalRecordingMeta {
  blob: Blob;
}

export interface StoredLocalRecording extends LocalRecordingMeta {
  url: string;
}

interface ActiveRecording {
  recorder: MediaRecorder;
  canvas: HTMLCanvasElement;
  canvasStream: MediaStream;
  audioContext: AudioContext | null;
  audioDestination: MediaStreamAudioDestinationNode | null;
  audioSources: MediaStreamAudioSourceNode[];
  connectedTracks: Set<string>;
  videos: Map<string, HTMLVideoElement>;
  holder: HTMLDivElement;
  timer: number;
  startedAt: number;
  room: string;
  mimeType: string;
  chunks: Blob[];
  getParticipants: () => JitsiParticipant[];
}

const DB_NAME = 'sabeel-local-recordings';
const STORE_NAME = 'recordings';

let active: ActiveRecording | null = null;

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(STORE_NAME)) {
        database.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('Cannot open recording storage'));
  });
}

function asPromise<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('Recording storage failed'));
  });
}

function pickMimeType(): string {
  // VP9 muxing can emit empty files when no audio samples arrive; VP8 is the
  // safe default for short Lessons. Opus is declared but added to the stream
  // only once a real participant audio track exists.
  const candidates = [
    'video/webm;codecs=vp8,opus',
    'video/webm;codecs=vp8',
    'video/webm',
    'video/mp4',
  ];
  return candidates.find((type) => MediaRecorder.isTypeSupported(type)) || '';
}

function tileLayout(count: number) {
  if (count <= 1) return [{ x: 0, y: 0, w: 1280, h: 720 }];
  const columns = Math.ceil(Math.sqrt(count));
  const rows = Math.ceil(count / columns);
  const width = 1280 / columns;
  const height = 720 / rows;
  return Array.from({ length: count }, (_, index) => ({
    x: (index % columns) * width,
    y: Math.floor(index / columns) * height,
    w: width,
    h: height,
  }));
}

function attachVideo(session: ActiveRecording, person: JitsiParticipant): HTMLVideoElement | null {
  const media = person.mediaStream;
  if (!media?.getVideoTracks().length) return null;
  let video = session.videos.get(person.id);
  if (!video) {
    video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.autoplay = true;
    session.holder.appendChild(video);
    session.videos.set(person.id, video);
  }
  if (video.srcObject !== media) video.srcObject = media;
  void video.play().catch(() => undefined);
  return video;
}

function syncAudio(session: ActiveRecording, participants: JitsiParticipant[]) {
  if (!session.audioContext || !session.audioDestination) return;
  for (const person of participants) {
    const tracks = person.mediaStream?.getAudioTracks() || [];
    for (const track of tracks) {
      if (session.connectedTracks.has(track.id)) continue;
      session.connectedTracks.add(track.id);
      try {
        const source = session.audioContext.createMediaStreamSource(new MediaStream([track]));
        source.connect(session.audioDestination);
        session.audioSources.push(source);
        const output = session.audioDestination.stream.getAudioTracks()[0];
        if (output && !session.recorder.stream.getAudioTracks().includes(output)) {
          session.recorder.stream.addTrack(output);
        }
        void session.audioContext.resume().catch(() => undefined);
      } catch {
        // A track that cannot be captured is simply left out of the mix.
      }
    }
  }
}

function drawFrame(session: ActiveRecording) {
  const participants = session.getParticipants();
  syncAudio(session, participants);
  const ctx = session.canvas.getContext('2d');
  if (!ctx) return;

  ctx.fillStyle = '#121212';
  ctx.fillRect(0, 0, 1280, 720);
  const tiles = tileLayout(participants.length);

  participants.forEach((person, index) => {
    const tile = tiles[index];
    const video = attachVideo(session, person);
    if (video && video.readyState >= 2 && video.videoWidth > 0) {
      const scale = Math.max(tile.w / video.videoWidth, tile.h / video.videoHeight);
      const w = video.videoWidth * scale;
      const h = video.videoHeight * scale;
      ctx.drawImage(video, tile.x + (tile.w - w) / 2, tile.y + (tile.h - h) / 2, w, h);
    } else {
      ctx.fillStyle = '#1E293B';
      ctx.fillRect(tile.x, tile.y, tile.w, tile.h);
      ctx.fillStyle = '#8FD3FF';
      ctx.font = 'bold 64px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(person.displayName.slice(0, 2).toUpperCase(), tile.x + tile.w / 2, tile.y + tile.h / 2);
    }
    ctx.fillStyle = 'rgba(0,0,0,0.65)';
    ctx.fillRect(tile.x, tile.y + tile.h - 48, tile.w, 48);
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '28px sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(person.displayName, tile.x + 14, tile.y + tile.h - 24);
  });
}

/**
 * True while a lesson recording is running. A reload would drop the
 * MediaRecorder mid-lesson and lose the file, so automatic recovery must never
 * restart the page in this state.
 */
export function isLocalRecordingActive(): boolean {
  return active !== null;
}

export function isLocalRecordingSupported(): boolean {
  return (
    typeof MediaRecorder !== 'undefined' &&
    typeof indexedDB !== 'undefined' &&
    Boolean(HTMLCanvasElement.prototype.captureStream)
  );
}

export async function listStoredLocalRecordings(): Promise<StoredLocalRecording[]> {
  const database = await openDatabase();
  let rows: StoredRecording[];
  try {
    rows = await asPromise(
      database.transaction(STORE_NAME, 'readonly').objectStore(STORE_NAME).getAll()
    ) as StoredRecording[];
  } finally {
    database.close();
  }
  return rows
    .map((row) => ({ ...row, url: URL.createObjectURL(row.blob) }))
    .sort((a, b) => b.startedAt - a.startedAt);
}

export function revokeRecordingUrls(rows: StoredLocalRecording[]): void {
  rows.forEach((row) => URL.revokeObjectURL(row.url));
}

export function startLocalRecording(
  room: string,
  getParticipants: () => JitsiParticipant[]
): void {
  if (active) throw new Error('Recording is already running');
  if (!isLocalRecordingSupported()) throw new Error('Recording is not supported in this browser');

  const canvas = document.createElement('canvas');
  canvas.width = 1280;
  canvas.height = 720;
  const holder = document.createElement('div');
  holder.setAttribute('aria-hidden', 'true');
  holder.style.cssText = 'position:fixed;width:1px;height:1px;opacity:0;pointer-events:none;left:-10px;top:-10px;overflow:hidden';
  document.body.appendChild(holder);

  let audioContext: AudioContext | null = null;
  let audioDestination: MediaStreamAudioDestinationNode | null = null;
  try {
    audioContext = new AudioContext();
    audioDestination = audioContext.createMediaStreamDestination();
  } catch {
    audioContext = null;
    audioDestination = null;
  }

  const canvasStream = canvas.captureStream(15);
  // The silent destination track is attached later, when a real participant
  // audio track appears. Adding it up front makes Chrome emit empty WebM data.
  const tracks: MediaStreamTrack[] = [...canvasStream.getVideoTracks()];
  const stream = new MediaStream(tracks);
  const mimeType = pickMimeType();
  const recorder = new MediaRecorder(stream, {
    ...(mimeType ? { mimeType } : {}),
    videoBitsPerSecond: 1_500_000,
  });

  const session: ActiveRecording = {
    recorder,
    canvas,
    canvasStream,
    audioContext,
    audioDestination,
    audioSources: [],
    connectedTracks: new Set(),
    videos: new Map(),
    holder,
    timer: 0,
    startedAt: Date.now(),
    room,
    mimeType: mimeType || recorder.mimeType,
    chunks: [],
    getParticipants,
  };

  recorder.ondataavailable = (event) => {
    if (event.data.size > 0) session.chunks.push(event.data);
  };
  active = session;
  drawFrame(session);
  session.timer = window.setInterval(() => drawFrame(session), 100);
  recorder.start(1000);
}

export async function stopLocalRecording(): Promise<LocalRecordingMeta | null> {
  const session = active;
  if (!session) return null;
  active = null;
  window.clearInterval(session.timer);

  await new Promise<void>((resolve) => {
    let finished = false;
    const finish = () => {
      if (finished) return;
      finished = true;
      window.clearTimeout(guard);
      resolve();
    };
    const guard = window.setTimeout(finish, 2000);
    session.recorder.onstop = finish;
    if (session.recorder.state !== 'inactive') session.recorder.stop();
    else finish();
  });

  const endedAt = Date.now();
  const blob = new Blob(session.chunks, { type: session.mimeType || 'video/webm' });
  const meta: LocalRecordingMeta = {
    id: `local-${session.startedAt}-${Math.random().toString(36).slice(2, 8)}`,
    room: session.room,
    startedAt: session.startedAt,
    endedAt,
    durationMs: endedAt - session.startedAt,
    size: blob.size,
    mimeType: session.mimeType || 'video/webm',
  };

  session.canvasStream.getTracks().forEach((track) => track.stop());
  session.audioDestination?.stream.getTracks().forEach((track) => track.stop());
  session.audioSources.forEach((source) => source.disconnect());
  if (session.audioContext) void session.audioContext.close().catch(() => undefined);
  session.videos.forEach((video) => {
    video.srcObject = null;
    video.remove();
  });
  session.holder.remove();

  if (blob.size > 0) {
    const database = await openDatabase();
    try {
      await asPromise(database.transaction(STORE_NAME, 'readwrite').objectStore(STORE_NAME).put({ ...meta, blob }));
    } finally {
      database.close();
    }
    return meta;
  }
  return null;
}

export async function listLocalRecordings(): Promise<LocalRecordingMeta[]> {
  const database = await openDatabase();
  try {
    const rows = await asPromise(
      database.transaction(STORE_NAME, 'readonly').objectStore(STORE_NAME).getAll()
    ) as StoredRecording[];
    return rows
      .map(({ blob: _blob, ...meta }) => meta)
      .sort((a, b) => b.startedAt - a.startedAt);
  } finally {
    database.close();
  }
}

export async function deleteLocalRecording(id: string): Promise<void> {
  const database = await openDatabase();
  try {
    await asPromise(database.transaction(STORE_NAME, 'readwrite').objectStore(STORE_NAME).delete(id));
  } finally {
    database.close();
  }
}

export function downloadRecordingUrl(url: string, filename: string): void {
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
}

export function recordingFilename(row: LocalRecordingMeta): string {
  const stamp = new Date(row.startedAt)
    .toISOString()
    .slice(0, 16)
    .replace(/[:T]/g, '-');
  return `sabeel-${row.room}-${stamp}.${row.mimeType.includes('mp4') ? 'mp4' : 'webm'}`;
}

export async function downloadLocalRecording(id: string): Promise<void> {
  const database = await openDatabase();
  let row: StoredRecording | undefined;
  try {
    row = await asPromise(
      database.transaction(STORE_NAME, 'readonly').objectStore(STORE_NAME).get(id)
    ) as StoredRecording | undefined;
  } finally {
    database.close();
  }
  if (!row) return;
  const url = URL.createObjectURL(row.blob);
  downloadRecordingUrl(url, recordingFilename(row));
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
