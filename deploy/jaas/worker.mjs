// @ts-nocheck
/**
 * Sabeel Meet — JaaS JWT issuer for Cloudflare Workers (free tier).
 *
 * The JaaS private key NEVER reaches the browser. lib-jitsi-meet receives a
 * short-lived RS256 JWT signed here. The moderator flag is decided from the
 * verified Firebase UID, never from a browser parameter, so Sabeel's own
 * waiting room / Firestore rules stay the authority for admissions.
 *
 * Routes:
 *   GET  /api/jitsi-token/health  -> configuration probe, no secrets
 *   POST /api/jitsi-token         -> { room, name, uid } + Bearer Firebase ID token -> JWT
 *   POST /api/jaas/recording-webhook -> signed JaaS event -> recordingLogs/{id}
 */

const encoder = new TextEncoder();
const FIREBASE_API_KEY_DEFAULT = 'AIzaSyDG-2Ujc8NclbVSInBij7wVxweuBD4PNG0';
const MAIN_ACCOUNT_UID = 'M9voBtHHMDWIPCa7Ws1mrJvtuBb2';

function b64url(bytes) {
  const data = typeof bytes === 'string' ? encoder.encode(bytes) : new Uint8Array(bytes);
  let binary = '';
  data.forEach((byte) => {
    binary += String.fromCharCode(byte);
  });
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function clean(value, pattern, max = 120) {
  const text = String(value || '').trim().slice(0, max);
  return pattern.test(text) ? text : '';
}

const ROOM_RE = /^[a-z0-9_-]{1,120}$/;
const NAME_RE = /^[\p{L}\p{N} ._-]{1,100}$/u;

function hostAllowed(request, env) {
  const origin = String(request.headers.get('Origin') || '');
  if (String(env.SABEEL_PUBLIC_ORIGIN || '').trim() === origin) return true;
  if (/^https:\/\/sabeel-meat\.sabeelacademy8\.workers\.dev$/.test(origin)) return true;
  if (/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) return true;
  if (/^(capacitor|ionic|tauri):\/\/localhost$/.test(origin)) return true;
  return false;
}

function withCors(request, env, response) {
  const headers = new Headers(response.headers);
  if (hostAllowed(request, env)) {
    headers.set('Access-Control-Allow-Origin', request.headers.get('Origin'));
    headers.set('Access-Control-Allow-Credentials', 'true');
  }
  headers.set('Vary', 'Origin');
  headers.set('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
  headers.set('Access-Control-Allow-Headers', 'Content-Type,Authorization');
  headers.set('Access-Control-Expose-Headers', 'X-Sabeel-Moderator, X-Sabeel-Recording');
  headers.set('Cache-Control', 'no-store');
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

function text(message, status = 200) {
  return new Response(message, {
    status,
    headers: { 'Content-Type': 'text/plain; charset=utf-8' },
  });
}

function json(value, status = 200) {
  return Response.json(value, { status });
}

function jaasConfig(env) {
  const appId = String(env.JAAS_APP_ID || '').trim();
  const keyId = String(env.JAAS_KEY_ID || '').trim();
  const privateKey = String(env.JAAS_PRIVATE_KEY || '').trim();
  if (!appId || !keyId || !privateKey) return null;
  return { appId, keyId, privateKey };
}

function moderatorUids(env) {
  return new Set(
    [
      MAIN_ACCOUNT_UID,
      ...String(env.SABEEL_MODERATOR_UIDS || '')
        .split(',')
        .map((value) => value.trim())
        .filter(Boolean),
    ]
  );
}

async function firestoreUserDoc(uid, idToken, env) {
  if (!uid || !idToken) return null;
  const project = String(env.FIREBASE_PROJECT_ID || 'sabeel-meet').trim();
  try {
    const response = await fetch(
      `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(project)}/databases/(default)/documents/users/${encodeURIComponent(uid)}`,
      {
        headers: { Authorization: `Bearer ${idToken}` },
        signal: AbortSignal.timeout(6000),
      }
    );
    return response.ok ? response.json() : null;
  } catch {
    return null;
  }
}

/**
 * JaaS recording is granted only to an admin or to a UID the admin has
 * explicitly approved in Firestore. The user's own Firebase token is forwarded
 * to Firestore, whose rules allow reading only their own user/grant documents.
 */
async function recordingAdmin(account, env) {
  if (moderatorUids(env).has(account.uid)) return true;
  const userDoc = await firestoreUserDoc(account.uid, account.idToken, env);
  return userDoc?.fields?.role?.stringValue === 'admin';
}

async function hasRecordingGrant(account, env, staff) {
  if (staff) return true;
  if (!account?.uid || !account?.idToken) return false;
  const project = String(env.FIREBASE_PROJECT_ID || 'sabeel-meet').trim();
  try {
    const response = await fetch(
      `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(project)}/databases/(default)/documents/recordingGrants/${encodeURIComponent(account.uid)}`,
      {
        headers: { Authorization: `Bearer ${account.idToken}` },
        signal: AbortSignal.timeout(6000),
      }
    );
    if (!response.ok) return false;
    const doc = await response.json();
    const fields = doc.fields || {};
    const active = fields.active?.booleanValue === true;
    const expiresAt = Number(fields.expiresAt?.integerValue || 0);
    return active && (!expiresAt || expiresAt > Date.now());
  } catch {
    return false;
  }
}

/** Firebase verifies the ID token signature; anonymous class users are valid students. */
async function verifyFirebase(request, env) {
  const header = request.headers.get('Authorization') || '';
  const match = header.match(/^Bearer\s+(.+)$/i);
  if (!match) return null;
  const apiKey = String(env.FIREBASE_WEB_API_KEY || FIREBASE_API_KEY_DEFAULT).trim();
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
    if (!user || !user.localId) return null;
    return {
      uid: String(user.localId),
      email: String(user.email || ''),
      idToken: match[1].trim(),
    };
  } catch {
    return null;
  }
}

function pemToDer(pem) {
  const base64 = pem.replace(/-----(BEGIN|END)[^-]+-----/g, '').replace(/\s+/g, '');
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes.buffer;
}

async function signJwt(payload, header, privateKeyPem) {
  const key = await crypto.subtle.importKey(
    'pkcs8',
    pemToDer(privateKeyPem),
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const input = `${b64url(JSON.stringify(header))}.${b64url(JSON.stringify(payload))}`;
  const signature = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, encoder.encode(input));
  return `${input}.${b64url(signature)}`;
}

async function issueToken(request, env) {
  const config = jaasConfig(env);
  if (!config) return text('JaaS token server is not configured.', 503);

  const account = await verifyFirebase(request, env);
  if (!account) return text('Invalid or expired Firebase token', 401);

  let body = {};
  try {
    body = await request.json();
  } catch {
    return text('Invalid JSON body', 400);
  }
  const room = clean(body.room, ROOM_RE);
  if (!room) return text('Invalid room name', 400);
  const name = clean(body.name, NAME_RE, 100) || 'Sabeel Student';
  const staff = moderatorUids(env).has(account.uid);
  const moderator = staff ? 'true' : 'false';
  const recording = await hasRecordingGrant(account, env, await recordingAdmin(account, env));

  const now = Math.floor(Date.now() / 1000);
  const payload = {
    aud: 'jitsi',
    iss: 'chat',
    sub: config.appId,
    nbf: now - 30,
    exp: now + 4 * 60 * 60,
    room,
    context: {
      user: { id: account.uid, name, moderator },
      room: { regex: false },
      // JaaS authorises Jibri (recording) from these claims server-side and
      // expects the documented string values, not JSON booleans.
      features: {
        livestreaming: 'false',
        recording: recording ? 'true' : 'false',
        transcription: 'false',
        'outbound-call': 'false',
        'sip-outbound-call': 'false',
      },
    },
  };
  const header = {
    alg: 'RS256',
    typ: 'JWT',
    kid: String(env.JAAS_KID || '').trim() || `${config.appId}/${config.keyId}`,
  };

  try {
    const jwt = await signJwt(payload, header, config.privateKey);
    const response = text(jwt);
    response.headers.set('X-Sabeel-Moderator', moderator);
    response.headers.set('X-Sabeel-Recording', recording ? 'true' : 'false');
    return response;
  } catch (error) {
    console.error('[jaas] signing failed', error);
    return text('Could not issue JaaS token', 500);
  }
}

/* ------------------------------------------------------------------------- *
 * JaaS recording webhook -> Firestore recordingLogs
 * ------------------------------------------------------------------------- */

let cachedGoogleToken = { value: '', expiresAt: 0 };

async function googleAccessToken(env) {
  if (cachedGoogleToken.value && cachedGoogleToken.expiresAt > Date.now() + 60_000) {
    return cachedGoogleToken.value;
  }
  const raw = String(env.GOOGLE_SERVICE_ACCOUNT_JSON || '').trim();
  if (!raw) return '';
  let account;
  try {
    account = JSON.parse(raw);
  } catch {
    return '';
  }
  if (!account.client_email || !account.private_key) return '';
  try {
    const now = Math.floor(Date.now() / 1000);
    const tokenUri = account.token_uri || 'https://oauth2.googleapis.com/token';
    const assertion = await signJwt(
      {
        iss: account.client_email,
        scope: 'https://www.googleapis.com/auth/datastore',
        aud: tokenUri,
        exp: now + 3600,
        iat: now,
      },
      { alg: 'RS256', typ: 'JWT' },
      account.private_key
    );
    const response = await fetch(tokenUri, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: `grant_type=urn:ietf:params:oauth:grant-type:jwt-bearer&assertion=${encodeURIComponent(assertion)}`,
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) return '';
    const data = await response.json();
    cachedGoogleToken = {
      value: String(data.access_token || ''),
      expiresAt: Date.now() + (Number(data.expires_in) || 3600) * 1000,
    };
    return cachedGoogleToken.value;
  } catch {
    return '';
  }
}

function firestoreFields(values) {
  const fields = {};
  Object.entries(values).forEach(([key, value]) => {
    if (value === null || value === undefined) fields[key] = { nullValue: null };
    else if (typeof value === 'boolean') fields[key] = { booleanValue: value };
    else if (typeof value === 'number') {
      fields[key] = Number.isInteger(value)
        ? { integerValue: String(value) }
        : { doubleValue: value };
    } else fields[key] = { stringValue: String(value).slice(0, 2000) };
  });
  return fields;
}

async function patchRecordingLog(id, patch, env) {
  const token = await googleAccessToken(env);
  if (!token) return false;
  const project = String(env.FIREBASE_PROJECT_ID || 'sabeel-meet').trim();
  const docId = clean(id, /^[A-Za-z0-9_-]{1,150}$/, 150);
  if (!docId) return false;
  try {
    const response = await fetch(
      `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(project)}/databases/(default)/documents/recordingLogs/${encodeURIComponent(docId)}`,
      {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ fields: firestoreFields(patch) }),
        signal: AbortSignal.timeout(8000),
      }
    );
    return response.ok;
  } catch {
    return false;
  }
}

