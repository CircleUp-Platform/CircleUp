import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { ApiClientError } from '../../../shared/api/apiError';
import { EmptyState } from '../../../shared/components/EmptyState';
import { PageHeader } from '../../../shared/components/PageHeader';
import { StatusNotice } from '../../../shared/components/StatusNotice';
import { searchUsers, type UserSearchResult } from '../../profile/api/profileApi';
import { friendsApi } from '../api/friendsApi';
import '../styles/friends.css';
import type {
  FriendRequestResponse,
  FriendSummary,
  FriendshipStatusResponse,
} from '../types';

type FriendsTab = 'friends' | 'requests' | 'find';

function formatFriendlyError(error: unknown, fallback: string): string {
  if (error instanceof ApiClientError) {
    switch (error.status) {
      case 401:
        return 'Your session has expired. Please sign in again.';
      case 403:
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

function getInitial(name: string | null | undefined, email: string | null | undefined): string {
  const source = (name || email || 'U').trim();
  return source.length > 0 ? source.charAt(0).toUpperCase() : 'U';
}

function formatDate(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? ''
    : d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

export function FriendsPage() {
  const navigate = useNavigate();
  const [activeTab, setActiveTab] = useState<FriendsTab>('friends');
  const [friends, setFriends] = useState<FriendSummary[]>([]);
  const [received, setReceived] = useState<FriendRequestResponse[]>([]);
  const [sent, setSent] = useState<FriendRequestResponse[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [confirmUnfriendId, setConfirmUnfriendId] = useState<string | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<UserSearchResult[]>([]);
  const [statusesByUserId, setStatusesByUserId] = useState<Record<string, FriendshipStatusResponse>>({});
  const [searching, setSearching] = useState(false);
  const [searchAttempted, setSearchAttempted] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);

  const refreshAll = useCallback(async () => {
    setError(null);
    try {
      const [friendsList, receivedList, sentList] = await Promise.all([
        friendsApi.listFriends(0, 50),
        friendsApi.listReceived(0, 50),
        friendsApi.listSent(0, 50),
      ]);
      setFriends(friendsList);
      setReceived(receivedList);
      setSent(sentList);
    } catch (err) {
      setError(formatFriendlyError(err, 'Unable to load friends right now.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const [friendsList, receivedList, sentList] = await Promise.all([
          friendsApi.listFriends(0, 50),
          friendsApi.listReceived(0, 50),
          friendsApi.listSent(0, 50),
        ]);
        if (cancelled) return;
        setFriends(friendsList);
        setReceived(receivedList);
        setSent(sentList);
      } catch (err) {
        if (!cancelled) {
          setError(formatFriendlyError(err, 'Unable to load friends right now.'));
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const refreshSearchStatuses = useCallback(async (results: UserSearchResult[]) => {
    if (results.length === 0) return;
    const settled = await Promise.allSettled(
      results.map(async (u) => ({
        userId: u.userId,
        status: await friendsApi.getStatus(u.userId),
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

  async function handleSearchSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const q = searchQuery.trim();
    if (q.length < 2) {
      setSearchError('Enter at least 2 characters (name, email, or User ID).');
      return;
    }
    setSearching(true);
    setSearchError(null);
    setFeedback(null);
    try {
      const results = await searchUsers(q, 20);
      setSearchResults(results);
      setSearchAttempted(true);
      await refreshSearchStatuses(results);
    } catch (err) {
      setSearchResults([]);
      setSearchAttempted(true);
      setSearchError(formatFriendlyError(err, 'Unable to search users right now.'));
    } finally {
      setSearching(false);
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
      setFeedback('Friend request rejected.');
      await refreshAll();
    } catch (err) {
      setError(formatFriendlyError(err, 'Could not reject friend request.'));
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

  async function handleUnfriend(userId: string) {
    if (busyKey) return;
    setBusyKey(`unfriend:${userId}`);
    setError(null);
    setFeedback(null);
    try {
      await friendsApi.unfriend(userId);
      setConfirmUnfriendId(null);
      setStatusesByUserId((prev) => ({
        ...prev,
        [userId]: { userId, status: 'NONE', pendingRequestId: null },
      }));
      setFeedback('Removed from your friends list.');
      await refreshAll();
    } catch (err) {
      setError(formatFriendlyError(err, 'Could not remove friend.'));
    } finally {
      setBusyKey(null);
    }
  }

  function handleMessageFriend(userId: string) {
    navigate(`/chat?directUserId=${encodeURIComponent(userId)}`);
  }

  function renderUnfriendControls(userId: string, name: string) {
    if (confirmUnfriendId === userId) {
      return (
        <>
          <button
            type="button"
            className="cu-btn cu-btn--danger cu-btn--sm"
            disabled={busyKey !== null}
            onClick={() => void handleUnfriend(userId)}
          >
            {busyKey === `unfriend:${userId}` ? 'Removing...' : 'Confirm unfriend'}
          </button>
          <button
            type="button"
            className="cu-btn cu-btn--secondary cu-btn--sm"
            disabled={busyKey !== null}
            onClick={() => setConfirmUnfriendId(null)}
          >
            Cancel
          </button>
        </>
      );
    }
    return (
      <button
        type="button"
        className="cu-btn cu-btn--secondary cu-btn--sm"
        disabled={busyKey !== null}
        aria-label={`Unfriend ${name}`}
        onClick={() => setConfirmUnfriendId(userId)}
      >
        Unfriend
      </button>
    );
  }

  return (
    <div className="cu-friends">
      <PageHeader
        title="Friends"
        subtitle="Manage your accepted friends, pending requests, and direct-chat connections."
      />

      {error && <StatusNotice tone="danger" title="Action failed" message={error} />}
      {feedback && <StatusNotice tone="neutral" title="Updated" message={feedback} />}

      <div className="cu-friends__tabs" role="tablist" aria-label="Friends sections">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'friends'}
          className={`cu-friends__tab${activeTab === 'friends' ? ' cu-friends__tab--active' : ''}`}
          onClick={() => setActiveTab('friends')}
        >
          My Friends ({friends.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'requests'}
          className={`cu-friends__tab${activeTab === 'requests' ? ' cu-friends__tab--active' : ''}`}
          onClick={() => setActiveTab('requests')}
        >
          Requests ({received.length + sent.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'find'}
          className={`cu-friends__tab${activeTab === 'find' ? ' cu-friends__tab--active' : ''}`}
          onClick={() => setActiveTab('find')}
        >
          Find Friends
        </button>
      </div>

      {activeTab === 'friends' && (
        <section aria-label="Accepted friends">
          {loading ? (
            <StatusNotice title="Loading friends" message="Fetching your accepted friends list..." />
          ) : friends.length === 0 ? (
            <EmptyState
              icon={<span aria-hidden="true">👥</span>}
              title="No friends yet"
              description="Use Find Friends to search by name, email, or User ID and send a friend request."
              action={
                <button
                  type="button"
                  className="cu-btn cu-btn--primary"
                  onClick={() => setActiveTab('find')}
                >
                  Find Friends
                </button>
              }
            />
          ) : (
            <div className="cu-friends__list">
              {friends.map((friend) => {
                const displayName = friend.fullName || friend.email || 'CircleUp Member';
                const since = formatDate(friend.friendsSince);
                return (
                  <article key={friend.userId} className="cu-friends__card">
                    <div className="cu-friends__identity">
                      <span className="cu-friends__avatar" aria-hidden="true">
                        {getInitial(friend.fullName, friend.email)}
                      </span>
                      <div className="cu-friends__meta">
                        <span className="cu-friends__name">{displayName}</span>
                        <span className="cu-friends__sub">
                          {friend.email || ''}
                          {since ? ` · Friends since ${since}` : ''}
                        </span>
                      </div>
                    </div>
                    <div className="cu-friends__actions">
                      <button
                        type="button"
                        className="cu-btn cu-btn--primary cu-btn--sm"
                        onClick={() => handleMessageFriend(friend.userId)}
                        aria-label={`Message ${displayName}`}
                      >
                        Message
                      </button>
                      {renderUnfriendControls(friend.userId, displayName)}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      )}

      {activeTab === 'requests' && (
        <div className="cu-friends__sections">
          <section aria-label="Received friend requests">
            <h2 style={{ marginBottom: '0.75rem', fontSize: '1.05rem' }}>
              Received ({received.length})
            </h2>
            {loading ? (
              <StatusNotice title="Loading" message="Checking incoming requests..." />
            ) : received.length === 0 ? (
              <EmptyState
                icon={<span aria-hidden="true">📥</span>}
                title="No incoming requests"
                description="Pending friend requests sent to you will appear here."
              />
            ) : (
              <div className="cu-friends__list">
                {received.map((req) => {
                  const displayName = req.counterpart?.fullName || req.counterpart?.email || 'CircleUp Member';
                  return (
                    <article key={req.requestId} className="cu-friends__card">
                      <div className="cu-friends__identity">
                        <span className="cu-friends__avatar" aria-hidden="true">
                          {getInitial(req.counterpart?.fullName, req.counterpart?.email)}
                        </span>
                        <div className="cu-friends__meta">
                          <span className="cu-friends__name">{displayName}</span>
                          <span className="cu-friends__sub">
                            {req.counterpart?.email || ''} · Pending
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
                          {busyKey === `reject:${req.requestId}` ? 'Rejecting...' : 'Reject'}
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </section>

          <section aria-label="Sent friend requests">
            <h2 style={{ marginBottom: '0.75rem', fontSize: '1.05rem' }}>
              Sent ({sent.length})
            </h2>
            {loading ? (
              <StatusNotice title="Loading" message="Checking outgoing requests..." />
            ) : sent.length === 0 ? (
              <EmptyState
                icon={<span aria-hidden="true">📤</span>}
                title="No outgoing requests"
                description="Requests you send will remain here until accepted, rejected, or cancelled."
              />
            ) : (
              <div className="cu-friends__list">
                {sent.map((req) => {
                  const displayName = req.counterpart?.fullName || req.counterpart?.email || 'CircleUp Member';
                  return (
                    <article key={req.requestId} className="cu-friends__card">
                      <div className="cu-friends__identity">
                        <span className="cu-friends__avatar" aria-hidden="true">
                          {getInitial(req.counterpart?.fullName, req.counterpart?.email)}
                        </span>
                        <div className="cu-friends__meta">
                          <span className="cu-friends__name">{displayName}</span>
                          <span className="cu-friends__sub">
                            {req.counterpart?.email || ''} · Pending
                          </span>
                        </div>
                      </div>
                      <div className="cu-friends__actions">
                        <span className="cu-badge cu-badge--warning">Request Sent</span>
                        <button
                          type="button"
                          className="cu-btn cu-btn--secondary cu-btn--sm"
                          disabled={busyKey !== null}
                          onClick={() => void handleCancelRequest(req.requestId, req.receiverUserId)}
                        >
                          {busyKey === `cancel:${req.requestId}` ? 'Cancelling...' : 'Cancel Request'}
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

      {activeTab === 'find' && (
        <section aria-label="Find friends" className="cu-friends">
          <form className="cu-friends__search" onSubmit={(e) => void handleSearchSubmit(e)}>
            <input
              type="search"
              className="cu-input"
              aria-label="Search by name, email, or User ID"
              placeholder="Search by name, email, or User ID..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
            <button type="submit" className="cu-btn cu-btn--primary" disabled={searching}>
              {searching ? 'Searching...' : 'Search'}
            </button>
          </form>

          {searchError && <StatusNotice tone="danger" title="Search error" message={searchError} />}

          {!searching && searchAttempted && searchResults.length === 0 && !searchError && (
            <EmptyState
              icon={<span aria-hidden="true">🔍</span>}
              title="No matching users found"
              description="Try searching with a different name, email address, or exact User ID."
            />
          )}

          {searchResults.length > 0 && (
            <div className="cu-friends__list">
              {searchResults.map((user) => {
                const displayName = user.fullName || user.email || 'CircleUp Member';
                const rel = statusesByUserId[user.userId];
                const status = rel?.status ?? 'NONE';
                const pendingRequestId = rel?.pendingRequestId ?? null;

                return (
                  <article key={user.userId} className="cu-friends__card">
                    <div className="cu-friends__identity">
                      <span className="cu-friends__avatar" aria-hidden="true">
                        {getInitial(user.fullName, user.email)}
                      </span>
                      <div className="cu-friends__meta">
                        <span className="cu-friends__name">{displayName}</span>
                        <span className="cu-friends__sub">{user.email}</span>
                      </div>
                    </div>
                    <div className="cu-friends__actions">
                      {status === 'NONE' && (
                        <button
                          type="button"
                          className="cu-btn cu-btn--primary cu-btn--sm"
                          disabled={busyKey !== null}
                          onClick={() => void handleSendRequest(user.userId)}
                        >
                          {busyKey === `send:${user.userId}` ? 'Sending...' : 'Add Friend'}
                        </button>
                      )}
                      {status === 'REQUEST_SENT' && (
                        <>
                          <span className="cu-badge cu-badge--warning">Request Sent</span>
                          {pendingRequestId && (
                            <button
                              type="button"
                              className="cu-btn cu-btn--secondary cu-btn--sm"
                              disabled={busyKey !== null}
                              onClick={() => void handleCancelRequest(pendingRequestId, user.userId)}
                            >
                              Cancel Request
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
                            onClick={() => void handleAcceptRequest(pendingRequestId, user.userId)}
                          >
                            Accept
                          </button>
                          <button
                            type="button"
                            className="cu-btn cu-btn--secondary cu-btn--sm"
                            disabled={busyKey !== null}
                            onClick={() => void handleRejectRequest(pendingRequestId, user.userId)}
                          >
                            Reject
                          </button>
                        </>
                      )}
                      {status === 'FRIENDS' && (
                        <>
                          <span className="cu-badge cu-badge--success">Friends</span>
                          <button
                            type="button"
                            className="cu-btn cu-btn--primary cu-btn--sm"
                            onClick={() => handleMessageFriend(user.userId)}
                          >
                            Message
                          </button>
                          {renderUnfriendControls(user.userId, displayName)}
                        </>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
