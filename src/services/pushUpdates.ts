import { Capacitor, registerPlugin } from '@capacitor/core';
import { PushNotifications } from '@capacitor/push-notifications';
import { isNativeApp } from './appEnvironment';
import { getInstalledAppVersion } from './appVersion';

/**
 * Every deployed build announces itself to installed APKs through Firebase
 * Cloud Messaging. The APK subscribes to a single topic; the deploy script
 * publishes a message to that topic after each successful release.
 */

export const UPDATE_TOPIC = 'sabeel-updates';
export const REMOTE_UPDATE_EVENT = 'sabeel:remote-update';
export const OPEN_DOWNLOAD_EVENT = 'sabeel:open-download';
const REMOTE_UPDATE_STORAGE = 'sabeel:remote-update';
const HANDLED_UPDATE_STORAGE = 'sabeel:handled-update';

interface PushTopicsPlugin {
  subscribe(options: { topic: string }): Promise<{ subscribed: boolean }>;
}

const PushTopics = registerPlugin<PushTopicsPlugin>('PushTopics');

export interface RemoteUpdateDetail {
  /** Service-worker stamp, for display/debugging. */
  version: string;
  /** APK versionCode announced by the deploy. */
  versionCode?: number;
  versionName?: string;
  body?: string;
}

let latestUpdate: RemoteUpdateDetail | null = null;
let handledKey: string | null = null;
const listeners = new Set<(detail: RemoteUpdateDetail | null) => void>();

try {
  const stored = localStorage.getItem(REMOTE_UPDATE_STORAGE);
  if (stored) latestUpdate = JSON.parse(stored) as RemoteUpdateDetail;
  handledKey = localStorage.getItem(HANDLED_UPDATE_STORAGE);
} catch {
  // Storage may be disabled; the in-memory event still works for this session.
}

// Web-only deploys keep the same APK versionCode, so the service-worker stamp
// must be part of the key or a second update would be mistaken for the first.
function updateKey(detail: RemoteUpdateDetail): string {
  return `${detail.versionCode ?? ''}:${detail.version ?? ''}`;
}

export function getLatestRemoteUpdate(): RemoteUpdateDetail | null {
  return latestUpdate;
}

export function subscribeRemoteUpdate(
  listener: (detail: RemoteUpdateDetail | null) => void
): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function publish(detail: RemoteUpdateDetail | null) {
  latestUpdate = detail;
  try {
    if (detail) localStorage.setItem(REMOTE_UPDATE_STORAGE, JSON.stringify(detail));
    else localStorage.removeItem(REMOTE_UPDATE_STORAGE);
  } catch {
    // Ignore private-mode storage failures.
  }
  listeners.forEach((listener) => listener(detail));
  if (detail) {
    window.dispatchEvent(new CustomEvent<RemoteUpdateDetail>(REMOTE_UPDATE_EVENT, { detail }));
  }
}

/** Show one prompt per announced build, even if Firebase repeats the message. */
export function announceRemoteUpdate(detail: RemoteUpdateDetail) {
  if (handledKey === updateKey(detail)) return;
  publish(detail);
}

/** Download or ignore: remember this build so a repeat notification stays quiet. */
export function markUpdateHandled() {
  if (!latestUpdate) return;
  handledKey = updateKey(latestUpdate);
  try {
    localStorage.setItem(HANDLED_UPDATE_STORAGE, handledKey);
  } catch {
    // Private mode: the in-memory key still covers this app session.
  }
}

/** User confirmed installation — clear the notice instead of claiming "latest". */
export function clearRemoteUpdate() {
  markUpdateHandled();
  publish(null);
}

export function requestDownloadPage() {
  markUpdateHandled();
  window.dispatchEvent(new Event(OPEN_DOWNLOAD_EVENT));
}

/**
 * An installed APK at or above the announced version retires the notice —
 * matching the exact build the user just installed is the common case. Web-only
 * deploys announce no new APK, so they never create a stale prompt here.
 */
export async function syncRemoteUpdateWithInstalledApp(): Promise<void> {
  if (!latestUpdate || latestUpdate.versionCode == null) return;
  const installed = await getInstalledAppVersion();
  // Installing the announced build makes `code === versionCode` — that is the
  // normal success case, not a stale notice. Remember the key too, so a repeat
  // FCM delivery of the same APK cannot resurrect the prompt after installation.
  if (installed && installed.code >= latestUpdate.versionCode) {
    markUpdateHandled();
    publish(null);
  }
}

let initialised = false;

export async function initPushUpdates(): Promise<void> {
  if (!isNativeApp() || initialised) return;
  initialised = true;

  await syncRemoteUpdateWithInstalledApp();

  await PushNotifications.addListener('registration', async () => {
    await PushTopics.subscribe({ topic: UPDATE_TOPIC }).catch(() => undefined);
  });

  await PushNotifications.addListener('pushNotificationReceived', (notification) => {
    if (notification.data?.type !== 'update') return;
    announceRemoteUpdate({
      version: String(notification.data.version ?? 'new'),
      versionCode: Number(notification.data.versionCode) || undefined,
      versionName: notification.data.versionName ? String(notification.data.versionName) : undefined,
      body: notification.body,
    });
  });

  await PushNotifications.addListener('pushNotificationActionPerformed', (action) => {
    if (action.notification.data?.type !== 'update') return;
    announceRemoteUpdate({
      version: String(action.notification.data.version ?? 'new'),
      versionCode: Number(action.notification.data.versionCode) || undefined,
      versionName: action.notification.data.versionName
        ? String(action.notification.data.versionName)
        : undefined,
      body: action.notification.body,
    });
    // Android removes the tapped system notification; hide the in-app one and
    // take the student straight to the download page.
    requestDownloadPage();
  });

  const permission = await PushNotifications.checkPermissions();
  // Android requests POST_NOTIFICATIONS together with the other app
  // permissions at startup; asking twice would stack two system dialogs.
  if (permission.receive !== 'granted' && Capacitor.getPlatform() !== 'android') {
    await PushNotifications.requestPermissions();
  }
  await PushNotifications.register();
  // Registration may already have happened on a previous launch; subscribing
  // again is idempotent and keeps older installs in the topic.
  await PushTopics.subscribe({ topic: UPDATE_TOPIC }).catch(() => undefined);
}
