/**
 * Sabeel Meet — server-only LiveKit token / moderation endpoint.
 *
 * The LiveKit API secret NEVER reaches the browser. Vite proxies /api/livekit*
 * to this service in development; in production deploy/livekit/worker.mjs
 * provides the same API on Cloudflare Workers.
 *
 * Security model:
 *  - A valid Firebase ID token is verified with Google's Identity Toolkit.
 *  - The teacher role comes from SABEEL_TEACHER_EMAILS on the server, never
 *    from the browser's ?role= parameter.
 *  - Anonymous visitors can join as students only.
 *  - Moderation actions require a verified teacher Firebase account.
 */
import { appendFile } from 'node:fs/promises';
import dotenv from 'dotenv';
import express from 'express';
import { AccessToken, RoomServiceClient } from 'livekit-server-sdk';

dotenv.config({ path: '.env.local' });
dotenv.config();

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '16kb' }));

const allowedOrigin = String(process.env.SABEEL_PUBLIC_ORIGIN || '').trim();
const firebaseApiKey =
  String(process.env.FIREBASE_WEB_API_KEY || 'AIzaSyAD5-W_Xqg13kVjHFOEwRDRZ-yjqU8uhuY').trim();
const apiKey = String(process.env.LIVEKIT_API_KEY || '').trim();
const apiSecret = String(process.env.LIVEKIT_API_SECRET || '').trim();
const tokenPort = Number(process.env.LIVEKIT_TOKEN_PORT || 8787);
const teacherEmails = new Set(
  String(process.env.SABEEL_TEACHER_EMAILS || '')
    .split(',')
    .map((value) => value.trim().toLowerCase())
    .filter(Boolean)
);

app.use((req, res, next) => {
  const origin = String(req.headers.origin || '');
  if (allowedOrigin) res.setHeader('Access-Control-Allow-Origin', allowedOrigin);
  else if (/^http:\/\/localhost:\d+$/.test(origin)) res.setHeader('Access-Control-Allow-Origin', origin);
  res.setHeader('Vary', 'Origin');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type,Authorization');
  res.setHeader('Access-Control-Expose-Headers', 'X-Sabeel-Role');
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});

function httpHostFromLiveKitUrl(raw) {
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

const host = httpHostFromLiveKitUrl(process.env.VITE_LIVEKIT_URL);

function cleanParam(value, pattern, max = 120) {
  const text = String(value || '').trim().slice(0, max);
  return pattern.test(text) ? text : '';
}

const ROOM_RE = /^[a-zA-Z0-9_-]{1,100}$/;
const IDENTITY_RE = /^[a-zA-Z0-9_-]{1,120}$/;

function requireCredentials(res) {
  if (!apiKey || !apiSecret || !host) {
    res.status(503).type('text/plain').send('LiveKit token server is not configured.');
    return false;
  }
  return true;
}

function service() {
  return new RoomServiceClient(host, apiKey, apiSecret);
}

/** Verifies the Firebase ID token server-side via Google Identity Toolkit. */
async function verifyFirebase(req) {
  const header = String(req.headers.authorization || '');
  const match = header.match(/^Bearer\s+(.+)$/i);
  if (!match) return null;
  const idToken = match[1].trim().slice(0, 4096);
  if (!firebaseApiKey) return null;

  try {
    const response = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(firebaseApiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken }),
        signal: AbortSignal.timeout(8000),
      }
    );
    if (!response.ok) return null;
    const data = await response.json();
    const user = Array.isArray(data.users) ? data.users[0] : null;
    if (!user || user.emailVerified !== true) return null;
    const email = String(user.email || '').toLowerCase();
    return {
      uid: String(user.localId || ''),
      email,
      role: teacherEmails.has(email) ? 'teacher' : 'student',
    };
  } catch (error) {
    console.error('[firebase] token verification failed', error);
    return null;
  }
}

async function audit(action, actor, room, target = '') {
  const line = `${new Date().toISOString()} ${action} room=${room} actor=${actor} target=${target}\n`;
  try {
    await appendFile('sabeel-audit.log', line);
  } catch {
    console.info('[audit]', line.trim());
  }
}

app.get('/api/livekit/healthz', (_req, res) => {
  res.json({
    ok: Boolean(apiKey && apiSecret && host),
    authConfigured: Boolean(firebaseApiKey && teacherEmails.size),
  });
});

