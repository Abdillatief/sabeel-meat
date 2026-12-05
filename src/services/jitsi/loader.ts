import { JITSI_DOMAIN } from './config';
import type { JitsiApiConstructor } from './types';

/**
 * Loads external_api.js only when a meeting is actually entered.
 * The script is cached per domain and never bundled into the app.
 */
const pendingByDomain = new Map<string, Promise<JitsiApiConstructor>>();

export function loadJitsiApi(domain: string = JITSI_DOMAIN): Promise<JitsiApiConstructor> {
  if (!/^[a-zA-Z0-9.-]+$/.test(domain)) {
    return Promise.reject(new Error('Invalid Jitsi domain'));
  }
  if (window.JitsiMeetExternalAPI) {
    return Promise.resolve(window.JitsiMeetExternalAPI);
  }

  const pending = pendingByDomain.get(domain);
  if (pending) return pending;

  let script = document.querySelector<HTMLScriptElement>(
    `script[data-sabeel-jitsi="${domain}"]`
  );
  if (!script) {
    script = document.createElement('script');
    script.src = `https://${domain}/external_api.js`;
    script.async = true;
    script.dataset.sabeelJitsi = domain;
    document.head.appendChild(script);
  }
  const targetScript: HTMLScriptElement = script;

  const promise = new Promise<JitsiApiConstructor>((resolve, reject) => {
    const handleLoad = () => {
      if (!window.JitsiMeetExternalAPI) {
        targetScript.remove();
        pendingByDomain.delete(domain);
        reject(new Error('Jitsi External API unavailable'));
        return;
      }
      resolve(window.JitsiMeetExternalAPI);
    };

    const handleError = () => {
      targetScript.remove();
      pendingByDomain.delete(domain);
      reject(new Error('Jitsi External API failed to load'));
    };

    targetScript.addEventListener('load', handleLoad, { once: true });
    targetScript.addEventListener('error', handleError, { once: true });
  });

  pendingByDomain.set(domain, promise);
  return promise;
}
