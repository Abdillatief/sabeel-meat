/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_JITSI_DOMAIN?: string;
  readonly VITE_JITSI_ROOM_PREFIX?: string;
  readonly VITE_SABEEL_ENABLE_RECORDING?: string;
  /** 'p2p' | 'demo' | 'jitsi' | 'livekit'. Defaults to p2p for public classes. */
  readonly VITE_SABEEL_MEDIA_MODE?: string;
  /** LiveKit Cloud / self-hosted WebSocket URL, e.g. wss://project.livekit.cloud */
  readonly VITE_LIVEKIT_URL?: string;
  /** Server-side token endpoint. Never put the API secret in a VITE_ variable. */
  readonly VITE_LIVEKIT_TOKEN_URL?: string;
  /** Optional comma-separated TURN URLs. Leave unset to use the public fallback relay. */
  readonly VITE_TURN_URL?: string;
  readonly VITE_TURN_USERNAME?: string;
  readonly VITE_TURN_CREDENTIAL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
