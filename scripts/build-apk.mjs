import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, copyFileSync, existsSync, rmSync, symlinkSync } from 'node:fs';
import path from 'node:path';

/** Builds a debug-signed, installable APK from the current public web build. */
const root = path.resolve(import.meta.dirname, '..');
const androidDir = path.join(root, 'android');

function run(command, args, options = {}) {
  console.log(`\n> ${command} ${args.join(' ')}`);
  execFileSync(command, args, {
    cwd: options.cwd || root,
    stdio: 'inherit',
    env: options.env || process.env,
    shell: options.shell === true,
  });
}

const env = {
  ...process.env,
  JAVA_HOME: process.env.JAVA_HOME || 'C:\\Program Files\\Eclipse Adoptium\\jdk-21.0.13.10002-hotspot',
  ANDROID_HOME: 'C:\\Android\\Sdk',
  ANDROID_SDK_ROOT: 'C:\\Android\\Sdk',
};

run('cmd', ['/c', 'npm', 'run', 'build'], { env });
run('cmd', ['/c', 'npx', 'cap', 'sync', 'android'], { env });
run('cmd', ['/c', 'node', 'scripts/generate-android-assets.mjs'], { env });

// The downloadable APK lives in public/ for the website, but must never be
// embedded into the WebView assets — otherwise every build nests the previous
// APK inside itself and the download grows without bound.
const embeddedApk = path.join(
  androidDir,
  'app',
  'src',
  'main',
  'assets',
  'public',
  'sabeel-meet.apk'
);
if (existsSync(embeddedApk)) rmSync(embeddedApk, { force: true });

// Gradle's Windows launcher mangles non-ASCII paths, and this workspace lives
// under an Arabic folder name. Build from a temporary ASCII mirror, then copy
// the finished APK back into the project and into the public download folder.
const buildRoot = 'C:\\sabeel-android-build';
const buildProject = path.join(buildRoot, 'android');
const nodeModulesLink = path.join(buildRoot, 'node_modules');
// Remove a previous junction first so recursive cleanup cannot follow it into
// the real project dependencies.
if (existsSync(nodeModulesLink)) {
  rmSync(nodeModulesLink, { recursive: false, force: true });
}
rmSync(buildRoot, { recursive: true, force: true });
mkdirSync(buildRoot, { recursive: true });
cpSync(androidDir, buildProject, { recursive: true });
// Capacitor's Gradle project resolves @capacitor/android from ../node_modules.
// A junction keeps the ASCII build path while using the project's packages.
symlinkSync(path.join(root, 'node_modules'), nodeModulesLink, 'junction');

const gradle = spawnSync('cmd', ['/c', 'gradlew.bat', 'assembleDebug'], {
  cwd: buildProject,
  env,
  stdio: 'inherit',
});
if (gradle.status !== 0) process.exit(gradle.status || 1);

const apkName = 'app-debug.apk';
const builtApk = path.join(buildProject, 'app', 'build', 'outputs', 'apk', 'debug', apkName);
if (!existsSync(builtApk)) throw new Error(`Gradle finished but ${builtApk} is missing`);

const projectOutput = path.join(androidDir, 'app', 'build', 'outputs', 'apk', 'debug', apkName);
mkdirSync(path.dirname(projectOutput), { recursive: true });
copyFileSync(builtApk, projectOutput);

const publicApk = path.join(root, 'public', 'sabeel-meet.apk');
copyFileSync(builtApk, publicApk);

const distApk = path.join(root, 'dist', 'sabeel-meet.apk');
if (existsSync(path.dirname(distApk))) copyFileSync(builtApk, distApk);

console.log('\nAPK ready: android/app/build/outputs/apk/debug/app-debug.apk');
console.log(`Public download copy: ${publicApk}`);
