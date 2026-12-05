import type {
  JitsiApiOptions,
  LanguageCode,
  MeetingIdentity,
} from './types';

/**
 * Sabeel Meet branding configuration.
 *
 * `overwrite` keys that Jitsi does not allow from the client are harmless
 * (silently ignored). For a 100% white-label deployment, set the same keys
 * server-side in your own Jitsi instance — see README/report.
 */
const env = import.meta.env;

export const JITSI_DOMAIN = String(env.VITE_JITSI_DOMAIN || 'meet.jit.si').trim();
/** JaaS tenant ID. When set, LJM joins 8x8.vc with a server-signed JWT. */
export const JAAS_APP_ID = String(env.VITE_JAAS_APP_ID || '').trim();
/** Worker endpoint that signs short-lived JaaS JWTs. Never holds a browser secret. */
export const JAAS_TOKEN_URL = String(
  env.VITE_JAAS_TOKEN_URL || '/api/jitsi-token'
).trim();
export const IS_JAAS_MEDIA = Boolean(JAAS_APP_ID);
export const ROOM_PREFIX = normalizeRoomSlug(
  String(env.VITE_JITSI_ROOM_PREFIX || 'sabeel')
);
export const RECORDING_ENABLED = env.VITE_SABEEL_ENABLE_RECORDING === 'true';
export const LIVEKIT_URL = String(env.VITE_LIVEKIT_URL || '')
  .trim()
  .replace(/\/+$/, '');
/** Same-origin endpoint by default; override for a separate token service. */
export const LIVEKIT_TOKEN_URL = String(
  env.VITE_LIVEKIT_TOKEN_URL || '/api/livekit-token'
).trim();

export type MediaMode = 'demo' | 'jitsi' | 'jitsi-native' | 'livekit' | 'p2p';

function resolveMediaMode(): MediaMode {
  const explicit = String(env.VITE_SABEEL_MEDIA_MODE || '').trim().toLowerCase();
  if (explicit === 'livekit' || explicit === 'jitsi' || explicit === 'jitsi-native'
      || explicit === 'demo' || explicit === 'p2p') {
    return explicit;
  }
  if (LIVEKIT_URL) return 'livekit';
  if (env.VITE_JITSI_DOMAIN) return 'jitsi';
  return 'demo';
}

/**
 * Four media backends share one Sabeel UI:
 *  - 'jitsi-native': lib-jitsi-meet on meet.jit.si, raw streams in Sabeel tiles.
 *               No Jitsi UI is rendered. A silent epoch rotation avoids the
 *               public 90-minute cap while the /meet/:slug link never changes.
 *  - 'p2p':     browser-to-browser WebRTC, Firebase signaling only.
 *  - 'livekit': managed WebRTC (legacy, not in public use).
 *  - 'jitsi':   iframe against a self-hosted / JaaS domain (legacy).
 *  - 'demo':    local in-browser media simulator, zero third-party UI.
 */
export const MEDIA_MODE: MediaMode = resolveMediaMode();

export const IS_DEMO_MEDIA = MEDIA_MODE === 'demo';
export const IS_LIVEKIT_MEDIA = MEDIA_MODE === 'livekit';
export const IS_P2P_MEDIA = MEDIA_MODE === 'p2p';
export const IS_JITSI_NATIVE_MEDIA = MEDIA_MODE === 'jitsi-native';
/** Media whose presence/moderation/board stays entirely inside Sabeel. */
export const IS_NATIVE_MEDIA = IS_P2P_MEDIA || IS_JITSI_NATIVE_MEDIA;

/** LiveKit room name derived from the public /meet/:slug URL. */
export function toLiveKitRoomName(roomSlug: string): string {
  return `${ROOM_PREFIX}_${normalizeRoomSlug(roomSlug)}`;
}

