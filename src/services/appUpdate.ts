/**
 * PWA shell registration and install prompt only.
 *
 * There is deliberately no service-worker "new version" banner and no code
 * path that reloads the page: the only update notice in Sabeel is the APK
 * version notice driven by Firebase Cloud Messaging (see pushUpdates.ts).
 */

export interface AppUpdateState {
  installAvailable: boolean;
}

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

let installEvent: BeforeInstallPromptEvent | null = null;
let initialised = false;

const listeners = new Set<(state: AppUpdateState) => void>();

function snapshot(): AppUpdateState {
  return { installAvailable: Boolean(installEvent) };
}

function emit() {
  const state = snapshot();
  listeners.forEach((listener) => listener(state));
}

/** Called once from the app root. Safe to call more than once. */
export function initAppUpdate() {
  if (initialised || typeof window === 'undefined') return;
  initialised = true;

  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    installEvent = event as BeforeInstallPromptEvent;
    emit();
  });

  if (!('serviceWorker' in navigator)) return;
  navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => undefined);
}

export function subscribeAppUpdate(listener: (state: AppUpdateState) => void) {
  listeners.add(listener);
  listener(snapshot());
  return () => {
    listeners.delete(listener);
  };
}

/** Install prompt for browsers/PWAs — never triggers a page refresh. */
export async function installApp() {
  if (!installEvent) return false;
  const event = installEvent;
  installEvent = null;
  emit();
  await event.prompt();
  const choice = await event.userChoice;
  return choice.outcome === 'accepted';
}
