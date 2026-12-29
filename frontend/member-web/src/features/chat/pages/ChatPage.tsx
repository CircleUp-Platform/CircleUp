import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../../../app/providers/authContext';
import { ApiClientError } from '../../../shared/api/apiError';
import { EmptyState } from '../../../shared/components/EmptyState';
import { StatusNotice } from '../../../shared/components/StatusNotice';
import { callsApi } from '../../calls/api/callsApi';
import type { AcceptedCallNavigationState } from '../../calls/components/IncomingCallListener';
import type { CallSessionResponse } from '../../calls/types';
import { friendsApi } from '../../friends/api/friendsApi';
import type { FriendSummary } from '../../friends/types';
import { groupsApi } from '../../groups/api/groupsApi';
import type { GroupSummary } from '../../groups/types';
import {
  formatMemberDisplayName,
  useMemberProfiles,
} from '../../groups/utils/memberProfiles';
import { mediaApi } from '../../media/api/mediaApi';
import { chatApi } from '../api/chatApi';
import '../styles/chat.css';
import type {
  ChatUserSearchResult,
  ConversationResponse,
  MessageResponse,
} from '../types/chat';
import { createChatStompClient } from '../websocket/chatStompClient';

const QUICK_EMOJIS = ['😀', '😂', '❤️', '👍', '🎉', '🔥', '👏', '🙏', '😊', '😎', '✅', '🚀'];

interface FailedDraft {
  id: string;
  conversationId: string;
  content: string;
  createdAt: string;
}

