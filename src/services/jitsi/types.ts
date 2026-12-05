/**
 * Sabeel Meet — typed surface for the Jitsi Meet External API.
 * Jitsi is treated strictly as a media backend: no Jitsi UI is rendered by us.
 */

export type LanguageCode = 'ar' | 'en';
export type MeetingRole = 'teacher' | 'student';

export interface MeetingIdentity {
  displayName: string;
  email?: string;
  avatar?: string;
  /** Optional JWT supplied by the host application. Never stored in the URL. */
  jwt?: string;
  role: MeetingRole;
  roomTitle: string;
}

export interface JitsiUserInfo {
  displayName: string;
  email?: string;
  avatarURL?: string;
}

import type { Track } from 'livekit-client';

export interface JitsiParticipant {
  id: string;
  displayName: string;
  role: 'teacher' | 'student' | 'moderator';
  isLocal: boolean;
  isModerator: boolean;
  raisedHand: boolean;
  /** LiveKit media tracks; only set when the LiveKit backend is active. */
  videoTrack?: Track;
  audioTrack?: Track;
  screenTrack?: Track;
  micOn?: boolean;
  cameraOn?: boolean;
  /** Raw browser streams used by the P2P backend (no LiveKit tracks involved). */
  mediaStream?: MediaStream;
  screenStream?: MediaStream;
  /** Tab/system sound shared together with the screen (P2P mode). */
  screenAudioStream?: MediaStream;
  /** The participant currently allowed to present their screen (P2P mode). */
  presenter?: boolean;
  /** True while this participant is sharing their screen (P2P mode). */
  screenSharing?: boolean;
  /** Whether the shared presentation is a real display or the mobile camera fallback. */
  presentationSource?: 'screen' | 'camera';
  /** True while the participant has left the app screen but is still in the room. */
  appHidden?: boolean;
}

export interface ChatMessage {
  id: string;
  sender: string;
  senderUid?: string;
  text: string;
  isLocal: boolean;
  at: number;
}

type EventHandler = (payload?: unknown) => void;

/** Minimal, typed subset of the JitsiMeetExternalAPI instance we actually use. */
export interface JitsiMeetExternalAPI {
  executeCommand(command: string, ...args: unknown[]): void;
  addListener(event: string, handler: EventHandler): void;
  removeListener(event: string, handler: EventHandler): void;
  getRoomsInfo(): Promise<{
    rooms: Array<{
      isMainRoom?: boolean;
      participants: Array<{
        id: string;
        displayName?: string;
        role?: string;
        jid?: string;
        avatarURL?: string;
      }>;
    }>;
  }>;
  getSupportedCommands?(): string[];
  getIFrame(): HTMLIFrameElement;
  dispose(): void;
}

export interface JitsiApiOptions {
  roomName: string;
  width: string;
  height: string;
  parentNode: HTMLElement;
  userInfo: JitsiUserInfo;
  lang: LanguageCode;
  configOverwrite: Record<string, unknown>;
  interfaceConfigOverwrite: Record<string, unknown>;
  jwt?: string;
}

export type JitsiApiConstructor = new (
  domain: string,
  options: JitsiApiOptions
) => JitsiMeetExternalAPI;

declare global {
  interface Window {
    JitsiMeetExternalAPI?: JitsiApiConstructor;
    /** Optional host-app handoff for authenticated identity / JWT. */
    __SABEEL_MEET_AUTH__?: Partial<MeetingIdentity>;
  }
}
