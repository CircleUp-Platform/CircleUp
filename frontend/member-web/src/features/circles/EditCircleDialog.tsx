import { useEffect, useState, type FormEvent } from 'react';
import { ApiClientError } from '../../shared/api/apiError';
import { CloseIcon } from '../../shared/components/Icons';
import { friendsApi } from '../friends/api/friendsApi';
import { groupsApi } from '../groups/api/groupsApi';
import { GroupPhotoPicker } from '../groups/components/GroupPhoto';
import type { GroupDetails } from '../groups/types';
import { invitationsApi } from '../invitations/api/invitationsApi';
import { mediaApi } from '../media/api/mediaApi';
import { fetchUsersBatch } from '../profile/api/profileApi';

export interface EditCircleDialogProps {
  open: boolean;
  group: GroupDetails;
  currentUserId: string;
  memberMap: Map<string, { name: string; avatar: string | null }>;
  onClose: () => void;
  onUpdated: (updated: GroupDetails) => void;
  onOpenAddMember?: () => void;
}

export function EditCircleDialog({
  open,
  group,
  currentUserId,
  memberMap,
  onClose,
  onUpdated,
  onOpenAddMember,
}: EditCircleDialogProps) {
  const [name, setName] = useState(group.name);
  const [description, setDescription] = useState(group.description ?? '');
  const [photoBlob, setPhotoBlob] = useState<Blob | null>(null);
  const [removePhoto, setRemovePhoto] = useState(false);

  const [friends, setFriends] = useState<Array<{ userId: string; name: string }>>([]);
  const [saving, setSaving] = useState(false);
  const [busyUserId, setBusyUserId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const myRole = group.members.find((m) => m.userId === currentUserId)?.role ?? 'MEMBER';
  const isOwner = myRole === 'OWNER';

  useEffect(() => {
    if (!open) return;
    setName(group.name);
    setDescription(group.description ?? '');
    setPhotoBlob(null);
    setRemovePhoto(false);
    setError(null);
    setNotice(null);

    let cancelled = false;
    const memberIds = new Set(group.members.map((m) => m.userId));
    friendsApi
      .listFriends(0, 50)
      .then(async (list) => {
        const candidateIds = list.map((f) => f.userId).filter((id) => id && !memberIds.has(id));
        if (candidateIds.length === 0 || cancelled) {
          if (!cancelled) setFriends([]);
          return;
        }
        const profiles = await fetchUsersBatch(candidateIds).catch(() => []);
        if (cancelled) return;
        const pMap = new Map(profiles.map((p) => [p.userId, p.fullName?.trim() || 'Friend']));
        setFriends(candidateIds.map((id) => ({ userId: id, name: pMap.get(id) || 'Friend' })));
      })
      .catch(() => {
        if (!cancelled) setFriends([]);
      });
    return () => {
      cancelled = true;
    };
  }, [open, group]);

  useEffect(() => {
    if (!open) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape' && !saving && !busyUserId) onClose();
    }
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    document.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prev;
      document.removeEventListener('keydown', onKey);
    };
  }, [open, saving, busyUserId, onClose]);

  async function handleSaveDetails(e: FormEvent) {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) {
      setError('Circle name is required.');
      return;
    }
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      let photoUrl: string | undefined;
      if (removePhoto) {
        photoUrl = '';
      } else if (photoBlob) {
        const uploaded = await mediaApi.uploadGroupPhoto(group.groupId, photoBlob);
        photoUrl = uploaded.photoUrl;
      }
      const updated = await groupsApi.updateGroup(group.groupId, {
        name: trimmed,
        description: description.trim(),
        ...(photoUrl !== undefined ? { photoUrl } : {}),
      });
      setNotice('Circle updated.');
      onUpdated(updated);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to update circle.');
    } finally {
      setSaving(false);
    }
  }

  async function handleRoleChange(userId: string, role: 'ADMIN' | 'MEMBER') {
    setBusyUserId(userId);
    setError(null);
    setNotice(null);
    try {
      await groupsApi.updateMemberRole(group.groupId, userId, role);
      const updated = await groupsApi.getGroupById(group.groupId);
      setNotice(role === 'ADMIN' ? 'Member promoted to Admin.' : 'Admin dismissed.');
      onUpdated(updated);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Could not change role.');
    } finally {
      setBusyUserId(null);
    }
  }

  async function handleRemoveMember(userId: string) {
    setBusyUserId(userId);
    setError(null);
    setNotice(null);
    try {
      await groupsApi.removeMember(group.groupId, userId);
      const updated = await groupsApi.getGroupById(group.groupId);
      setNotice('Member removed.');
      onUpdated(updated);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Could not remove member.');
    } finally {
      setBusyUserId(null);
    }
  }

  async function handleTransferOwnership(userId: string) {
    setBusyUserId(userId);
    setError(null);
    setNotice(null);
    try {
      const updated = await groupsApi.transferOwnership(group.groupId, userId);
      setNotice('Ownership transferred.');
      onUpdated(updated);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Could not transfer ownership.');
    } finally {
      setBusyUserId(null);
    }
  }

  async function handleInviteFriend(userId: string, friendName: string) {
    setBusyUserId(userId);
    setError(null);
    setNotice(null);
    try {
      await invitationsApi.createInvitation(group.groupId, { inviteeUserId: userId });
      setNotice(`Invitation sent to ${friendName}.`);
      setFriends((prev) => prev.filter((f) => f.userId !== userId));
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : `Could not invite ${friendName}.`);
    } finally {
      setBusyUserId(null);
    }
  }

  if (!open) return null;

  return (
    <div
      className="cu-dialog-backdrop"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget && !saving && !busyUserId) onClose();
      }}
    >
      <div className="cu-dialog" role="dialog" aria-modal="true" aria-labelledby="edit-circle-title">
        <header className="cu-dialog__header">
          <div>
            <h2 id="edit-circle-title" style={{ margin: 0, fontSize: '1.15rem' }}>
              Edit circle
            </h2>
            <p style={{ margin: '0.15rem 0 0', fontSize: '0.8rem', color: 'var(--cu-color-text-muted)' }}>
              Update photo, name, description, and manage members &amp; admins.
            </p>
          </div>
          <button
            type="button"
            className="cu-chat__icon-btn"
            aria-label="Close edit circle dialog"
            onClick={onClose}
            disabled={saving || Boolean(busyUserId)}
          >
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

          <form onSubmit={(e) => void handleSaveDetails(e)} style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
            <GroupPhotoPicker
              currentPhotoUrl={group.photoUrl}
              groupName={name}
              disabled={saving}
              onChange={(blob, removed) => {
                setPhotoBlob(blob);
                setRemovePhoto(removed);
              }}
            />

            <div className="cu-field">
              <label className="cu-label" htmlFor="edit-circle-name">Circle name</label>
              <input
                id="edit-circle-name"
                className="cu-input"
                value={name}
                disabled={saving}
                onChange={(e) => setName(e.target.value)}
              />
            </div>

            <div className="cu-field">
              <label className="cu-label" htmlFor="edit-circle-desc">Description</label>
              <textarea
                id="edit-circle-desc"
                className="cu-input cu-textarea"
                style={{ minHeight: '68px', height: '68px' }}
                value={description}
                disabled={saving}
                onChange={(e) => setDescription(e.target.value)}
              />
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <button type="submit" className="cu-btn cu-btn--primary cu-btn--sm" disabled={saving}>
                {saving ? 'Saving...' : 'Save changes'}
              </button>
            </div>
          </form>

          <hr style={{ border: 'none', borderTop: '1px solid var(--cu-color-border)', margin: '0.2rem 0' }} />

          <section style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem' }}>
              <strong style={{ fontSize: '0.9rem' }}>Members ({group.members.length})</strong>
              {onOpenAddMember && (
                <button
                  type="button"
                  className="cu-btn cu-btn--secondary cu-btn--sm"
                  onClick={onOpenAddMember}
                >
                  Add member
                </button>
              )}
            </div>
            <div className="cu-dialog__member-list" style={{ maxHeight: '220px' }}>
              {group.members.map((m) => {
                const info = memberMap.get(m.userId);
                const label = info?.name || 'Member';
                const isSelf = m.userId === currentUserId;
                const targetIsOwner = m.role === 'OWNER';
                const targetIsAdmin = m.role === 'ADMIN';
                const busy = busyUserId === m.userId;

                return (
                  <div
                    key={m.userId}
                    className="cu-dialog__member-row"
                    style={{ justifyContent: 'space-between', cursor: 'default', flexWrap: 'wrap' }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                      <span style={{ fontWeight: 600, fontSize: '0.86rem' }}>
                        {label}{isSelf ? ' (You)' : ''}
                      </span>
                      {targetIsOwner && (
                        <span className="cu-badge cu-badge--primary" style={{ fontSize: '0.68rem', padding: '0.1rem 0.45rem' }}>
                          Owner
                        </span>
                      )}
                      {targetIsAdmin && (
                        <span className="cu-badge" style={{ fontSize: '0.68rem', padding: '0.1rem 0.45rem' }}>
                          Admin
                        </span>
                      )}
                    </div>

                    {!isSelf && !targetIsOwner && (
                      <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap' }}>
                        {!targetIsAdmin ? (
                          <button
                            type="button"
                            className="cu-btn cu-btn--secondary cu-btn--sm"
                            disabled={busy}
                            onClick={() => void handleRoleChange(m.userId, 'ADMIN')}
                          >
                            Make admin
                          </button>
                        ) : (
                          <button
                            type="button"
                            className="cu-btn cu-btn--secondary cu-btn--sm"
                            disabled={busy}
                            onClick={() => void handleRoleChange(m.userId, 'MEMBER')}
                          >
                            Dismiss admin
                          </button>
                        )}
                        {isOwner && (
                          <button
                            type="button"
                            className="cu-btn cu-btn--ghost cu-btn--sm"
                            disabled={busy}
                            onClick={() => void handleTransferOwnership(m.userId)}
                          >
                            Make owner
                          </button>
                        )}
                        <button
                          type="button"
                          className="cu-btn cu-btn--ghost cu-btn--sm"
                          style={{ color: 'var(--cu-money-negative, #dc2626)' }}
                          disabled={busy}
                          onClick={() => void handleRemoveMember(m.userId)}
                        >
                          Remove
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </section>

          {friends.length > 0 && (
            <section style={{ display: 'flex', flexDirection: 'column', gap: '0.45rem' }}>
              <strong style={{ fontSize: '0.9rem' }}>Add friends</strong>
              <div className="cu-dialog__member-list" style={{ maxHeight: '150px' }}>
                {friends.map((f) => (
                  <div
                    key={f.userId}
                    className="cu-dialog__member-row"
                    style={{ justifyContent: 'space-between', cursor: 'default' }}
                  >
                    <span style={{ fontSize: '0.86rem', fontWeight: 500 }}>{f.name}</span>
                    <button
                      type="button"
                      className="cu-btn cu-btn--secondary cu-btn--sm"
                      disabled={busyUserId === f.userId}
                      onClick={() => void handleInviteFriend(f.userId, f.name)}
                    >
                      {busyUserId === f.userId ? 'Inviting...' : 'Invite'}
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
