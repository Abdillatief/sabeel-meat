import { copyFileSync, existsSync, mkdirSync, statSync } from 'node:fs';
import path from 'node:path';

/**
 * The website serves /sabeel-meet.apk, but public/*.apk is git-ignored and the
 * old flow only copied the APK inside `npm run apk`. A normal `npm run build`
 * therefore shipped without it and the SPA fallback answered with index.html —
 * the download button saved a 2 KB HTML page. Copy it on every build instead.
 */
const root = path.resolve(import.meta.dirname, '..');
const source = path.join(root, 'sabeel-meet.apk');

if (!existsSync(source)) {
  console.warn(
    '[apk] sabeel-meet.apk مش موجود في جذر المشروع — زر التحميل هيرجع 404 لحد ما تبني الـ APK بـ npm run apk'
  );
  process.exit(0);
}

for (const dir of ['public', 'dist']) {
  const target = path.join(root, dir);
  mkdirSync(target, { recursive: true });
  copyFileSync(source, path.join(target, 'sabeel-meet.apk'));
}

console.log(`[apk] copied to public/ and dist/ (${(statSync(source).size / 1024 / 1024).toFixed(1)} MB)`);
