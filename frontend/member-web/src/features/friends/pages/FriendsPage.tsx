import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../../../app/providers/authContext';
import { ApiClientError } from '../../../shared/api/apiError';
import { EmptyState } from '../../../shared/components/EmptyState';
import { StatusNotice } from '../../../shared/components/StatusNotice';
import { callsApi } from '../../calls/api/callsApi';
import { chatApi } from '../../chat/api/chatApi';
import { groupsApi } from '../../groups/api/groupsApi';
import { fetchUsersBatch, searchUsers, type UserSearchResult } from '../../profile/api/profileApi';
import { friendsApi } from '../api/friendsApi';
import {
  AddToGroupModal,
  ConfirmActionModal,
  ReportUserModal,
  ViewProfileModal,
} from '../components/FriendModals';
import {
  BanIcon,
  CheckIcon,
  ClockIcon,
  CopyIcon,
  EyeIcon,
  FlagIcon,
  LinkIcon,
  MessageIcon,
  MoreIcon,
  PhoneIcon,
  RefreshIcon,
  SearchIcon,
  StarIcon,
  TrashIcon,
  UserMinusIcon,
  UserPlusIcon,
  UsersIcon,
  VideoIcon,
} from '../components/FriendsIcons';
import { QrCodeSvg } from '../components/QrCodeSvg';
import '../styles/friends.css';
import type {
  BlockedUser,
  FriendInviteLink,
  FriendRequestResponse,
  FriendSummary,
  FriendshipStatusResponse,
} from '../types';

type FriendsTab = 'friends' | 'requests' | 'find';
type FriendFilter = 'all' | 'online' | 'favorites';
type FriendSort = 'name_asc' | 'name_desc' | 'recent' | 'online_first';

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
          return 'This user has already sent you a friend request. Check your Received requests to accept it.';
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

