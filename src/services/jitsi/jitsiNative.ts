/**
 * Sabeel Meet — native lib-jitsi-meet media session.
 *
 * We load the exact library bundle served by the Jitsi deployment itself so the
 * client and the signalling server always speak the same protocol. Nothing from
 * Jitsi's UI is rendered: this wrapper only produces raw MediaStreams for the
 * existing Sabeel video tiles. Firebase remains signalling/presence/chat only.
 */

import { JITSI_DOMAIN } from './config';
import { applyNoiseCancel } from '../mediaEffects';

type JitsiTrackLike = {
  getType(): string;
  getVideoType?(): string;
  isMuted(): boolean;
  isAudioTrack?(): boolean;
  isVideoTrack?(): boolean;
  getParticipantId?(): string;
  getOriginalStream(): MediaStream;
  mute(): Promise<void>;
  unmute(): Promise<void>;
  dispose(): Promise<void>;
  addListener?(event: string, handler: (...args: any[]) => void): void;
  removeListener?(event: string, handler: (...args: any[]) => void): void;
};

type JitsiParticipantLike = {
  getDisplayName?(): string;
  getProperty?(name: string): any;
};

type JibriSessionLike = {
  getID?(): string;
  getStatus?(): string;
  getError?(): unknown;
};

type JitsiConferenceLike = {
  join(): void;
  leave(): Promise<void> | void;
  addTrack(track: JitsiTrackLike): Promise<void>;
  removeTrack(track: JitsiTrackLike): Promise<void>;
  replaceTrack?(oldTrack: JitsiTrackLike, newTrack: JitsiTrackLike): Promise<void>;
  setDisplayName(name: string): void;
  setLocalParticipantProperty(name: string, value: string): void;
  on(event: string, handler: (...args: any[]) => void): void;
  off(event: string, handler: (...args: any[]) => void): void;
  getParticipantById?(id: string): JitsiParticipantLike | undefined;
  myUserId?(): string;
  startRecording?(options: { mode: 'file' }): Promise<JibriSessionLike>;
  stopRecording?(sessionId?: string): Promise<void>;
};

type JitsiConnectionLike = {
  connect(options?: Record<string, unknown>): void;
  disconnect(): Promise<void> | void;
  initJitsiConference(name: string, options: Record<string, unknown>): JitsiConferenceLike;
  addEventListener(event: string, handler: (...args: any[]) => void): void;
  removeEventListener(event: string, handler: (...args: any[]) => void): void;
};

type JitsiGlobal = {
  init(options?: Record<string, unknown>): void;
  createLocalTracks(options?: Record<string, unknown>): Promise<JitsiTrackLike[]>;
  createLocalTracksFromMediaStreams?(tracks: Array<Record<string, unknown>>): JitsiTrackLike[];
  JitsiConnection: new (
    appId: string | null,
    token: string | null,
    options: Record<string, unknown>
  ) => JitsiConnectionLike;
  events: {
    conference: Record<string, string>;
    connection: Record<string, string>;
  };
};

declare global {
  interface Window {
    JitsiMeetJS?: JitsiGlobal;
  }
}

export type JitsiConnectionState = 'connecting' | 'connected' | 'reconnecting' | 'disconnected';

export interface JitsiRemoteParticipant {
  /** Jitsi endpoint id, unique inside the conference. */
  id: string;
  /** The Firebase UID we publish as a Jitsi presence property, when received. */
  uid?: string;
  displayName: string;
  audio?: MediaStreamTrack;
  video?: MediaStreamTrack;
  screen?: MediaStreamTrack;
  micOn: boolean;
  cameraOn: boolean;
  screenSharing: boolean;
}

export interface JitsiLocalStreams {
  audio?: MediaStreamTrack;
  video?: MediaStreamTrack;
  screen?: MediaStreamTrack;
  micOn: boolean;
  cameraOn: boolean;
  screenSharing: boolean;
}

export interface JitsiNativeCallbacks {
  onJoined(): void;
  onRemoteParticipants(participants: JitsiRemoteParticipant[]): void;
  onLocalStreams(streams: JitsiLocalStreams): void;
  onConnectionState(state: JitsiConnectionState): void;
  onError(error: Error): void;
  onRecordingChange?(active: boolean): void;
}

