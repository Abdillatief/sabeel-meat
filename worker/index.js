/**
 * Sabeel Meet — Cloudflare Worker entry.
 *
 * Serves the built SPA plus one server-side endpoint: TURN credentials.
 *
 * The TURN key never reaches the browser. With a Turnix API token
 * (`TURNIX_API_TOKEN`) every signed-in participant receives a fresh short-lived
 * relay credential for the nearest region. With Cloudflare Realtime TURN secrets
 * (`TURN_KEY_ID` + `TURN_KEY_API_TOKEN`) every signed-in participant receives a
 * fresh short-lived credential; without them a static relay can still be
 * supplied through `TURN_URL` / `TURN_USERNAME` / `TURN_CREDENTIAL` Worker
 * secrets. Nothing is stored in Firestore, so a database dump or an
 * unauthenticated visitor cannot read the relay.
 */
const TURN_TTL_SECONDS = 86_400;

function json(value, status = 200) {
  return new Response(JSON.stringify(value), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'private, no-store',
      Vary: 'Origin',
    },
  });
}

/** Verifies the Firebase ID token with Google Identity Toolkit (same as deploy/livekit). */
async function verifyFirebase(request, env) {
  const header = request.headers.get('Authorization') || '';
  const match = header.match(/^Bearer\s+(.+)$/i);
  if (!match) return null;
  const apiKey = String(env.FIREBASE_WEB_API_KEY || '').trim();
  if (!apiKey) return null;
  try {
    const response = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken: match[1].trim().slice(0, 4096) }),
        signal: AbortSignal.timeout(8000),
      }
    );
    if (!response.ok) return null;
    const data = await response.json();
    const user = Array.isArray(data.users) ? data.users[0] : null;
    if (!user) return null;
    return { uid: String(user.localId || '') };
  } catch {
    return null;
  }
}

function normaliseIceServer(value) {
  if (!value || !value.urls) return null;
  const urls = Array.isArray(value.urls) ? value.urls.join(',') : String(value.urls);
  const username = String(value.username || '').trim();
  const credential = String(value.credential || '').trim();
  return urls && username && credential ? { urls, username, credential } : null;
}

/** Short-lived credentials from Cloudflare Realtime (preferred). */
async function cloudflareTurn(env) {
  const keyId = String(env.TURN_KEY_ID || '').trim();
  const apiToken = String(env.TURN_KEY_API_TOKEN || '').trim();
  if (!keyId || !apiToken) return null;
  try {
    const response = await fetch(
      `https://rtc.live.cloudflare.com/v1/turn/keys/${encodeURIComponent(keyId)}/credentials/generate`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ ttl: TURN_TTL_SECONDS }),
        signal: AbortSignal.timeout(8000),
      }
    );
    if (!response.ok) return null;
    const data = await response.json();
    const servers = data?.iceServers || data?.ice_servers;
    return normaliseIceServer(Array.isArray(servers) ? servers[0] : servers);
  } catch {
    return null;
  }
}

/**
 * Short-lived credentials from Turnix (`TURNIX_API_TOKEN`). The token stays on
 * the Worker; each participant asks for its own relay credential.
 */
async function turnixTurn(env, clientIp) {
  const apiToken = String(env.TURNIX_API_TOKEN || '').trim();
  if (!apiToken) return null;
  try {
    const response = await fetch('https://turnix.io/api/v1/credentials/ice', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiToken}`,
        'Content-Type': 'application/json',
        ...(clientIp ? { 'X-TURN-CLIENT-IP': clientIp } : {}),
      },
      body: JSON.stringify({ ttl: 3600 }),
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) return null;
    const data = await response.json();
    const servers = Array.isArray(data?.iceServers) ? data.iceServers : [];
    const withAuth = servers.filter((item) => item && item.username && item.credential);
    if (!withAuth.length) return null;
    return normaliseIceServer({
      urls: withAuth.flatMap((item) => (Array.isArray(item.urls) ? item.urls : [item.urls])),
      username: withAuth[0].username,
      credential: withAuth[0].credential,
    });
  } catch {
    return null;
  }
}

/** Static relay fallback for any provider (coturn, Metered, …). */
function staticTurn(env) {
  return normaliseIceServer({
    urls: String(env.TURN_URL || '').trim(),
    username: String(env.TURN_USERNAME || '').trim(),
    credential: String(env.TURN_CREDENTIAL || '').trim(),
  });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === '/api/turn') {
      if (request.method !== 'GET') return json({ error: 'method' }, 405);
      // Only a signed-in Sabeel participant can obtain a relay credential.
      const account = await verifyFirebase(request, env);
      if (!account) return json({ error: 'auth' }, 401);
      const turn =
        (await turnixTurn(env, request.headers.get('CF-Connecting-IP')))
        || (await cloudflareTurn(env))
        || staticTurn(env);
      if (!turn) return json({ configured: false });
      return json({ configured: true, ...turn });
    }

    if (url.pathname.startsWith('/api/')) return json({ error: 'not_found' }, 404);

    if (url.pathname === '/sabeel-meet.apk') {
      // The SPA fallback answers every missing path with index.html and the
      // _headers file forces the APK content type, so a build without the file
      // used to hand the student a 2 KB HTML page saved as .apk. Fail loudly.
      const asset = await env.ASSETS.fetch(request);
      const type = asset.headers.get('Content-Type') || '';
      if (!asset.ok || type.includes('text/html')) {
        return new Response('APK not included in this deployment', {
          status: 404,
          headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' },
        });
      }
      return asset;
    }

    return env.ASSETS.fetch(request);
  },
};
