/**
 * Desktop Document Picture-in-Picture: a real OS window outside the browser.
 * Android keeps its native PiP plugin; this module is web/desktop only.
 */

export interface DesktopPipSession {
  window: Window;
  root: HTMLElement;
  close: () => void;
}

interface PipCapableWindow extends Window {
  documentPictureInPicture?: {
    requestWindow: (options?: { width?: number; height?: number }) => Promise<Window>;
    window: Window | null;
  };
}

export function isDesktopPipSupported(): boolean {
  if (typeof window === 'undefined' || typeof document === 'undefined') return false;
  const api = (window as PipCapableWindow).documentPictureInPicture;
  return typeof api?.requestWindow === 'function';
}

/**
 * Opens a separate system window and returns a React portal target inside it.
 * requestWindow() needs a user gesture, so the room exposes a toolbar button.
 */
export async function openDesktopPip(options: {
  dir: 'rtl' | 'ltr';
  width?: number;
  height?: number;
}): Promise<DesktopPipSession | null> {
  if (!isDesktopPipSupported()) return null;
  const api = (window as PipCapableWindow).documentPictureInPicture;
  if (!api) return null;

  const pipWindow = await api.requestWindow({
    width: options.width ?? 470,
    height: options.height ?? 350,
  });
  const pipDocument = pipWindow.document;
  const dark = document.documentElement.classList.contains('dark');

  pipDocument.documentElement.lang = document.documentElement.lang || (options.dir === 'rtl' ? 'ar' : 'en');
  pipDocument.documentElement.dir = options.dir;
  pipDocument.documentElement.className = document.documentElement.className;
  pipDocument.documentElement.style.colorScheme = dark ? 'dark' : 'light';
  pipDocument.body.className = document.body.className;

  // Copy the app styles. Cloned links must keep absolute URLs: the PiP window
  // starts at about:blank, where /assets/... would resolve to the wrong place.
  const styles = Array.from(document.querySelectorAll<HTMLElement>('style, link[rel="stylesheet"]'));
  for (const node of styles) {
    const clone = node.cloneNode(true) as HTMLElement;
    if (node.tagName === 'LINK') {
      (clone as HTMLLinkElement).href = (node as HTMLLinkElement).href;
    }
    pipDocument.head.appendChild(clone);
  }

  const reset = pipDocument.createElement('style');
  reset.textContent = `
    html, body { margin: 0 !important; height: 100% !important; overflow: hidden !important; }
    #sabeel-desktop-pip { width: 100%; height: 100%; }
    video { background: #000; }
  `;
  pipDocument.head.appendChild(reset);

  const root = pipDocument.createElement('div');
  root.id = 'sabeel-desktop-pip';
  pipDocument.body.appendChild(root);

  return {
    window: pipWindow,
    root,
    close: () => pipWindow.close(),
  };
}
