import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../../../app/providers/authContext';
import { ApiClientError } from '../../../shared/api/apiError';
import { callsApi } from '../../calls/api/callsApi';
import { chatApi } from '../../chat/api/chatApi';
import { groupsApi } from '../../groups/api/groupsApi';
import { fetchUsersBatch } from '../../profile/api/profileApi';
import { friendsApi } from '../api/friendsApi';
import { AddFriendModal } from '../components/AddFriendModal';
import {
  AddToGroupModal,
  ConfirmActionModal,
  ReportUserModal,
  ViewProfileModal,
} from '../components/FriendModals';
import {
  BanIcon,
  EyeIcon,
  FlagIcon,
  MessageIcon,
  MoreIcon,
  PhoneIcon,
  SearchIcon,
  StarIcon,
  UserMinusIcon,
  UserPlusIcon,
  UsersIcon,
  VideoIcon,
} from '../components/FriendsIcons';
import '../styles/friends.css';
import type {
  BlockedUser,
  FriendRequestResponse,
  FriendSummary,
  FriendshipStatusResponse,
} from '../types';

type FriendFilter = 'all' | 'online' | 'favorites';
type FriendSort = 'online_first' | 'name_asc' | 'name_desc' | 'recent';

interface SuggestionUser {
  userId: string;
  fullName: string;
  profileImage: string | null;
  sharedGroups: string[];
}

function formatFriendlyError(error: unknown, fallback: string): string {
  if (error instanceof ApiClientError) {
    switch (error.status) {
      case 401:
        return 'Your session has expired. Please sign in again.';
      case 403:
        if (error.code === 'USER_BLOCKED') {
          return 'You cannot connect with this user.';
        }
        return 'You are not allowed to perform this action.';
      case 404:
        return 'The requested user or friend request could not be found.';
      case 409:
        if (error.code === 'FRIEND_REQUEST_ALREADY_RECEIVED') {
          return 'This user has already sent you a friend request. Check your Requests section to accept it.';
        }
        if (error.code === 'FRIEND_REQUEST_ALREADY_EXISTS') {
          return 'A pending friend request already exists for this user.';
        }
        if (error.code === 'ALREADY_FRIENDS') {
          return 'You are already friends with this user.';
        }
        if (error.code === 'INVITE_EXPIRED') {
          return 'This invite link has expired or been revoked.';
        }
        return 'This request conflicts with the current friendship state.';
      case 429:
        return 'Too many requests right now. Please wait a moment and try again.';
      default:
        if (error.status >= 500) {
          return 'Friends service is temporarily unavailable. Please try again later.';
        }
        return error.message || fallback;
    }
  }
  return fallback;
}

function getInitials(name: string | null | undefined): string {
  const clean = (name || 'U').trim();
  const parts = clean.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return clean.slice(0, 2).toUpperCase() || 'U';
}