/** URL-safe, collision-resistant room slug: /meet/math -> sabeel_math. */
export function normalizeRoomSlug(raw: string): string {
  const slug = raw
    .trim()
    .toLowerCase()
    .replace(/[\s_]+/g, '-')
    .replace(/[^a-z0-9-]/g, '')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 80);
  return slug || 'sabeel-meet';
}

export function toJitsiRoomName(roomSlug: string): string {
  const slug = normalizeRoomSlug(roomSlug);
  return `${ROOM_PREFIX}_${slug}`;
}

/** The public link is stable; only the internal media room rotates silently. */
export function toJitsiNativeRoomName(roomSlug: string, epoch: number): string {
  const safeEpoch = Number.isFinite(epoch) && epoch >= 0 ? Math.floor(epoch) : 0;
  return `${toLiveKitRoomName(roomSlug)}_r${safeEpoch}`;
}

export function getInviteUrl(roomSlug: string): string {
  return `${window.location.origin}/meet/${normalizeRoomSlug(roomSlug)}`;
}

export function toMeetPath(roomCodeOrSlug: string): string {
  return `/meet/${normalizeRoomSlug(roomCodeOrSlug)}`;
}

/**
 * Builds the External API options with Jitsi's own toolbar and promo surfaces
 * disabled. All visible controls live in our React components.
 */
export function buildJitsiOptions(params: {
  roomSlug: string;
  identity: MeetingIdentity;
  language: LanguageCode;
  parentNode: HTMLElement;
}): JitsiApiOptions {
  const { roomSlug, identity, language, parentNode } = params;

  return {
    roomName: toJitsiRoomName(roomSlug),
    width: '100%',
    height: '100%',
    parentNode,
    lang: language,
    userInfo: {
      displayName: identity.displayName,
      email: identity.email,
      avatarURL: identity.avatar,
    },
    jwt: identity.jwt,
    configOverwrite: {
      // The toolbar is drawn by Sabeel, never by Jitsi.
      toolbarButtons: [],
      disableInviteFunctions: true,
      disableDeepLinking: true,
      disableNotifications: true,
      disableRecordAudioNotification: true,
      // `prejoinPageEnabled` is deprecated and silently dropped by the API.
      prejoinConfig: { enabled: false, hideDisplayName: true, showHangUp: false },
      disableInitialGUM: true,
      welcomePage: { disabled: true },
      toolbarConfig: { alwaysVisible: false },
      startWithAudioMuted: true,
      startWithVideoMuted: true,
      defaultLanguage: language,
      subject: identity.roomTitle,
      hideConferenceSubject: true,
      hideConferenceTimer: true,
      liveStreamingEnabled: false,
      notifications: [],
      // Lobby must never block anonymous students from a self-hosted room.
      lobby: { autoKnock: true, enableChat: false, showHangUp: false },
      securityUi: { hideLobbyButton: true, disableLobbyPassword: true },
    },
    interfaceConfigOverwrite: {
      APP_NAME: 'Sabeel Meet',
      NATIVE_APP_NAME: 'Sabeel Meet',
      PROVIDER_NAME: 'Sabeel',
      DEFAULT_BACKGROUND: '#121212',
      SHOW_JITSI_WATERMARK: false,
      SHOW_BRAND_WATERMARK: false,
      SHOW_WATERMARK_FOR_GUESTS: false,
      SHOW_POWERED_BY: false,
      HIDE_DEEP_LINKING_LOGO: true,
      DISABLE_JOIN_LEAVE_NOTIFICATIONS: true,
      DISABLE_PRESENCE_STATUS: true,
      MOBILE_APP_PROMO: false,
      LANG_DETECTION: false,
      RECENT_LIST_ENABLED: false,
      TOOLBAR_BUTTONS: [],
      TOOLBAR_ALWAYS_VISIBLE: false,
      INITIAL_TOOLBAR_TIMEOUT: 1,
      TOOLBAR_TIMEOUT: 1,
      SETTINGS_SECTIONS: [],
    },
  };
}
