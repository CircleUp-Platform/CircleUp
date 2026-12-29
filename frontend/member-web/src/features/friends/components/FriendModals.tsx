import { useEffect, useState } from 'react';
import { ApiClientError } from '../../../shared/api/apiError';
import { groupsApi } from '../../groups/api/groupsApi';
import type { GroupSummary } from '../../groups/types';
import { invitationsApi } from '../../invitations/api/invitationsApi';
import { fetchUserProfile } from '../../profile/api/profileApi';
import type { UserProfile } from '../../profile/types';
import { reportsApi } from '../../reports/api/reportsApi';
import { REPORT_REASON_OPTIONS, type ReportReason } from '../../reports/types/reportTypes';
import { CloseIcon, MessageIcon, PhoneIcon, VideoIcon } from './FriendsIcons';

function getInitials(name: string | null | undefined): string {
  const clean = (name || 'U').trim();
  const parts = clean.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return clean.slice(0, 2).toUpperCase() || 'U';
}

function ModalShell({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div
      className="cu-fmodal-backdrop"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="cu-fmodal" role="dialog" aria-modal="true" aria-label={title}>
        <div className="cu-fmodal__header">
          <h3 className="cu-fmodal__title">{title}</h3>
          <button
            type="button"
            className="cu-fmodal__close"
            onClick={onClose}
            aria-label="Close modal"
          >
            <CloseIcon size={18} />
          </button>
        </div>
        <div className="cu-fmodal__body">{children}</div>
      </div>
    </div>
  );
}

export function ConfirmActionModal({
  title,
  message,
  confirmLabel,
  danger = false,
  busy = false,
  onConfirm,
  onClose,
}: {
  title: string;
  message: string;
  confirmLabel: string;
  danger?: boolean;
  busy?: boolean;
  onConfirm: () => void;
  onClose: () => void;
}) {
  return (
    <ModalShell title={title} onClose={onClose}>
      <p className="cu-fmodal__text">{message}</p>
      <div className="cu-fmodal__footer">
        <button type="button" className="cu-btn cu-btn--secondary" disabled={busy} onClick={onClose}>
          Cancel
        </button>
        <button
          type="button"
          className={`cu-btn ${danger ? 'cu-btn--danger' : 'cu-btn--primary'}`}
          disabled={busy}
          onClick={onConfirm}
        >
          {busy ? 'Please wait...' : confirmLabel}
        </button>
      </div>
    </ModalShell>
  );
}

