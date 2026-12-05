import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { createHash, sign } from 'node:crypto';

/**
 * Announces a NEW APK build to installed apps after a successful deploy.
 * Web-only changes are picked up silently by the service worker and must NOT
 * trigger an "update the app" notification. The shipped APK's SHA-256 plus its
 * version form a fingerprint kept in a local state file outside dist/; FCM is
 * only contacted when that fingerprint changes. The service-account key stays
 * local as well and is used solely to mint a short-lived OAuth2 token for the
 * Firebase Cloud Messaging v1 API.
 */

const root = path.resolve(import.meta.dirname, '..');
const accountPath =
  process.env.FCM_SERVICE_ACCOUNT || path.join(root, 'secrets', 'fcm-service-account.json');

if (!existsSync(accountPath)) {
  console.log('FCM service account not found — skipping update announcement.');
  process.exit(0);
}

const apkPath = path.join(root, 'public', 'sabeel-meet.apk');
const statePath = path.join(root, 'scripts', '.apk-announcement-state.json');
if (!existsSync(apkPath)) {
  console.log('Shipped APK not found — skipping update announcement.');
  process.exit(0);
}

const account = JSON.parse(readFileSync(accountPath, 'utf8'));
const serviceWorker = readFileSync(path.join(root, 'dist', 'sw.js'), 'utf8');
const version = serviceWorker.match(/const VERSION = '([^']+)'/)?.[1] ?? 'new';
const gradle = readFileSync(path.join(root, 'android', 'app', 'build.gradle'), 'utf8');
const versionCode = Number(gradle.match(/versionCode\s+(\d+)/)?.[1] ?? 0);
const versionName = gradle.match(/versionName\s+"([^"]+)"/)?.[1] ?? '';
const apkHash = createHash('sha256').update(readFileSync(apkPath)).digest('hex');
const fingerprint = `${versionCode}:${versionName}:${apkHash}`;
const topic = 'sabeel-updates';

let previous = null;
try {
  previous = JSON.parse(readFileSync(statePath, 'utf8'));
} catch {
  // First run: record the current APK as the baseline without announcing it.
}

if (previous?.fingerprint === fingerprint) {
  console.log(
    `APK unchanged (${versionName}/${versionCode}) — web-only deploy, no FCM announcement.`
  );
  process.exit(0);
}

if (!previous) {
  writeFileSync(
    statePath,
    `${JSON.stringify({ fingerprint, versionCode, versionName, apkHash, at: Date.now() }, null, 2)}\n`
  );
  console.log(`Recorded APK baseline ${versionName}/${versionCode} without announcing.`);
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
        notification: {
          title: 'سبيل ميت',
          body: `نزل إصدار جديد من التطبيق (${versionName}) — اضغط الإشعار لفتح صفحة التحميل.`,
        },
        data: {
          type: 'update',
          version,
          versionCode: String(versionCode),
          versionName: String(versionName),
          url: 'https://sabeel-meat.sabeelacademy8.workers.dev/app',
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
console.log(`Announced new APK ${versionName}/${versionCode} (web ${version}) to topic ${topic}.`);
