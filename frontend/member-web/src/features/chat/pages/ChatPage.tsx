import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useAuth } from '../../../app/providers/authContext';
import { ApiClientError } from '../../../shared/api/apiError';
import { callsApi } from '../../calls/api/callsApi';
import { friendsApi } from '../../friends/api/friendsApi';
import { groupsApi } from '../../groups/api/groupsApi';
import type { GroupSummary } from '../../groups/types';
import {
  formatMemberDisplayName,
  useMemberProfiles,
} from '../../groups/utils/memberProfiles';
import { EmptyState } from '../../../shared/components/EmptyState';
import { PageHeader } from '../../../shared/components/PageHeader';
import { StatusNotice } from '../../../shared/components/StatusNotice';
import { chatApi } from '../api/chatApi';
import '../styles/chat.css';
import type {
  ChatUserSearchResult,
  ConversationResponse,
  MessageResponse,
} from '../types/chat';
import { createChatStompClient } from '../websocket/chatStompClient';

function formatTime(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? ''
    : d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export function ChatPage() {
  const { user } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const [conversations, setConversations] = useState<ConversationResponse[]>([]);
  const [groups, setGroups] = useState<GroupSummary[]>([]);
  const [friendIds, setFriendIds] = useState<Set<string>>(new Set());
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [messages, setMessages] = useState<MessageResponse[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [page, setPage] = useState(0);
  const [draft, setDraft] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<ChatUserSearchResult[]>([]);
  const [connected, setConnected] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const handledDirectParamRef = useRef<string | null>(null);

  const selected = useMemo(
    () => conversations.find((c) => c.conversationId === selectedId) ?? null,
    [conversations, selectedId],
  );

  const participantIds = useMemo(() => {
    const ids = new Set<string>();
    conversations.forEach((c) => c.participants.forEach((p) => ids.add(p.userId)));
    messages.forEach((m) => ids.add(m.senderId));
    return Array.from(ids);
  }, [conversations, messages]);

  const { profiles } = useMemberProfiles(participantIds);

  const groupNameById = useMemo(() => {
    const map = new Map<string, string>();
    groups.forEach((g) => map.set(g.groupId, g.name));
    return map;
  }, [groups]);

  const getConversationTitle = useCallback(
    (c: ConversationResponse) => {
      if (c.type === 'GROUP' && c.groupId) {
        return groupNameById.get(c.groupId) ?? 'Group Conversation';
      }
      const other = c.participants.find((p) => p.userId !== user?.id);
      return other ? formatMemberDisplayName(other.userId, profiles) : 'Direct Message';
    },
    [groupNameById, profiles, user?.id],
  );

  useEffect(() => {
    const userId = user?.id;
    if (!userId) return;
    let cancelled = false;
    void (async () => {
      const [convRes, groupRes, friendsRes] = await Promise.allSettled([
        chatApi.listConversations(),
        groupsApi.listGroupsForMember(userId),
        friendsApi.listFriends(0, 50),
      ]);
      if (cancelled) return;
      setNotice(null);
      if (convRes.status === 'fulfilled') {
        setConversations(convRes.value);
        setSelectedId((prev) => prev ?? convRes.value[0]?.conversationId ?? null);
      } else {
        setNotice('Chat Service is not reachable yet. Confirm chat-service is started and migrated.');
      }
      if (groupRes.status === 'fulfilled') {
        setGroups(groupRes.value);
      }
      if (friendsRes.status === 'fulfilled') {
        setFriendIds(new Set(friendsRes.value.map((f) => f.userId)));
      }
      setLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [user?.id]);

  useEffect(() => {
    if (!selectedId) return;
    let cancelled = false;
    void (async () => {
      try {
        const res = await chatApi.getMessages(selectedId, 0, 30);
        if (cancelled) return;
        const chronological = [...res.items].reverse();
        setMessages(chronological);
        setPage(0);
        setHasMore(res.hasNext);
        const last = chronological[chronological.length - 1];
        if (last) {
          void chatApi.updateReadPosition(selectedId, last.messageId).catch(() => {});
        }
      } catch {
        if (!cancelled) setNotice('Failed to load messages for this conversation.');
      }
    })();

    const client = createChatStompClient({
      onConnectionChange: (isUp) => {
        if (!cancelled) setConnected(isUp);
      },
      onError: (msg) => {
        if (!cancelled) setNotice(msg);
      },
    });
    const unsubscribe = client.subscribeConversation(selectedId, (event) => {
      if (cancelled || event.eventType !== 'MESSAGE_CREATED' || !event.message) return;
      const incoming = event.message;
      setMessages((prev) =>
        prev.some((m) => m.messageId === incoming.messageId) ? prev : [...prev, incoming],
      );
      setConversations((prev) =>
        prev.map((c) =>
          c.conversationId === incoming.conversationId ? { ...c, lastMessage: incoming } : c,
        ),
      );
    });
    void client.connect().catch(() => {});

    return () => {
      cancelled = true;
      unsubscribe();
      client.disconnect();
    };
  }, [selectedId]);

  const selectConversation = (conversationId: string) => {
    setPage(0);
    setMessages([]);
    setHasMore(false);
    setSelectedId(conversationId);
  };

  useEffect(() => {
    if (typeof bottomRef.current?.scrollIntoView === 'function') {
      bottomRef.current.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages.length]);

  const handleSearch = async () => {
    const q = searchQuery.trim();
    if (q.length < 2) {
      setSearchResults([]);
      return;
    }
    try {
      const results = await chatApi.searchUsers(q, 10);
      setSearchResults(results);
    } catch {
      setNotice('Unable to search users right now.');
    }
  };

  const handleStartDirect = useCallback(async (targetUserId: string) => {
    setNotice(null);
    try {
      const conv = await chatApi.createOrGetDirect(targetUserId);
      setConversations((prev) =>
        prev.some((c) => c.conversationId === conv.conversationId) ? prev : [conv, ...prev],
      );
      selectConversation(conv.conversationId);
      setSearchResults([]);
      setSearchQuery('');
    } catch (err) {
      if (err instanceof ApiClientError && err.status === 403) {
        setNotice('Direct messaging is only allowed between accepted friends. Add them on the Friends page first.');
      } else {
        setNotice('Could not start direct conversation.');
      }
    }
  }, []);

  useEffect(() => {
    const directUserId = searchParams.get('directUserId');
    if (!directUserId || loading || handledDirectParamRef.current === directUserId) return;
    handledDirectParamRef.current = directUserId;
    void handleStartDirect(directUserId).finally(() => {
      const next = new URLSearchParams(searchParams);
      next.delete('directUserId');
      setSearchParams(next, { replace: true });
    });
  }, [handleStartDirect, loading, searchParams, setSearchParams]);

  const handleOpenGroup = async (groupId: string) => {
    setNotice(null);
    try {
      const conv = await chatApi.createOrGetGroup(groupId);
      setConversations((prev) =>
        prev.some((c) => c.conversationId === conv.conversationId) ? prev : [conv, ...prev],
      );
      selectConversation(conv.conversationId);
    } catch {
      setNotice('Could not open group conversation.');
    }
  };

  const handleSend = async () => {
    if (!selectedId || !draft.trim() || sending) return;
    setSending(true);
    setNotice(null);
    try {
      const sent = await chatApi.sendMessage(selectedId, draft.trim());
      setDraft('');
      setMessages((prev) =>
        prev.some((m) => m.messageId === sent.messageId) ? prev : [...prev, sent],
      );
    } catch {
      setNotice('Failed to send message.');
    } finally {
      setSending(false);
    }
  };

  const handleLoadOlder = async () => {
    if (!selectedId || !hasMore) return;
    const nextPage = page + 1;
    try {
      const res = await chatApi.getMessages(selectedId, nextPage, 30);
      setPage(nextPage);
      setHasMore(res.hasNext);
      setMessages((prev) => [...[...res.items].reverse(), ...prev]);
    } catch {
      setNotice('Failed to load older messages.');
    }
  };

  const handleStartCall = async (type: 'AUDIO' | 'VIDEO') => {
    if (!selected) return;
    if (selected.type !== 'GROUP' || !selected.groupId) {
      setNotice('Direct 1-to-1 calls are not yet supported by Call Service (requires a groupId).');
      return;
    }
    try {
      await callsApi.startCall({ groupId: selected.groupId, callType: type });
      setNotice(`${type === 'VIDEO' ? 'Video' : 'Voice'} call started. Open Calls to join the LiveKit room.`);
    } catch {
      setNotice('Unable to start call. Confirm Call Service and LiveKit are configured.');
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
      <PageHeader
        title="Chat"
        subtitle="Direct and group messaging with CircleUp real-time delivery."
      />

      {notice && <StatusNotice tone="warning" title="Chat notice" message={notice} />}

      <section className="cu-chat" aria-label="CircleUp Chat">
        <aside className="cu-chat__sidebar">
          <div className="cu-chat__sidebar-header">
            <div style={{ display: 'flex', gap: '0.4rem' }}>
              <input
                type="search"
                className="cu-input"
                aria-label="Search users"
                placeholder="Search users..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void handleSearch();
                }}
              />
              <button type="button" className="cu-btn cu-btn--secondary" onClick={() => void handleSearch()}>
                Find
              </button>
            </div>
            {searchResults.length > 0 && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
                {searchResults.map((u) => {
                  const isFriend = friendIds.has(u.userId);
                  if (isFriend) {
                    return (
                      <button
                        key={u.userId}
                        type="button"
                        className="cu-chat__item"
                        onClick={() => void handleStartDirect(u.userId)}
                      >
                        <strong>{u.fullName || u.email}</strong>
                        <span className="cu-chat__meta">{u.email} · Friend — Start chat</span>
                      </button>
                    );
                  }
                  return (
                    <div key={u.userId} className="cu-chat__item" style={{ cursor: 'default' }}>
                      <strong>{u.fullName || u.email}</strong>
                      <span className="cu-chat__meta">
                        {u.email} · <Link to="/friends">Add friend first</Link>
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="cu-chat__list">
            {loading ? (
              <div style={{ padding: '1rem' }} className="cu-chat__meta">
                Loading conversations...
              </div>
            ) : (
              <>
                {conversations.map((c) => (
                  <button
                    key={c.conversationId}
                    type="button"
                    className={`cu-chat__item${c.conversationId === selectedId ? ' cu-chat__item--active' : ''}`}
                    onClick={() => selectConversation(c.conversationId)}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: '0.5rem' }}>
                      <strong>{getConversationTitle(c)}</strong>
                      <span className="cu-chat__meta">{c.type}</span>
                    </div>
                    <span className="cu-chat__meta">
                      {c.lastMessage ? c.lastMessage.content : 'No messages yet'}
                    </span>
                  </button>
                ))}
                {groups.length > 0 && (
                  <div style={{ padding: '0.5rem 1rem', borderBottom: '1px solid var(--cu-color-border)' }}>
                    <span className="cu-chat__meta" style={{ fontWeight: 600 }}>Your Groups</span>
                  </div>
                )}
                {groups.map((g) => (
                  <button
                    key={g.groupId}
                    type="button"
                    className="cu-chat__item"
                    onClick={() => void handleOpenGroup(g.groupId)}
                  >
                    <strong>{g.name}</strong>
                    <span className="cu-chat__meta">Open group chat</span>
                  </button>
                ))}
              </>
            )}
          </div>
        </aside>

        <div className="cu-chat__main">
          {!selected ? (
            <div style={{ padding: '2rem' }}>
              <EmptyState
                icon={<span aria-hidden="true">💬</span>}
                title="Select a conversation"
                description="Choose a conversation on the left, search for a member, or open one of your groups."
              />
            </div>
          ) : (
            <>
              <header className="cu-chat__header">
                <div>
                  <strong>{getConversationTitle(selected)}</strong>
                  <div className="cu-chat__meta">
                    {connected ? 'Live connected' : 'Connecting...'} · {selected.type}
                  </div>
                </div>
                <div style={{ display: 'flex', gap: '0.5rem' }}>
                  <button
                    type="button"
                    className="cu-btn cu-btn--secondary"
                    onClick={() => void handleStartCall('AUDIO')}
                    aria-label="Start voice call"
                  >
                    Voice
                  </button>
                  <button
                    type="button"
                    className="cu-btn cu-btn--secondary"
                    onClick={() => void handleStartCall('VIDEO')}
                    aria-label="Start video call"
                  >
                    Video
                  </button>
                </div>
              </header>

              <div className="cu-chat__messages">
                {hasMore && (
                  <button
                    type="button"
                    className="cu-btn cu-btn--secondary"
                    style={{ alignSelf: 'center' }}
                    onClick={() => void handleLoadOlder()}
                  >
                    Load older messages
                  </button>
                )}
                {messages.map((m) => {
                  const mine = m.senderId === user?.id;
                  return (
                    <div
                      key={m.messageId}
                      className={`cu-chat__bubble${mine ? ' cu-chat__bubble--mine' : ''}`}
                    >
                      {!mine && (
                        <div className="cu-chat__meta" style={{ marginTop: 0, marginBottom: '0.15rem' }}>
                          {formatMemberDisplayName(m.senderId, profiles)}
                        </div>
                      )}
                      <div>{m.content}</div>
                      <div className="cu-chat__meta">{formatTime(m.createdAt)}</div>
                    </div>
                  );
                })}
                <div ref={bottomRef} />
              </div>

              <form
                className="cu-chat__composer"
                onSubmit={(e) => {
                  e.preventDefault();
                  void handleSend();
                }}
              >
                <input
                  type="text"
                  className="cu-input"
                  aria-label="Message"
                  placeholder="Type a message..."
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  disabled={sending}
                />
                <button
                  type="submit"
                  className="cu-btn cu-btn--primary"
                  disabled={!draft.trim() || sending}
                >
                  {sending ? 'Sending...' : 'Send'}
                </button>
              </form>
            </>
          )}
        </div>
      </section>
    </div>
  );
}
