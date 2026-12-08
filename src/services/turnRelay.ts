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

/** TLS/TCP on 443 first: the only path a school firewall usually allows. */
function relayScore(url: string): number {
  const tls = /^turns:/i.test(url);
  const tcp = /transport=tcp/i.test(url);
  const securePort = /:443(\?|$)/.test(url);
  return (tls && tcp ? 4 : 0) + (securePort ? 2 : 0) + (tcp ? 1 : 0);
}

/**
 * Providers hand out URL shapes the browser silently rejects, and Chrome
 * collapses two entries that share host/port/transport — so an invalid
 * `turns:` + UDP entry can hide the working `turns:` + TCP 443 allocation that
 * is the only one a filtered network lets through. Keep valid, unique
 * endpoints and put the firewall-proof one first.
 */
export function normaliseTurnUrls(value: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  splitTurnUrls(value).forEach((raw) => {
    const tls = /^turns:/i.test(raw);
    const transport =
      (/[?&]transport=([a-z]+)/i.exec(raw)?.[1] || '').toLowerCase() || (tls ? 'tcp' : 'udp');
    // TURN over TLS only runs over TCP; the browser refuses the UDP pairing.
    if (tls && transport !== 'tcp') return;
    if (transport !== 'tcp' && transport !== 'udp') return;
    const host = raw.split('?')[0].replace(/^turns?:/i, '');
    const key = `${host.toLowerCase()}|${tls ? 'tls' : 'turn'}|${transport}`;
    if (!host || seen.has(key)) return;
    seen.add(key);
    out.push(`${tls ? 'turns:' : 'turn:'}${host}?transport=${transport}`);
  });
  return out.sort((a, b) => relayScore(b) - relayScore(a));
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
      // Only a real credential is cached. Caching a miss used to give a student
      // whose first lookup timed out on a slow school link no relay at all for
      // the next ten minutes — the whole lesson.
      if (settings) {
        cached = settings;
        cachedAt = Date.now();
      }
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
  const urls = turn ? normaliseTurnUrls(turn.urls) : [];
  const username = String(turn?.username || '').trim();
  const credential = String(turn?.credential || '').trim();
  // An empty URL list would make the whole relay unusable, so it is only
  // attached when a real, valid endpoint survived normalisation.
  if (urls.length && username && credential) {
    servers.push({ urls, username, credential });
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
