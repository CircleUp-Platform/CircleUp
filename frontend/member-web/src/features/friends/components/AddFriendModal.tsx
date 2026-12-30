import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiClientError } from '../../../shared/api/apiError';
import { searchUsers, type UserSearchResult } from '../../profile/api/profileApi';
import { friendsApi } from '../api/friendsApi';
import type { FriendInviteLink, FriendshipStatusResponse } from '../types';
import {
  CheckIcon,
  CloseIcon,
  CopyIcon,
  LinkIcon,
  RefreshIcon,
  SearchIcon,
  TrashIcon,
  UserPlusIcon,
} from './FriendsIcons';
import { QrCodeSvg } from './QrCodeSvg';

function getInitials(name: string | null | undefined): string {
  const clean = (name || 'U').trim();
  const parts = clean.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return clean.slice(0, 2).toUpperCase() || 'U';
}

function formatExpiry(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const diffMs = d.getTime() - Date.now();
  if (diffMs <= 0) return 'Expired';
  const hrs = Math.floor(diffMs / 3600000);
  if (hrs < 1) return `Expires in ${Math.max(1, Math.floor(diffMs / 60000))}m`;
  if (hrs < 24) return `Expires in ${hrs}h`;
  return `Expires in ${Math.floor(hrs / 24)}d`;
}

function formatSearchError(error: unknown): string {
  if (error instanceof ApiClientError) {
    if (error.status === 401) return 'Your session has expired. Please sign in again.';
    if (error.status === 429) return 'Too many requests right now. Please wait a moment and try again.';
    return error.message || 'Unable to search users right now.';
  }
  return 'Unable to search users right now.';
}

