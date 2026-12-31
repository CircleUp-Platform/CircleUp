import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { useAuth } from '../../app/providers/authContext';
import { ApiClientError } from '../../shared/api/apiError';
import { CloseIcon } from '../../shared/components/Icons';
import type { AccountType } from '../../shared/types/auth';
import { friendsApi } from '../friends/api/friendsApi';
import { groupsApi } from '../groups/api/groupsApi';
import { GroupPhotoPicker } from '../groups/components/GroupPhoto';
import type { GroupType } from '../groups/types';
import { invitationsApi } from '../invitations/api/invitationsApi';
import { mediaApi } from '../media/api/mediaApi';
import { fetchCurrentUserProfile, fetchUsersBatch, searchUsers } from '../profile/api/profileApi';

const NAME_MAX_LENGTH = 255;
const DESCRIPTION_MAX_LENGTH = 2000;

interface GroupTypeOption {
  value: GroupType;
  label: string;
}

function getAllowedGroupTypes(accountType?: AccountType | null): GroupTypeOption[] {
  if (accountType === 'MAJOR') {
    return [
      { value: 'COMMON', label: 'Common (All eligible members)' },
      { value: 'MAJOR_ONLY', label: 'Major Only (18+)' },
    ];
  }
  if (accountType === 'MINOR') {
    return [
      { value: 'COMMON', label: 'Common (All eligible members)' },
      { value: 'MINOR_ONLY', label: 'Minor Only (Under 18)' },
    ];
  }
  return [{ value: 'COMMON', label: 'Common (All eligible members)' }];
}

interface CandidatePerson {
  userId: string;
  fullName: string;
  email?: string;
  profileImage?: string | null;
}

export interface CreateCircleDialogProps {
  open: boolean;
  onClose: () => void;
  onCreated: (groupId: string) => void;
}

