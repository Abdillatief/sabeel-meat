import { Capacitor, registerPlugin } from '@capacitor/core';
import { isNativeApp } from './appEnvironment';

/** Opens a public URL outside the WebView (real browser, real APK download). */

interface ExternalLinkPlugin {
  open(options: { url: string }): Promise<{ opened: boolean }>;
}

const ExternalLink = registerPlugin<ExternalLinkPlugin>('ExternalLink');

export async function openExternalUrl(url: string): Promise<void> {
  if (!/^https:\/\//.test(url)) return;

  if (isNativeApp() && Capacitor.getPlatform() === 'android') {
    try {
      await ExternalLink.open({ url });
      return;
    } catch {
      // Older installed APKs lack the bridge; WebView navigation still hits
      // Android's download handler for an .apk response.
      window.location.href = url;
      return;
    }
  }

  const opened = window.open(url, '_blank', 'noopener,noreferrer');
  if (!opened) window.location.href = url;
}