export function AddFriendModal({
  statusesByUserId,
  mutualGroupsByUserId,
  busyKey,
  onSendRequest,
  onAcceptRequest,
  onRejectRequest,
  onCancelRequest,
  onStatusesLoaded,
  onToast,
  onError,
  onClose,
}: {
  statusesByUserId: Record<string, FriendshipStatusResponse>;
  mutualGroupsByUserId: Record<string, string[]>;
  busyKey: string | null;
  onSendRequest: (userId: string) => Promise<void>;
  onAcceptRequest: (requestId: string, counterpartUserId?: string) => Promise<void>;
  onRejectRequest: (requestId: string, counterpartUserId?: string) => Promise<void>;
  onCancelRequest: (requestId: string, counterpartUserId?: string) => Promise<void>;
  onStatusesLoaded: (next: Record<string, FriendshipStatusResponse>) => void;
  onToast: (message: string) => void;
  onError: (message: string) => void;
  onClose: () => void;
}) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const requestSeqRef = useRef(0);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<UserSearchResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [attempted, setAttempted] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const queryValidationError =
    query.trim().length > 0 && query.trim().length < 3
      ? 'Enter at least 3 characters for name search, or type an exact email.'
      : null;

  const [inviteLinks, setInviteLinks] = useState<FriendInviteLink[]>([]);
  const [activeInviteUrl, setActiveInviteUrl] = useState<string | null>(null);
  const [activeInviteExpiry, setActiveInviteExpiry] = useState<string | null>(null);
  const [ttlHours, setTtlHours] = useState(72);
  const [copied, setCopied] = useState(false);
  const [inviteBusy, setInviteBusy] = useState<string | null>(null);

  useEffect(() => {
    inputRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  useEffect(() => {
    friendsApi
      .listInviteLinks()
      .then((list) => setInviteLinks(list.filter((l) => !l.revoked)))
      .catch(() => {
        // best-effort
      });
  }, []);

  const fetchStatuses = useCallback(
    async (userIds: string[]) => {
      if (userIds.length === 0) return;
      const settled = await Promise.allSettled(
        userIds.map(async (uid) => ({
          userId: uid,
          status: await friendsApi.getStatus(uid),
        })),
      );
      const next: Record<string, FriendshipStatusResponse> = {};
      for (const item of settled) {
        if (item.status === 'fulfilled') next[item.value.userId] = item.value.status;
      }
      onStatusesLoaded(next);
    },
    [onStatusesLoaded],
  );

  // Debounced search-as-you-type (300ms, AbortController + sequence guard to avoid flicker/stale results)
  useEffect(() => {
    const q = query.trim();
    if (q.length < 3) return;

    const seq = ++requestSeqRef.current;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      setSearching(true);
      void (async () => {
        try {
          const found = await searchUsers(q, 20, controller.signal);
          if (controller.signal.aborted || seq !== requestSeqRef.current) return;
          setResults(found);
          setAttempted(true);
          setSearching(false);
          // Fetch friendship statuses without blocking or flashing the result cards.
          void fetchStatuses(found.map((u) => u.userId));
        } catch (err) {
          if (controller.signal.aborted || seq !== requestSeqRef.current) return;
          if (err && typeof err === 'object' && 'name' in err && (err.name === 'CanceledError' || err.name === 'AbortError')) {
            return;
          }
          setResults([]);
          setAttempted(true);
          setSearchError(formatSearchError(err));
          setSearching(false);
        }
      })();
    }, 300);

    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [query, fetchStatuses]);

  const handleQueryChange = (nextQuery: string) => {
    setQuery(nextQuery);
    setSearchError(null);
    if (nextQuery.trim().length === 0) {
      requestSeqRef.current += 1;
      setResults([]);
      setSearching(false);
      setAttempted(false);
    }
  };

  async function handleGenerateInvite() {
    setInviteBusy('create');
    try {
      const created = await friendsApi.createInviteLink(ttlHours);
      if (created.token) {
        setActiveInviteUrl(
          `${window.location.origin}/friends?invite=${encodeURIComponent(created.token)}`,
        );
        setActiveInviteExpiry(created.expiresAt);
      }
      setInviteLinks((prev) => [created, ...prev.filter((l) => l.inviteId !== created.inviteId)]);
      onToast('Invite link generated.');
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Could not generate invite link.');
    } finally {
      setInviteBusy(null);
    }
  }

  async function handleRevokeInvite(inviteId: string) {
    setInviteBusy(`revoke:${inviteId}`);
    try {
      await friendsApi.revokeInviteLink(inviteId);
      setInviteLinks((prev) => prev.filter((l) => l.inviteId !== inviteId));
      setActiveInviteUrl(null);
      setActiveInviteExpiry(null);
      onToast('Invite link revoked.');
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Could not revoke invite link.');
    } finally {
      setInviteBusy(null);
    }
  }

  async function handleCopy() {
    if (!activeInviteUrl) return;
    try {
      await navigator.clipboard.writeText(activeInviteUrl);
      setCopied(true);
      onToast('Invite link copied.');
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      onError('Could not copy link automatically. Please copy it manually.');
    }
  }

  return (
    <div
      className="cu-fmodal-backdrop"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="cu-fmodal cu-fmodal--wide" role="dialog" aria-modal="true" aria-label="Add friend">
        <div className="cu-fmodal__header">
          <h3 className="cu-fmodal__title">Add friend</h3>
          <button type="button" className="cu-fmodal__close" onClick={onClose} aria-label="Close modal">
            <CloseIcon size={18} />
          </button>
        </div>

        <div className="cu-fmodal__body cu-fadd">
          {/* Search at top */}
          <div className="cu-fadd__search-section">
            <div className="cu-friends__search-box">
              <SearchIcon size={17} />
              <input
                ref={inputRef}
                type="search"
                aria-label="Search by name, email, or user ID"
                placeholder="Search by name, email, or user ID..."
                value={query}
                onChange={(e) => handleQueryChange(e.target.value)}
              />
            </div>
            <p className="cu-friends__privacy-note">
              Search by name, email (partial allowed), or user ID (min 3 characters). Non-friends&apos; emails are never shown.
            </p>

            {(searchError || queryValidationError) && (
              <p className="cu-fmodal__error">{searchError || queryValidationError}</p>
            )}

            {searching && results.length === 0 && (
              <div className="cu-fadd__results">
                <div className="cu-friends__skeleton-row" aria-hidden="true" />
                <div className="cu-friends__skeleton-row" aria-hidden="true" />
              </div>
            )}

            {searching && results.length > 0 && (
              <p className="cu-friends__privacy-note" role="status" aria-live="polite" style={{ margin: 0 }}>
                Updating results...
              </p>
            )}

            {!searching && attempted && results.length === 0 && !searchError && !queryValidationError && (
              <p className="cu-friends__inline-empty">No results found.</p>
            )}

            {results.length > 0 && (
              <div className="cu-fadd__results" style={searching ? { opacity: 0.72, transition: 'opacity 150ms ease' } : undefined}>
                {results.map((u) => {
                  const displayName = u.fullName || 'CircleUp Member';
                  const rel = statusesByUserId[u.userId];
                  const status = rel?.status ?? 'NONE';
                  const pendingId = rel?.pendingRequestId ?? null;
                  const mutualCount = mutualGroupsByUserId[u.userId]?.length ?? 0;

                  return (
                    <div key={u.userId} className="cu-friends__compact-row">
                      <div className="cu-friends__row-left">
                        {u.profileImage ? (
                          <img src={u.profileImage} alt={displayName} className="cu-friends__avatar-sm-img" />
                        ) : (
                          <span className="cu-friends__avatar-sm" aria-hidden="true">
                            {getInitials(displayName)}
                          </span>
                        )}
                        <div className="cu-friends__row-meta">
                          <span className="cu-friends__name">{displayName}</span>
                          <span className="cu-friends__sub">
                            {mutualCount > 0
                              ? `${mutualCount} mutual ${mutualCount === 1 ? 'group' : 'groups'}`
                              : 'CircleUp member'}
                          </span>
                        </div>
                      </div>
                      <div className="cu-friends__row-actions">
                        {status === 'NONE' && (
                          <button
                            type="button"
                            className="cu-btn cu-btn--primary cu-btn--sm"
                            disabled={busyKey !== null}
                            onClick={() => void onSendRequest(u.userId)}
                          >
                            <UserPlusIcon size={14} /> Add
                          </button>
                        )}
                        {status === 'REQUEST_SENT' && (
                          <>
                            <span className="cu-friends__tag cu-friends__tag--amber">Requested</span>
                            {pendingId && (
                              <button
                                type="button"
                                className="cu-btn cu-btn--secondary cu-btn--sm"
                                disabled={busyKey !== null}
                                onClick={() => void onCancelRequest(pendingId, u.userId)}
                              >
                                Cancel
                              </button>
                            )}
                          </>
                        )}
                        {status === 'REQUEST_RECEIVED' && pendingId && (
                          <>
                            <button
                              type="button"
                              className="cu-btn cu-btn--primary cu-btn--sm"
                              disabled={busyKey !== null}
                              onClick={() => void onAcceptRequest(pendingId, u.userId)}
                            >
                              Accept
                            </button>
                            <button
                              type="button"
                              className="cu-btn cu-btn--secondary cu-btn--sm"
                              disabled={busyKey !== null}
                              onClick={() => void onRejectRequest(pendingId, u.userId)}
                            >
                              Decline
                            </button>
                          </>
                        )}
                        {status === 'FRIENDS' && (
                          <span className="cu-friends__tag cu-friends__tag--teal">
                            <CheckIcon size={13} /> Friends
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <hr className="cu-fadd__divider" />

          {/* Share invite link section */}
          <div className="cu-fadd__invite-section">
            <div className="cu-friends__invite-head">
              <LinkIcon size={16} />
              <h4>Share invite link</h4>
            </div>
            <div className="cu-fadd__invite-bar">
              <select
                className="cu-friends__sort"
                aria-label="Invite link expiry"
                value={ttlHours}
                onChange={(e) => setTtlHours(Number(e.target.value))}
              >
                <option value={24}>24 hours</option>
                <option value={72}>3 days</option>
                <option value={168}>7 days</option>
                <option value={720}>30 days</option>
              </select>
              <button
                type="button"
                className="cu-btn cu-btn--primary cu-btn--sm"
                disabled={inviteBusy === 'create'}
                onClick={() => void handleGenerateInvite()}
              >
                <RefreshIcon size={14} />
                {activeInviteUrl ? 'New link' : 'Generate link'}
              </button>
            </div>

            {activeInviteUrl && (
              <div className="cu-fadd__qr-row">
                <QrCodeSvg value={activeInviteUrl} size={132} />
                <div className="cu-fadd__qr-details">
                  {activeInviteExpiry && (
                    <span className="cu-friends__expiry">{formatExpiry(activeInviteExpiry)}</span>
                  )}
                  <div className="cu-friends__copy-row">
                    <input
                      type="text"
                      readOnly
                      value={activeInviteUrl}
                      aria-label="Generated invite link"
                    />
                    <button
                      type="button"
                      className="cu-btn cu-btn--secondary cu-btn--sm"
                      onClick={() => void handleCopy()}
                    >
                      {copied ? <CheckIcon size={14} /> : <CopyIcon size={14} />}
                      {copied ? 'Copied' : 'Copy'}
                    </button>
                  </div>
                </div>
              </div>
            )}

            {inviteLinks.length > 0 && (
              <div className="cu-friends__active-invites">
                {inviteLinks.slice(0, 4).map((l) => (
                  <div key={l.inviteId} className="cu-friends__invite-item">
                    <span>{formatExpiry(l.expiresAt)}</span>
                    <button
                      type="button"
                      className="cu-friends__icon-btn cu-friends__icon-btn--danger"
                      aria-label="Revoke invite link"
                      disabled={inviteBusy === `revoke:${l.inviteId}`}
                      onClick={() => void handleRevokeInvite(l.inviteId)}
                    >
                      <TrashIcon size={14} />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