interface JitsiRemoteTracks {
  audio?: JitsiTrackLike;
  video?: JitsiTrackLike;
  screen?: JitsiTrackLike;
}

const origin = `https://${JITSI_DOMAIN.replace(/^https?:\/\//, '').replace(/\/+$/, '')}`;
const LIB_URL = `${origin}/libs/lib-jitsi-meet.min.js`;
const CONFIG_URL = `${origin}/config.js`;

// Used only if meet.jit.si/config.js cannot be fetched (offline cache, strict
// network policy). The websocket path avoids the old BOSH long-poll transport.
const FALLBACK_CONFIG: Record<string, unknown> = {
  hosts: {
    domain: JITSI_DOMAIN,
    anonymousdomain: `guest.${JITSI_DOMAIN}`,
    muc: `conference.${JITSI_DOMAIN}`,
    focus: `focus.${JITSI_DOMAIN}`,
  },
  serviceUrl: `wss://${JITSI_DOMAIN}/xmpp-websocket`,
  websocketKeepAliveUrl: `${origin}/_unlock`,
  enableP2P: false,
  p2p: { enabled: false },
  enableIceRestart: true,
  enableIceRestartOnNetworkChange: true,
  disableAudioLevels: true,
  analytics: {},
  flags: {},
};

let libPromise: Promise<JitsiGlobal> | null = null;
let configPromise: Promise<Record<string, unknown>> | null = null;

export function loadJitsiGlobal(): Promise<JitsiGlobal> {
  if (window.JitsiMeetJS) return Promise.resolve(window.JitsiMeetJS);
  if (libPromise) return libPromise;
  libPromise = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    let settled = false;
    const fail = (message: string) => {
      if (settled) return;
      settled = true;
      script.remove();
      libPromise = null;
      reject(new Error(message));
    };
    const timer = window.setTimeout(
      () => fail('تعذّر تحميل مكتبة المكالمة. تحقق من الاتصال بالإنترنت.'),
      15000
    );
    script.src = LIB_URL;
    script.async = true;
    script.onload = () => {
      window.clearTimeout(timer);
      if (window.JitsiMeetJS) {
        settled = true;
        resolve(window.JitsiMeetJS);
        return;
      }
      fail('lib-jitsi-meet failed to expose JitsiMeetJS');
    };
    script.onerror = () => {
      window.clearTimeout(timer);
      fail('تعذّر تحميل مكتبة المكالمة. تحقق من الاتصال بالإنترنت.');
    };
    document.head.appendChild(script);
  });
  return libPromise;
}

export function loadJitsiConfig(): Promise<Record<string, unknown>> {
  if (configPromise) return configPromise;
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 10000);
  const pending = fetch(CONFIG_URL, { cache: 'force-cache', signal: controller.signal })
    .then((response) => {
      if (!response.ok) throw new Error(`config: ${response.status}`);
      return response.text();
    })
    .then((source) => {
      // config.js is a small, deployment-owned script that declares
      // `var subdomain` and `var config`. Evaluating it locally keeps us on
      // exactly the same host settings as meet.jit.si. Recent LJM versions
      // expect `serviceUrl` and reject the legacy bosh/websocket pair.
      const parsed = new Function(`${source}\nreturn typeof config === 'object' ? config : null;`)();
      if (!parsed || typeof parsed !== 'object') throw new Error('config: invalid');
      const config = { ...(parsed as Record<string, unknown>) };
      const serviceUrl = config.serviceUrl ?? config.websocket;
      if (typeof serviceUrl === 'string' && serviceUrl) {
        config.serviceUrl = serviceUrl;
      } else if (typeof config.bosh === 'string' && config.bosh) {
        config.serviceUrl = config.bosh;
      }
      delete config.bosh;
      delete config.websocket;
      // meet.jit.si's HTTP conference-request endpoint registers the room with
      // the focus and returns its JID; XMPP-only clients are rejected as
      // membersOnly without it. Keep media on the Jitsi video bridge — direct
      // browser-to-browser P2P is what caused the lesson cuts.
      config.enableP2P = false;
      config.p2p = { enabled: false };
      delete config.tokenAuthUrl;
      delete config.tokenAuthInline;
      delete config.tokenLogoutUrl;
      return config;
    })
    .catch(() => FALLBACK_CONFIG)
    .finally(() => {
      window.clearTimeout(timer);
      // A transient config failure must not pin the fallback for this page.
      // Retrying the real config is what lets a reconnect recover.
      if (configPromise === pending) configPromise = null;
    });
  configPromise = pending;
  return pending;
}

