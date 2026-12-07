/**
 * TURN relay settings.
 *
 * A direct (STUN-only) connection is enough when both peers sit on ordinary
 * home or mobile networks. Filtered school / corporate / carrier networks block
 * the direct path and cannot carry audio without a relay.
 *
 * The relay is never stored in Firestore or in the browser bundle. It is issued
 * by the Worker at `/api/turn`, which verifies the participant's Firebase
 * session first and (when Cloudflare Realtime keys are configured) returns a
 * fresh short-lived credential for that session only.
 */
import { auth } from '../lib/firebase';

export interface TurnSettings {
  /** Comma-separated TURN URLs, e.g. turn:host:3478,turns:host:5349?transport=tcp */
  urls: string;
  username: string;
  credential: string;
}

export const STUN_URLS = ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'];

export function splitTurnUrls(value: string): string[] {
  return String(value || '')
    .split(/[\s,]+/)
    .map((item) => item.trim())
    .filter((item) => /^turns?:/i.test(item));
}

export function isCompleteTurnSettings(
  value: Partial<TurnSettings> | null | undefined
): value is TurnSettings {
  return Boolean(
    value &&
      splitTurnUrls(String(value.urls || '')).length &&
      String(value.username || '').trim() &&
      String(value.credential || '').trim()
  );
}

interface FetchTurnOptions {
  /** Force a new credential instead of reusing the cached one. */
  force?: boolean;
  timeoutMs?: number;
}

// A credential is reused for a lesson instead of asking before every peer
// connection. The Worker decides its real lifetime.
const CACHE_MS = 10 * 60 * 1000;
let cached: TurnSettings | null = null;
let cachedAt = 0;
let inflight: Promise<TurnSettings | null> | null = null;

async function requestTurn(timeoutMs: number): Promise<TurnSettings | null> {
  const user = auth.currentUser;
  const token = await user?.getIdToken().catch(() => null);
  if (!token) return null;
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch('/api/turn', {
      method: 'GET',
      headers: { Authorization: `Bearer ${token}` },
      cache: 'no-store',
      signal: controller.signal,
    });
    if (!response.ok) return null;
    const data = (await response.json()) as Partial<TurnSettings> & { configured?: boolean };
    if (!data.configured) return null;
    const candidate = {
      urls: String(data.urls || ''),
      username: String(data.username || ''),
      credential: String(data.credential || ''),
    };
    return isCompleteTurnSettings(candidate) ? candidate : null;
  } catch {
    return null;
  } finally {
    window.clearTimeout(timer);
  }
}

/**
 * Read the relay for this session. A slow or offline server must never hold up
 * a lesson, so the request is capped and the meeting continues with STUN only.
 */
export async function fetchTurnSettings(
  options: FetchTurnOptions = {}
): Promise<TurnSettings | null> {
  const { force = false, timeoutMs = 2500 } = options;
  if (!force && cached && Date.now() - cachedAt < CACHE_MS) return cached;
  if (inflight) return inflight;
  inflight = requestTurn(timeoutMs)
    .then((settings) => {
      cached = settings;
      cachedAt = Date.now();
      return settings;
    })
    .finally(() => {
      inflight = null;
    });
  return inflight;
}

/**
 * Runtime relay only. There is no shared public relay: the old Open Relay
 * credentials are dead, and keeping them only stalled ICE gathering before
 * every direct connection.
 */
export function buildIceServers(turn: TurnSettings | null | undefined): RTCIceServer[] {
  const servers: RTCIceServer[] = [{ urls: STUN_URLS }];
  if (isCompleteTurnSettings(turn)) {
    servers.push({
      urls: splitTurnUrls(turn.urls),
      username: turn.username.trim(),
      credential: turn.credential.trim(),
    });
  }
  return servers;
}

/**
 * Gather-only relay probe used by the admin screen: a working relay produces at
 * least one `typ relay` candidate within a few seconds.
 */
export async function probeRelay(
  turn: TurnSettings,
  timeoutMs = 9000
): Promise<{ ok: boolean; relay: boolean; error?: string }> {
  if (typeof RTCPeerConnection === 'undefined') {
    return { ok: false, relay: false, error: 'unsupported' };
  }
  const pc = new RTCPeerConnection({ iceServers: buildIceServers(turn) });
  try {
    pc.createDataChannel('probe');
    let relay = false;
    const reachedRelay = new Promise<void>((resolve) => {
      pc.onicecandidate = (event) => {
        if (!event.candidate) return;
        if (/\btyp relay\b/i.test(event.candidate.candidate)) {
          relay = true;
          resolve();
        }
      };
    });
    await pc.setLocalDescription(await pc.createOffer());
    await Promise.race([
      reachedRelay,
      new Promise<void>((resolve) => window.setTimeout(resolve, timeoutMs)),
    ]);
    return { ok: true, relay };
  } catch (err) {
    return { ok: false, relay: false, error: err instanceof Error ? err.message : 'probe failed' };
  } finally {
    pc.close();
  }
}