app.get('/api/livekit-token', async (req, res) => {
  if (!requireCredentials(res)) return;

  const authHeader = String(req.headers.authorization || '');
  const account = await verifyFirebase(req);
  if (authHeader && !account) {
    return res.status(401).type('text/plain').send('Invalid or unverified Firebase token');
  }

  const room = cleanParam(req.query.room, ROOM_RE);
  const name =
    cleanParam(req.query.name, /^[\p{L}\p{N} ._-]{1,100}$/u, 100) ||
    (account?.email ? account.email.split('@')[0] : 'Sabeel Student');
  const role = account?.role ?? 'student';
  const identity = account?.uid
    ? `sbl-${cleanParam(account.uid, IDENTITY_RE) || Math.random().toString(36).slice(2, 10)}`
    : cleanParam(req.query.identity, IDENTITY_RE) ||
      `guest-${Math.random().toString(36).slice(2, 10)}`;
  const lang = cleanParam(req.query.lang, /^(ar|en)$/) || 'ar';

  if (!room) return res.status(400).type('text/plain').send('Invalid room name');

  try {
    const token = new AccessToken(apiKey, apiSecret, {
      identity,
      name,
      ttl: '2h',
      metadata: JSON.stringify({
        role,
        lang,
        source: 'sabeel-meet',
        uid: account?.uid || '',
        email: account?.email || '',
      }),
      attributes: { role, lang, verified: account ? 'true' : 'false' },
    });
    token.addGrant({
      room,
      roomJoin: true,
      roomCreate: true,
      canPublish: true,
      canSubscribe: true,
      canPublishData: true,
    });
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Sabeel-Role', role);
    res.type('text/plain').send(await token.toJwt());
  } catch (error) {
    console.error('[livekit-token] signing failed', error);
    res.status(500).type('text/plain').send('Could not issue LiveKit token');
  }
});

async function teacherRoom(req, res, action) {
  if (!requireCredentials(res)) return null;
  const account = await verifyFirebase(req);
  if (!account || account.role !== 'teacher') {
    res.status(403).type('text/plain').send('Verified teacher account required');
    return null;
  }
  const room = cleanParam(req.body?.room, ROOM_RE);
  if (!room) {
    res.status(400).type('text/plain').send('Invalid room name');
    return null;
  }
  await audit(action, account.email || account.uid, room, String(req.body?.identity || ''));
  return room;
}

app.post('/api/livekit/kick', async (req, res) => {
  const room = await teacherRoom(req, res, 'kick');
  if (!room) return;
  const identity = cleanParam(req.body?.identity, IDENTITY_RE);
  if (!identity) return res.status(400).type('text/plain').send('Invalid participant');
  try {
    await service().removeParticipant(room, identity);
    res.json({ ok: true });
  } catch (error) {
    console.error('[livekit-kick]', error);
    res.status(502).type('text/plain').send('Could not remove participant');
  }
});

app.post('/api/livekit/moderator', async (req, res) => {
  const room = await teacherRoom(req, res, 'grant-moderator');
  if (!room) return;
  const identity = cleanParam(req.body?.identity, IDENTITY_RE);
  if (!identity) return res.status(400).type('text/plain').send('Invalid participant');
  try {
    const participant = await service().getParticipant(room, identity);
    let metadata = {};
    try {
      metadata = participant.metadata ? JSON.parse(participant.metadata) : {};
    } catch {
      metadata = {};
    }
    await service().updateParticipant(
      room,
      identity,
      JSON.stringify({ ...metadata, role: 'teacher' })
    );
    res.json({ ok: true });
  } catch (error) {
    console.error('[livekit-moderator]', error);
    res.status(502).type('text/plain').send('Could not grant moderator');
  }
});

app.post('/api/livekit/mute-all', async (req, res) => {
  const room = await teacherRoom(req, res, 'mute-all');
  if (!room) return;
  try {
    const participants = await service().listParticipants(room);
    await Promise.all(
      participants.flatMap((participant) =>
        (participant.tracks || [])
          .filter((track) => track.type === 1 || String(track.type).toLowerCase() === 'audio')
          .map((track) => service().mutePublishedTrack(room, participant.identity, track.sid, true))
      )
    );
    res.json({ ok: true });
  } catch (error) {
    console.error('[livekit-mute-all]', error);
    res.status(502).type('text/plain').send('Could not mute participants');
  }
});

app.use((error, _req, res, _next) => {
  console.error('[livekit-token-server]', error);
  res.status(500).type('text/plain').send('Internal token server error');
});

app.listen(tokenPort, () => {
  console.log(`Sabeel LiveKit token server ready on http://127.0.0.1:${tokenPort}`);
  if (!apiKey || !apiSecret || !host) {
    console.warn('Missing LIVEKIT_API_KEY / LIVEKIT_API_SECRET / VITE_LIVEKIT_URL.');
  }
  if (!teacherEmails.size) {
    console.warn('SABEEL_TEACHER_EMAILS is empty — nobody can use teacher controls.');
  }
});