function underlyingTrack(track: JitsiTrackLike, kind: string): MediaStreamTrack | undefined {
  return track.getOriginalStream()?.getTracks().find((item) => item.kind === kind);
}

function safeDispose(track: JitsiTrackLike | undefined) {
  if (!track) return;
  try {
    void track.dispose().catch(() => undefined);
  } catch {
    // A track disposed during a network flip is already gone.
  }
}

export class JitsiNativeSession {
  private readonly roomName: string;
  private readonly displayName: string;
  private readonly uid: string;
  private readonly startMuted: boolean;
  private readonly startCameraOff: boolean;
  private readonly appId?: string;
  private readonly jwt?: string;
  private readonly callbacks: JitsiNativeCallbacks;

  private jitsi?: JitsiGlobal;
  private config?: Record<string, unknown>;
  private connection?: JitsiConnectionLike;
  private conference?: JitsiConferenceLike;
  private localAudio?: JitsiTrackLike;
  private localVideo?: JitsiTrackLike;
  private localScreen?: JitsiTrackLike;
  /** Original tracks stay alive while processed copies are published. */
  private sourceVideo?: JitsiTrackLike;
  private sourceAudio?: JitsiTrackLike;
  private remoteTracks = new Map<string, JitsiRemoteTracks>();
  private recordingSessionId?: string;
  private listeners: Array<() => void> = [];
  private mediaPromise?: Promise<void>;
  private disposed = false;
  private connected = false;
  /** A connection failure after joining is recoverable; before joining it is fatal. */
  private joined = false;

  constructor(params: {
    roomName: string;
    displayName: string;
    uid: string;
    startMuted: boolean;
    /** Student switched the camera off on the pre-join setup screen. */
    startCameraOff?: boolean;
    /** JaaS App ID (vpaas-magic-cookie-...). Omit for public meet.jit.si. */
    appId?: string;
    /** Short-lived JWT signed by our Worker, required by JaaS. */
    jwt?: string;
    callbacks: JitsiNativeCallbacks;
  }) {
    this.roomName = params.roomName;
    this.displayName = params.displayName;
    this.uid = params.uid;
    this.startMuted = params.startMuted;
    this.startCameraOff = Boolean(params.startCameraOff);
    this.appId = params.appId;
    this.jwt = params.jwt;
    this.callbacks = params.callbacks;
  }