function formatTime(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? ''
    : d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function formatDateLabel(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const today = new Date();
  const yesterday = new Date();
  yesterday.setDate(today.getDate() - 1);
  if (d.toDateString() === today.toDateString()) return 'Today';
  if (d.toDateString() === yesterday.toDateString()) return 'Yesterday';
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

function getInitial(name: string): string {
  const trimmed = name.trim();
  return trimmed.length > 0 ? trimmed.charAt(0).toUpperCase() : '?';
}

function sortByLatest(list: ConversationResponse[]): ConversationResponse[] {
  return [...list].sort((a, b) => {
    const aTime = new Date(a.lastMessage?.createdAt ?? a.updatedAt).getTime();
    const bTime = new Date(b.lastMessage?.createdAt ?? b.updatedAt).getTime();
    return bTime - aTime;
  });
}

function formatCallDuration(startedAt: string, endedAt: string | null): string {
  if (!endedAt) return '';
  const diffSec = Math.max(0, Math.floor((new Date(endedAt).getTime() - new Date(startedAt).getTime()) / 1000));
  const mins = Math.floor(diffSec / 60);
  const secs = diffSec % 60;
  return mins > 0 ? `${mins}m ${secs}s` : `${secs}s`;
}

function getCallEntryLabel(call: CallSessionResponse, currentUserId?: string): { text: string; missed: boolean } {
  const kind = call.callType === 'VIDEO' ? 'Video call' : 'Audio call';
  if (call.status === 'ACTIVE') {
    return { text: `${kind} in progress`, missed: false };
  }
  const myPart = call.participants.find((p) => p.userId === currentUserId);
  const anyBusy = call.participants.some((p) => p.status === 'BUSY');
  if (anyBusy) {
    return { text: `${kind} · Busy`, missed: true };
  }
  if (myPart?.status === 'MISSED' || myPart?.status === 'NO_ANSWER') {
    return { text: `Missed ${kind.toLowerCase()}`, missed: true };
  }
  if (myPart?.status === 'DECLINED') {
    return { text: `Declined ${kind.toLowerCase()}`, missed: true };
  }
  const dur = formatCallDuration(call.startedAt, call.endedAt);
  return { text: dur ? `${kind} · ${dur}` : `${kind} ended`, missed: false };
}

function ChatImageAttachment({ mediaId, alt }: { mediaId: string; alt: string }) {
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    mediaApi
      .getDownloadUrl(mediaId)
      .then((res) => {
        if (!cancelled) setUrl(res.downloadUrl);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [mediaId]);

  if (failed) {
    return <span className="cu-chat__meta">Image unavailable (access denied or expired)</span>;
  }
  if (!url) {
    return <span className="cu-chat__meta">Loading image...</span>;
  }
  return (
    <div className="cu-chat__image-wrap">
      <a href={url} target="_blank" rel="noopener noreferrer">
        <img src={url} alt={alt} className="cu-chat__image" />
      </a>
    </div>
  );
}

export function ChatPage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const [conversations, setConversations] = useState<ConversationResponse[]>([]);
  const [groups, setGroups] = useState<GroupSummary[]>([]);
  const [friends, setFriends] = useState<FriendSummary[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [messages, setMessages] = useState<MessageResponse[]>([]);
  const [conversationCalls, setConversationCalls] = useState<CallSessionResponse[]>([]);
  const [failedDrafts, setFailedDrafts] = useState<FailedDraft[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [page, setPage] = useState(0);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [draft, setDraft] = useState('');
  const [filterQuery, setFilterQuery] = useState('');
  const [newChatOpen, setNewChatOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<ChatUserSearchResult[]>([]);
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [connected, setConnected] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [onlineByUserId, setOnlineByUserId] = useState<Record<string, boolean>>({});
  const [typingByUserId, setTypingByUserId] = useState<Record<string, boolean>>({});
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const messagesRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const typingTimeoutRef = useRef<number | null>(null);
  const lastTypingSentRef = useRef<number>(0);
  const handledDirectParamRef = useRef<string | null>(null);

  const friendIds = useMemo(() => new Set(friends.map((f) => f.userId)), [friends]);

  const selected = useMemo(
    () => conversations.find((c) => c.conversationId === selectedId) ?? null,
    [conversations, selectedId],
  );

  const participantIds = useMemo(() => {
    const ids = new Set<string>();
    conversations.forEach((c) => c.participants.forEach((p) => ids.add(p.userId)));
    messages.forEach((m) => ids.add(m.senderId));
    friends.forEach((f) => ids.add(f.userId));
    return Array.from(ids);
  }, [conversations, messages, friends]);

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

  const isDirectOtherOnline = useCallback(
    (c: ConversationResponse): boolean => {
      if (c.type !== 'DIRECT') return false;
      const other = c.participants.find((p) => p.userId !== user?.id);
      return other ? Boolean(onlineByUserId[other.userId]) : false;
    },
    [onlineByUserId, user?.id],
  );

  // Deduplicated single list sorted by latest message timestamp
  const filteredConversations = useMemo(() => {
    const seen = new Set<string>();
    const deduped = sortByLatest(conversations).filter((c) => {
      const key = c.type === 'GROUP' && c.groupId ? `G:${c.groupId}` : `C:${c.conversationId}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
    const q = filterQuery.trim().toLowerCase();
    if (!q) return deduped;
    return deduped.filter((c) => {
      const title = getConversationTitle(c).toLowerCase();
      const preview = (c.lastMessage?.content ?? '').toLowerCase();
      return title.includes(q) || preview.includes(q);
    });
  }, [conversations, filterQuery, getConversationTitle]);

  const existingGroupIds = useMemo(
    () => new Set(conversations.filter((c) => c.type === 'GROUP' && c.groupId).map((c) => c.groupId as string)),
    [conversations],
  );

  const groupsWithoutConversation = useMemo(
    () => groups.filter((g) => !existingGroupIds.has(g.groupId)),
    [groups, existingGroupIds],
  );

  const refreshConversations = useCallback(async () => {
    try {
      const list = await chatApi.listConversations();
      setConversations(sortByLatest(list));
    } catch {
      // ignore transient reconnect refresh failure
    }
  }, []);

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
        setConversations(sortByLatest(convRes.value));
      } else {
        setNotice('Chat Service is not reachable yet. Confirm chat-service is started.');
      }
      if (groupRes.status === 'fulfilled') {
        setGroups(groupRes.value);
      }
      if (friendsRes.status === 'fulfilled') {
        setFriends(friendsRes.value);
      }
      setLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [user?.id]);

  // Periodic presence heartbeat + authorized peer presence check (friends & fellow group members only)
  useEffect(() => {
    if (!user?.id) return;
    let cancelled = false;
    const peerIds = participantIds.filter((id) => id !== user.id);

    const poll = async () => {
      void chatApi.heartbeatPresence().catch(() => {});
      if (peerIds.length === 0) return;
      try {
        const res = await chatApi.getPresence(peerIds);
        if (!cancelled && res?.online) {
          setOnlineByUserId(res.online);
        }
      } catch {
        // fail closed: keep previous offline state
      }
    };
    void poll();
    const timer = window.setInterval(() => {
      void poll();
    }, 30_000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [user?.id, participantIds]);

  // Active conversation messages + STOMP subscription + read receipts + typing indicator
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
        setConversations((prev) =>
          prev.map((c) => (c.conversationId === selectedId ? { ...c, unreadCount: 0 } : c)),
        );
      } catch (err) {
        if (!cancelled) {
          setNotice(
            err instanceof ApiClientError && err.status === 403
              ? 'You no longer have access to this conversation.'
              : 'Failed to load messages for this conversation.',
          );
        }
      }
    })();

    const client = createChatStompClient({
      onConnectionChange: (isUp) => {
        if (!cancelled) {
          setConnected(isUp);
          if (isUp) {
            void refreshConversations();
          }
        }
      },
      onError: (msg) => {
        if (!cancelled) setNotice(msg);
      },
    });
    const unsubscribe = client.subscribeConversation(selectedId, (event) => {
      if (cancelled) return;
      if (event.eventType === 'MESSAGE_CREATED' && event.message) {
        const incoming = event.message;
        setMessages((prev) =>
          prev.some((m) => m.messageId === incoming.messageId) ? prev : [...prev, incoming],
        );
        setTypingByUserId((prev) => ({ ...prev, [incoming.senderId]: false }));
        setConversations((prev) =>
          sortByLatest(
            prev.map((c) =>
              c.conversationId === incoming.conversationId
                ? {
                    ...c,
                    lastMessage: incoming,
                    updatedAt: incoming.createdAt,
                    unreadCount:
                      incoming.senderId === user?.id ? c.unreadCount ?? 0 : 0,
                  }
                : c,
            ),
          ),
        );
        if (incoming.senderId !== user?.id) {
          void chatApi.updateReadPosition(selectedId, incoming.messageId).catch(() => {});
        }
      } else if (event.eventType === 'READ_UPDATED' && event.lastReadMessageId) {
        setConversations((prev) =>
          prev.map((c) => {
            if (c.conversationId !== event.conversationId) return c;
            return {
              ...c,
              participants: c.participants.map((p) =>
                p.userId === event.userId
                  ? { ...p, lastReadMessageId: event.lastReadMessageId, lastReadAt: event.timestamp }
                  : p,
              ),
            };
          }),
        );
      } else if (event.eventType === 'TYPING' && event.userId !== user?.id) {
        setTypingByUserId((prev) => ({ ...prev, [event.userId]: Boolean(event.typing) }));
      }
    });
    void client.connect().catch(() => {});

    return () => {
      cancelled = true;
      unsubscribe();
      client.disconnect();
    };
  }, [selectedId, user?.id, refreshConversations]);

  const selectConversation = (conversationId: string) => {
    setPage(0);
    setMessages([]);
    setConversationCalls([]);
    setHasMore(false);
    setTypingByUserId({});
    setEmojiOpen(false);
    setSelectedId(conversationId);
  };

  useEffect(() => {
    if (typeof bottomRef.current?.scrollIntoView === 'function' && !loadingOlder) {
      bottomRef.current.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages.length, loadingOlder]);

  const handleLoadOlder = useCallback(async () => {
    if (!selectedId || !hasMore || loadingOlder) return;
    setLoadingOlder(true);
    const nextPage = page + 1;
    try {
      const res = await chatApi.getMessages(selectedId, nextPage, 30);
      setPage(nextPage);
      setHasMore(res.hasNext);
      setMessages((prev) => {
        const existingIds = new Set(prev.map((m) => m.messageId));
        const older = [...res.items].reverse().filter((m) => !existingIds.has(m.messageId));
        return [...older, ...prev];
      });
    } catch {
      setNotice('Failed to load older messages.');
    } finally {
      setLoadingOlder(false);
    }
  }, [selectedId, hasMore, loadingOlder, page]);

  const handleMessagesScroll = () => {
    const el = messagesRef.current;
    if (el && el.scrollTop < 48 && hasMore && !loadingOlder) {
      void handleLoadOlder();
    }
  };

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
        sortByLatest(prev.some((c) => c.conversationId === conv.conversationId) ? prev : [conv, ...prev]),
      );
      selectConversation(conv.conversationId);
      setSearchResults([]);
      setSearchQuery('');
      setNewChatOpen(false);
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
        sortByLatest(prev.some((c) => c.conversationId === conv.conversationId) ? prev : [conv, ...prev]),
      );
      selectConversation(conv.conversationId);
      setNewChatOpen(false);
    } catch {
      setNotice('Could not open group conversation.');
    }
  };

  const emitTyping = (value: string) => {
    if (!selectedId) return;
    const now = Date.now();
    if (value.trim().length > 0 && now - lastTypingSentRef.current > 2000) {
      lastTypingSentRef.current = now;
      void chatApi.sendTyping(selectedId, true).catch(() => {});
    }
    if (typingTimeoutRef.current) window.clearTimeout(typingTimeoutRef.current);
    typingTimeoutRef.current = window.setTimeout(() => {
      void chatApi.sendTyping(selectedId, false).catch(() => {});
    }, 2500);
  };

  const sendContent = async (content: string, retryId?: string) => {
    if (!selectedId || !content.trim() || sending) return;
    setSending(true);
    setNotice(null);
    try {
      const sent = await chatApi.sendMessage(selectedId, content.trim());
      if (retryId) {
        setFailedDrafts((prev) => prev.filter((f) => f.id !== retryId));
      } else {
        setDraft('');
      }
      setMessages((prev) =>
        prev.some((m) => m.messageId === sent.messageId) ? prev : [...prev, sent],
      );
      setConversations((prev) =>
        sortByLatest(
          prev.map((c) =>
            c.conversationId === selectedId
              ? { ...c, lastMessage: sent, updatedAt: sent.createdAt }
              : c,
          ),
        ),
      );
      void chatApi.sendTyping(selectedId, false).catch(() => {});
    } catch {
      if (!retryId) {
        setFailedDrafts((prev) => [
          ...prev,
          { id: `fail-${Date.now()}`, conversationId: selectedId, content: content.trim(), createdAt: new Date().toISOString() },
        ]);
        setDraft('');
      }
      setNotice('Failed to send message. Use Retry on the message below.');
    } finally {
      setSending(false);
    }
  };

  useEffect(() => {
    const convParam = searchParams.get('conversationId');
    if (!convParam || !conversations.some((c) => c.conversationId === convParam)) return;
    const handle = window.setTimeout(() => {
      setSelectedId(convParam);
      const next = new URLSearchParams(searchParams);
      next.delete('conversationId');
      setSearchParams(next, { replace: true });
    }, 0);
    return () => window.clearTimeout(handle);
  }, [conversations, searchParams, setSearchParams]);

  // Load call entries for the active conversation and refresh on SSE call events
  useEffect(() => {
    if (!selected) {
      return;
    }
    let cancelled = false;
    const loadCalls = async () => {
      try {
        const list =
          selected.type === 'GROUP' && selected.groupId
            ? await callsApi.listGroupCalls(selected.groupId)
            : await callsApi.listConversationCalls(selected.conversationId);
        if (!cancelled) setConversationCalls(list);
      } catch {
        if (!cancelled) setConversationCalls([]);
      }
    };
    void loadCalls();
    const onCallEvent = () => {
      void loadCalls();
    };
    window.addEventListener('circleup:call-event', onCallEvent);
    return () => {
      cancelled = true;
      window.removeEventListener('circleup:call-event', onCallEvent);
    };
  }, [selected]);

  const handleAttachImage = async (file: File | null) => {
    if (!file || !selected || !selectedId) return;
    if (selected.type !== 'GROUP' || !selected.groupId) {
      setNotice('Private image sharing currently requires a group conversation (Media Service scopes presigned uploads by group).');
      return;
    }
    if (!file.type.startsWith('image/')) {
      setNotice('Only image files can be attached.');
      return;
    }
    setUploadingImage(true);
    setNotice(null);
    try {
      const uploaded = await mediaApi.uploadMediaFile({
        groupId: selected.groupId,
        file,
      });
      const sent = await chatApi.sendImageMessage(selectedId, {
        mediaId: uploaded.id,
        mimeType: uploaded.contentType || file.type,
        sizeBytes: uploaded.fileSizeBytes ?? file.size,
        filename: uploaded.originalFilename || file.name,
      });
      setMessages((prev) =>
        prev.some((m) => m.messageId === sent.messageId) ? prev : [...prev, sent],
      );
      setConversations((prev) =>
        sortByLatest(
          prev.map((c) =>
            c.conversationId === selectedId
              ? { ...c, lastMessage: sent, updatedAt: sent.createdAt }
              : c,
          ),
        ),
      );
    } catch (err) {
      setNotice(
        err instanceof Error
          ? err.message
          : 'Unable to upload image. Verify it meets admin image size and storage rules.',
      );
    } finally {
      setUploadingImage(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleStartCall = async (type: 'AUDIO' | 'VIDEO') => {
    if (!selected) return;
    setNotice(null);
    const returnTo = `/chat?conversationId=${encodeURIComponent(selected.conversationId)}`;
    try {
      let resp;
      if (selected.type === 'GROUP' && selected.groupId) {
        resp = await callsApi.startCall({
          groupId: selected.groupId,
          callType: type,
          conversationId: selected.conversationId,
        });
      } else {
        const other = selected.participants.find((p) => p.userId !== user?.id);
        if (!other) {
          setNotice('Unable to determine the recipient for this direct call.');
          return;
        }
        resp = await callsApi.startCall({
          recipientUserId: other.userId,
          conversationId: selected.conversationId,
          callType: type,
        });
      }
      if (!resp.livekitToken) {
        setNotice('User is currently busy on another call.');
        return;
      }
      const navState: AcceptedCallNavigationState = {
        acceptedCall: resp,
        acceptedGroupName: getConversationTitle(selected),
        acceptedNonce: Date.now(),
        returnTo,
      };
      navigate('/calls', { state: navState });
    } catch (err) {
      if (err instanceof ApiClientError && err.status === 403) {
        setNotice('Calls are only allowed between accepted friends or group members.');
      } else if (err instanceof ApiClientError && err.status === 409) {
        setNotice('An active call already exists for this group. Use Join call below.');
      } else {
        setNotice('Unable to start call. Confirm Call Service and LiveKit are available.');
      }
    }
  };

  const handleJoinActiveCall = async (callId: string) => {
    if (!selected) return;
    setNotice(null);
    const returnTo = `/chat?conversationId=${encodeURIComponent(selected.conversationId)}`;
    try {
      const resp = await callsApi.joinCall(callId);
      const navState: AcceptedCallNavigationState = {
        acceptedCall: resp,
        acceptedGroupName: getConversationTitle(selected),
        acceptedNonce: Date.now(),
        returnTo,
      };
      navigate('/calls', { state: navState });
    } catch {
      setNotice('Unable to join the active call.');
    }
  };

  const activeGroupCall = useMemo(
    () =>
      selected?.type === 'GROUP'
        ? conversationCalls.find((c) => c.status === 'ACTIVE') ?? null
        : null,
    [selected, conversationCalls],
  );

  const isMessageReadByOther = (m: MessageResponse): boolean => {
    if (!selected || m.senderId !== user?.id) return false;
    const msgTime = new Date(m.createdAt).getTime();
    return selected.participants.some((p) => {
      if (p.userId === user?.id) return false;
      if (p.lastReadMessageId === m.messageId) return true;
      return Boolean(p.lastReadAt && new Date(p.lastReadAt).getTime() >= msgTime);
    });
  };

  const activeTypingNames = Object.entries(typingByUserId)
    .filter(([uid, isTyping]) => isTyping && uid !== user?.id)
    .map(([uid]) => formatMemberDisplayName(uid, profiles));

  const visibleFailed = failedDrafts.filter((f) => f.conversationId === selectedId);

  return (
    <div className="cu-chat-shell">
      {notice && <StatusNotice tone="warning" title="Chat notice" message={notice} />}

      <section
        className={`cu-chat${selectedId ? ' cu-chat--has-selection' : ''}`}
        aria-label="CircleUp Chat"
      >
        <aside className="cu-chat__sidebar">
          <div className="cu-chat__sidebar-header">
            <div className="cu-chat__sidebar-top">
              <h1 className="cu-chat__sidebar-title">Chats</h1>
              <button
                type="button"
                className="cu-btn cu-btn--primary cu-btn--sm"
                onClick={() => setNewChatOpen(true)}
              >
                New chat
              </button>
            </div>
            <input
              type="search"
              className="cu-input"
              aria-label="Filter conversations"
              placeholder="Search conversations..."
              value={filterQuery}
              onChange={(e) => setFilterQuery(e.target.value)}
            />
          </div>

          <div className="cu-chat__list" role="list">
            {loading ? (
              <div style={{ padding: '1rem' }} className="cu-chat__meta">
                Loading conversations...
              </div>
            ) : filteredConversations.length === 0 ? (
              <div style={{ padding: '1rem' }} className="cu-chat__meta">
                No conversations yet. Click New chat to start one.
              </div>
            ) : (
              filteredConversations.map((c) => {
                const title = getConversationTitle(c);
                const unread = c.unreadCount ?? 0;
                const online = isDirectOtherOnline(c);
                const timeIso = c.lastMessage?.createdAt ?? c.updatedAt;
                return (
                  <button
                    key={c.conversationId}
                    type="button"
                    className={`cu-chat__item${c.conversationId === selectedId ? ' cu-chat__item--active' : ''}`}
                    onClick={() => selectConversation(c.conversationId)}
                  >
                    <span className="cu-chat__avatar-wrap" aria-hidden="true">
                      <span className="cu-chat__avatar">{getInitial(title)}</span>
                      {online && <span className="cu-chat__presence-dot" />}
                    </span>
                    <div className="cu-chat__item-body">
                      <div className="cu-chat__item-row">
                        <span className="cu-chat__item-name">{title}</span>
                        <span className="cu-chat__meta" style={{ marginTop: 0 }}>{formatTime(timeIso)}</span>
                      </div>
                      <div className="cu-chat__item-row">
                        <span className="cu-chat__item-preview">
                          {c.lastMessage ? c.lastMessage.content : 'No messages yet'}
                        </span>
                        {unread > 0 && (
                          <span className="cu-chat__unread" aria-label={`${unread} unread`}>
                            {unread > 99 ? '99+' : unread}
                          </span>
                        )}
                      </div>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </aside>

        <div className="cu-chat__main">
          {!selected ? (
            <div className="cu-chat__empty">
              <EmptyState
                icon={<span aria-hidden="true">💬</span>}
                title="Select a conversation"
                description="Choose a chat on the left or click New chat to message a friend or open a group."
              />
            </div>
          ) : (
            <>
              <header className="cu-chat__header">
                <div className="cu-chat__header-left">
                  <button
                    type="button"
                    className="cu-btn cu-btn--secondary cu-btn--sm cu-chat__back"
                    onClick={() => setSelectedId(null)}
                    aria-label="Back to conversations"
                  >
                    Back
                  </button>
                  <span className="cu-chat__avatar-wrap" aria-hidden="true">
                    <span className="cu-chat__avatar">{getInitial(getConversationTitle(selected))}</span>
                    {isDirectOtherOnline(selected) && <span className="cu-chat__presence-dot" />}
                  </span>
                  <div style={{ minWidth: 0 }}>
                    <strong style={{ display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {getConversationTitle(selected)}
                    </strong>
                    <div className="cu-chat__meta" style={{ marginTop: 0 }}>
                      {selected.type === 'GROUP'
                        ? `${selected.participants.length} members`
                        : isDirectOtherOnline(selected)
                          ? 'Online'
                          : 'Offline'}
                      {' · '}
                      {connected ? 'Live' : 'Reconnecting...'}
                    </div>
                  </div>
                </div>
                <div style={{ display: 'flex', gap: '0.4rem' }}>
                  <button
                    type="button"
                    className="cu-btn cu-btn--secondary cu-btn--sm"
                    onClick={() => void handleStartCall('AUDIO')}
                    aria-label="Start voice call"
                  >
                    Audio
                  </button>
                  <button
                    type="button"
                    className="cu-btn cu-btn--secondary cu-btn--sm"
                    onClick={() => void handleStartCall('VIDEO')}
                    aria-label="Start video call"
                  >
                    Video
                  </button>
                </div>
              </header>

              {activeGroupCall && (
                <div className="cu-chat__call-banner" role="status">
                  <span>
                    Active {activeGroupCall.callType === 'VIDEO' ? 'video' : 'audio'} call in this group
                  </span>
                  <button
                    type="button"
                    className="cu-btn cu-btn--primary cu-btn--sm"
                    onClick={() => void handleJoinActiveCall(activeGroupCall.id)}
                  >
                    Join call
                  </button>
                </div>
              )}

              <div
                className="cu-chat__messages"
                ref={messagesRef}
                onScroll={handleMessagesScroll}
              >
                {loadingOlder && (
                  <div className="cu-chat__meta" style={{ alignSelf: 'center' }}>
                    Loading older messages...
                  </div>
                )}
                {(() => {
                  type TimelineItem =
                    | { kind: 'msg'; time: number; msg: MessageResponse }
                    | { kind: 'call'; time: number; call: CallSessionResponse };
                  const items: TimelineItem[] = [
                    ...messages.map((msg) => ({
                      kind: 'msg' as const,
                      time: new Date(msg.createdAt).getTime(),
                      msg,
                    })),
                    ...conversationCalls.map((call) => ({
                      kind: 'call' as const,
                      time: new Date(call.startedAt).getTime(),
                      call,
                    })),
                  ].sort((a, b) => a.time - b.time);

                  let prevDateLabel: string | null = null;
                  return items.map((item) => {
                    const iso = item.kind === 'msg' ? item.msg.createdAt : item.call.startedAt;
                    const dateLabel = formatDateLabel(iso);
                    const showDateSep = dateLabel && dateLabel !== prevDateLabel;
                    prevDateLabel = dateLabel;

                    if (item.kind === 'call') {
                      const entry = getCallEntryLabel(item.call, user?.id);
                      return (
                        <div key={`call-${item.call.id}`} style={{ display: 'flex', flexDirection: 'column' }}>
                          {showDateSep && <span className="cu-chat__date-sep">{dateLabel}</span>}
                          <div className={`cu-chat__call-entry${entry.missed ? ' cu-chat__call-entry--missed' : ''}`}>
                            <span>{entry.text}</span>
                            <span>· {formatTime(item.call.startedAt)}</span>
                          </div>
                        </div>
                      );
                    }

                    const m = item.msg;
                    const mine = m.senderId === user?.id;
                    const read = mine && isMessageReadByOther(m);
                    return (
                      <div key={m.messageId} style={{ display: 'flex', flexDirection: 'column' }}>
                        {showDateSep && <span className="cu-chat__date-sep">{dateLabel}</span>}
                        <div className={`cu-chat__bubble${mine ? ' cu-chat__bubble--mine' : ''}`}>
                          {!mine && selected.type === 'GROUP' && (
                            <div className="cu-chat__meta" style={{ marginTop: 0, marginBottom: '0.15rem' }}>
                              {formatMemberDisplayName(m.senderId, profiles)}
                            </div>
                          )}
                          {m.messageType === 'IMAGE' && m.attachmentMediaId ? (
                          <ChatImageAttachment
                            mediaId={m.attachmentMediaId}
                            alt={m.attachmentFilename || m.content || 'Chat image'}
                          />
                        ) : (
                          <div>{m.content}</div>
                        )}
                          <div className="cu-chat__meta">
                            <span>{formatTime(m.createdAt)}</span>
                            {mine && (
                              <span aria-label={read ? 'Read' : 'Sent'}>
                                {read ? '✓✓ Read' : '✓ Sent'}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  });
                })()}
                {visibleFailed.map((f) => (
                  <div key={f.id} className="cu-chat__bubble cu-chat__bubble--mine cu-chat__bubble--failed">
                    <div>{f.content}</div>
                    <div className="cu-chat__meta">
                      <span>Failed to send</span>
                      <button
                        type="button"
                        className="cu-btn cu-btn--secondary cu-btn--sm"
                        onClick={() => void sendContent(f.content, f.id)}
                      >
                        Retry
                      </button>
                    </div>
                  </div>
                ))}
                <div ref={bottomRef} />
              </div>

              <div className="cu-chat__typing" aria-live="polite">
                {activeTypingNames.length > 0 ? `${activeTypingNames.join(', ')} typing...` : ''}
              </div>

              <div className="cu-chat__composer-wrap">
                {emojiOpen && (
                  <div className="cu-chat__emoji-popover" role="dialog" aria-label="Emoji picker">
                    {QUICK_EMOJIS.map((emoji) => (
                      <button
                        key={emoji}
                        type="button"
                        className="cu-chat__emoji-btn"
                        onClick={() => {
                          setDraft((prev) => prev + emoji);
                          setEmojiOpen(false);
                        }}
                      >
                        {emoji}
                      </button>
                    ))}
                  </div>
                )}
                <form
                  className="cu-chat__composer"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void sendContent(draft);
                  }}
                >
                  <button
                    type="button"
                    className="cu-btn cu-btn--secondary cu-btn--sm"
                    aria-label="Toggle emoji picker"
                    onClick={() => setEmojiOpen((prev) => !prev)}
                  >
                    😊
                  </button>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*"
                    style={{ display: 'none' }}
                    onChange={(e) => void handleAttachImage(e.target.files?.[0] ?? null)}
                  />
                  <button
                    type="button"
                    className="cu-btn cu-btn--secondary cu-btn--sm"
                    aria-label="Attach image"
                    title={
                      selected.type === 'GROUP'
                        ? 'Attach private image (via Media Service & MinIO)'
                        : 'Private image upload requires a group conversation'
                    }
                    disabled={uploadingImage || sending}
                    onClick={() => fileInputRef.current?.click()}
                  >
                    {uploadingImage ? '...' : '📎'}
                  </button>
                  <input
                    type="text"
                    className="cu-input"
                    aria-label="Message"
                    placeholder="Type a message..."
                    value={draft}
                    onChange={(e) => {
                      setDraft(e.target.value);
                      emitTyping(e.target.value);
                    }}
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
              </div>
            </>
          )}
        </div>
      </section>

      {newChatOpen && (
        <div
          className="cu-chat__modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="New chat"
          onClick={() => setNewChatOpen(false)}
        >
          <div className="cu-chat__modal" onClick={(e) => e.stopPropagation()}>
            <div className="cu-chat__item-row">
              <strong>New chat</strong>
              <button
                type="button"
                className="cu-btn cu-btn--secondary cu-btn--sm"
                onClick={() => setNewChatOpen(false)}
              >
                Close
              </button>
            </div>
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
                        <div className="cu-chat__item-body">
                          <span className="cu-chat__item-name">{u.fullName || u.email}</span>
                          <span className="cu-chat__item-preview">{u.email} · Friend — Start chat</span>
                        </div>
                      </button>
                    );
                  }
                  return (
                    <div key={u.userId} className="cu-chat__item" style={{ cursor: 'default' }}>
                      <div className="cu-chat__item-body">
                        <span className="cu-chat__item-name">{u.fullName || u.email}</span>
                        <span className="cu-chat__item-preview">
                          {u.email} · <Link to="/friends" onClick={() => setNewChatOpen(false)}>Add friend first</Link>
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {friends.length > 0 && (
              <>
                <span className="cu-chat__meta" style={{ fontWeight: 600 }}>Friends</span>
                {friends.map((f) => (
                  <button
                    key={f.userId}
                    type="button"
                    className="cu-chat__item"
                    onClick={() => void handleStartDirect(f.userId)}
                  >
                    <span className="cu-chat__avatar">{getInitial(f.fullName || f.email || '?')}</span>
                    <div className="cu-chat__item-body">
                      <span className="cu-chat__item-name">{f.fullName || f.email}</span>
                      <span className="cu-chat__item-preview">{f.email}</span>
                    </div>
                  </button>
                ))}
              </>
            )}

            {groupsWithoutConversation.length > 0 && (
              <>
                <span className="cu-chat__meta" style={{ fontWeight: 600 }}>Groups without chat</span>
                {groupsWithoutConversation.map((g) => (
                  <button
                    key={g.groupId}
                    type="button"
                    className="cu-chat__item"
                    onClick={() => void handleOpenGroup(g.groupId)}
                  >
                    <span className="cu-chat__avatar">{getInitial(g.name)}</span>
                    <div className="cu-chat__item-body">
                      <span className="cu-chat__item-name">{g.name}</span>
                      <span className="cu-chat__item-preview">Open group chat</span>
                    </div>
                  </button>
                ))}
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
