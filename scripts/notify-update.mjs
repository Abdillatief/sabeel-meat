import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { createHash, sign } from 'node:crypto';

/**
 * Announces an update to installed apps through Firebase Cloud Messaging.
 *
 * Default (run by `npm run deploy`): announces only when a NEW APK build is
 * shipped, because web-only changes reach installed PWAs through the service
 * worker silently. A student still on the old installed APK needs to be told,
 * so the shipped APK's SHA-256 plus its version form a fingerprint kept in a
 * local state file outside dist/.
 *
 * `--force`: sends the announcement right away for the current web build,
 * without waiting for an APK change. Used after a big web release.
 *
 * The service-account key stays local and is used solely to mint a
 * short-lived OAuth2 token for the FCM v1 API.
 */

const root = path.resolve(import.meta.dirname, '..');
const force = process.argv.includes('--force');
const accountPath =
  process.env.FCM_SERVICE_ACCOUNT || path.join(root, 'secrets', 'fcm-service-account.json');
const appUrl = process.env.FCM_APP_URL || 'https://sabeel-meat.sabeelacademy8.workers.dev/';

if (!existsSync(accountPath)) {
  console.log('FCM service account not found — skipping update announcement.');
  process.exit(0);
}

const apkPath = path.join(root, 'public', 'sabeel-meet.apk');
const hasApk = existsSync(apkPath);
if (!hasApk && !force) {
  console.log('Shipped APK not found — skipping update announcement.');
  process.exit(0);
}

const statePath = path.join(root, 'scripts', '.apk-announcement-state.json');
const account = JSON.parse(readFileSync(accountPath, 'utf8'));
const serviceWorker = readFileSync(path.join(root, 'dist', 'sw.js'), 'utf8');
const version = serviceWorker.match(/const VERSION = '([^']+)'/)?.[1] ?? 'new';

const gradlePath = path.join(root, 'android', 'app', 'build.gradle');
const gradle = existsSync(gradlePath) ? readFileSync(gradlePath, 'utf8') : '';
const versionCode = Number(gradle.match(/versionCode\s+(\d+)/)?.[1] ?? 0);
const versionName = gradle.match(/versionName\s+"([^"]+)"/)?.[1] ?? version;
const apkHash = hasApk
  ? createHash('sha256').update(readFileSync(apkPath)).digest('hex')
  : 'web-only';
const fingerprint = `${versionCode}:${versionName}:${apkHash}:${version}`;
const topic = 'sabeel-updates';

let previous = null;
try {
  previous = JSON.parse(readFileSync(statePath, 'utf8'));
} catch {
  // First run: record the current build as the baseline without announcing it.
}

if (!force && previous?.fingerprint === fingerprint) {
  console.log('Build unchanged — web-only deploy, no FCM announcement.');
  process.exit(0);
}

if (!force && !previous) {
  writeFileSync(
    statePath,
    `${JSON.stringify({ fingerprint, versionCode, versionName, apkHash, at: Date.now() }, null, 2)}\n`
  );
  console.log(`Recorded build baseline ${versionName}/${versionCode} without announcing.`);
  process.exit(0);
}

const base64url = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
const now = Math.floor(Date.now() / 1000);
const unsigned =
  `${base64url({ alg: 'RS256', typ: 'JWT' })}.` +
  base64url({
    iss: account.client_email,
    scope: 'https://www.googleapis.com/auth/firebase.messaging',
    aud: 'https://oauth2.googleapis.com/token',
    iat: now,
    exp: now + 3600,
  });
const signature = sign('RSA-SHA256', Buffer.from(unsigned), account.private_key).toString('base64url');

const tokenResponse = await fetch('https://oauth2.googleapis.com/token', {
  method: 'POST',
  headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
  body: new URLSearchParams({
    grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
    assertion: `${unsigned}.${signature}`,
  }),
});

if (!tokenResponse.ok) {
  console.error(`FCM auth failed (${tokenResponse.status}): ${await tokenResponse.text()}`);
  process.exit(1);
}

const { access_token: accessToken } = await tokenResponse.json();
const body = hasApk && !force
  ? `نزل إصدار جديد من التطبيق (${versionName}) — اضغط الإشعار لفتح منصة سبيل.`
  : `نزل تحديث جديد على منصة سبيل ميت — اضغط الإشعار لفتح المنصة وتحديثها.`;
const response = await fetch(
  `https://fcm.googleapis.com/v1/projects/${account.project_id}/messages:send`,
  {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      message: {
        topic,
        notification: { title: 'سبيل ميت', body },
        data: {
          type: 'update',
          version,
          versionCode: String(versionCode),
          versionName: String(versionName),
          url: appUrl,
        },
        android: {
          priority: 'high',
          notification: { sound: 'default' },
        },
      },
    }),
  }
);

if (!response.ok) {
  console.error(`FCM send failed (${response.status}): ${await response.text()}`);
  process.exit(1);
}

writeFileSync(
  statePath,
  `${JSON.stringify({ fingerprint, versionCode, versionName, apkHash, at: Date.now() }, null, 2)}\n`
);
const sent = await response.json().catch(() => ({}));
console.log(
  `Announced ${versionName}/${versionCode} (web ${version}) to topic ${topic} — ${sent.name || 'accepted'}`
);