  async connect(): Promise<void> {
    const jitsi = await loadJitsiGlobal();
    if (this.disposed) return;
    const baseConfig = await loadJitsiConfig();
    if (this.disposed) return;
    this.jitsi = jitsi;

    // The conference-request URL must carry the bare room name (the same value
    // lib-jitsi-meet puts in its JSON body). JaaS additionally prefixes every
    // signalling path with the App ID and requires a signed JWT in the
    // JitsiConnection constructor. Media still goes through the Jitsi bridge —
    // P2P stays disabled so lessons do not cut when a peer drops out.
    const host = JITSI_DOMAIN.replace(/^https?:\/\//, '').replace(/\/+$/, '');
    const requestUrl = typeof baseConfig.conferenceRequestUrl === 'string'
      ? baseConfig.conferenceRequestUrl
      : `${origin}/conference-request/v1`;
    const roomQuery = `?room=${encodeURIComponent(this.roomName)}`;
    const config: Record<string, unknown> = this.appId
      ? {
          ...baseConfig,
          hosts: {
            ...(baseConfig.hosts as Record<string, unknown> | undefined),
            domain: host,
            muc: `conference.${this.appId}.8x8.vc`,
          },
          serviceUrl: `wss://${host}/${this.appId}/xmpp-websocket${roomQuery}`,
          conferenceRequestUrl: `${origin}/${this.appId}/conference-request/v1${roomQuery}`,
          websocketKeepAliveUrl: `${origin}/${this.appId}/_unlock${roomQuery}`,
          enableP2P: false,
          p2p: { enabled: false },
        }
      : {
          ...baseConfig,
          conferenceRequestUrl: `${requestUrl.split('?')[0]}${roomQuery}`,
          enableP2P: false,
          p2p: { enabled: false },
        };
    this.config = config;

    jitsi.init({
      disableAudioLevels: true,
      enableAnalyticsLogging: false,
      disableThirdPartyRequests: true,
      enableWindowOnErrorHandler: false,
      analytics: { rtcstatsEnabled: false, rtcstatsStoreLogs: false },
    });

    const conferenceConfig: Record<string, unknown> = {
      ...config,
      analytics: { rtcstatsEnabled: false },
      startAudioMuted: this.startMuted ? 100 : 0,
      startVideoMuted: this.startCameraOff ? 100 : 0,
      disableAudioLevels: true,
      testing: {
        allowMultipleTracks: true,
        enableGracefulReconnect: true,
      },
      videoQuality: {
        enableAdaptiveMode: true,
        codecPreferenceOrder: ['VP8', 'H264', 'VP9'],
        mobileCodecPreferenceOrder: ['VP8', 'H264'],
        // AV1/VP9 encoding of a desktop capture adds a visible delay. Slides
        // and documents do not need it — VP8 starts and encodes much faster.
        screenshareCodec: 'VP8',
        mobileScreenshareCodec: 'VP8',
        desktopSharingFrameRate: { min: 5, max: 15 },
      },
    };

    const connection = new jitsi.JitsiConnection(this.appId ?? null, this.jwt ?? null, config);
    this.connection = connection;
    const connectionEvents = jitsi.events.connection;

    const onConnected = () => {
      this.connected = true;
      this.callbacks.onConnectionState('connected');
    };
    const onDisconnected = () => {
      this.connected = false;
      this.callbacks.onConnectionState('disconnected');
    };
    const onConnectionFailed = (error?: unknown) => {
      // Once the conference is live, LJM reconnects on its own. Sending a fatal
      // error here strands students on the retry screen even after media is
      // restored. Only a failure during the initial join is fatal.
      if (this.joined) {
        this.callbacks.onConnectionState('disconnected');
        return;
      }
      this.callbacks.onError(new Error(this.errorText(error, 'تعذّر الاتصال بخادم المكالمة.')));
    };
    this.listen(() => {
      connection.addEventListener(connectionEvents.CONNECTION_ESTABLISHED, onConnected);
      connection.addEventListener(connectionEvents.CONNECTION_DISCONNECTED, onDisconnected);
      connection.addEventListener(connectionEvents.CONNECTION_FAILED, onConnectionFailed);
      return () => {
        connection.removeEventListener(connectionEvents.CONNECTION_ESTABLISHED, onConnected);
        connection.removeEventListener(connectionEvents.CONNECTION_DISCONNECTED, onDisconnected);
        connection.removeEventListener(connectionEvents.CONNECTION_FAILED, onConnectionFailed);
      };
    });

    await new Promise<void>((resolve, reject) => {
      const timer = window.setTimeout(
        () => reject(new Error('انتهت مهلة الاتصال بخادم المكالمة.')),
        20000
      );
      const onEstablished = () => {
        window.clearTimeout(timer);
        resolve();
      };
      const onFailed = (error?: unknown) => {
        window.clearTimeout(timer);
        reject(new Error(this.errorText(error, 'تعذّر الاتصال بخادم المكالمة.')));
      };
      connection.addEventListener(connectionEvents.CONNECTION_ESTABLISHED, onEstablished);
      connection.addEventListener(connectionEvents.CONNECTION_FAILED, onFailed);
      connection.connect({ name: this.roomName });
      // The connection listeners registered above stay for the session; these
      // two are only needed until the first connect resolves.
      window.setTimeout(() => {
        connection.removeEventListener(connectionEvents.CONNECTION_ESTABLISHED, onEstablished);
        connection.removeEventListener(connectionEvents.CONNECTION_FAILED, onFailed);
      }, 21000);
    });

    if (this.disposed) return;
    // initJitsiConference() expects the config object itself. Wrapping it in
    // `{ config: ... }` makes lib-jitsi-meet treat P2P settings as absent and
    // silently switch every 1:1 lesson to a direct peer connection.
    const conference = connection.initJitsiConference(this.roomName, conferenceConfig);
    this.conference = conference;
    const conferenceEvents = jitsi.events.conference;

    const publish = () => this.publishRemoteParticipants();
    const handlers: Array<[string, (...args: any[]) => void]> = [
      [conferenceEvents.CONFERENCE_JOINED, () => {
        this.connected = true;
        this.joined = true;
        this.callbacks.onConnectionState('connected');
        this.callbacks.onJoined();
      }],
      [conferenceEvents.CONFERENCE_FAILED, (error?: unknown) => {
        this.callbacks.onError(new Error(this.errorText(error, 'تعذّر الانضمام للمكالمة.')));
      }],
      [conferenceEvents.CONNECTION_INTERRUPTED, () => {
        this.callbacks.onConnectionState('reconnecting');
      }],
      [conferenceEvents.CONNECTION_RESTORED, () => {
        this.callbacks.onConnectionState('connected');
      }],
      [conferenceEvents.TRACK_ADDED, (track: JitsiTrackLike) => {
        const endpointId = track?.getParticipantId?.();
        // Local tracks also expose getParticipantId() (it returns our own
        // endpoint id). Treating them as remote added a second "me" tile.
        if (endpointId && endpointId !== conference.myUserId?.()) {
          this.storeRemoteTrack(track);
          publish();
        }
      }],
      [conferenceEvents.TRACK_REMOVED, (track: JitsiTrackLike) => {
        // A desktop source-remove can arrive with the endpoint id already
        // cleared. Never skip it: a stale screen track keeps the presentation
        // tile alive on every other device after the sharer stopped.
        if (track?.getParticipantId?.() === conference.myUserId?.()) return;
        this.removeRemoteTrack(track);
        publish();
      }],
      [conferenceEvents.TRACK_MUTE_CHANGED, publish],
      [conferenceEvents.USER_JOINED, publish],
      [conferenceEvents.USER_LEFT, publish],
      [conferenceEvents.PARTICIPANT_PROPERTY_CHANGED, publish],
      [
        conferenceEvents.RECORDER_STATE_CHANGED || 'conference.recorderStateChanged',
        (session: JibriSessionLike) => {
          const status = String(session?.getStatus?.() || '');
          if (status === 'on' || status === 'pending') {
            this.recordingSessionId = session?.getID?.() || this.recordingSessionId;
          } else if (status === 'off') {
            this.recordingSessionId = undefined;
          }
          this.callbacks.onRecordingChange?.(status === 'on');
        },
      ],
    ];
    handlers.forEach(([event, handler]) => {
      conference.on(event, handler);
      this.listeners.push(() => conference.off(event, handler));
    });

    conference.setDisplayName(this.displayName);
    conference.setLocalParticipantProperty('sabeelUid', this.uid);
    await new Promise<void>((resolve, reject) => {
      const timer = window.setTimeout(
        () => reject(new Error('انتهت مهلة الانضمام للمكالمة.')),
        25000
      );
      const onJoined = () => {
        window.clearTimeout(timer);
        resolve();
      };
      const onFailed = (error?: unknown) => {
        window.clearTimeout(timer);
        reject(new Error(this.errorText(error, 'تعذّر الانضمام للمكالمة.')));
      };
      conference.on(conferenceEvents.CONFERENCE_JOINED, onJoined);
      conference.on(conferenceEvents.CONFERENCE_FAILED, onFailed);
      conference.join();
      window.setTimeout(() => {
        conference.off(conferenceEvents.CONFERENCE_JOINED, onJoined);
        conference.off(conferenceEvents.CONFERENCE_FAILED, onFailed);
      }, 26000);
    });
  }

  /** Requests camera/microphone without blocking the conference join. */
  async ensureMedia(): Promise<void> {
    if (!this.jitsi || !this.conference || this.disposed) return;
    if (this.mediaPromise) return this.mediaPromise;
    this.mediaPromise = this.createLocalMedia();
    return this.mediaPromise;
  }

  /**
   * A denied permission used to be cached forever: pressing "retry" only
   * returned the resolved, empty promise. Clear it so getUserMedia runs again.
   */
  resetMedia(): void {
    this.mediaPromise = undefined;
  }

  private async createLocalMedia(): Promise<void> {
    const jitsi = this.jitsi;
    const conference = this.conference;
    if (!jitsi || !conference) return;

    const create = async (devices: string[]) => {
      try {
        const tracks = await jitsi.createLocalTracks({ devices, resolution: 720 });
        return Array.isArray(tracks) ? tracks : [];
      } catch {
        return [];
      }
    };

    // Phones refuse to open the camera and microphone in one call, so skip the
    // combined request there and ask for each device on its own.
    const phone = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
    const tracks = phone ? [] : await create(['audio', 'video']);
    let audio = tracks.find((item) => item.getType() === 'audio');
    let video = tracks.find((item) => item.getType() === 'video');

    // A missing camera must never hide the microphone (and vice versa).
    if (!audio) audio = (await create(['audio']))[0];
    if (!video) video = (await create(['video']))[0];
    if (this.disposed) {
      safeDispose(audio);
      safeDispose(video);
      return;
    }

    if (audio) {
      this.localAudio = audio;
      await conference.addTrack(audio).catch(() => undefined);
      if (this.startMuted) await audio.mute().catch(() => undefined);
    }
    if (video) {
      this.localVideo = video;
      await conference.addTrack(video).catch(() => undefined);
      // Keep the pre-join choice for the whole class: a student who opted out
      // must not suddenly appear on camera after the permission prompt.
      if (this.startCameraOff) await video.mute().catch(() => undefined);
    }
    this.publishLocalStreams();
    // A permission denial leaves no track. Do not cache that result — the next
    // retry button press must be able to ask for the device again.
    if (!this.localAudio && !this.localVideo) this.mediaPromise = undefined;
  }

  async setMicEnabled(enabled: boolean): Promise<void> {
    if (!this.localAudio) await this.ensureMedia();
    if (!this.localAudio) return;
    try {
      if (enabled) await this.localAudio.unmute();
      else await this.localAudio.mute();
    } catch {
      // Device was unplugged; the next successful retry recreates the track.
    }
    this.publishLocalStreams();
  }

  async setCameraEnabled(enabled: boolean): Promise<void> {
    if (!this.localVideo) await this.ensureMedia();
    if (!this.localVideo) return;
    try {
      if (enabled) await this.localVideo.unmute();
      else await this.localVideo.mute();
    } catch {
      // Device was unplugged; the next successful retry recreates the track.
    }
    this.publishLocalStreams();
  }

  /** Publish an effects-processed camera track while keeping the source alive. */
  async publishProcessedVideo(processed: MediaStreamTrack): Promise<void> {
    const jitsi = this.jitsi;
    const conference = this.conference;
    const current = this.localVideo;
    const createFromStreams = jitsi?.createLocalTracksFromMediaStreams;
    if (!jitsi || !conference || !current || !createFromStreams) return;
    try {
      const wrapped = createFromStreams([{
        mediaType: 'video',
        sourceType: 'camera',
        stream: new MediaStream([processed]),
        track: processed,
        videoType: 'camera',
      }])[0];
      if (!wrapped) return;
      if (conference.replaceTrack) {
        await conference.replaceTrack(current, wrapped);
      } else {
        await conference.removeTrack(current);
        await conference.addTrack(wrapped);
      }
      if (!this.sourceVideo) this.sourceVideo = current;
      if (current.isMuted()) await wrapped.mute().catch(() => undefined);
      this.localVideo = wrapped;
      this.publishLocalStreams();
    } catch {
      // Effects are optional; the original camera track stays published.
    }
  }

  /** Restore the original camera when effects are switched off. */
  async restoreSourceVideo(): Promise<void> {
    const source = this.sourceVideo;
    const current = this.localVideo;
    if (!source || !current || source === current || !this.conference) return;
    try {
      if (this.conference.replaceTrack) await this.conference.replaceTrack(current, source);
      else {
        await this.conference.removeTrack(current);
        await this.conference.addTrack(source);
      }
      this.localVideo = source;
      this.sourceVideo = undefined;
      this.publishLocalStreams();
    } catch {
      // Keep the processed track if the renegotiation failed.
    }
  }

  /** The untouched camera track, used as the source for effects. */
  getEffectSourceVideo(): MediaStreamTrack | undefined {
    const track = this.sourceVideo ?? this.localVideo;
    return track ? underlyingTrack(track, 'video') : undefined;
  }

  /** Noise suppression is applied to the live microphone, no rejoin needed. */
  setNoiseCancel(enabled: boolean): void {
    const audio = this.localAudio ?? this.sourceAudio;
    applyNoiseCancel(audio ? underlyingTrack(audio, 'audio') ?? null : null, enabled);
  }

  async startScreenShare(rawTrack: MediaStreamTrack, source: 'screen' | 'camera'): Promise<void> {
    if (!this.jitsi || !this.conference) throw new Error('المكالمة غير جاهزة للمشاركة.');
    await this.stopScreenShare();
    const createFromStreams = this.jitsi.createLocalTracksFromMediaStreams;
    if (!createFromStreams) throw new Error('مشاركة الشاشة غير مدعومة في هذه النسخة.');
    const stream = new MediaStream([rawTrack]);
    const wrapped = createFromStreams([{
      mediaType: 'video',
      sourceType: source === 'camera' ? 'camera' : 'screen',
      stream,
      track: rawTrack,
      videoType: 'desktop',
    }])[0];
    if (!wrapped) throw new Error('تعذّر تجهيز مسار المشاركة.');
    this.localScreen = wrapped;
    await this.conference.addTrack(wrapped);
    this.localScreenSource = source;
    this.publishLocalStreams();
  }

  private localScreenSource: 'screen' | 'camera' = 'screen';

  get presentationSource(): 'screen' | 'camera' {
    return this.localScreenSource;
  }

  async stopScreenShare(): Promise<void> {
    const track = this.localScreen;
    this.localScreen = undefined;
    if (!track) return;
    try {
      await this.conference?.removeTrack(track);
    } catch {
      // The conference may already have left during an epoch rotation.
    }
    safeDispose(track);
    this.publishLocalStreams();
  }

  setDisplayName(name: string): void {
    this.conference?.setDisplayName(name);
  }

  /** Jitsi endpoint id of this participant, for de-duplicating remote tiles. */
  getLocalEndpointId(): string | undefined {
    return this.conference?.myUserId?.();
  }

  getLocalStreams(): JitsiLocalStreams {
    return {
      audio: this.localAudio ? underlyingTrack(this.localAudio, 'audio') : undefined,
      video: this.localVideo ? underlyingTrack(this.localVideo, 'video') : undefined,
      screen: this.localScreen ? underlyingTrack(this.localScreen, 'video') : undefined,
      micOn: this.localAudio ? !this.localAudio.isMuted() : false,
      cameraOn: this.localVideo ? !this.localVideo.isMuted() : false,
      screenSharing: Boolean(this.localScreen),
    };
  }

  getRemoteParticipants(): JitsiRemoteParticipant[] {
    const result: JitsiRemoteParticipant[] = [];
    const ownEndpointId = this.getLocalEndpointId();
    this.remoteTracks.forEach((tracks, id) => {
      if (ownEndpointId && id === ownEndpointId) return;
      const participant = this.conference?.getParticipantById?.(id);
      const rawUid = participant?.getProperty?.('sabeelUid')
        ?? participant?.getProperty?.('jitsi_participant_sabeelUid');
      const uid = typeof rawUid === 'string' && rawUid ? rawUid : undefined;
      const audio = tracks.audio ? underlyingTrack(tracks.audio, 'audio') : undefined;
      const video = tracks.video ? underlyingTrack(tracks.video, 'video') : undefined;
      const screen = tracks.screen ? underlyingTrack(tracks.screen, 'video') : undefined;
      result.push({
        id,
        uid,
        displayName: participant?.getDisplayName?.() || uid || id,
        audio,
        video,
        screen,
        micOn: tracks.audio ? !tracks.audio.isMuted() : false,
        cameraOn: tracks.video ? !tracks.video.isMuted() : false,
        screenSharing: Boolean(screen),
      });
    });
    return result;
  }

  /** JaaS file recording. The token feature flag authorises this server-side. */
  async startRecording(): Promise<void> {
    const conference = this.conference;
    if (!conference?.startRecording) {
      throw new Error('التسجيل غير متاح في هذه الغرفة.');
    }
    const session = await conference.startRecording({ mode: 'file' });
    this.recordingSessionId = session?.getID?.() || this.recordingSessionId;
  }

  async stopRecording(): Promise<void> {
    const conference = this.conference;
    if (!conference?.stopRecording) return;
    await conference.stopRecording(this.recordingSessionId);
  }

  async dispose(): Promise<void> {
    if (this.disposed) return;
    this.disposed = true;
    this.listeners.forEach((remove) => {
      try {
        remove();
      } catch {
        // Ignore listeners removed by the library during teardown.
      }
    });
    this.listeners = [];
    this.remoteTracks.clear();
    this.recordingSessionId = undefined;
    this.callbacks.onRecordingChange?.(false);
    safeDispose(this.localAudio);
    safeDispose(this.localVideo);
    safeDispose(this.localScreen);
    safeDispose(this.sourceAudio);
    safeDispose(this.sourceVideo);
    this.localAudio = undefined;
    this.localVideo = undefined;
    this.localScreen = undefined;
    this.sourceAudio = undefined;
    this.sourceVideo = undefined;
    try {
      await this.conference?.leave();
    } catch {
      // Already left.
    }
    try {
      await this.connection?.disconnect();
    } catch {
      // Already disconnected.
    }
    this.conference = undefined;
    this.connection = undefined;
    this.connected = false;
  }

  private listen(register: () => () => void) {
    this.listeners.push(register());
  }

  private storeRemoteTrack(track: JitsiTrackLike) {
    const id = track.getParticipantId?.();
    if (!id) return;
    const entry = this.remoteTracks.get(id) || {};
    if (track.getType() === 'audio') entry.audio = track;
    else if (track.getVideoType?.() === 'desktop' || track.getType() === 'desktop') entry.screen = track;
    else entry.video = track;
    this.remoteTracks.set(id, entry);
  }

  private removeRemoteTrack(track: JitsiTrackLike) {
    let id = track.getParticipantId?.();
    let entry = id ? this.remoteTracks.get(id) : undefined;
    if (!entry) {
      // LJM may clear the endpoint id during source-remove. Locate the owner
      // by identity so the removed desktop track cannot survive in the map.
      for (const [key, candidate] of this.remoteTracks) {
        if (candidate.audio === track || candidate.video === track || candidate.screen === track) {
          id = key;
          entry = candidate;
          break;
        }
      }
    }
    if (!entry) return;
    if (entry.audio === track) entry.audio = undefined;
    if (entry.video === track) entry.video = undefined;
    if (entry.screen === track) entry.screen = undefined;
    if (id && !entry.audio && !entry.video && !entry.screen) this.remoteTracks.delete(id);
  }

  private publishRemoteParticipants() {
    this.callbacks.onRemoteParticipants(this.getRemoteParticipants());
  }

  private publishLocalStreams() {
    this.callbacks.onLocalStreams(this.getLocalStreams());
  }

  private errorText(error: unknown, fallback: string): string {
    if (error instanceof Error && error.message) return error.message;
    if (typeof error === 'string' && error) return error;
    return fallback;
  }
}
