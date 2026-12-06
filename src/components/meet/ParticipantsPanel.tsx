import { Hand, MonitorOff, Presentation, Radio, ShieldCheck, ShieldOff, UserX } from 'lucide-react';
import type { WaitingEntry } from '../../hooks/useRoomAccess';
import type {
  JitsiParticipant,
  LanguageCode,
  MeetingRole,
} from '../../services/jitsi/types';
import { AdmissionsDrawer } from './AdmissionsDrawer';
import { MEET_COPY } from './copy';
import { Panel } from './Panel';

interface ParticipantsPanelProps {
  language: LanguageCode;
  participants: JitsiParticipant[];
  role: MeetingRole;
  onClose: () => void;
  onKick: (id: string) => void;
  onGrantModerator: (id: string) => void;
  onGrantPresenter?: (id: string) => void;
  onRevokeModerator?: (id: string) => void;
  onRevokePresenter?: (id: string) => void;
  /** Only the main admin sees recording approval controls. */
  canManageRecording?: boolean;
  recordingApprovals?: Record<string, boolean>;
  onApproveRecording?: (id: string) => void;
  onRevokeRecording?: (id: string) => void;
  /** Entry requests share this panel with the participants, in a drawer below. */
  canModerate?: boolean;
  entries?: WaitingEntry[];
  onApprove?: (uid: string) => void;
  onReject?: (uid: string) => void;
  onAdmitAll?: () => void;
  roomLocked?: boolean;
  onToggleLock?: () => void;
}