function formatDate(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? ''
    : d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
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
  return formatDate(iso);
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

export function FriendsPage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { user } = useAuth();
  const currentUserId = user?.id ?? '';

  const [activeTab, setActiveTab] = useState<FriendsTab>('friends');
  const [friends, setFriends] = useState<FriendSummary[]>([]);
  const [received, setReceived] = useState<FriendRequestResponse[]>([]);
  const [sent, setSent] = useState<FriendRequestResponse[]>([]);
  const [blocked, setBlocked] = useState<BlockedUser[]>([]);
  const [showBlocked, setShowBlocked] = useState(false);

  const [presence, setPresence] = useState<Record<string, boolean>>({});
  const [mutualGroupsByUserId, setMutualGroupsByUserId] = useState<Record<string, string[]>>({});
  const [suggestions, setSuggestions] = useState<SuggestionUser[]>([]);
  const [loadingSuggestions, setLoadingSuggestions] = useState(false);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);

  // My Friends filter & sort
  const [friendFilterText, setFriendFilterText] = useState('');
  const [friendFilter, setFriendFilter] = useState<FriendFilter>('all');
  const [friendSort, setFriendSort] = useState<FriendSort>('online_first');

  // Card "..." dropdown menu
  const [openMenuUserId, setOpenMenuUserId] = useState<string | null>(null);

  // Modals
  const [confirmState, setConfirmState] = useState<{
    kind: 'unfriend' | 'block';
    userId: string;
    name: string;
  } | null>(null);
  const [profileModalUser, setProfileModalUser] = useState<FriendSummary | null>(null);
  const [groupModalUser, setGroupModalUser] = useState<{ userId: string; name: string } | null>(null);
  const [reportModalUser, setReportModalUser] = useState<{ userId: string; name: string } | null>(null);

  // Find Friends search (debounced)
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<UserSearchResult[]>([]);
  const [statusesByUserId, setStatusesByUserId] = useState<Record<string, FriendshipStatusResponse>>({});
  const [searching, setSearching] = useState(false);
  const [searchAttempted, setSearchAttempted] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);

  // Invite link & QR code
  const [inviteLinks, setInviteLinks] = useState<FriendInviteLink[]>([]);
  const [activeInviteUrl, setActiveInviteUrl] = useState<string | null>(null);
  const [activeInviteExpiry, setActiveInviteExpiry] = useState<string | null>(null);
  const [inviteTtlHours, setInviteTtlHours] = useState(72);
  const [copiedInvite, setCopiedInvite] = useState(false);
  const pendingInviteToken = searchParams.get('invite');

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

  // Initial load + live polling every 10s when tab is visible
  useEffect(() => {
    void refreshAll();
    const interval = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void refreshAll();
      }
    }, 10_000);
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        void refreshAll();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [refreshAll]);

  // Load mutual groups & "People you may know" from shared groups
  useEffect(() => {
    if (!currentUserId) return;
    let cancelled = false;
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
            if (!groupsMap[m.userId].includes(groupName)) {
              groupsMap[m.userId].push(groupName);
            }
            candidateIds.add(m.userId);
          }
        }
        setMutualGroupsByUserId(groupsMap);

        if (candidateIds.size > 0) {
          const profiles = await fetchUsersBatch(Array.from(candidateIds)).catch(() => []);
          if (cancelled) return;
          const profileById = new Map(profiles.map((p) => [p.userId, p]));
          const nextSuggestions: SuggestionUser[] = Array.from(candidateIds).map((uid) => {
            const p = profileById.get(uid);
            return {
              userId: uid,
              fullName: p?.fullName || 'CircleUp Member',
              profileImage: p?.profileImage ?? null,
              sharedGroups: groupsMap[uid] ?? [],
            };
          });
          setSuggestions(nextSuggestions);
        } else {
          setSuggestions([]);
        }
      } catch {
        // Shared groups suggestions are best-effort
      } finally {
        if (!cancelled) setLoadingSuggestions(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [currentUserId]);

  // Load existing invite links when opening Find tab
  useEffect(() => {
    if (activeTab !== 'find') return;
    friendsApi
      .listInviteLinks()
      .then((list) => setInviteLinks(list.filter((l) => !l.revoked)))
      .catch(() => {
        // ignore
      });
  }, [activeTab]);

  // Close "..." menu on outside click or Escape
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

  const refreshSearchStatuses = useCallback(async (userIds: string[]) => {
    if (userIds.length === 0) return;
    const settled = await Promise.allSettled(
      userIds.map(async (uid) => ({
        userId: uid,
        status: await friendsApi.getStatus(uid),
      })),
    );
    const next: Record<string, FriendshipStatusResponse> = {};
    for (const item of settled) {
      if (item.status === 'fulfilled') {
        next[item.value.userId] = item.value.status;
      }
    }
    setStatusesByUserId((prev) => ({ ...prev, ...next }));
  }, []);

  // Debounced search-as-you-type in Find Friends
  useEffect(() => {
    if (activeTab !== 'find') return;
    const q = searchQuery.trim();
    if (q.length === 0) {
      setSearchResults([]);
      setSearchAttempted(false);
      setSearchError(null);
      return;
    }
    if (q.length < 3) {
      setSearchResults([]);
      setSearchAttempted(false);
      setSearchError('Enter at least 3 characters for name search, or type an exact email address.');
      return;
    }
    setSearchError(null);
    let cancelled = false;
    const timer = window.setTimeout(() => {
      setSearching(true);
      void (async () => {
        try {
          const results = await searchUsers(q, 20);
          if (cancelled) return;
          setSearchResults(results);
          setSearchAttempted(true);
          await refreshSearchStatuses(results.map((u) => u.userId));
        } catch (err) {
          if (cancelled) return;
          setSearchResults([]);
          setSearchAttempted(true);
          setSearchError(formatFriendlyError(err, 'Unable to search users right now.'));
        } finally {
          if (!cancelled) setSearching(false);
        }
      })();
    }, 300);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [activeTab, searchQuery, refreshSearchStatuses]);

  function openFindFriendsAndFocus() {
    setActiveTab('find');
    window.setTimeout(() => searchInputRef.current?.focus(), 60);
  }

  async function handleStartCall(userId: string, callType: 'AUDIO' | 'VIDEO') {
    if (busyKey) return;
    setBusyKey(`call:${userId}:${callType}`);
    setError(null);
    try {
      const conv = await chatApi.createOrGetDirect(userId);
      const started = await callsApi.startCall({
        conversationId: conv.conversationId,
        callType,
      });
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
      setFeedback(nextFav ? 'Added to favorites.' : 'Removed from favorites.');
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
    setFeedback(null);
    try {
      const created = await friendsApi.sendRequest(userId);
      setStatusesByUserId((prev) => ({
        ...prev,
        [userId]: { userId, status: 'REQUEST_SENT', pendingRequestId: created.requestId },
      }));
      setFeedback('Friend request sent.');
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
    setFeedback(null);
    try {
      await friendsApi.acceptRequest(requestId);
      if (counterpartUserId) {
        setStatusesByUserId((prev) => ({
          ...prev,
          [counterpartUserId]: { userId: counterpartUserId, status: 'FRIENDS', pendingRequestId: null },
        }));
      }
      setFeedback('Friend request accepted.');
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
    setFeedback(null);
    try {
      await friendsApi.rejectRequest(requestId);
      if (counterpartUserId) {
        setStatusesByUserId((prev) => ({
          ...prev,
          [counterpartUserId]: { userId: counterpartUserId, status: 'NONE', pendingRequestId: null },
        }));
      }
      setFeedback('Friend request declined.');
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
    setFeedback(null);
    try {
      await friendsApi.cancelRequest(requestId);
      if (counterpartUserId) {
        setStatusesByUserId((prev) => ({
          ...prev,
          [counterpartUserId]: { userId: counterpartUserId, status: 'NONE', pendingRequestId: null },
        }));
      }
      setFeedback('Friend request cancelled.');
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
    setFeedback(null);
    try {
      if (kind === 'unfriend') {
        await friendsApi.unfriend(userId);
        setFeedback(`Removed ${name} from your friends.`);
      } else {
        await friendsApi.blockUser(userId);
        setFeedback(`Blocked ${name}. They can no longer find, message, call, or invite you.`);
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
      setFeedback('User unblocked.');
      await refreshAll();
    } catch (err) {
      setError(formatFriendlyError(err, 'Could not unblock user.'));
    } finally {
      setBusyKey(null);
    }
  }

  async function handleCreateInviteLink() {
    setBusyKey('create-invite');
    setError(null);
    try {
      const created = await friendsApi.createInviteLink(inviteTtlHours);
      if (created.token) {
        const url = `${window.location.origin}/friends?invite=${encodeURIComponent(created.token)}`;
        setActiveInviteUrl(url);
        setActiveInviteExpiry(created.expiresAt);
      }
      setInviteLinks((prev) => [created, ...prev.filter((l) => l.inviteId !== created.inviteId)]);
      setFeedback('Invite link generated.');
    } catch (err) {
      setError(formatFriendlyError(err, 'Could not generate invite link.'));
    } finally {
      setBusyKey(null);
    }
  }

  async function handleRevokeInviteLink(inviteId: string) {
    setBusyKey(`revoke:${inviteId}`);
    setError(null);
    try {
      await friendsApi.revokeInviteLink(inviteId);
      setInviteLinks((prev) => prev.filter((l) => l.inviteId !== inviteId));
      setActiveInviteUrl(null);
      setActiveInviteExpiry(null);
      setFeedback('Invite link revoked.');
    } catch (err) {
      setError(formatFriendlyError(err, 'Could not revoke invite link.'));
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
      const nextParams = new URLSearchParams(searchParams);
      nextParams.delete('invite');
      setSearchParams(nextParams, { replace: true });
      if (res.status === 'FRIENDS' || res.status === 'ALREADY_FRIENDS') {
        setFeedback(`You are now friends with ${res.inviterFullName || 'this member'}.`);
      } else {
        setFeedback(`Friend request sent to ${res.inviterFullName || 'this member'}.`);
      }
      await refreshAll();
    } catch (err) {
      setError(formatFriendlyError(err, 'Could not accept invite link.'));
    } finally {
      setBusyKey(null);
    }
  }

  async function handleCopyInvite() {
    if (!activeInviteUrl) return;
    try {
      await navigator.clipboard.writeText(activeInviteUrl);
      setCopiedInvite(true);
      window.setTimeout(() => setCopiedInvite(false), 2000);
    } catch {
      setError('Could not copy link automatically. Please copy it manually.');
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
      {/* Top header + summary strip */}
      <header className="cu-friends__top">
        <div>
          <h1 className="cu-friends__title">Friends</h1>
          <div className="cu-friends__summary" aria-label="Friends summary">
            <span className="cu-friends__stat">
              <strong>{friends.length}</strong> friends
            </span>
            <span className="cu-friends__stat cu-friends__stat--online">
              <span className="cu-friends__dot-inline" aria-hidden="true" />
              <strong>{onlineCount}</strong> online now
            </span>
            <span className="cu-friends__stat">
              <strong>{received.length}</strong> pending requests
            </span>
          </div>
        </div>
        <button
          type="button"
          className="cu-btn cu-btn--primary cu-friends__add-cta"
          onClick={openFindFriendsAndFocus}
        >
          <UserPlusIcon size={17} /> Add friend
        </button>
      </header>

      {/* Incoming invite link banner */}
      {pendingInviteToken && (
        <div className="cu-friends__invite-banner" role="region" aria-label="Friend invite link">
          <div>
            <strong>You opened a CircleUp friend invite link.</strong>
            <p>Accept to connect with this member.</p>
          </div>
          <div className="cu-friends__actions">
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
                const nextParams = new URLSearchParams(searchParams);
                nextParams.delete('invite');
                setSearchParams(nextParams, { replace: true });
              }}
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {error && <StatusNotice tone="danger" title="Action failed" message={error} />}
      {feedback && <StatusNotice tone="neutral" title="Updated" message={feedback} />}

      {/* Tabs with count badges (Requests badge counts RECEIVED ONLY) */}
      <div className="cu-friends__tabs" role="tablist" aria-label="Friends sections">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'friends'}
          className={`cu-friends__tab${activeTab === 'friends' ? ' cu-friends__tab--active' : ''}`}
          onClick={() => setActiveTab('friends')}
        >
          <UsersIcon size={16} />
          <span>My Friends</span>
          <span className="cu-friends__badge">{friends.length}</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'requests'}
          className={`cu-friends__tab${activeTab === 'requests' ? ' cu-friends__tab--active' : ''}`}
          onClick={() => setActiveTab('requests')}
        >
          <ClockIcon size={16} />
          <span>Requests</span>
          {received.length > 0 && (
            <span
              className="cu-friends__badge cu-friends__badge--amber"
              aria-label={`${received.length} received requests`}
            >
              {received.length}
            </span>
          )}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'find'}
          className={`cu-friends__tab${activeTab === 'find' ? ' cu-friends__tab--active' : ''}`}
          onClick={() => setActiveTab('find')}
        >
          <SearchIcon size={16} />
          <span>Find Friends</span>
        </button>
      </div>

      {/* ===================== MY FRIENDS TAB ===================== */}
      {activeTab === 'friends' && (
        <section aria-label="Accepted friends" className="cu-friends__panel">
          {friends.length > 0 && (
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
          )}

          {loading ? (
            <div className="cu-friends__grid">
              {[1, 2, 3].map((i) => (
                <div key={i} className="cu-friends__skeleton-card" aria-hidden="true" />
              ))}
            </div>
          ) : friends.length === 0 ? (
            <EmptyState
              icon={<UsersIcon size={36} />}
              title="Your friends list is empty"
              description="Find people you know by name, exact email, or share your invite link to start chatting and calling."
              action={
                <button
                  type="button"
                  className="cu-btn cu-btn--primary"
                  onClick={openFindFriendsAndFocus}
                >
                  Find Friends
                </button>
              }
            />
          ) : filteredFriends.length === 0 ? (
            <EmptyState
              icon={<SearchIcon size={32} />}
              title="No matching friends"
              description="Try clearing your search text or switching the filter."
              action={
                <button
                  type="button"
                  className="cu-btn cu-btn--secondary cu-btn--sm"
                  onClick={() => {
                    setFriendFilter('all');
                    setFriendFilterText('');
                  }}
                >
                  Show all friends
                </button>
              }
            />
          ) : (
            <div className="cu-friends__grid">
              {filteredFriends.map((friend) => {
                const displayName = friend.fullName || 'CircleUp Member';
                const isOnline = Boolean(presence[friend.userId]);
                const mutuals = mutualGroupsByUserId[friend.userId] ?? [];
                const menuOpen = openMenuUserId === friend.userId;

                return (
                  <article key={friend.userId} className="cu-friends__card">
                    <div className="cu-friends__card-head">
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

                      <div className="cu-friends__meta">
                        <div className="cu-friends__name-row">
                          <span className="cu-friends__name">{displayName}</span>
                          {friend.favorite && (
                            <span className="cu-friends__fav-star" title="Favorite" aria-label="Favorite">
                              <StarIcon size={14} filled />
                            </span>
                          )}
                        </div>
                        <span className={`cu-friends__sub${isOnline ? ' cu-friends__sub--online' : ''}`}>
                          {isOnline ? 'Online' : `Friends since ${formatDate(friend.friendsSince)}`}
                        </span>
                        {mutuals.length > 0 && (
                          <span className="cu-friends__group-pill">
                            {mutuals.length} mutual {mutuals.length === 1 ? 'group' : 'groups'}
                          </span>
                        )}
                      </div>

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
                          <MoreIcon size={18} />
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
                              <EyeIcon size={16} /> View profile
                            </button>
                            <button
                              type="button"
                              role="menuitem"
                              onClick={() => {
                                setOpenMenuUserId(null);
                                setGroupModalUser({ userId: friend.userId, name: displayName });
                              }}
                            >
                              <UsersIcon size={16} /> Add to group
                            </button>
                            <button
                              type="button"
                              role="menuitem"
                              onClick={() => {
                                setOpenMenuUserId(null);
                                void handleToggleFavorite(friend);
                              }}
                            >
                              <StarIcon size={16} filled={Boolean(friend.favorite)} />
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
                              <UserMinusIcon size={16} /> Unfriend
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
                              <BanIcon size={16} /> Block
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
                              <FlagIcon size={16} /> Report
                            </button>
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="cu-friends__card-actions">
                      <button
                        type="button"
                        className="cu-friends__action-btn cu-friends__action-btn--primary"
                        aria-label={`Message ${displayName}`}
                        onClick={() => navigate(`/chat?directUserId=${encodeURIComponent(friend.userId)}`)}
                      >
                        <MessageIcon size={16} />
                        <span>Message</span>
                      </button>
                      <button
                        type="button"
                        className="cu-friends__action-btn"
                        aria-label={`Audio call ${displayName}`}
                        disabled={busyKey !== null}
                        onClick={() => void handleStartCall(friend.userId, 'AUDIO')}
                      >
                        <PhoneIcon size={16} />
                      </button>
                      <button
                        type="button"
                        className="cu-friends__action-btn"
                        aria-label={`Video call ${displayName}`}
                        disabled={busyKey !== null}
                        onClick={() => void handleStartCall(friend.userId, 'VIDEO')}
                      >
                        <VideoIcon size={16} />
                      </button>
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
                className="cu-friends__blocked-toggle"
                onClick={() => setShowBlocked((v) => !v)}
              >
                <BanIcon size={15} /> Blocked users ({blocked.length})
              </button>
              {showBlocked && (
                <ul className="cu-friends__blocked-list">
                  {blocked.map((b) => (
                    <li key={b.userId} className="cu-friends__blocked-row">
                      <span>{b.fullName || 'CircleUp Member'}</span>
                      <button
                        type="button"
                        className="cu-btn cu-btn--secondary cu-btn--sm"
                        disabled={busyKey === `unblock:${b.userId}`}
                        onClick={() => void handleUnblock(b.userId)}
                      >
                        Unblock
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </section>
      )}

      {/* ===================== REQUESTS TAB ===================== */}
      {activeTab === 'requests' && (
        <div className="cu-friends__requests-stack">
          <section aria-label="Received friend requests">
            <h2 className="cu-friends__section-title">
              Received
              {received.length > 0 && (
                <span className="cu-friends__badge cu-friends__badge--amber">{received.length}</span>
              )}
            </h2>
            {loading ? (
              <div className="cu-friends__skeleton-card" />
            ) : received.length === 0 ? (
              <EmptyState
                icon={<ClockIcon size={32} />}
                title="No incoming requests"
                description="When someone sends you a friend request, it will show up here live."
              />
            ) : (
              <div className="cu-friends__list">
                {received.map((req) => {
                  const displayName = req.counterpart?.fullName || 'CircleUp Member';
                  return (
                    <article key={req.requestId} className="cu-friends__row-card">
                      <div className="cu-friends__identity">
                        {req.counterpart?.profileImage ? (
                          <img
                            src={req.counterpart.profileImage}
                            alt={displayName}
                            className="cu-friends__avatar-img"
                          />
                        ) : (
                          <span className="cu-friends__avatar" aria-hidden="true">
                            {getInitials(displayName)}
                          </span>
                        )}
                        <div className="cu-friends__meta">
                          <span className="cu-friends__name">{displayName}</span>
                          <span className="cu-friends__sub">
                            Received {formatRelativeTime(req.createdAt)}
                          </span>
                        </div>
                      </div>
                      <div className="cu-friends__actions">
                        <button
                          type="button"
                          className="cu-btn cu-btn--primary cu-btn--sm"
                          disabled={busyKey !== null}
                          onClick={() => void handleAcceptRequest(req.requestId, req.senderUserId)}
                        >
                          {busyKey === `accept:${req.requestId}` ? 'Accepting...' : 'Accept'}
                        </button>
                        <button
                          type="button"
                          className="cu-btn cu-btn--secondary cu-btn--sm"
                          disabled={busyKey !== null}
                          onClick={() => void handleRejectRequest(req.requestId, req.senderUserId)}
                        >
                          {busyKey === `reject:${req.requestId}` ? 'Declining...' : 'Decline'}
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </section>

          <section aria-label="Sent friend requests">
            <h2 className="cu-friends__section-title">Sent ({sent.length})</h2>
            {loading ? (
              <div className="cu-friends__skeleton-card" />
            ) : sent.length === 0 ? (
              <EmptyState
                icon={<UserPlusIcon size={32} />}
                title="No sent requests"
                description="Friend requests you send will appear here until accepted or declined."
              />
            ) : (
              <div className="cu-friends__list">
                {sent.map((req) => {
                  const displayName = req.counterpart?.fullName || 'CircleUp Member';
                  return (
                    <article key={req.requestId} className="cu-friends__row-card">
                      <div className="cu-friends__identity">
                        {req.counterpart?.profileImage ? (
                          <img
                            src={req.counterpart.profileImage}
                            alt={displayName}
                            className="cu-friends__avatar-img"
                          />
                        ) : (
                          <span className="cu-friends__avatar" aria-hidden="true">
                            {getInitials(displayName)}
                          </span>
                        )}
                        <div className="cu-friends__meta">
                          <span className="cu-friends__name">{displayName}</span>
                          <span className="cu-friends__sub">
                            Sent {formatRelativeTime(req.createdAt)}
                          </span>
                        </div>
                      </div>
                      <div className="cu-friends__actions">
                        <button
                          type="button"
                          className="cu-btn cu-btn--secondary cu-btn--sm"
                          disabled={busyKey !== null}
                          onClick={() => void handleCancelRequest(req.requestId, req.receiverUserId)}
                        >
                          {busyKey === `cancel:${req.requestId}` ? 'Cancelling...' : 'Cancel'}
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      )}

      {/* ===================== FIND FRIENDS TAB ===================== */}
      {activeTab === 'find' && (
        <section aria-label="Find friends" className="cu-friends__find-layout">
          <div className="cu-friends__find-main">
            <div className="cu-friends__search-box cu-friends__search-box--lg">
              <SearchIcon size={18} />
              <input
                ref={searchInputRef}
                type="search"
                aria-label="Search by name or exact email"
                placeholder="Search by name or exact email address..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
            </div>
            <p className="cu-friends__privacy-note">
              Enter at least 3 characters for name search, or type a full email address for an exact match. Emails of non-friends are never shown.
            </p>

            {searchError && <StatusNotice tone="danger" title="Search" message={searchError} />}

            {searching && (
              <div className="cu-friends__list">
                {[1, 2, 3].map((i) => (
                  <div key={i} className="cu-friends__skeleton-row" aria-hidden="true" />
                ))}
              </div>
            )}

            {!searching && searchAttempted && searchResults.length === 0 && !searchError && (
              <EmptyState
                icon={<SearchIcon size={32} />}
                title="No results"
                description="No matching people found. Try a different name or double-check the exact email address."
              />
            )}

            {!searching && searchResults.length > 0 && (
              <div className="cu-friends__list">
                {searchResults.map((u) => {
                  const displayName = u.fullName || 'CircleUp Member';
                  const rel = statusesByUserId[u.userId];
                  const status = rel?.status ?? 'NONE';
                  const pendingRequestId = rel?.pendingRequestId ?? null;
                  const mutuals = mutualGroupsByUserId[u.userId] ?? [];

                  return (
                    <article key={u.userId} className="cu-friends__row-card">
                      <div className="cu-friends__identity">
                        {u.profileImage ? (
                          <img
                            src={u.profileImage}
                            alt={displayName}
                            className="cu-friends__avatar-img"
                          />
                        ) : (
                          <span className="cu-friends__avatar" aria-hidden="true">
                            {getInitials(displayName)}
                          </span>
                        )}
                        <div className="cu-friends__meta">
                          <span className="cu-friends__name">{displayName}</span>
                          {mutuals.length > 0 ? (
                            <span className="cu-friends__sub">
                              {mutuals.length} mutual {mutuals.length === 1 ? 'group' : 'groups'}
                            </span>
                          ) : (
                            <span className="cu-friends__sub">CircleUp member</span>
                          )}
                        </div>
                      </div>
                      <div className="cu-friends__actions">
                        {status === 'NONE' && (
                          <button
                            type="button"
                            className="cu-btn cu-btn--primary cu-btn--sm"
                            disabled={busyKey !== null}
                            onClick={() => void handleSendRequest(u.userId)}
                          >
                            <UserPlusIcon size={15} />
                            {busyKey === `send:${u.userId}` ? 'Sending...' : 'Add'}
                          </button>
                        )}
                        {status === 'REQUEST_SENT' && (
                          <>
                            <span className="cu-friends__pill cu-friends__pill--amber">Requested</span>
                            {pendingRequestId && (
                              <button
                                type="button"
                                className="cu-btn cu-btn--secondary cu-btn--sm"
                                disabled={busyKey !== null}
                                onClick={() => void handleCancelRequest(pendingRequestId, u.userId)}
                              >
                                Cancel
                              </button>
                            )}
                          </>
                        )}
                        {status === 'REQUEST_RECEIVED' && pendingRequestId && (
                          <>
                            <button
                              type="button"
                              className="cu-btn cu-btn--primary cu-btn--sm"
                              disabled={busyKey !== null}
                              onClick={() => void handleAcceptRequest(pendingRequestId, u.userId)}
                            >
                              Accept
                            </button>
                            <button
                              type="button"
                              className="cu-btn cu-btn--secondary cu-btn--sm"
                              disabled={busyKey !== null}
                              onClick={() => void handleRejectRequest(pendingRequestId, u.userId)}
                            >
                              Decline
                            </button>
                          </>
                        )}
                        {status === 'FRIENDS' && (
                          <span className="cu-friends__pill cu-friends__pill--teal">
                            <CheckIcon size={14} /> Friends
                          </span>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
            )}

            {/* People you may know from shared groups */}
            <div className="cu-friends__suggestions">
              <h2 className="cu-friends__section-title">People you may know</h2>
              {loadingSuggestions ? (
                <div className="cu-friends__grid">
                  {[1, 2].map((i) => (
                    <div key={i} className="cu-friends__skeleton-card" />
                  ))}
                </div>
              ) : peopleYouMayKnow.length === 0 ? (
                <p className="cu-friends__privacy-note">
                  When you share groups with people who aren't your friends yet, they'll appear here.
                </p>
              ) : (
                <div className="cu-friends__grid">
                  {peopleYouMayKnow.map((person) => {
                    const rel = statusesByUserId[person.userId];
                    const status = rel?.status ?? 'NONE';
                    return (
                      <article key={person.userId} className="cu-friends__card">
                        <div className="cu-friends__identity">
                          {person.profileImage ? (
                            <img
                              src={person.profileImage}
                              alt={person.fullName}
                              className="cu-friends__avatar-img"
                            />
                          ) : (
                            <span className="cu-friends__avatar" aria-hidden="true">
                              {getInitials(person.fullName)}
                            </span>
                          )}
                          <div className="cu-friends__meta">
                            <span className="cu-friends__name">{person.fullName}</span>
                            <span className="cu-friends__group-pill">
                              {person.sharedGroups.length} shared{' '}
                              {person.sharedGroups.length === 1 ? 'group' : 'groups'}
                            </span>
                          </div>
                        </div>
                        <div className="cu-friends__card-actions">
                          {status === 'REQUEST_SENT' ? (
                            <span className="cu-friends__pill cu-friends__pill--amber">Requested</span>
                          ) : (
                            <button
                              type="button"
                              className="cu-btn cu-btn--primary cu-btn--sm"
                              style={{ flex: 1 }}
                              disabled={busyKey !== null}
                              onClick={() => void handleSendRequest(person.userId)}
                            >
                              <UserPlusIcon size={15} /> Add
                            </button>
                          )}
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {/* Invite Link & QR Code Card */}
          <aside className="cu-friends__invite-card" aria-label="Invite link and QR code">
            <div className="cu-friends__invite-head">
              <LinkIcon size={18} />
              <h3>Invite link & QR code</h3>
            </div>
            <p className="cu-friends__privacy-note">
              Share a temporary link or let a friend scan your QR code. Links expire automatically and can be revoked anytime.
            </p>
            <div className="cu-friends__invite-controls">
              <select
                className="cu-friends__sort"
                aria-label="Invite link expiry"
                value={inviteTtlHours}
                onChange={(e) => setInviteTtlHours(Number(e.target.value))}
              >
                <option value={24}>Expires in 24 hours</option>
                <option value={72}>Expires in 3 days</option>
                <option value={168}>Expires in 7 days</option>
                <option value={720}>Expires in 30 days</option>
              </select>
              <button
                type="button"
                className="cu-btn cu-btn--primary cu-btn--sm"
                disabled={busyKey === 'create-invite'}
                onClick={() => void handleCreateInviteLink()}
              >
                <RefreshIcon size={15} />
                {activeInviteUrl ? 'New link' : 'Generate link'}
              </button>
            </div>

            {activeInviteUrl && (
              <div className="cu-friends__qr-box">
                <QrCodeSvg value={activeInviteUrl} size={168} />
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
                    onClick={() => void handleCopyInvite()}
                  >
                    {copiedInvite ? <CheckIcon size={15} /> : <CopyIcon size={15} />}
                    {copiedInvite ? 'Copied' : 'Copy'}
                  </button>
                </div>
              </div>
            )}

            {inviteLinks.length > 0 && (
              <div className="cu-friends__active-invites">
                <h4>Active links ({inviteLinks.length})</h4>
                {inviteLinks.slice(0, 4).map((l) => (
                  <div key={l.inviteId} className="cu-friends__invite-item">
                    <span>{formatExpiry(l.expiresAt)}</span>
                    <button
                      type="button"
                      className="cu-friends__icon-btn cu-friends__icon-btn--danger"
                      aria-label="Revoke invite link"
                      disabled={busyKey === `revoke:${l.inviteId}`}
                      onClick={() => void handleRevokeInviteLink(l.inviteId)}
                    >
                      <TrashIcon size={15} />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </aside>
        </section>
      )}

      {/* ===================== MODALS ===================== */}
      {confirmState && (
        <ConfirmActionModal
          title={confirmState.kind === 'unfriend' ? `Unfriend ${confirmState.name}?` : `Block ${confirmState.name}?`}
          message={
            confirmState.kind === 'unfriend'
              ? `Are you sure you want to remove ${confirmState.name} from your friends? You will need to send a new request to reconnect.`
              : `${confirmState.name} will be removed from your friends and will no longer be able to find, message, call, or invite you.`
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
          onSuccess={(msg) => setFeedback(msg)}
          onClose={() => setGroupModalUser(null)}
        />
      )}

      {reportModalUser && (
        <ReportUserModal
          targetUserId={reportModalUser.userId}
          targetName={reportModalUser.name}
          onSuccess={(msg) => setFeedback(msg)}
          onClose={() => setReportModalUser(null)}
        />
      )}
    </div>
  );
}
