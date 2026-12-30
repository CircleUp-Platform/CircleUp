import { useEffect, useMemo, useRef, useState } from 'react';
import { ApiClientError } from '../../shared/api/apiError';
import { CloseIcon } from '../../shared/components/Icons';
import { friendsApi } from '../friends/api/friendsApi';
import type { GroupDetails } from '../groups/types';
import { invitationsApi } from '../invitations/api/invitationsApi';
import { fetchUsersBatch, searchUsers, type UserSearchResult } from '../profile/api/profileApi';

export interface AddMemberDialogProps {
  open: boolean;
  group: GroupDetails;
  onClose: () => void;
  onInvited: () => void;
}

interface PendingInviteEntry {
  invitationId: string;
  userId: string;
  name: string;
}

export function AddMemberDialog({ open, group, onClose, onInvited }: AddMemberDialogProps) {
  const [tab, setTab] = useState<'friends' | 'email' | 'phone' | 'link'>('friends');
  const [friends, setFriends] = useState<Array<{ userId: string; fullName: string }>>([]);
  const [friendFilter, setFriendFilter] = useState('');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [pendingInvites, setPendingInvites] = useState<PendingInviteEntry[]>([]);

  const [emailQuery, setEmailQuery] = useState('');
  const [emailResults, setEmailResults] = useState<UserSearchResult[]>([]);
  const [emailSearching, setEmailSearching] = useState(false);
  const emailSeqRef = useRef(0);

  const [linkExpiry, setLinkExpiry] = useState(72);
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [cancellingId, setCancellingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const memberIds = useMemo(() => new Set(group.members.map((m) => m.userId)), [group.members]);
  const invitedIds = useMemo(() => new Set(pendingInvites.map((p) => p.userId)), [pendingInvites]);

  useEffect(() => {
    if (!open) return;
    setSelectedIds(new Set());
    setError(null);
    setNotice(null);

    let cancelled = false;
    friendsApi
      .listFriends(0, 50)
      .then(async (list) => {
        if (cancelled) return;
        const ids = list.map((f) => f.userId).filter(Boolean);
        if (ids.length === 0) {
          setFriends([]);
          return;
        }
        const profiles = await fetchUsersBatch(ids).catch(() => []);
        if (cancelled) return;
        const map = new Map(profiles.map((p) => [p.userId, p.fullName?.trim() || 'Friend']));
        setFriends(ids.map((id) => ({ userId: id, fullName: map.get(id) || 'Friend' })));
      })
      .catch(() => {
        if (!cancelled) setFriends([]);
      });
    return () => {
      cancelled = true;
    };
  }, [open, group.groupId]);

  // Escape key closes modal.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) onClose();
    };
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    document.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prev;
      document.removeEventListener('keydown', onKey);
    };
  }, [open, busy, onClose]);

  // Debounced partial email / name search.
  useEffect(() => {
    if (!open || tab !== 'email') return;
    const q = emailQuery.trim();
    if (q.length < 3) {
      setEmailResults([]);
      setEmailSearching(false);
      return;
    }
    const seq = ++emailSeqRef.current;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      setEmailSearching(true);
      searchUsers(q, 15, controller.signal)
        .then((res) => {
          if (!controller.signal.aborted && seq === emailSeqRef.current) {
            setEmailResults(res);
            setEmailSearching(false);
          }
        })
        .catch(() => {
          if (!controller.signal.aborted && seq === emailSeqRef.current) {
            setEmailSearching(false);
          }
        });
    }, 300);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [open, tab, emailQuery]);

  const filteredFriends = useMemo(() => {
    const q = friendFilter.trim().toLowerCase();
    if (!q) return friends;
    return friends.filter((f) => f.fullName.toLowerCase().includes(q));
  }, [friends, friendFilter]);

  function toggleSelected(userId: string) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(userId)) next.delete(userId);
      else next.add(userId);
      return next;
    });
  }

  async function sendInvite(inviteeUserId: string, label: string) {
    setError(null);
    setNotice(null);
    try {
      const inv = await invitationsApi.createInvitation(group.groupId, { inviteeUserId });
      setPendingInvites((prev) => [
        { invitationId: inv.invitationId, userId: inviteeUserId, name: label },
        ...prev.filter((p) => p.userId !== inviteeUserId),
      ]);
      setSelectedIds((prev) => {
        const next = new Set(prev);
        next.delete(inviteeUserId);
        return next;
      });
      setNotice(`Invitation sent to ${label}.`);
      onInvited();
    } catch (err) {
      const msg =
        err instanceof ApiClientError
          ? err.message
          : err instanceof Error
            ? err.message
            : 'Invitation rejected by server rules.';
      setError(`${label}: ${msg}`);
    }
  }

  async function handleInviteSelected() {
    const ids = Array.from(selectedIds);
    if (ids.length === 0 || busy) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    const failures: string[] = [];
    let sentCount = 0;

    for (const id of ids) {
      const label = friends.find((f) => f.userId === id)?.fullName || 'Member';
      try {
        const inv = await invitationsApi.createInvitation(group.groupId, { inviteeUserId: id });
        sentCount += 1;
        setPendingInvites((prev) => [
          { invitationId: inv.invitationId, userId: id, name: label },
          ...prev.filter((p) => p.userId !== id),
        ]);
      } catch (err) {
        const msg =
          err instanceof ApiClientError
            ? err.message
            : err instanceof Error
              ? err.message
              : 'Rejected by server rules.';
        failures.push(`${label}: ${msg}`);
      }
    }

    setSelectedIds(new Set());
    if (sentCount > 0) {
      setNotice(`Sent ${sentCount} ${sentCount === 1 ? 'invitation' : 'invitations'}.`);
      onInvited();
    }
    if (failures.length > 0) {
      setError(failures.join(' · '));
    }
    setBusy(false);
  }

  async function handleCancelInvite(entry: PendingInviteEntry) {
    setCancellingId(entry.invitationId);
    setError(null);
    try {
      await invitationsApi.cancelInvitation(entry.invitationId);
      setPendingInvites((prev) => prev.filter((p) => p.invitationId !== entry.invitationId));
      setNotice(`Cancelled invitation for ${entry.name}.`);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Could not cancel invitation.');
    } finally {
      setCancellingId(null);
    }
  }

  async function handleCopyLink() {
    const url = `${window.location.origin}/circles/${group.groupId}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setNotice('Circle link copied.');
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setError('Could not copy link automatically.');
    }
  }

  if (!open) return null;

  return (
    <div
      className="cu-dialog-backdrop"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) onClose();
      }}
    >
      <div className="cu-dialog" role="dialog" aria-modal="true" aria-labelledby="add-member-title">
        <header className="cu-dialog__header">
          <div>
            <h2 id="add-member-title" style={{ margin: 0, fontSize: '1.12rem' }}>
              Add member
            </h2>
            <p style={{ margin: '0.15rem 0 0', fontSize: '0.8rem', color: 'var(--cu-color-text-muted)' }}>
              Invite friends to {group.name}. Group size and age rules are checked on the server.
            </p>
          </div>
          <button type="button" className="cu-chat__icon-btn" aria-label="Close add member dialog" onClick={onClose}>
            <CloseIcon size={18} />
          </button>
        </header>

        <div className="cu-dialog__body">
          {error && (
            <div className="cu-notice cu-notice--danger" role="alert" style={{ padding: '0.6rem 0.85rem' }}>
              {error}
            </div>
          )}
          {notice && (
            <div className="cu-notice cu-notice--success" role="status" style={{ padding: '0.6rem 0.85rem' }}>
              {notice}
            </div>
          )}

          <div className="cu-dialog__tabs" role="tablist" aria-label="Invite method">
            {([
              ['friends', 'Friends'],
              ['email', 'Email'],
              ['phone', 'Phone'],
              ['link', 'Invite link'],
            ] as const).map(([key, label]) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={tab === key}
                className={`cu-dialog__tab${tab === key ? ' cu-dialog__tab--active' : ''}`}
                onClick={() => setTab(key)}
              >
                {label}
              </button>
            ))}
          </div>

          {tab === 'friends' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
              <input
                type="search"
                className="cu-input"
                style={{ height: '38px' }}
                placeholder="Search my friends..."
                value={friendFilter}
                onChange={(e) => setFriendFilter(e.target.value)}
              />
              {filteredFriends.length === 0 ? (
                <span style={{ fontSize: '0.82rem', color: 'var(--cu-color-text-muted)' }}>
                  No matching friends found.
                </span>
              ) : (
                <div className="cu-dialog__member-list">
                  {filteredFriends.map((f) => {
                    const already = memberIds.has(f.userId);
                    const invited = invitedIds.has(f.userId);
                    const checked = selectedIds.has(f.userId);
                    return (
                      <label
                        key={f.userId}
                        className="cu-dialog__member-row"
                        style={{ justifyContent: 'space-between', opacity: already ? 0.65 : 1 }}
                      >
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.5rem' }}>
                          <input
                            type="checkbox"
                            disabled={already || invited || busy}
                            checked={checked}
                            onChange={() => toggleSelected(f.userId)}
                          />
                          <span style={{ fontWeight: 600, fontSize: '0.86rem' }}>{f.fullName}</span>
                        </span>
                        {already && <span className="cu-badge cu-ov-badge">Already a member</span>}
                        {!already && invited && <span className="cu-badge cu-badge--primary cu-ov-badge">Invited</span>}
                      </label>
                    );
                  })}
                </div>
              )}

              {selectedIds.size > 0 && (
                <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                  <button
                    type="button"
                    className="cu-btn cu-btn--primary cu-btn--sm"
                    disabled={busy}
                    onClick={() => void handleInviteSelected()}
                  >
                    {busy ? 'Inviting...' : `Invite selected (${selectedIds.size})`}
                  </button>
                </div>
              )}
            </div>
          )}

          {tab === 'email' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
              <input
                type="search"
                className="cu-input"
                style={{ height: '40px' }}
                placeholder="Search by email or name (min 3 chars)..."
                value={emailQuery}
                onChange={(e) => setEmailQuery(e.target.value)}
              />
              {emailSearching && (
                <span style={{ fontSize: '0.8rem', color: 'var(--cu-color-text-muted)' }}>Searching...</span>
              )}
              {emailResults.length > 0 && (
                <div className="cu-dialog__member-list">
                  {emailResults.map((u) => {
                    const already = memberIds.has(u.userId);
                    const invited = invitedIds.has(u.userId);
                    const label = u.fullName || 'CircleUp Member';
                    return (
                      <div key={u.userId} className="cu-dialog__member-row" style={{ justifyContent: 'space-between', cursor: 'default' }}>
                        <span style={{ fontWeight: 600, fontSize: '0.86rem' }}>{label}</span>
                        {already ? (
                          <span className="cu-badge cu-ov-badge">Already a member</span>
                        ) : invited ? (
                          <span className="cu-badge cu-badge--primary cu-ov-badge">Invited</span>
                        ) : (
                          <button
                            type="button"
                            className="cu-btn cu-btn--primary cu-btn--sm"
                            disabled={busy}
                            onClick={() => void sendInvite(u.userId, label)}
                          >
                            Invite
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {tab === 'phone' && (
            <p style={{ margin: 0, fontSize: '0.82rem', color: 'var(--cu-color-text-muted)' }}>
              Phone-number invitations are not yet supported on the backend. Invite friends by selection or email instead.
            </p>
          )}

          {tab === 'link' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
              <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', flexWrap: 'wrap' }}>
                <select
                  className="cu-friends__sort"
                  aria-label="Link expiry"
                  value={linkExpiry}
                  onChange={(e) => setLinkExpiry(Number(e.target.value))}
                >
                  <option value={24}>24 hours</option>
                  <option value={72}>3 days</option>
                  <option value={168}>7 days</option>
                </select>
                <button type="button" className="cu-btn cu-btn--secondary cu-btn--sm" onClick={() => void handleCopyLink()}>
                  {copied ? 'Copied!' : 'Copy circle link'}
                </button>
              </div>
              <span style={{ fontSize: '0.78rem', color: 'var(--cu-color-text-muted)' }}>
                Note: server-side tokenised join-by-link invites are not enabled for private circles yet; only invited members can open the link.
              </span>
            </div>
          )}

          {pendingInvites.length > 0 && (
            <section style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem', marginTop: '0.4rem' }}>
              <strong style={{ fontSize: '0.86rem' }}>Pending invites ({pendingInvites.length})</strong>
              <div className="cu-dialog__member-list" style={{ maxHeight: '140px' }}>
                {pendingInvites.map((p) => (
                  <div key={p.invitationId} className="cu-dialog__member-row" style={{ justifyContent: 'space-between', cursor: 'default' }}>
                    <span style={{ fontSize: '0.84rem', fontWeight: 500 }}>{p.name}</span>
                    <button
                      type="button"
                      className="cu-btn cu-btn--ghost cu-btn--sm"
                      disabled={cancellingId === p.invitationId}
                      onClick={() => void handleCancelInvite(p)}
                    >
                      {cancellingId === p.invitationId ? 'Cancelling...' : 'Cancel'}
                    </button>
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
