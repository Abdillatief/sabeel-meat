// @ts-nocheck
/**
 * Sabeel Meet — LiveKit token + moderation API for Cloudflare Workers (free,
 * no credit card). Copy deploy/livekit/wrangler.example.jsonc to the project
 * root as wrangler.jsonc (or merge its `main` / `run_worker_first` keys).
 *
 * Security model (same as server/livekit-token.mjs):
 *  - Firebase ID tokens are verified server-side with Google Identity Toolkit.
 *  - Teacher role comes from SABEEL_TEACHER_EMAILS, never from the browser.
 *  - Anonymous users can only join as students.
 *  - Moderation requires a verified teacher account.
 */
const encoder = new TextEncoder();

function b64url(input) {
  const bytes = typeof input === 'string' ? encoder.encode(input) : new Uint8Array(input);
  let binary = '';
  bytes.forEach((byte) => {
    binary += String.fromCharCode(byte);
  });
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function signJwt(payload, secret) {
  const header = b64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const body = b64url(JSON.stringify(payload));
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const signature = await crypto.subtle.sign('HMAC', key, encoder.encode(`${header}.${body}`));
  return `${header}.${body}.${b64url(signature)}`;
}

function httpHost(raw) {
  try {
    const url = new URL(String(raw || ''));
    url.protocol = url.protocol === 'wss:' ? 'https:' : 'http:';
    url.pathname = '';
    url.search = '';
    url.hash = '';
    return url.toString().replace(/\/$/, '');
  } catch {
    return '';
  }
}

function clean(value, pattern, max = 120) {
  const text = String(value || '').trim().slice(0, max);
  return pattern.test(text) ? text : '';
}

const ROOM_RE = /^[a-zA-Z0-9_-]{1,100}$/;
const IDENTITY_RE = /^[a-zA-Z0-9_-]{1,120}$/;
const NAME_RE = /^[\p{L}\p{N} ._-]{1,100}$/u;

function withCors(request, env, response) {
  const headers = new Headers(response.headers);
  const allowed = String(env.SABEEL_PUBLIC_ORIGIN || '').trim();
  const origin = request.headers.get('Origin') || '';
  if (allowed) headers.set('Access-Control-Allow-Origin', allowed);
  else if (/^https?:\/\/localhost:\d+$/.test(origin)) headers.set('Access-Control-Allow-Origin', origin);
  headers.set('Vary', 'Origin');
  headers.set('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
  headers.set('Access-Control-Allow-Headers', 'Content-Type,Authorization');
  headers.set('Access-Control-Expose-Headers', 'X-Sabeel-Role');
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

function text(message, status = 200) {
  return new Response(message, { status, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
}

function json(value, status = 200) {
  return Response.json(value, { status });
}

function config(env) {
  const apiKey = String(env.LIVEKIT_API_KEY || '').trim();
  const apiSecret = String(env.LIVEKIT_API_SECRET || '').trim();
  const host = httpHost(env.LIVEKIT_URL);
  return apiKey && apiSecret && host ? { apiKey, apiSecret, host } : null;
}

function teacherSet(env) {
  return new Set(
    String(env.SABEEL_TEACHER_EMAILS || '')
      .split(',')
      .map((value) => value.trim().toLowerCase())
      .filter(Boolean)
  );
}

/** Verifies the Firebase ID token using Google's public Identity Toolkit API. */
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
    if (!user || user.emailVerified !== true) return null;
    const email = String(user.email || '').toLowerCase();
    return { uid: String(user.localId || ''), email, role: teacherSet(env).has(email) ? 'teacher' : 'student' };
  } catch {
    return null;
  }
}

async function audit(env, action, actor, room, target = '') {
  if (!env.SABEEL_AUDIT || typeof env.SABEEL_AUDIT.put !== 'function') return;
  try {
    await env.SABEEL_AUDIT.put(
      `${Date.now()}-${crypto.randomUUID()}`,
      `${new Date().toISOString()} ${action} room=${room} actor=${actor} target=${target}`
    );
  } catch {
    // Auditing is best-effort; never block a valid moderation action.
  }
}

async function joinToken(envConfig, query, request, env) {
  const authHeader = request.headers.get('Authorization') || '';
  const account = await verifyFirebase(request, env);
  if (authHeader && !account) return text('Invalid or unverified Firebase token', 401);

  const room = clean(query.get('room'), ROOM_RE);
  const name =
    clean(query.get('name'), NAME_RE, 100) ||
    (account?.email ? account.email.split('@')[0] : 'Sabeel Student');
  const role = account?.role ?? 'student';
  const identity = account?.uid
    ? `sbl-${clean(account.uid, IDENTITY_RE) || crypto.randomUUID().slice(0, 8)}`
    : clean(query.get('identity'), IDENTITY_RE) ||
      `guest-${crypto.randomUUID().slice(0, 8)}`;
  const lang = clean(query.get('lang'), /^(ar|en)$/) || 'ar';
  if (!room) return text('Invalid room name', 400);

  const now = Math.floor(Date.now() / 1000);
  const jwt = await signJwt(
    {
      iss: envConfig.apiKey,
      sub: envConfig.apiKey,
      nbf: now - 30,
      exp: now + 7200,
      identity,
      name,
      metadata: JSON.stringify({
        role,
        lang,
        source: 'sabeel-meet',
        uid: account?.uid || '',
        email: account?.email || '',
      }),
      attributes: { role, lang, verified: account ? 'true' : 'false' },
      video: {
        room,
        roomJoin: true,
        roomCreate: true,
        canPublish: true,
        canSubscribe: true,
        canPublishData: true,
      },
    },
    envConfig.apiSecret
  );
  return new Response(jwt, {
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Sabeel-Role': role,
    },
  });
}

async function rpc(envConfig, method, room, body) {
  const now = Math.floor(Date.now() / 1000);
  const token = await signJwt(
    {
      iss: envConfig.apiKey,
      sub: envConfig.apiKey,
      nbf: now - 30,
      exp: now + 300,
      video: { room, roomAdmin: true },
    },
    envConfig.apiSecret
  );
  const response = await fetch(`${envConfig.host}/twirp/livekit.RoomService/${method}`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  });
  const raw = await response.text();
  if (!response.ok) throw new Error(raw.slice(0, 300) || `HTTP ${response.status}`);
  try {
    return JSON.parse(raw || '{}');
  } catch {
    return { ok: true };
  }
}

async function teacherRoom(request, env, body, action) {
  const account = await verifyFirebase(request, env);
  if (!account || account.role !== 'teacher') return null;
  const room = clean(body?.room, ROOM_RE);
  if (!room) return '';
  await audit(env, action, account.email || account.uid, room, String(body?.identity || ''));
  return room;
}

export default {
  async fetch(request, env) {
    if (request.method === 'OPTIONS') {
      return withCors(request, env, new Response(null, { status: 204 }));
    }

    const url = new URL(request.url);
    const envConfig = config(env);
    if (!envConfig && url.pathname !== '/api/livekit/healthz') {
      return withCors(request, env, text('LiveKit is not configured on the server', 503));
    }

    try {
      if (url.pathname === '/api/livekit/healthz') {
        return withCors(
          request,
          env,
          json({ ok: Boolean(envConfig), authConfigured: Boolean(env.FIREBASE_WEB_API_KEY && teacherSet(env).size) })
        );
      }

      if (url.pathname === '/api/livekit-token' && request.method === 'GET') {
        return withCors(request, env, await joinToken(envConfig, url.searchParams, request, env));
      }

      if (url.pathname.startsWith('/api/livekit/') && request.method === 'POST') {
        const body = await request.json().catch(() => ({}));
        let action = '';
        if (url.pathname === '/api/livekit/kick') action = 'kick';
        else if (url.pathname === '/api/livekit/moderator') action = 'grant-moderator';
        else if (url.pathname === '/api/livekit/mute-all') action = 'mute-all';
        if (!action) return withCors(request, env, text('Not found', 404));

        const room = await teacherRoom(request, env, body, action);
        if (room === null) return withCors(request, env, text('Verified teacher account required', 403));
        if (!room) return withCors(request, env, text('Invalid room name', 400));

        if (action === 'kick' || action === 'grant-moderator') {
          const identity = clean(body?.identity, IDENTITY_RE);
          if (!identity) return withCors(request, env, text('Invalid participant', 400));
          if (action === 'kick') {
            await rpc(envConfig, 'RemoveParticipant', room, { room, identity });
            return withCors(request, env, json({ ok: true }));
          }
          const participant = await rpc(envConfig, 'GetParticipant', room, { room, identity });
          let metadata = {};
          try {
            metadata = participant.metadata ? JSON.parse(participant.metadata) : {};
          } catch {
            metadata = {};
          }
          await rpc(envConfig, 'UpdateParticipant', room, {
            room,
            identity,
            metadata: JSON.stringify({ ...metadata, role: 'teacher' }),
          });
          return withCors(request, env, json({ ok: true }));
        }

        const result = await rpc(envConfig, 'ListParticipants', room, { room });
        const participants = Array.isArray(result.participants) ? result.participants : [];
        await Promise.all(
          participants.flatMap((participant) =>
            (Array.isArray(participant.tracks) ? participant.tracks : [])
              .filter((track) => track.type === 1 || String(track.type).toLowerCase() === 'audio')
              .map((track) =>
                rpc(envConfig, 'MutePublishedTrack', room, {
                  room,
                  identity: participant.identity,
                  trackSid: track.sid,
                  muted: true,
                })
              )
          )
        );
        return withCors(request, env, json({ ok: true }));
      }

      return withCors(request, env, text('Not found', 404));
    } catch (error) {
      return withCors(
        request,
        env,
        text(error instanceof Error ? error.message : 'LiveKit API error', 502)
      );
    }
  },
};
