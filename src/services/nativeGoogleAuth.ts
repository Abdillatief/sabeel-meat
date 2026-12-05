import { SocialLogin } from '@capgo/capacitor-social-login';
import firebaseConfig from '../../firebase-applet-config.json';

/**
 * Native Google sign-in for the Android APK. It opens Android's own account
 * sheet (Credential Manager) instead of a browser tab, then the Google ID
 * token is exchanged for a Firebase credential inside the app.
 */
const webClientId = firebaseConfig.oAuthClientId;

let initPromise: Promise<void> | null = null;

export function initNativeGoogleAuth(): Promise<void> {
  if (!initPromise) {
    initPromise = SocialLogin.initialize({
      google: {
        webClientId,
        mode: 'online',
        // The APK uses Capacitor's stock BridgeActivity; skipping the extra
        // authorize step avoids a hang while still returning the ID token.
        skipAuthOnlyAuthorizationAfterSignIn: true,
      },
    });
  }
  return initPromise;
}

/** Returns a Google ID token from the in-app account sheet. */
export async function getNativeGoogleIdToken(): Promise<string> {
  await initNativeGoogleAuth();
  const response = await SocialLogin.login({
    provider: 'google',
    options: {
      style: 'bottom',
      filterByAuthorizedAccounts: false,
      autoSelectEnabled: false,
    },
  });
  const result = response.result;
  if (result.responseType !== 'online' || !result.idToken) {
    throw new Error('Google sign-in did not return an ID token');
  }
  return result.idToken;
}

/** Clear the Google account selection so the next login shows the sheet again. */
export async function signOutNativeGoogle(): Promise<void> {
  try {
    await initNativeGoogleAuth();
    await SocialLogin.logout({ provider: 'google' });
  } catch {
    // Firebase sign-out already happened; a stale native selection is harmless.
  }
}