function webhookValue(event, names) {
  for (const name of names) {
    const value = event?.[name];
    if (value !== undefined && value !== null && value !== '') return value;
  }
  return '';
}

async function handleRecordingWebhook(request, env) {
  const secret = String(env.JAAS_WEBHOOK_SECRET || '').trim();
  // JaaS sends a static Authorization value configured on the webhook endpoint.
  // Accept that exact header (or the same value in our own header) and never
  // accept an unconfigured secret.
  const authorization = request.headers.get('authorization') || '';
  const ownHeader = request.headers.get('x-sabeel-webhook-secret') || '';
  const urlSecret = new URL(request.url).searchParams.get('key') || '';
  const bare = secret.replace(/^Bearer\s+/i, '');
  const accepted =
    authorization === secret ||
    authorization === bare ||
    authorization === `Bearer ${bare}` ||
    ownHeader === secret ||
    ownHeader === bare ||
    urlSecret === secret ||
    urlSecret === bare;
  if (!secret || !accepted) return json({ ok: false, error: 'unauthorized' }, 401);
  let event;
  try {
    event = await request.json();
  } catch {
    return json({ ok: false, error: 'invalid json' }, 400);
  }
  const kind = String(
    webhookValue(event, ['eventType', 'type', 'event']) ||
      webhookValue(event?.data, ['eventType', 'type', 'event'])
  ).toUpperCase();
  if (!kind.includes('RECORDING')) return json({ ok: true, ignored: kind || 'unknown' });

  const payload = event?.data || event?.eventData || event?.payload || event;
  const recordingId = clean(
    webhookValue(payload, ['recordingId', 'id', 'sessionId']),
    /^[A-Za-z0-9_-]{1,150}$/,
    150
  );
  if (!recordingId) return json({ ok: false, error: 'missing recording id' }, 400);

  const room = clean(
    webhookValue(payload, ['roomName', 'meetingId', 'conference', 'room']),
    /^[A-Za-z0-9_-]{1,120}$/,
    120
  );
  const timestamp = Number(webhookValue(payload, ['timestamp', 'createdAt', 'at'])) || Date.now();
  const downloadUrl = String(
    webhookValue(payload, [
      'downloadLink', 'downloadUrl', 'recordingUrl', 'preAuthenticatedLink',
      'preauthenticatedLink', 'fileUrl', 'link', 'url',
    ])
  ).slice(0, 1800);

  const patch = {
    recordingId,
    room,
    roomSlug: room.replace(/^sabeel_/i, ''),
    updatedAt: timestamp,
    source: 'jaas',
  };
  if (kind.includes('UPLOADED') || downloadUrl) {
    patch.status = 'ready';
    patch.downloadUrl = downloadUrl;
    patch.endedAt = timestamp;
  } else if (kind.includes('STOPPED') || kind.includes('COMPLETED')) {
    patch.status = 'processing';
    patch.endedAt = timestamp;
  } else {
    patch.status = 'recording';
    patch.startedAt = timestamp;
  }

  const written = await patchRecordingLog(recordingId, patch, env);
  return json({ ok: written, event: kind, recordingId }, written ? 200 : 503);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (request.method === 'OPTIONS') {
      return withCors(request, env, new Response(null, { status: 204 }));
    }
    if (url.pathname === '/api/jitsi-token/health' || (request.method === 'GET' && url.pathname === '/api/jitsi-token')) {
      const config = jaasConfig(env);
      return withCors(
        request,
        env,
        json({
          ok: Boolean(config),
          appId: config?.appId || '',
          moderatorUids: moderatorUids(env).size,
        })
      );
    }
    if (request.method === 'POST' && url.pathname === '/api/jitsi-token') {
      return withCors(request, env, await issueToken(request, env));
    }
    if (request.method === 'POST' && url.pathname === '/api/jaas/recording-webhook') {
      return await handleRecordingWebhook(request, env);
    }
    return withCors(request, env, text('Not found', 404));
  },
};