export function ParticipantsPanel({
  language,
  participants,
  role,
  onClose,
  onKick,
  onGrantModerator,
  onGrantPresenter,
  onRevokeModerator,
  onRevokePresenter,
  canManageRecording = false,
  recordingApprovals = {},
  onApproveRecording,
  onRevokeRecording,
  canModerate = false,
  entries = [],
  onApprove,
  onReject,
  onAdmitAll,
  roomLocked,
  onToggleLock,
}: ParticipantsPanelProps) {
  const copy = MEET_COPY[language];
  const isTeacher = role === 'teacher';
  const showAdmissions = canModerate && Boolean(onApprove) && Boolean(onReject);

  return (
    <Panel
      title={copy.participantsTitle}
      closeLabel={copy.leave}
      onClose={onClose}
      footer={
        showAdmissions ? (
          <AdmissionsDrawer
            language={language}
            entries={entries}
            onApprove={onApprove!}
            onReject={onReject!}
            onAdmitAll={onAdmitAll}
            roomLocked={roomLocked}
            onToggleLock={onToggleLock}
          />
        ) : undefined
      }
      footerClassName="sabeel-safe-bottom px-1.5 pb-1 pt-1"
    >
      {participants.length === 0 && (
        <p className="py-10 text-center text-xs text-[var(--meet-faint)]">{copy.noParticipants}</p>
      )}

      <ul className="space-y-1.5">
        {participants.map((person) => (
          <li
            key={person.id}
            className="sabeel-tile-in flex items-center gap-3 rounded-[14px] bg-[var(--meet-hover)] px-3 py-2.5"
          >
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-[var(--meet-accent-wash)] text-xs font-bold text-[var(--meet-accent-text)]">
              {person.displayName.slice(0, 2).toUpperCase()}
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-xs font-semibold">
                {person.displayName}
                {person.isLocal && (
                  <span className="ms-1.5 text-[10px] font-normal text-[var(--meet-faint)]">
                    ({copy.you})
                  </span>
                )}
              </p>
              <p className="mt-0.5 text-[10px] text-[var(--meet-faint)]">
                {person.isModerator
                  ? copy.moderator
                  : person.presenter
                    ? `${copy.studentBadge} · ${copy.presenterBadge}`
                    : person.role === 'teacher'
                      ? copy.teacherBadge
                      : copy.studentBadge}
              </p>
            </div>

            {person.raisedHand && (
              <Hand className="sabeel-breathe w-4 h-4 text-[var(--meet-accent-text)]" aria-label={copy.handRaised} />
            )}

            {isTeacher && !person.isLocal && (
              <div className="flex items-center gap-1">
                {onGrantPresenter && !person.isModerator && (
                  person.presenter && onRevokePresenter ? (
                    <button
                      type="button"
                      onClick={() => onRevokePresenter(person.id)}
                      aria-label={`${copy.revokePresenter}: ${person.displayName}`}
                      title={copy.revokePresenter}
                      className="sabeel-tap sabeel-badge-pop rounded-lg p-1.5 text-[var(--meet-accent-text)] hover:bg-[var(--meet-accent-wash)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--meet-accent-text)] cursor-pointer"
                    >
                      <MonitorOff className="w-4 h-4" />
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => onGrantPresenter(person.id)}
                      aria-label={`${copy.grantPresenter}: ${person.displayName}`}
                      title={copy.grantPresenter}
                      className="sabeel-tap rounded-lg p-1.5 text-[var(--meet-muted)] hover:bg-[var(--meet-accent-wash)] hover:text-[var(--meet-accent-text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--meet-accent-text)] cursor-pointer"
                    >
                      <Presentation className="w-4 h-4" />
                    </button>
                  )
                )}
                {canManageRecording && !person.isLocal && (
                  recordingApprovals[person.id] && onRevokeRecording ? (
                    <button
                      type="button"
                      onClick={() => onRevokeRecording(person.id)}
                      aria-label={`${copy.revokeRecording}: ${person.displayName}`}
                      title={copy.revokeRecording}
                      className="sabeel-tap sabeel-badge-pop rounded-lg p-1.5 text-red-300 hover:bg-red-500/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-400 cursor-pointer"
                    >
                      <Radio className="w-4 h-4" />
                    </button>
                  ) : (
                    onApproveRecording && (
                      <button
                        type="button"
                        onClick={() => onApproveRecording(person.id)}
                        aria-label={`${copy.grantRecording}: ${person.displayName}`}
                        title={copy.grantRecording}
                        className="sabeel-tap rounded-lg p-1.5 text-[var(--meet-muted)] hover:bg-[var(--meet-accent-wash)] hover:text-[var(--meet-accent-text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--meet-accent-text)] cursor-pointer"
                      >
                        <Radio className="w-4 h-4" />
                      </button>
                    )
                  )
                )}
                {person.isModerator && onRevokeModerator ? (
                  <button
                    type="button"
                    onClick={() => onRevokeModerator(person.id)}
                    aria-label={`${copy.revokeModerator}: ${person.displayName}`}
                    title={copy.revokeModerator}
                    className="sabeel-tap sabeel-badge-pop rounded-lg p-1.5 text-[var(--meet-accent-text)] hover:bg-[var(--meet-accent-wash)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--meet-accent-text)] cursor-pointer"
                  >
                    <ShieldOff className="w-4 h-4" />
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => onGrantModerator(person.id)}
                    aria-label={`${copy.grantModerator}: ${person.displayName}`}
                    title={copy.grantModerator}
                    className="sabeel-tap rounded-lg p-1.5 text-[var(--meet-muted)] hover:bg-[var(--meet-accent-wash)] hover:text-[var(--meet-accent-text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--meet-accent-text)] cursor-pointer"
                  >
                    <ShieldCheck className="w-4 h-4" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onKick(person.id)}
                  aria-label={`${copy.kick}: ${person.displayName}`}
                  title={copy.kick}
                  className="sabeel-tap rounded-lg p-1.5 text-[var(--meet-muted)] hover:bg-red-500/20 hover:text-red-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-400 cursor-pointer"
                >
                  <UserX className="w-4 h-4" />
                </button>
              </div>
            )}
          </li>
        ))}
      </ul>
    </Panel>
  );
}