export function CreateCircleDialog({ open, onClose, onCreated }: CreateCircleDialogProps) {
  const { user } = useAuth();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [groupType, setGroupType] = useState<GroupType>('COMMON');
  const [resolvedAccountType, setResolvedAccountType] = useState<AccountType | null>(
    user?.accountType ?? null,
  );
  const [photoBlob, setPhotoBlob] = useState<Blob | null>(null);

  const [friends, setFriends] = useState<CandidatePerson[]>([]);
  const [friendsLoading, setFriendsLoading] = useState(false);
  const [friendFilter, setFriendFilter] = useState('');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [extraPeople, setExtraPeople] = useState<CandidatePerson[]>([]);

  const [memberTab, setMemberTab] = useState<'friends' | 'email' | 'phone' | 'link'>('friends');
  const [emailInput, setEmailInput] = useState('');
  const [emailLookupLoading, setEmailLookupLoading] = useState(false);
  const [emailLookupMsg, setEmailLookupMsg] = useState<string | null>(null);
  const [phoneInput, setPhoneInput] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [partialWarnings, setPartialWarnings] = useState<string[]>([]);
  const [createdGroupId, setCreatedGroupId] = useState<string | null>(null);
  const [linkCopied, setLinkCopied] = useState(false);

  // Fetch read-only accountType from /users/me only when missing from auth state.
  useEffect(() => {
    if (!open || user?.accountType) return;
    let cancelled = false;
    fetchCurrentUserProfile()
      .then((profile) => {
        if (!cancelled && (profile?.accountType === 'MAJOR' || profile?.accountType === 'MINOR')) {
          setResolvedAccountType(profile.accountType);
        }
      })
      .catch(() => {
        // Keep safe COMMON-only fallback if profile lookup is unavailable.
      });
    return () => {
      cancelled = true;
    };
  }, [open, user?.accountType]);

  const effectiveAccountType = user?.accountType ?? resolvedAccountType;
  const allowedGroupTypes = useMemo(
    () => getAllowedGroupTypes(effectiveAccountType),
    [effectiveAccountType],
  );
  const effectiveGroupType: GroupType = allowedGroupTypes.some((option) => option.value === groupType)
    ? groupType
    : 'COMMON';

  // Load accepted friends when dialog opens.
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    friendsApi
      .listFriends(0, 50)
      .then(async (list) => {
        if (cancelled) return;
        const ids = list.map((f) => f.userId).filter(Boolean);
        if (ids.length === 0) {
          setFriends([]);
          setFriendsLoading(false);
          return;
        }
        try {
          const profiles = await fetchUsersBatch(ids);
          if (cancelled) return;
          const map = new Map(profiles.map((p) => [p.userId, p]));
          setFriends(
            ids.map((id) => {
              const p = map.get(id);
              return {
                userId: id,
                fullName: p?.fullName?.trim() || 'Friend',
                email: p?.email,
                profileImage: p?.profileImage ?? null,
              };
            }),
          );
        } catch {
          if (!cancelled) {
            setFriends(ids.map((id) => ({ userId: id, fullName: 'Friend' })));
          }
        } finally {
          if (!cancelled) setFriendsLoading(false);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setFriends([]);
          setFriendsLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [open]);

  // Escape key closes modal when not submitting.
  useEffect(() => {
    if (!open) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape' && !submitting) {
        onClose();
      }
    }
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open, submitting, onClose]);

  const filteredFriends = useMemo(() => {
    const q = friendFilter.trim().toLowerCase();
    if (!q) return friends;
    return friends.filter(
      (f) =>
        f.fullName.toLowerCase().includes(q) ||
        (f.email && f.email.toLowerCase().includes(q)),
    );
  }, [friends, friendFilter]);

  const allKnownPeople = useMemo(() => {
    const map = new Map<string, CandidatePerson>();
    for (const f of friends) map.set(f.userId, f);
    for (const e of extraPeople) {
      if (!map.has(e.userId)) map.set(e.userId, e);
    }
    return map;
  }, [friends, extraPeople]);

  function toggleMember(userId: string) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(userId)) next.delete(userId);
      else next.add(userId);
      return next;
    });
  }

  async function handleEmailLookup() {
    const trimmed = emailInput.trim().toLowerCase();
    if (!trimmed || !trimmed.includes('@')) {
      setEmailLookupMsg('Enter a valid exact email address.');
      return;
    }
    setEmailLookupLoading(true);
    setEmailLookupMsg(null);
    try {
      const results = await searchUsers(trimmed, 5);
      const exact = results.find((u) => u.email?.toLowerCase() === trimmed);
      if (!exact) {
        setEmailLookupMsg('No matching CircleUp account found for that exact email.');
        return;
      }
      setExtraPeople((prev) =>
        prev.some((p) => p.userId === exact.userId)
          ? prev
          : [...prev, { userId: exact.userId, fullName: exact.fullName || trimmed, email: exact.email, profileImage: exact.profileImage }],
      );
      setSelectedIds((prev) => new Set(prev).add(exact.userId));
      setEmailInput('');
      setEmailLookupMsg(`Added ${exact.fullName || trimmed}. Note: only accepted friends can be invited to a circle.`);
    } catch (err) {
      setEmailLookupMsg(err instanceof ApiClientError ? err.message : 'Unable to search by email right now.');
    } finally {
      setEmailLookupLoading(false);
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (submitting) return;

    const trimmedName = name.trim();
    if (!trimmedName) {
      setError('Circle name is required.');
      return;
    }
    if (trimmedName.length > NAME_MAX_LENGTH) {
      setError(`Circle name must not exceed ${NAME_MAX_LENGTH} characters.`);
      return;
    }
    if (description.length > DESCRIPTION_MAX_LENGTH) {
      setError(`Description must not exceed ${DESCRIPTION_MAX_LENGTH} characters.`);
      return;
    }

    setSubmitting(true);
    setError(null);
    setPartialWarnings([]);

    try {
      const created = await groupsApi.createGroup({
        name: trimmedName,
        description: description.trim() || undefined,
        groupType: effectiveGroupType,
      });
      setCreatedGroupId(created.groupId);

      const warnings: string[] = [];

      if (photoBlob) {
        try {
          const uploaded = await mediaApi.uploadGroupPhoto(created.groupId, photoBlob);
          await groupsApi.updateGroup(created.groupId, { photoUrl: uploaded.photoUrl });
        } catch (photoErr) {
          warnings.push(
            photoErr instanceof Error
              ? `Photo could not be uploaded: ${photoErr.message}`
              : 'Photo could not be uploaded.',
          );
        }
      }

      const inviteIds = Array.from(selectedIds);
      for (const inviteeUserId of inviteIds) {
        const label = allKnownPeople.get(inviteeUserId)?.fullName || 'Member';
        try {
          await invitationsApi.createInvitation(created.groupId, { inviteeUserId });
        } catch (invErr) {
          const msg =
            invErr instanceof ApiClientError
              ? invErr.message
              : invErr instanceof Error
                ? invErr.message
                : 'Invitation rejected by server rules.';
          warnings.push(`${label}: ${msg}`);
        }
      }

      if (warnings.length > 0) {
        setPartialWarnings(warnings);
        setSubmitting(false);
        return;
      }

      setName('');
      setDescription('');
      setPhotoBlob(null);
      setSelectedIds(new Set());
      setExtraPeople([]);
      onCreated(created.groupId);
    } catch (err) {
      const message =
        err instanceof ApiClientError
          ? err.message
          : err instanceof Error
            ? err.message
            : 'Unable to create circle right now.';
      setError(message);
    } finally {
      setSubmitting(false);
    }
  }

  async function copyCircleInviteLink() {
    const targetUrl = createdGroupId
      ? `${window.location.origin}/circles/${createdGroupId}`
      : `${window.location.origin}/friends`;
    try {
      await navigator.clipboard.writeText(targetUrl);
      setLinkCopied(true);
      window.setTimeout(() => setLinkCopied(false), 2500);
    } catch {
      setLinkCopied(false);
    }
  }

  if (!open) return null;

  return (
    <div
      className="cu-dialog-backdrop"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget && !submitting) onClose();
      }}
    >
      <div
        className="cu-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="create-circle-title"
      >
        <header className="cu-dialog__header">
          <div>
            <h2 id="create-circle-title" style={{ margin: 0, fontSize: '1.15rem' }}>
              Create circle
            </h2>
            <p style={{ margin: '0.15rem 0 0', fontSize: '0.8rem', color: 'var(--cu-color-text-muted)' }}>
              Add a photo, details, and invite members. Server rules for group size and age apply.
            </p>
          </div>
          <button
            type="button"
            className="cu-chat__icon-btn"
            aria-label="Close create circle dialog"
            onClick={onClose}
            disabled={submitting}
          >
            <CloseIcon size={18} />
          </button>
        </header>

        <form className="cu-dialog__body" onSubmit={(e) => void handleSubmit(e)} noValidate>
          {error && (
            <div className="cu-notice cu-notice--danger" role="alert" style={{ padding: '0.65rem 0.85rem' }}>
              {error}
            </div>
          )}

          {partialWarnings.length > 0 && createdGroupId && (
            <div className="cu-notice cu-notice--warning" role="alert" style={{ padding: '0.75rem 0.9rem', display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
              <strong>Your circle was created, with a few notes:</strong>
              <ul style={{ margin: 0, paddingLeft: '1.2rem', fontSize: '0.84rem' }}>
                {partialWarnings.map((w, i) => (
                  <li key={i}>{w}</li>
                ))}
              </ul>
              <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '0.35rem' }}>
                <button
                  type="button"
                  className="cu-btn cu-btn--primary cu-btn--sm"
                  onClick={() => onCreated(createdGroupId)}
                >
                  Open circle
                </button>
              </div>
            </div>
          )}

          <div className="cu-field">
            <span className="cu-label">Group photo (optional)</span>
            <GroupPhotoPicker
              groupName={name}
              disabled={submitting || Boolean(createdGroupId)}
              onChange={(blob) => setPhotoBlob(blob)}
            />
          </div>

          <div className="cu-field">
            <label className="cu-label" htmlFor="create-circle-name">
              Circle name
            </label>
            <input
              id="create-circle-name"
              className="cu-input"
              placeholder="e.g. Goa Trip, Flat 4B, Study Crew"
              value={name}
              maxLength={NAME_MAX_LENGTH}
              disabled={submitting || Boolean(createdGroupId)}
              autoFocus
              onChange={(e) => setName(e.target.value)}
            />
          </div>

          <div className="cu-field">
            <label className="cu-label" htmlFor="create-circle-type">
              Group type
            </label>
            <select
              id="create-circle-type"
              className="cu-input"
              value={effectiveGroupType}
              disabled={submitting || Boolean(createdGroupId)}
              onChange={(e) => setGroupType(e.target.value as GroupType)}
            >
              {allowedGroupTypes.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
            <span style={{ fontSize: '0.78rem', color: 'var(--cu-color-text-muted)' }}>
              {effectiveAccountType === 'MAJOR'
                ? 'Major (18+) accounts can create Common or Major Only circles (max 8 members).'
                : effectiveAccountType === 'MINOR'
                  ? 'Minor (under 18) accounts can create Common or Minor Only circles (max 8 members).'
                  : 'Available types match your account classification (max 8 members).'}
            </span>
          </div>

          <div className="cu-field">
            <label className="cu-label" htmlFor="create-circle-desc">
              Description (optional)
            </label>
            <textarea
              id="create-circle-desc"
              className="cu-input cu-textarea"
              rows={2}
              style={{ minHeight: '72px', height: '72px' }}
              placeholder="What is this circle for?"
              value={description}
              maxLength={DESCRIPTION_MAX_LENGTH}
              disabled={submitting || Boolean(createdGroupId)}
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>

          <div className="cu-field" style={{ gap: '0.5rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem' }}>
              <span className="cu-label" style={{ margin: 0 }}>
                Add members {selectedIds.size > 0 ? `(${selectedIds.size} selected)` : ''}
              </span>
            </div>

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
                  aria-selected={memberTab === key}
                  className={`cu-dialog__tab${memberTab === key ? ' cu-dialog__tab--active' : ''}`}
                  onClick={() => setMemberTab(key)}
                >
                  {label}
                </button>
              ))}
            </div>

            {memberTab === 'friends' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                <input
                  type="search"
                  className="cu-input"
                  style={{ height: '38px' }}
                  placeholder="Filter friends..."
                  value={friendFilter}
                  onChange={(e) => setFriendFilter(e.target.value)}
                />
                {friendsLoading ? (
                  <span style={{ fontSize: '0.82rem', color: 'var(--cu-color-text-muted)' }}>
                    Loading friends...
                  </span>
                ) : filteredFriends.length === 0 ? (
                  <span style={{ fontSize: '0.82rem', color: 'var(--cu-color-text-muted)' }}>
                    {friends.length === 0
                      ? 'No accepted friends yet. You can still create the circle and invite friends later.'
                      : 'No friends match your filter.'}
                  </span>
                ) : (
                  <div className="cu-dialog__member-list">
                    {filteredFriends.map((f) => {
                      const checked = selectedIds.has(f.userId);
                      return (
                        <label key={f.userId} className="cu-dialog__member-row">
                          <input
                            type="checkbox"
                            checked={checked}
                            disabled={submitting || Boolean(createdGroupId)}
                            onChange={() => toggleMember(f.userId)}
                          />
                          <span style={{ fontWeight: 600, fontSize: '0.88rem' }}>{f.fullName}</span>
                        </label>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {memberTab === 'email' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.45rem' }}>
                <div style={{ display: 'flex', gap: '0.5rem' }}>
                  <input
                    type="email"
                    className="cu-input"
                    style={{ height: '40px', flex: 1 }}
                    placeholder="Enter exact email address"
                    value={emailInput}
                    disabled={submitting || Boolean(createdGroupId)}
                    onChange={(e) => setEmailInput(e.target.value)}
                  />
                  <button
                    type="button"
                    className="cu-btn cu-btn--secondary cu-btn--sm"
                    disabled={emailLookupLoading || submitting || Boolean(createdGroupId)}
                    onClick={() => void handleEmailLookup()}
                  >
                    {emailLookupLoading ? 'Searching...' : 'Add'}
                  </button>
                </div>
                {emailLookupMsg && (
                  <span style={{ fontSize: '0.8rem', color: 'var(--cu-color-text-muted)' }}>
                    {emailLookupMsg}
                  </span>
                )}
              </div>
            )}

            {memberTab === 'phone' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.45rem' }}>
                <input
                  type="tel"
                  className="cu-input"
                  style={{ height: '40px' }}
                  placeholder="Enter phone number"
                  value={phoneInput}
                  disabled
                  onChange={(e) => setPhoneInput(e.target.value)}
                />
                <span style={{ fontSize: '0.8rem', color: 'var(--cu-color-text-muted)' }}>
                  Phone-number lookup isn&apos;t supported by the server yet. Invite friends by selection or exact email, or share a friend invite link from the Friends page.
                </span>
              </div>
            )}

            {memberTab === 'link' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                <span style={{ fontSize: '0.82rem', color: 'var(--cu-color-text-muted)' }}>
                  {createdGroupId
                    ? 'Share this circle link with accepted friends (membership is still verified on the server).'
                    : 'Direct join-by-link tokens are not enabled for private circles yet. Create the circle first, then invite accepted friends, or copy your friend invite link from Friends.'}
                </span>
                <button
                  type="button"
                  className="cu-btn cu-btn--secondary cu-btn--sm"
                  style={{ alignSelf: 'flex-start' }}
                  onClick={() => void copyCircleInviteLink()}
                >
                  {linkCopied ? 'Copied!' : createdGroupId ? 'Copy circle link' : 'Copy Friends link'}
                </button>
              </div>
            )}

            {selectedIds.size > 0 && (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.35rem', marginTop: '0.2rem' }}>
                {Array.from(selectedIds).map((id) => {
                  const p = allKnownPeople.get(id);
                  return (
                    <button
                      key={id}
                      type="button"
                      className="cu-badge cu-badge--primary"
                      style={{ cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '0.3rem', padding: '0.2rem 0.55rem' }}
                      onClick={() => toggleMember(id)}
                      title="Remove"
                    >
                      <span>{p?.fullName || 'Member'}</span>
                      <span aria-hidden="true">×</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <footer className="cu-dialog__footer">
            <button
              type="button"
              className="cu-btn cu-btn--ghost"
              onClick={onClose}
              disabled={submitting}
            >
              Cancel
            </button>
            {!createdGroupId && (
              <button
                type="submit"
                className="cu-btn cu-btn--primary"
                disabled={submitting}
              >
                {submitting ? 'Creating...' : 'Create circle'}
              </button>
            )}
          </footer>
        </form>
      </div>
    </div>
  );
}