function formatRelativeTime(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const diffSec = Math.max(0, Math.floor((Date.now() - d.getTime()) / 1000));
  if (diffSec < 60) return 'just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  if (diffSec < 604800) return `${Math.floor(diffSec / 86400)}d ago`;
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

export function FriendsPage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { user } = useAuth();
  const currentUserId = user?.id ?? '';

  const [friends, setFriends] = useState<FriendSummary[]>([]);
  const [received, setReceived] = useState<FriendRequestResponse[]>([]);
  const [sent, setSent] = useState<FriendRequestResponse[]>([]);
  const [blocked, setBlocked] = useState<BlockedUser[]>([]);
  const [showSent, setShowSent] = useState(false);
  const [showBlocked, setShowBlocked] = useState(false);

  const [presence, setPresence] = useState<Record<string, boolean>>({});
  const [mutualGroupsByUserId, setMutualGroupsByUserId] = useState<Record<string, string[]>>({});
  const [suggestions, setSuggestions] = useState<SuggestionUser[]>([]);
  const [loadingSuggestions, setLoadingSuggestions] = useState(false);
  const [statusesByUserId, setStatusesByUserId] = useState<Record<string, FriendshipStatusResponse>>({});

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);

  // Filters & sort
  const [friendFilterText, setFriendFilterText] = useState('');
  const [friendFilter, setFriendFilter] = useState<FriendFilter>('all');
  const [friendSort, setFriendSort] = useState<FriendSort>('online_first');

  // Menus & modals
  const [openMenuUserId, setOpenMenuUserId] = useState<string | null>(null);
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [confirmState, setConfirmState] = useState<{
    kind: 'unfriend' | 'block';
    userId: string;
    name: string;
  } | null>(null);
  const [profileModalUser, setProfileModalUser] = useState<FriendSummary | null>(null);
  const [groupModalUser, setGroupModalUser] = useState<{ userId: string; name: string } | null>(null);
  const [reportModalUser, setReportModalUser] = useState<{ userId: string; name: string } | null>(null);

  const requestsSectionRef = useRef<HTMLElement | null>(null);
  const pendingInviteToken = searchParams.get('invite');

  // Support old tab links (?tab=find, ?tab=requests, ?tab=friends)
  useEffect(() => {
    const tabParam = searchParams.get('tab');
    if (tabParam === 'find' || tabParam === 'requests') {
      const next = new URLSearchParams(searchParams);
      next.delete('tab');
      const timer = window.setTimeout(() => {
        if (tabParam === 'find') {
          setAddModalOpen(true);
        } else {
          setShowSent(true);
          requestsSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
        setSearchParams(next, { replace: true });
      }, 100);
      return () => window.clearTimeout(timer);
    }
  }, [searchParams, setSearchParams]);

  const showToast = useCallback((message: string) => {
    setToast(message);
    if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
      toastTimerRef.current = null;
    }, 3000);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    };
  }, []);

  const loadPresence = useCallback(async (friendList: FriendSummary[]) => {
    if (friendList.length === 0) {
      setPresence({});
      return;
    }
    try {
      const res = await chatApi.getPresence(friendList.map((f) => f.userId));
      setPresence(res.online ?? {});
    } catch {
      // Presence is best-effort
    }
  }, []);

  const refreshAll = useCallback(async () => {
    try {
      const [friendsList, receivedList, sentList, blockedList] = await Promise.all([
        friendsApi.listFriends(0, 50),
        friendsApi.listReceived(0, 50),
        friendsApi.listSent(0, 50),
        friendsApi.listBlocked().catch(() => [] as BlockedUser[]),
      ]);
      setFriends(friendsList);
      setReceived(receivedList);
      setSent(sentList);
      setBlocked(blockedList);
      void loadPresence(friendsList);
    } catch (err) {
      setError(formatFriendlyError(err, 'Unable to load friends right now.'));
    } finally {
      setLoading(false);
    }
  }, [loadPresence]);

  useEffect(() => {
    const initialRefresh = window.setTimeout(() => void refreshAll(), 0);
    const interval = window.setInterval(() => {
      if (document.visibilityState === 'visible') void refreshAll();
    }, 10_000);
    const onVisibility = () => {
      if (document.visibilityState === 'visible') void refreshAll();
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.clearTimeout(initialRefresh);
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [refreshAll]);

  // Load mutual groups & "People you may know" from shared groups
  useEffect(() => {
    if (!currentUserId) return;
    let cancelled = false;
    const loadSuggestions = () => {
      setLoadingSuggestions(true);
      void (async () => {
        try {
          const myGroups = await groupsApi.listGroupsForMember(currentUserId);
          const activeGroups = myGroups
            .filter((g) => g.status !== 'ARCHIVED' && !g.archivedAt)
            .slice(0, 12);
          const memberResults = await Promise.allSettled(
            activeGroups.map(async (g) => ({
              groupName: g.name,
              members: await groupsApi.listMembers(g.groupId),
            })),
          );
          if (cancelled) return;
          const groupsMap: Record<string, string[]> = {};
          const candidateIds = new Set<string>();
          for (const r of memberResults) {
            if (r.status !== 'fulfilled') continue;
            const { groupName, members } = r.value;
            for (const m of members) {
              if (!m.userId || m.userId === currentUserId) continue;
              if (!groupsMap[m.userId]) groupsMap[m.userId] = [];
              if (!groupsMap[m.userId].includes(groupName)) groupsMap[m.userId].push(groupName);
              candidateIds.add(m.userId);
            }
          }
          setMutualGroupsByUserId(groupsMap);

          if (candidateIds.size > 0) {
            const profiles = await fetchUsersBatch(Array.from(candidateIds)).catch(() => []);
            if (cancelled) return;
            const profileById = new Map(profiles.map((p) => [p.userId, p]));
            setSuggestions(
              Array.from(candidateIds).map((uid) => {
                const p = profileById.get(uid);
                return {
                  userId: uid,
                  fullName: p?.fullName || 'CircleUp Member',
                  profileImage: p?.profileImage ?? null,
                  sharedGroups: groupsMap[uid] ?? [],
                };
              }),
            );
          } else {
            setSuggestions([]);
          }
        } catch {
          // best-effort
        } finally {
          if (!cancelled) setLoadingSuggestions(false);
        }
      })();
    };
    const timer = window.setTimeout(loadSuggestions, 0);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [currentUserId]);

  useEffect(() => {
    if (!openMenuUserId) return;
    const onDocClick = () => setOpenMenuUserId(null);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenMenuUserId(null);
    };
    window.addEventListener('click', onDocClick);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('click', onDocClick);
      window.removeEventListener('keydown', onKey);
    };
  }, [openMenuUserId]);

  async function handleStartCall(userId: string, callType: 'AUDIO' | 'VIDEO') {
    if (busyKey) return;
    setBusyKey(`call:${userId}:${callType}`);
    setError(null);
    try {
      const conv = await chatApi.createOrGetDirect(userId);
      const started = await callsApi.startCall({ conversationId: conv.conversationId, callType });
      navigate('/calls', { state: { activeCall: started, returnToChatId: conv.conversationId } });
    } catch (err) {
      setError(formatFriendlyError(err, 'Could not start the call right now.'));
    } finally {
      setBusyKey(null);
    }
  }

  async function handleToggleFavorite(friend: FriendSummary) {
    const nextFav = !friend.favorite;
    setBusyKey(`fav:${friend.userId}`);
    setError(null);
    try {
      await friendsApi.setFavorite(friend.userId, nextFav);
      setFriends((prev) =>
        prev.map((f) => (f.userId === friend.userId ? { ...f, favorite: nextFav } : f)),
      );
      showToast(nextFav ? 'Added to favorites.' : 'Removed from favorites.');
    } catch (err) {
      setError(formatFriendlyError(err, 'Could not update favorite status.'));
    } finally {
      setBusyKey(null);
    }
  }

  async function handleSendRequest(userId: string) {
    if (busyKey) return;
    setBusyKey(`send:${userId}`);
    setError(null);
    try {
      const created = await friendsApi.sendRequest(userId);
      setStatusesByUserId((prev) => ({
        ...prev,
        [userId]: { userId, status: 'REQUEST_SENT', pendingRequestId: created.requestId },
      }));
      showToast('Friend request sent.');
      await refreshAll();
    } catch (err) {
      setError(formatFriendlyError(err, 'Could not send friend request.'));
    } finally {
      setBusyKey(null);
    }
  }

  async function handleAcceptRequest(requestId: string, counterpartUserId?: string) {
    if (busyKey) return;
    setBusyKey(`accept:${requestId}`);
    setError(null);
    try {
      await friendsApi.acceptRequest(requestId);
      if (counterpartUserId) {
        setStatusesByUserId((prev) => ({
          ...prev,
          [counterpartUserId]: { userId: counterpartUserId, status: 'FRIENDS', pendingRequestId: null },
        }));
      }
      showToast('Friend request accepted.');
      await refreshAll();
    } catch (err) {
      setError(formatFriendlyError(err, 'Could not accept friend request.'));
    } finally {
      setBusyKey(null);
    }
  }

  async function handleRejectRequest(requestId: string, counterpartUserId?: string) {
    if (busyKey) return;
    setBusyKey(`reject:${requestId}`);
    setError(null);
    try {
      await friendsApi.rejectRequest(requestId);
      if (counterpartUserId) {
        setStatusesByUserId((prev) => ({
          ...prev,
          [counterpartUserId]: { userId: counterpartUserId, status: 'NONE', pendingRequestId: null },
        }));
      }
      showToast('Friend request declined.');
      await refreshAll();
    } catch (err) {
      setError(formatFriendlyError(err, 'Could not decline friend request.'));
    } finally {
      setBusyKey(null);
    }
  }

  async function handleCancelRequest(requestId: string, counterpartUserId?: string) {
    if (busyKey) return;
    setBusyKey(`cancel:${requestId}`);
    setError(null);
    try {
      await friendsApi.cancelRequest(requestId);
      if (counterpartUserId) {
        setStatusesByUserId((prev) => ({
          ...prev,
          [counterpartUserId]: { userId: counterpartUserId, status: 'NONE', pendingRequestId: null },
        }));
      }
      showToast('Friend request cancelled.');
      await refreshAll();
    } catch (err) {
      setError(formatFriendlyError(err, 'Could not cancel friend request.'));
    } finally {
      setBusyKey(null);
    }
  }

  async function handleConfirmModalAction() {
    if (!confirmState) return;
    const { kind, userId, name } = confirmState;
    setBusyKey(`${kind}:${userId}`);
    setError(null);
    try {
      if (kind === 'unfriend') {
        await friendsApi.unfriend(userId);
        showToast(`Removed ${name}.`);
      } else {
        await friendsApi.blockUser(userId);
        showToast(`Blocked ${name}.`);
      }
      setStatusesByUserId((prev) => ({
        ...prev,
        [userId]: { userId, status: 'NONE', pendingRequestId: null },
      }));
      setConfirmState(null);
      await refreshAll();
    } catch (err) {
      setError(formatFriendlyError(err, `Could not ${kind} user.`));
    } finally {
      setBusyKey(null);
    }
  }

  async function handleUnblock(userId: string) {
    setBusyKey(`unblock:${userId}`);
    setError(null);
    try {
      await friendsApi.unblockUser(userId);
      showToast('User unblocked.');
      await refreshAll();
    } catch (err) {
      setError(formatFriendlyError(err, 'Could not unblock user.'));
    } finally {
      setBusyKey(null);
    }
  }

  async function handleAcceptPendingInvite() {
    if (!pendingInviteToken) return;
    setBusyKey('accept-invite');
    setError(null);
    try {
      const res = await friendsApi.acceptInviteLink(pendingInviteToken);
      const next = new URLSearchParams(searchParams);
      next.delete('invite');
      setSearchParams(next, { replace: true });
      showToast(
        res.status === 'FRIENDS' || res.status === 'ALREADY_FRIENDS'
          ? `Connected with ${res.inviterFullName || 'this member'}.`
          : `Friend request sent to ${res.inviterFullName || 'this member'}.`,
      );
      await refreshAll();
    } catch (err) {
      setError(formatFriendlyError(err, 'Could not accept invite link.'));
    } finally {
      setBusyKey(null);
    }
  }

  const onlineCount = useMemo(
    () => friends.filter((f) => presence[f.userId]).length,
    [friends, presence],
  );

  const filteredFriends = useMemo(() => {
    const q = friendFilterText.trim().toLowerCase();
    const list = friends.filter((f) => {
      if (friendFilter === 'online' && !presence[f.userId]) return false;
      if (friendFilter === 'favorites' && !f.favorite) return false;
      if (q && !(f.fullName || '').toLowerCase().includes(q)) return false;
      return true;
    });
    return [...list].sort((a, b) => {
      const na = (a.fullName || '').toLowerCase();
      const nb = (b.fullName || '').toLowerCase();
      switch (friendSort) {
        case 'name_asc':
          return na.localeCompare(nb);
        case 'name_desc':
          return nb.localeCompare(na);
        case 'recent':
          return new Date(b.friendsSince).getTime() - new Date(a.friendsSince).getTime();
        case 'online_first':
        default: {
          const oa = presence[a.userId] ? 1 : 0;
          const ob = presence[b.userId] ? 1 : 0;
          if (oa !== ob) return ob - oa;
          return na.localeCompare(nb);
        }
      }
    });
  }, [friends, friendFilter, friendFilterText, friendSort, presence]);

  const peopleYouMayKnow = useMemo(() => {
    const friendIds = new Set(friends.map((f) => f.userId));
    const blockedIds = new Set(blocked.map((b) => b.userId));
    const pendingIds = new Set([
      ...received.map((r) => r.senderUserId),
      ...sent.map((r) => r.receiverUserId),
    ]);
    return suggestions
      .filter(
        (s) =>
          !friendIds.has(s.userId) &&
          !blockedIds.has(s.userId) &&
          !pendingIds.has(s.userId) &&
          statusesByUserId[s.userId]?.status !== 'FRIENDS',
      )
      .slice(0, 8);
  }, [suggestions, friends, blocked, received, sent, statusesByUserId]);

  return (
    <div className="cu-friends">
      {/* 1. Header: title, small counts, Add friend button */}
      <header className="cu-friends__top">
        <div className="cu-friends__title-group">
          <h1 className="cu-friends__title">Friends</h1>
          <div className="cu-friends__summary" aria-label="Friends summary">
            <span><strong>{friends.length}</strong> friends</span>
            <span className="cu-friends__stat-online">
              <span className="cu-friends__dot-inline" aria-hidden="true" />
              <strong>{onlineCount}</strong> online
            </span>
            {received.length > 0 && (
              <span className="cu-friends__stat-pending">
                <strong>{received.length}</strong> pending
              </span>
            )}
          </div>
        </div>
        <button
          type="button"
          className="cu-btn cu-btn--primary cu-friends__add-cta"
          onClick={() => setAddModalOpen(true)}
        >
          <UserPlusIcon size={16} /> Add friend
        </button>
      </header>

      {/* Incoming invite link banner */}
      {pendingInviteToken && (
        <div className="cu-friends__invite-banner" role="region" aria-label="Friend invite link">
          <span>You opened a CircleUp friend invite link.</span>
          <div className="cu-friends__row-actions">
            <button
              type="button"
              className="cu-btn cu-btn--primary cu-btn--sm"
              disabled={busyKey === 'accept-invite'}
              onClick={() => void handleAcceptPendingInvite()}
            >
              {busyKey === 'accept-invite' ? 'Connecting...' : 'Accept invite'}
            </button>
            <button
              type="button"
              className="cu-btn cu-btn--secondary cu-btn--sm"
              onClick={() => {
                const next = new URLSearchParams(searchParams);
                next.delete('invite');
                setSearchParams(next, { replace: true });
              }}
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {error && (
        <div className="cu-friends__error-bar" role="alert">
          <span>{error}</span>
          <button type="button" onClick={() => setError(null)} aria-label="Dismiss error">
            Dismiss
          </button>
        </div>
      )}

      {/* 2. Search bar + filter chips */}
      <div className="cu-friends__toolbar">
        <div className="cu-friends__search-box">
          <SearchIcon size={16} />
          <input
            type="search"
            placeholder="Filter your friends..."
            aria-label="Filter your friends"
            value={friendFilterText}
            onChange={(e) => setFriendFilterText(e.target.value)}
          />
        </div>
        <div className="cu-friends__pills" role="group" aria-label="Filter friends">
          {(['all', 'online', 'favorites'] as FriendFilter[]).map((f) => (
            <button
              key={f}
              type="button"
              className={`cu-friends__pill${friendFilter === f ? ' cu-friends__pill--active' : ''}`}
              onClick={() => setFriendFilter(f)}
            >
              {f === 'all' ? 'All' : f === 'online' ? 'Online' : 'Favorites'}
            </button>
          ))}
        </div>
        <select
          className="cu-friends__sort"
          aria-label="Sort friends"
          value={friendSort}
          onChange={(e) => setFriendSort(e.target.value as FriendSort)}
        >
          <option value="online_first">Online first</option>
          <option value="name_asc">Name (A–Z)</option>
          <option value="name_desc">Name (Z–A)</option>
          <option value="recent">Recently added</option>
        </select>
      </div>

      {/* Main two-column layout: Friends (+ Requests) on left, People you may know on right */}
      <div className="cu-friends__layout">
        <div className="cu-friends__main-col">
          {/* 3. Requests section: only shown when there are received requests, or collapsed Sent row */}
          {(received.length > 0 || sent.length > 0) && (
            <section
              ref={requestsSectionRef}
              className="cu-friends__section"
              aria-label="Friend requests"
            >
              {received.length > 0 && (
                <>
                  <h2 className="cu-friends__section-title">
                    Requests
                    <span
                      className="cu-friends__badge-amber"
                      aria-label={`${received.length} received requests`}
                    >
                      {received.length}
                    </span>
                  </h2>
                  <div className="cu-friends__rows">
                    {received.map((req) => {
                      const displayName = req.counterpart?.fullName || 'CircleUp Member';
                      return (
                        <article key={req.requestId} className="cu-friends__compact-row">
                          <div className="cu-friends__row-left">
                            {req.counterpart?.profileImage ? (
                              <img
                                src={req.counterpart.profileImage}
                                alt={displayName}
                                className="cu-friends__avatar-sm-img"
                              />
                            ) : (
                              <span className="cu-friends__avatar-sm" aria-hidden="true">
                                {getInitials(displayName)}
                              </span>
                            )}
                            <div className="cu-friends__row-meta">
                              <span className="cu-friends__name">{displayName}</span>
                              <span className="cu-friends__sub">
                                {formatRelativeTime(req.createdAt)}
                              </span>
                            </div>
                          </div>
                          <div className="cu-friends__row-actions">
                            <button
                              type="button"
                              className="cu-btn cu-btn--primary cu-btn--sm"
                              disabled={busyKey !== null}
                              onClick={() => void handleAcceptRequest(req.requestId, req.senderUserId)}
                            >
                              Accept
                            </button>
                            <button
                              type="button"
                              className="cu-btn cu-btn--secondary cu-btn--sm"
                              disabled={busyKey !== null}
                              onClick={() => void handleRejectRequest(req.requestId, req.senderUserId)}
                            >
                              Decline
                            </button>
                          </div>
                        </article>
                      );
                    })}
                  </div>
                </>
              )}

              {sent.length > 0 && (
                <div className="cu-friends__sent-wrap">
                  <button
                    type="button"
                    className="cu-friends__sent-toggle"
                    aria-expanded={showSent}
                    onClick={() => setShowSent((v) => !v)}
                  >
                    <span>Sent ({sent.length})</span>
                    <span className="cu-friends__chevron" aria-hidden="true">
                      {showSent ? '▾' : '▸'}
                    </span>
                  </button>
                  {showSent && (
                    <div className="cu-friends__rows">
                      {sent.map((req) => {
                        const displayName = req.counterpart?.fullName || 'CircleUp Member';
                        return (
                          <article key={req.requestId} className="cu-friends__compact-row">
                            <div className="cu-friends__row-left">
                              {req.counterpart?.profileImage ? (
                                <img
                                  src={req.counterpart.profileImage}
                                  alt={displayName}
                                  className="cu-friends__avatar-sm-img"
                                />
                              ) : (
                                <span className="cu-friends__avatar-sm" aria-hidden="true">
                                  {getInitials(displayName)}
                                </span>
                              )}
                              <div className="cu-friends__row-meta">
                                <span className="cu-friends__name">{displayName}</span>
                                <span className="cu-friends__sub">
                                  Sent {formatRelativeTime(req.createdAt)}
                                </span>
                              </div>
                            </div>
                            <button
                              type="button"
                              className="cu-btn cu-btn--secondary cu-btn--sm"
                              disabled={busyKey !== null}
                              onClick={() => void handleCancelRequest(req.requestId, req.receiverUserId)}
                            >
                              Cancel
                            </button>
                          </article>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </section>
          )}

          {/* 4. Friends list: compact 64px rows */}
          <section className="cu-friends__section" aria-label="My friends">
            {loading ? (
              <div className="cu-friends__rows">
                <div className="cu-friends__skeleton-row" aria-hidden="true" />
                <div className="cu-friends__skeleton-row" aria-hidden="true" />
                <div className="cu-friends__skeleton-row" aria-hidden="true" />
              </div>
            ) : friends.length === 0 ? (
              <p className="cu-friends__inline-empty">
                No friends yet. Click <strong>Add friend</strong> to search or share an invite link.
              </p>
            ) : filteredFriends.length === 0 ? (
              <p className="cu-friends__inline-empty">
                No friends match this filter.{' '}
                <button
                  type="button"
                  className="cu-friends__link-btn"
                  onClick={() => {
                    setFriendFilter('all');
                    setFriendFilterText('');
                  }}
                >
                  Clear filter
                </button>
              </p>
            ) : (
              <div className="cu-friends__rows">
                {filteredFriends.map((friend) => {
                  const displayName = friend.fullName || 'CircleUp Member';
                  const isOnline = Boolean(presence[friend.userId]);
                  const mutualCount = mutualGroupsByUserId[friend.userId]?.length ?? 0;
                  const menuOpen = openMenuUserId === friend.userId;

                  return (
                    <article key={friend.userId} className="cu-friends__friend-row">
                      <div className="cu-friends__row-left">
                        <div className="cu-friends__avatar-wrap">
                          {friend.profileImage ? (
                            <img
                              src={friend.profileImage}
                              alt={displayName}
                              className="cu-friends__avatar-img"
                            />
                          ) : (
                            <span className="cu-friends__avatar" aria-hidden="true">
                              {getInitials(displayName)}
                            </span>
                          )}
                          <span
                            className={`cu-friends__status-dot${isOnline ? ' cu-friends__status-dot--online' : ''}`}
                            title={isOnline ? 'Online' : 'Offline'}
                          />
                        </div>
                        <div className="cu-friends__row-meta">
                          <div className="cu-friends__name-row">
                            <span className="cu-friends__name">{displayName}</span>
                            {friend.favorite && (
                              <span className="cu-friends__fav-star" title="Favorite" aria-label="Favorite">
                                <StarIcon size={13} filled />
                              </span>
                            )}
                          </div>
                          <span className={`cu-friends__sub${isOnline ? ' cu-friends__sub--online' : ''}`}>
                            {isOnline ? 'Online' : 'Offline'}
                            {mutualCount > 0
                              ? ` · ${mutualCount} mutual ${mutualCount === 1 ? 'group' : 'groups'}`
                              : ''}
                          </span>
                        </div>
                      </div>

                      <div className="cu-friends__row-actions">
                        <button
                          type="button"
                          className="cu-friends__icon-btn cu-friends__icon-btn--teal"
                          aria-label={`Message ${displayName}`}
                          title="Message"
                          onClick={() => navigate(`/chat?directUserId=${encodeURIComponent(friend.userId)}`)}
                        >
                          <MessageIcon size={17} />
                        </button>
                        <button
                          type="button"
                          className="cu-friends__icon-btn"
                          aria-label={`Audio call ${displayName}`}
                          title="Audio call"
                          disabled={busyKey !== null}
                          onClick={() => void handleStartCall(friend.userId, 'AUDIO')}
                        >
                          <PhoneIcon size={17} />
                        </button>
                        <button
                          type="button"
                          className="cu-friends__icon-btn"
                          aria-label={`Video call ${displayName}`}
                          title="Video call"
                          disabled={busyKey !== null}
                          onClick={() => void handleStartCall(friend.userId, 'VIDEO')}
                        >
                          <VideoIcon size={17} />
                        </button>
                        <div className="cu-friends__menu-wrap">
                          <button
                            type="button"
                            className="cu-friends__icon-btn"
                            aria-label={`More actions for ${displayName}`}
                            aria-expanded={menuOpen}
                            onClick={(e) => {
                              e.stopPropagation();
                              setOpenMenuUserId(menuOpen ? null : friend.userId);
                            }}
                          >
                            <MoreIcon size={17} />
                          </button>
                          {menuOpen && (
                            <div
                              className="cu-friends__menu"
                              role="menu"
                              onClick={(e) => e.stopPropagation()}
                            >
                              <button
                                type="button"
                                role="menuitem"
                                onClick={() => {
                                  setOpenMenuUserId(null);
                                  setProfileModalUser(friend);
                                }}
                              >
                                <EyeIcon size={15} /> View profile
                              </button>
                              <button
                                type="button"
                                role="menuitem"
                                onClick={() => {
                                  setOpenMenuUserId(null);
                                  setGroupModalUser({ userId: friend.userId, name: displayName });
                                }}
                              >
                                <UsersIcon size={15} /> Add to group
                              </button>
                              <button
                                type="button"
                                role="menuitem"
                                onClick={() => {
                                  setOpenMenuUserId(null);
                                  void handleToggleFavorite(friend);
                                }}
                              >
                                <StarIcon size={15} filled={Boolean(friend.favorite)} />
                                {friend.favorite ? 'Remove favorite' : 'Favorite'}
                              </button>
                              <hr />
                              <button
                                type="button"
                                role="menuitem"
                                onClick={() => {
                                  setOpenMenuUserId(null);
                                  setConfirmState({ kind: 'unfriend', userId: friend.userId, name: displayName });
                                }}
                              >
                                <UserMinusIcon size={15} /> Unfriend
                              </button>
                              <button
                                type="button"
                                role="menuitem"
                                className="cu-friends__menu-danger"
                                onClick={() => {
                                  setOpenMenuUserId(null);
                                  setConfirmState({ kind: 'block', userId: friend.userId, name: displayName });
                                }}
                              >
                                <BanIcon size={15} /> Block
                              </button>
                              <button
                                type="button"
                                role="menuitem"
                                className="cu-friends__menu-danger"
                                onClick={() => {
                                  setOpenMenuUserId(null);
                                  setReportModalUser({ userId: friend.userId, name: displayName });
                                }}
                              >
                                <FlagIcon size={15} /> Report
                              </button>
                            </div>
                          )}
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}

            {blocked.length > 0 && (
              <div className="cu-friends__blocked">
                <button
                  type="button"
                  className="cu-friends__sent-toggle"
                  aria-expanded={showBlocked}
                  onClick={() => setShowBlocked((v) => !v)}
                >
                  <span>Blocked ({blocked.length})</span>
                  <span className="cu-friends__chevron" aria-hidden="true">
                    {showBlocked ? '▾' : '▸'}
                  </span>
                </button>
                {showBlocked && (
                  <div className="cu-friends__rows">
                    {blocked.map((b) => (
                      <div key={b.userId} className="cu-friends__compact-row">
                        <span className="cu-friends__name">{b.fullName || 'CircleUp Member'}</span>
                        <button
                          type="button"
                          className="cu-btn cu-btn--secondary cu-btn--sm"
                          disabled={busyKey === `unblock:${b.userId}`}
                          onClick={() => void handleUnblock(b.userId)}
                        >
                          Unblock
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </section>
        </div>

        {/* 5. Right column (below on mobile): People you may know as 56px rows */}
        <aside className="cu-friends__side-col" aria-label="People you may know">
          <h2 className="cu-friends__section-title">People you may know</h2>
          {loadingSuggestions ? (
            <div className="cu-friends__rows">
              <div className="cu-friends__skeleton-row" aria-hidden="true" />
              <div className="cu-friends__skeleton-row" aria-hidden="true" />
            </div>
          ) : peopleYouMayKnow.length === 0 ? (
            <p className="cu-friends__inline-empty">No suggestions right now.</p>
          ) : (
            <div className="cu-friends__rows">
              {peopleYouMayKnow.map((person) => {
                const status = statusesByUserId[person.userId]?.status ?? 'NONE';
                return (
                  <article key={person.userId} className="cu-friends__suggestion-row">
                    <div className="cu-friends__row-left">
                      {person.profileImage ? (
                        <img
                          src={person.profileImage}
                          alt={person.fullName}
                          className="cu-friends__avatar-sm-img"
                        />
                      ) : (
                        <span className="cu-friends__avatar-sm" aria-hidden="true">
                          {getInitials(person.fullName)}
                        </span>
                      )}
                      <div className="cu-friends__row-meta">
                        <span className="cu-friends__name">{person.fullName}</span>
                        <span className="cu-friends__sub">
                          {person.sharedGroups.length} shared{' '}
                          {person.sharedGroups.length === 1 ? 'group' : 'groups'}
                        </span>
                      </div>
                    </div>
                    {status === 'REQUEST_SENT' ? (
                      <span className="cu-friends__tag cu-friends__tag--amber">Requested</span>
                    ) : (
                      <button
                        type="button"
                        className="cu-btn cu-btn--primary cu-btn--sm"
                        disabled={busyKey !== null}
                        onClick={() => void handleSendRequest(person.userId)}
                      >
                        Add
                      </button>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </aside>
      </div>

      {/* 3-second auto-dismissing toast */}
      {toast && (
        <div className="cu-friends__toast" role="status" aria-live="polite">
          {toast}
        </div>
      )}

      {/* Add Friend Popup */}
      {addModalOpen && (
        <AddFriendModal
          statusesByUserId={statusesByUserId}
          mutualGroupsByUserId={mutualGroupsByUserId}
          busyKey={busyKey}
          onSendRequest={handleSendRequest}
          onAcceptRequest={handleAcceptRequest}
          onRejectRequest={handleRejectRequest}
          onCancelRequest={handleCancelRequest}
          onStatusesLoaded={(next) => setStatusesByUserId((prev) => ({ ...prev, ...next }))}
          onToast={showToast}
          onError={setError}
          onClose={() => setAddModalOpen(false)}
        />
      )}

      {confirmState && (
        <ConfirmActionModal
          title={confirmState.kind === 'unfriend' ? `Unfriend ${confirmState.name}?` : `Block ${confirmState.name}?`}
          message={
            confirmState.kind === 'unfriend'
              ? `Are you sure you want to remove ${confirmState.name} from your friends?`
              : `${confirmState.name} will be removed from your friends and can no longer find, message, call, or invite you.`
          }
          confirmLabel={confirmState.kind === 'unfriend' ? 'Unfriend' : 'Block'}
          danger
          busy={busyKey !== null}
          onConfirm={() => void handleConfirmModalAction()}
          onClose={() => setConfirmState(null)}
        />
      )}

      {profileModalUser && (
        <ViewProfileModal
          userId={profileModalUser.userId}
          fallbackName={profileModalUser.fullName || 'CircleUp Member'}
          fallbackAvatar={profileModalUser.profileImage}
          online={Boolean(presence[profileModalUser.userId])}
          mutualGroupNames={mutualGroupsByUserId[profileModalUser.userId] ?? []}
          onMessage={() => {
            const id = profileModalUser.userId;
            setProfileModalUser(null);
            navigate(`/chat?directUserId=${encodeURIComponent(id)}`);
          }}
          onAudioCall={() => {
            const id = profileModalUser.userId;
            setProfileModalUser(null);
            void handleStartCall(id, 'AUDIO');
          }}
          onVideoCall={() => {
            const id = profileModalUser.userId;
            setProfileModalUser(null);
            void handleStartCall(id, 'VIDEO');
          }}
          onClose={() => setProfileModalUser(null)}
        />
      )}

      {groupModalUser && currentUserId && (
        <AddToGroupModal
          currentUserId={currentUserId}
          friendUserId={groupModalUser.userId}
          friendName={groupModalUser.name}
          onSuccess={showToast}
          onClose={() => setGroupModalUser(null)}
        />
      )}

      {reportModalUser && (
        <ReportUserModal
          targetUserId={reportModalUser.userId}
          targetName={reportModalUser.name}
          onSuccess={showToast}
          onClose={() => setReportModalUser(null)}
        />
      )}
    </div>
  );
}