export function ViewProfileModal({
  userId,
  fallbackName,
  fallbackAvatar,
  online,
  mutualGroupNames,
  onMessage,
  onAudioCall,
  onVideoCall,
  onClose,
}: {
  userId: string;
  fallbackName: string;
  fallbackAvatar: string | null;
  online: boolean;
  mutualGroupNames: string[];
  onMessage: () => void;
  onAudioCall: () => void;
  onVideoCall: () => void;
  onClose: () => void;
}) {
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    fetchUserProfile(userId)
      .then((p) => {
        if (!cancelled) setProfile(p);
      })
      .catch(() => {
        // Fallback to card details
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [userId]);

  const name = profile?.fullName || fallbackName;
  const avatar = profile?.profileImage || fallbackAvatar;

  return (
    <ModalShell title="Friend Profile" onClose={onClose}>
      <div className="cu-fprofile">
        <div className="cu-fprofile__avatar-wrap">
          {avatar ? (
            <img src={avatar} alt={name} className="cu-fprofile__avatar-img" />
          ) : (
            <span className="cu-fprofile__avatar">{getInitials(name)}</span>
          )}
          <span
            className={`cu-friends__status-dot ${online ? 'cu-friends__status-dot--online' : ''}`}
            aria-label={online ? 'Online' : 'Offline'}
          />
        </div>
        <h4 className="cu-fprofile__name">{name}</h4>
        <span className="cu-fprofile__presence">{online ? 'Online now' : 'Offline'}</span>
        {loading ? (
          <p className="cu-fmodal__muted">Loading profile...</p>
        ) : (
          profile?.bio && <p className="cu-fprofile__bio">{profile.bio}</p>
        )}
        {mutualGroupNames.length > 0 && (
          <div className="cu-fprofile__groups">
            <span className="cu-fprofile__label">
              Mutual groups ({mutualGroupNames.length})
            </span>
            <div className="cu-fprofile__chips">
              {mutualGroupNames.map((gName) => (
                <span key={gName} className="cu-friends__group-pill">
                  {gName}
                </span>
              ))}
            </div>
          </div>
        )}
        <div className="cu-fprofile__actions">
          <button type="button" className="cu-btn cu-btn--primary cu-btn--sm" onClick={onMessage}>
            <MessageIcon size={16} /> Message
          </button>
          <button type="button" className="cu-btn cu-btn--secondary cu-btn--sm" onClick={onAudioCall}>
            <PhoneIcon size={16} /> Audio
          </button>
          <button type="button" className="cu-btn cu-btn--secondary cu-btn--sm" onClick={onVideoCall}>
            <VideoIcon size={16} /> Video
          </button>
        </div>
      </div>
    </ModalShell>
  );
}

export function AddToGroupModal({
  currentUserId,
  friendUserId,
  friendName,
  onSuccess,
  onClose,
}: {
  currentUserId: string;
  friendUserId: string;
  friendName: string;
  onSuccess: (msg: string) => void;
  onClose: () => void;
}) {
  const [groups, setGroups] = useState<GroupSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [invitingId, setInvitingId] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    groupsApi
      .listGroupsForMember(currentUserId)
      .then((list) => {
        if (!cancelled) setGroups(list.filter((g) => g.status !== 'ARCHIVED' && !g.archivedAt));
      })
      .catch(() => {
        if (!cancelled) setError('Unable to load your groups right now.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [currentUserId]);

  async function handleInvite(group: GroupSummary) {
    setInvitingId(group.groupId);
    setError(null);
    try {
      await invitationsApi.createInvitation(group.groupId, { inviteeUserId: friendUserId });
      onSuccess(`Invited ${friendName} to ${group.name}.`);
      onClose();
    } catch (err) {
      if (err instanceof ApiClientError && err.status === 409) {
        setError(`${friendName} is already a member or has a pending invite to ${group.name}.`);
      } else {
        setError(err instanceof Error ? err.message : 'Could not send group invitation.');
      }
    } finally {
      setInvitingId(null);
    }
  }

  return (
    <ModalShell title={`Add ${friendName} to a group`} onClose={onClose}>
      {error && <p className="cu-fmodal__error">{error}</p>}
      {loading ? (
        <p className="cu-fmodal__muted">Loading your groups...</p>
      ) : groups.length === 0 ? (
        <p className="cu-fmodal__muted">You have no active groups to invite friends to yet.</p>
      ) : (
        <ul className="cu-fgroup-list">
          {groups.map((g) => (
            <li key={g.groupId} className="cu-fgroup-list__item">
              <div className="cu-fgroup-list__info">
                <strong>{g.name}</strong>
                {g.description && <span>{g.description}</span>}
              </div>
              <button
                type="button"
                className="cu-btn cu-btn--primary cu-btn--sm"
                disabled={invitingId !== null}
                onClick={() => void handleInvite(g)}
              >
                {invitingId === g.groupId ? 'Inviting...' : 'Invite'}
              </button>
            </li>
          ))}
        </ul>
      )}
    </ModalShell>
  );
}

export function ReportUserModal({
  targetUserId,
  targetName,
  onSuccess,
  onClose,
}: {
  targetUserId: string;
  targetName: string;
  onSuccess: (msg: string) => void;
  onClose: () => void;
}) {
  const [reason, setReason] = useState<ReportReason>('HARASSMENT');
  const [description, setDescription] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      await reportsApi.createReport({
        targetType: 'USER',
        targetId: targetUserId,
        reason,
        description: description.trim() || undefined,
      });
      onSuccess(`Report submitted for ${targetName}. Our moderation team will review it.`);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to submit report right now.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <ModalShell title={`Report ${targetName}`} onClose={onClose}>
      <form className="cu-fmodal__form" onSubmit={(e) => void handleSubmit(e)}>
        <p className="cu-fmodal__muted">
          Reports are sent privately to the CircleUp moderation queue for admin review.
        </p>
        {error && <p className="cu-fmodal__error">{error}</p>}
        <label className="cu-fmodal__field">
          <span>Reason</span>
          <select
            className="cu-input"
            value={reason}
            onChange={(e) => setReason(e.target.value as ReportReason)}
          >
            {REPORT_REASON_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </label>
        <label className="cu-fmodal__field">
          <span>Details (optional)</span>
          <textarea
            className="cu-input"
            rows={3}
            maxLength={500}
            placeholder="Describe what happened..."
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
        </label>
        <div className="cu-fmodal__footer">
          <button
            type="button"
            className="cu-btn cu-btn--secondary"
            disabled={submitting}
            onClick={onClose}
          >
            Cancel
          </button>
          <button type="submit" className="cu-btn cu-btn--danger" disabled={submitting}>
            {submitting ? 'Submitting...' : 'Submit report'}
          </button>
        </div>
      </form>
    </ModalShell>
  );
}
