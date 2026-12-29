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
const MAX_ATTACHMENT_BYTES = 25 * 1024 * 1024;
const BLOCKED_EXTENSIONS = new Set([
  '.exe', '.msi', '.bat', '.cmd', '.sh', '.bash', '.ps1', '.dll', '.so',
  '.jar', '.com', '.scr', '.vbs', '.js', '.mjs', '.php', '.py', '.rb',
  '.html', '.htm', '.xhtml', '.svg', '.svgz', '.xml',
]);
const ACCEPTED_FILE_TYPES =
  'image/jpeg,image/png,image/webp,image/gif,video/mp4,video/webm,video/quicktime,audio/mpeg,audio/wav,audio/ogg,audio/mp4,.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.zip';

interface FailedDraft {
  id: string;
  conversationId: string;
  content: string;
  file?: File;
  replyToMessageId?: string | null;
  createdAt: string;
}

function fileExt(name: string): string {
  const dot = name.lastIndexOf('.');
  return dot >= 0 ? name.slice(dot).toLowerCase() : '';
}

function formatBytes(bytes?: number | null): string {
  if (!bytes || bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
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
  if (call.status === 'ACTIVE') return { text: `${kind} in progress`, missed: false };
  const myPart = call.participants.find((p) => p.userId === currentUserId);
  if (call.participants.some((p) => p.status === 'BUSY')) return { text: `${kind} · Busy`, missed: true };
  if (myPart?.status === 'MISSED' || myPart?.status === 'NO_ANSWER') {
    return { text: `Missed ${kind.toLowerCase()}`, missed: true };
  }
  if (myPart?.status === 'DECLINED') return { text: `Declined ${kind.toLowerCase()}`, missed: true };
  const dur = formatCallDuration(call.startedAt, call.endedAt);
  return { text: dur ? `${kind} · ${dur}` : `${kind} ended`, missed: false };
}

function PhoneSvg() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.13.96.36 1.9.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.91.34 1.85.57 2.81.7A2 2 0 0 1 22 16.92z" />
    </svg>
  );
}

function VideoSvg() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="m16 13 5.223 3.482a.5.5 0 0 0 .777-.416V7.87a.5.5 0 0 0-.752-.432L16 10.5" />
      <rect x="2" y="6" width="14" height="12" rx="2" />
    </svg>
  );
}

function SearchSvg() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="11" cy="11" r="8" />
      <line x1="21" y1="21" x2="16.65" y2="16.65" />
    </svg>
  );
}

function InfoSvg() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="10" />
      <line x1="12" y1="16" x2="12" y2="12" />
      <line x1="12" y1="8" x2="12.01" y2="8" />
    </svg>
  );
}

function PrivateAttachmentView({
  msg,
  onOpenLightbox,
}: {
  msg: MessageResponse;
  onOpenLightbox: (url: string, alt: string) => void;
}) {
  const [objectUrl, setObjectUrl] = useState<string | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    let cancelled = false;
    let created: string | null = null;

    if (msg.hasPrivateAttachment) {
      chatApi
        .fetchAttachmentBlob(msg.conversationId, msg.messageId)
        .then((blob) => {
          created = URL.createObjectURL(blob);
          if (!cancelled) setObjectUrl(created);
        })
        .catch(() => {
          if (!cancelled) setError(true);
        });
    } else if (msg.attachmentMediaId) {
      mediaApi
        .getDownloadUrl(msg.attachmentMediaId)
        .then((res) => {
          if (!cancelled) setObjectUrl(res.downloadUrl);
        })
        .catch(() => {
          if (!cancelled) setError(true);
        });
    }

    return () => {
      cancelled = true;
      if (created) URL.revokeObjectURL(created);
    };
  }, [msg.conversationId, msg.messageId, msg.hasPrivateAttachment, msg.attachmentMediaId]);

  const filename = msg.attachmentFilename || 'attachment';
  const sizeLabel = formatBytes(msg.attachmentSizeBytes);

  const handleDownload = async () => {
    try {
      const url = objectUrl;
      if (!url) return;
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
    } catch {
      setError(true);
    }
  };

  if (error) return <span className="cu-chat__meta">Attachment unavailable</span>;
  if (!objectUrl) return <span className="cu-chat__meta">Loading attachment...</span>;

  if (msg.messageType === 'IMAGE') {
    return (
      <div className="cu-chat__image-wrap">
        <img
          src={objectUrl}
          alt={filename}
          className="cu-chat__image"
          onClick={() => onOpenLightbox(objectUrl, filename)}
        />
        {msg.content && msg.content !== filename && <div>{msg.content}</div>}
      </div>
    );
  }
  if (msg.messageType === 'VIDEO') {
    return (
      <div className="cu-chat__image-wrap">
        <video src={objectUrl} controls className="cu-chat__video" />
        {msg.content && msg.content !== filename && <div>{msg.content}</div>}
      </div>
    );
  }
  if (msg.messageType === 'AUDIO') {
    return (
      <div className="cu-chat__image-wrap">
        <audio src={objectUrl} controls className="cu-chat__audio" />
        <span className="cu-chat__meta">{filename}</span>
        {msg.content && msg.content !== filename && <div>{msg.content}</div>}
      </div>
    );
  }
  return (
    <div className="cu-chat__file-card">
      <span aria-hidden="true">📄</span>
      <div className="cu-chat__file-meta">
        <div className="cu-chat__file-name" title={filename}>{filename}</div>
        {sizeLabel && <div className="cu-chat__meta" style={{ marginTop: 0 }}>{sizeLabel}</div>}
      </div>
      <button type="button" className="cu-btn cu-btn--secondary cu-btn--sm" onClick={() => void handleDownload()}>
        Download
      </button>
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
  const [pendingFile, setPendingFile] = useState<File | null>(null);
  const [pendingPreviewUrl, setPendingPreviewUrl] = useState<string | null>(null);
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [replyTo, setReplyTo] = useState<MessageResponse | null>(null);
  const [filterQuery, setFilterQuery] = useState('');
  const [chatSearchOpen, setChatSearchOpen] = useState(false);
  const [chatSearchQuery, setChatSearchQuery] = useState('');
  const [chatSearchHits, setChatSearchHits] = useState<MessageResponse[]>([]);
  const [highlightMsgId, setHighlightMsgId] = useState<string | null>(null);
  const [infoOpen, setInfoOpen] = useState(false);
  const [infoTab, setInfoTab] = useState<'members' | 'files'>('members');
  const [sharedFiles, setSharedFiles] = useState<MessageResponse[]>([]);
  const [dragActive, setDragActive] = useState(false);
  const [newMsgJumpCount, setNewMsgJumpCount] = useState(0);
  const [lightbox, setLightbox] = useState<{ url: string; alt: string } | null>(null);
  const [newChatOpen, setNewChatOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<ChatUserSearchResult[]>([]);
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [connected, setConnected] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [onlineByUserId, setOnlineByUserId] = useState<Record<string, boolean>>({});
  const [typingByUserId, setTypingByUserId] = useState<Record<string, boolean>>({});

  const bottomRef = useRef<HTMLDivElement | null>(null);
  const messagesRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const uploadAbortRef = useRef<AbortController | null>(null);
  const typingTimeoutRef = useRef<number | null>(null);
  const lastTypingSentRef = useRef<number>(0);
  const handledDirectParamRef = useRef<string | null>(null);
  const nearBottomRef = useRef(true);

  const friendIds = useMemo(() => new Set(friends.map((f) => f.userId)), [friends]);
  const selected = useMemo(
    () => conversations.find((c) => c.conversationId === selectedId) ?? null,
    [conversations, selectedId],
  );
  const messageById = useMemo(() => {
    const map = new Map<string, MessageResponse>();
    messages.forEach((m) => map.set(m.messageId, m));
    return map;
  }, [messages]);

  const participantIds = useMemo(() => {
    const ids = new Set<string>();
    conversations.forEach((c) => {
      c.participants.forEach((p) => ids.add(p.userId));
      if (c.lastMessage) ids.add(c.lastMessage.senderId);
    });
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

  const clearPendingFile = useCallback(() => {
    setPendingFile(null);
    setPendingPreviewUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return null;
    });
    setUploadProgress(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
  }, []);

  const stageFile = useCallback((file: File | null) => {
    if (!file) return;
    const ext = fileExt(file.name);
    if (BLOCKED_EXTENSIONS.has(ext) || file.type === 'text/html' || file.type === 'image/svg+xml') {
      setNotice('Executables, HTML, and SVG files are blocked for security reasons.');
      return;
    }
    if (file.size > MAX_ATTACHMENT_BYTES) {
      setNotice('File exceeds the 25 MB maximum upload limit.');
      return;
    }
    setNotice(null);
    setPendingFile(file);
    setPendingPreviewUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return file.type.startsWith('image/') || file.type.startsWith('video/')
        ? URL.createObjectURL(file)
        : null;
    });
  }, []);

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
      if (convRes.status === 'fulfilled') setConversations(sortByLatest(convRes.value));
      else setNotice('Chat Service is not reachable yet. Confirm chat-service is started.');
      if (groupRes.status === 'fulfilled') setGroups(groupRes.value);
      if (friendsRes.status === 'fulfilled') setFriends(friendsRes.value);
      setLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [user?.id]);

  useEffect(() => {
    if (!user?.id) return;
    let cancelled = false;
    const peerIds = participantIds.filter((id) => id !== user.id);
    const poll = async () => {
      void chatApi.heartbeatPresence().catch(() => {});
      if (peerIds.length === 0) return;
      try {
        const res = await chatApi.getPresence(peerIds);
        if (!cancelled && res?.online) setOnlineByUserId(res.online);
      } catch {
        // fail closed
      }
    };
    void poll();
    const timer = window.setInterval(() => void poll(), 30_000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [user?.id, participantIds]);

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
        if (last) void chatApi.updateReadPosition(selectedId, last.messageId).catch(() => {});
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
          if (isUp) void refreshConversations();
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
        if (incoming.senderId !== user?.id && !nearBottomRef.current) {
          setNewMsgJumpCount((c) => c + 1);
        }
        setConversations((prev) =>
          sortByLatest(
            prev.map((c) =>
              c.conversationId === incoming.conversationId
                ? {
                    ...c,
                    lastMessage: incoming,
                    updatedAt: incoming.createdAt,
                    unreadCount: incoming.senderId === user?.id ? c.unreadCount ?? 0 : 0,
                  }
                : c,
            ),
          ),
        );
        if (incoming.senderId !== user?.id) {
          void chatApi.updateReadPosition(selectedId, incoming.messageId).catch(() => {});
        }
      } else if (event.eventType === 'MESSAGE_DELETED' && event.message) {
        const deleted = event.message;
        setMessages((prev) => prev.map((m) => (m.messageId === deleted.messageId ? deleted : m)));
        setSharedFiles((prev) => prev.filter((m) => m.messageId !== deleted.messageId));
      } else if (event.eventType === 'READ_UPDATED' && event.lastReadMessageId) {
        setConversations((prev) =>
          prev.map((c) =>
            c.conversationId !== event.conversationId
              ? c
              : {
                  ...c,
                  participants: c.participants.map((p) =>
                    p.userId === event.userId
                      ? { ...p, lastReadMessageId: event.lastReadMessageId, lastReadAt: event.timestamp }
                      : p,
                  ),
                },
          ),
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

  useEffect(() => {
    if (!selected) return;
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
    const onCallEvent = () => void loadCalls();
    window.addEventListener('circleup:call-event', onCallEvent);
    return () => {
      cancelled = true;
      window.removeEventListener('circleup:call-event', onCallEvent);
    };
  }, [selected]);

  useEffect(() => {
    if (!infoOpen || infoTab !== 'files' || !selectedId) return;
    let cancelled = false;
    chatApi
      .listSharedAttachments(selectedId)
      .then((list) => {
        if (!cancelled) setSharedFiles(list);
      })
      .catch(() => {
        if (!cancelled) setSharedFiles([]);
      });
    return () => {
      cancelled = true;
    };
  }, [infoOpen, infoTab, selectedId]);

  const selectConversation = (conversationId: string) => {
    setPage(0);
    setMessages([]);
    setConversationCalls([]);
    setSharedFiles([]);
    setChatSearchOpen(false);
    setChatSearchHits([]);
    setChatSearchQuery('');
    setReplyTo(null);
    setNewMsgJumpCount(0);
    setHasMore(false);
    setTypingByUserId({});
    setEmojiOpen(false);
    clearPendingFile();
    setSelectedId(conversationId);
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

  const scrollToBottom = () => {
    if (typeof bottomRef.current?.scrollIntoView === 'function') {
      bottomRef.current.scrollIntoView({ behavior: 'smooth' });
    }
    setNewMsgJumpCount(0);
    nearBottomRef.current = true;
  };

  useEffect(() => {
    if (nearBottomRef.current && !loadingOlder && typeof bottomRef.current?.scrollIntoView === 'function') {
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
    if (!el) return;
    const distFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    nearBottomRef.current = distFromBottom < 120;
    if (nearBottomRef.current && newMsgJumpCount > 0) {
      setNewMsgJumpCount(0);
    }
    if (el.scrollTop < 48 && hasMore && !loadingOlder) {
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
      setSearchResults(await chatApi.searchUsers(q, 10));
    } catch {
      setNotice('Unable to search users right now.');
    }
  };

  const handleSearchInChat = async (q: string) => {
    setChatSearchQuery(q);
    if (!selectedId || q.trim().length < 2) {
      setChatSearchHits([]);
      return;
    }
    try {
      setChatSearchHits(await chatApi.searchMessages(selectedId, q.trim()));
    } catch {
      setChatSearchHits([]);
    }
  };

  const jumpToMessage = (messageId: string) => {
    setHighlightMsgId(messageId);
    const el = document.getElementById(`chat-msg-${messageId}`);
    if (el && typeof el.scrollIntoView === 'function') {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
    window.setTimeout(() => setHighlightMsgId(null), 2000);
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
    // eslint-disable-next-line react-hooks/exhaustive-deps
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

  const appendSentMessage = (sent: MessageResponse, convId: string) => {
    setMessages((prev) => (prev.some((m) => m.messageId === sent.messageId) ? prev : [...prev, sent]));
    setConversations((prev) =>
      sortByLatest(
        prev.map((c) =>
          c.conversationId === convId ? { ...c, lastMessage: sent, updatedAt: sent.createdAt } : c,
        ),
      ),
    );
  };

  const sendContent = async (content: string, file?: File | null, retryId?: string, retryReplyId?: string | null) => {
    const trimmed = content.trim();
    if (!selectedId || (!trimmed && !file) || sending) return;
    const replyId = retryId ? retryReplyId : replyTo?.messageId ?? null;
    setSending(true);
    setNotice(null);
    try {
      let sent: MessageResponse;
      if (file) {
        const abort = new AbortController();
        uploadAbortRef.current = abort;
        setUploadProgress(0);
        sent = await chatApi.uploadAttachment(selectedId, file, {
          caption: trimmed || undefined,
          replyToMessageId: replyId,
          onProgress: (p) => setUploadProgress(p),
          signal: abort.signal,
        });
        clearPendingFile();
      } else {
        sent = await chatApi.sendMessage(selectedId, trimmed, replyId);
      }
      if (retryId) setFailedDrafts((prev) => prev.filter((f) => f.id !== retryId));
      else {
        setDraft('');
        setReplyTo(null);
      }
      appendSentMessage(sent, selectedId);
      void chatApi.sendTyping(selectedId, false).catch(() => {});
    } catch (err) {
      if (err instanceof Error && err.name === 'CanceledError') {
        setNotice('Upload cancelled.');
      } else {
        if (!retryId) {
          setFailedDrafts((prev) => [
            ...prev,
            {
              id: `fail-${Date.now()}`,
              conversationId: selectedId,
              content: trimmed,
              file: file ?? undefined,
              replyToMessageId: replyId,
              createdAt: new Date().toISOString(),
            },
          ]);
          setDraft('');
          if (file) clearPendingFile();
        }
        setNotice(err instanceof ApiClientError ? err.message : 'Failed to send. Use Retry below.');
      }
    } finally {
      uploadAbortRef.current = null;
      setUploadProgress(null);
      setSending(false);
    }
  };

  const handleDeleteMessage = async (msg: MessageResponse) => {
    if (!selectedId || msg.senderId !== user?.id) return;
    try {
      const deleted = await chatApi.deleteMessage(selectedId, msg.messageId);
      setMessages((prev) => prev.map((m) => (m.messageId === deleted.messageId ? deleted : m)));
      setSharedFiles((prev) => prev.filter((m) => m.messageId !== deleted.messageId));
    } catch {
      setNotice('Could not delete message.');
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
      selected?.type === 'GROUP' ? conversationCalls.find((c) => c.status === 'ACTIVE') ?? null : null,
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
        className={`cu-chat${selectedId ? ' cu-chat--has-selection' : ''}${infoOpen && selected ? ' cu-chat--with-info' : ''}`}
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
              <div style={{ padding: '1rem' }} className="cu-chat__meta">Loading conversations...</div>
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
                const lastSender = c.lastMessage
                  ? c.lastMessage.senderId === user?.id
                    ? 'You'
                    : formatMemberDisplayName(c.lastMessage.senderId, profiles)
                  : '';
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
                          {c.lastMessage
                            ? c.type === 'GROUP' && lastSender
                              ? `${lastSender}: ${c.lastMessage.content}`
                              : c.lastMessage.content
                            : 'No messages yet'}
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

        <div
          className={`cu-chat__main${dragActive ? ' cu-chat__main--drop' : ''}`}
          onDragOver={(e) => {
            if (!selected) return;
            e.preventDefault();
            setDragActive(true);
          }}
          onDragLeave={() => setDragActive(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragActive(false);
            if (!selected) return;
            const dropped = e.dataTransfer.files?.[0];
            if (dropped) stageFile(dropped);
          }}
        >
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
                <div className="cu-chat__header-actions">
                  <button
                    type="button"
                    className="cu-chat__icon-btn"
                    onClick={() => void handleStartCall('AUDIO')}
                    aria-label="Start voice call"
                    title="Voice call"
                  >
                    <PhoneSvg />
                  </button>
                  <button
                    type="button"
                    className="cu-chat__icon-btn"
                    onClick={() => void handleStartCall('VIDEO')}
                    aria-label="Start video call"
                    title="Video call"
                  >
                    <VideoSvg />
                  </button>
                  <button
                    type="button"
                    className={`cu-chat__icon-btn${chatSearchOpen ? ' cu-chat__icon-btn--active' : ''}`}
                    onClick={() => setChatSearchOpen((v) => !v)}
                    aria-label="Search in chat"
                    title="Search in chat"
                  >
                    <SearchSvg />
                  </button>
                  <button
                    type="button"
                    className={`cu-chat__icon-btn${infoOpen ? ' cu-chat__icon-btn--active' : ''}`}
                    onClick={() => setInfoOpen((v) => !v)}
                    aria-label="Conversation info"
                    title="Members & shared files"
                  >
                    <InfoSvg />
                  </button>
                </div>
              </header>

              {chatSearchOpen && (
                <>
                  <div className="cu-chat__search-bar">
                    <input
                      type="search"
                      className="cu-input"
                      aria-label="Search messages"
                      placeholder="Search in this conversation..."
                      value={chatSearchQuery}
                      onChange={(e) => void handleSearchInChat(e.target.value)}
                    />
                    <button
                      type="button"
                      className="cu-btn cu-btn--secondary cu-btn--sm"
                      onClick={() => {
                        setChatSearchOpen(false);
                        setChatSearchHits([]);
                        setChatSearchQuery('');
                      }}
                    >
                      Close
                    </button>
                  </div>
                  {chatSearchHits.length > 0 && (
                    <div className="cu-chat__search-results">
                      {chatSearchHits.map((hit) => (
                        <button
                          key={hit.messageId}
                          type="button"
                          className="cu-chat__search-hit"
                          onClick={() => jumpToMessage(hit.messageId)}
                        >
                          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            <strong>{formatMemberDisplayName(hit.senderId, profiles)}:</strong> {hit.content}
                          </span>
                          <span className="cu-chat__meta" style={{ marginTop: 0 }}>{formatTime(hit.createdAt)}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </>
              )}

              {activeGroupCall && (
                <div className="cu-chat__call-banner" role="status">
                  <span>Active {activeGroupCall.callType === 'VIDEO' ? 'video' : 'audio'} call in this group</span>
                  <button
                    type="button"
                    className="cu-btn cu-btn--primary cu-btn--sm"
                    onClick={() => void handleJoinActiveCall(activeGroupCall.id)}
                  >
                    Join call
                  </button>
                </div>
              )}

              <div className="cu-chat__messages-wrap">
                <div
                  className="cu-chat__messages"
                  ref={messagesRef}
                  onScroll={handleMessagesScroll}
                >
                  {loadingOlder && (
                    <div className="cu-chat__meta" style={{ alignSelf: 'center' }}>Loading older messages...</div>
                  )}
                  {(() => {
                    type TimelineItem =
                      | { kind: 'msg'; time: number; msg: MessageResponse }
                      | { kind: 'call'; time: number; call: CallSessionResponse };
                    const items: TimelineItem[] = [
                      ...messages.map((msg) => ({ kind: 'msg' as const, time: new Date(msg.createdAt).getTime(), msg })),
                      ...conversationCalls.map((call) => ({ kind: 'call' as const, time: new Date(call.startedAt).getTime(), call })),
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
                      const isDeleted = Boolean(m.deletedAt);
                      const read = mine && !isDeleted && isMessageReadByOther(m);
                      const senderName = formatMemberDisplayName(m.senderId, profiles);
                      const replied = m.replyToMessageId ? messageById.get(m.replyToMessageId) : null;
                      const isAttachment =
                        !isDeleted && (m.hasPrivateAttachment || Boolean(m.attachmentMediaId));

                      return (
                        <div key={m.messageId} id={`chat-msg-${m.messageId}`} style={{ display: 'flex', flexDirection: 'column' }}>
                          {showDateSep && <span className="cu-chat__date-sep">{dateLabel}</span>}
                          <div className={`cu-chat__msg-row${mine ? ' cu-chat__msg-row--mine' : ''}`}>
                            {!mine && selected.type === 'GROUP' && (
                              <span className="cu-chat__avatar cu-chat__avatar--sm" title={senderName} aria-hidden="true">
                                {getInitial(senderName)}
                              </span>
                            )}
                            <div
                              className={`cu-chat__bubble${mine ? ' cu-chat__bubble--mine' : ''}${isDeleted ? ' cu-chat__bubble--deleted' : ''}${highlightMsgId === m.messageId ? ' cu-chat__bubble--highlight' : ''}`}
                            >
                              {!mine && selected.type === 'GROUP' && (
                                <div className="cu-chat__meta" style={{ marginTop: 0, marginBottom: '0.15rem', fontWeight: 600 }}>
                                  {senderName}
                                </div>
                              )}
                              {replied && !isDeleted && (
                                <div className="cu-chat__reply-quote">
                                  <strong>{formatMemberDisplayName(replied.senderId, profiles)}:</strong>{' '}
                                  {replied.content.slice(0, 80)}
                                </div>
                              )}
                              {isAttachment ? (
                                <PrivateAttachmentView
                                  msg={m}
                                  onOpenLightbox={(url, alt) => setLightbox({ url, alt })}
                                />
                              ) : (
                                <div style={{ whiteSpace: 'pre-wrap' }}>{m.content}</div>
                              )}
                              <div className="cu-chat__meta">
                                <span>{formatTime(m.createdAt)}</span>
                                {mine && !isDeleted && (
                                  <span aria-label={read ? 'Read' : 'Sent'}>
                                    {read ? '✓✓ Read' : '✓ Sent'}
                                  </span>
                                )}
                                {!isDeleted && (
                                  <span className="cu-chat__msg-actions">
                                    <button type="button" className="cu-chat__msg-action-btn" onClick={() => setReplyTo(m)}>
                                      Reply
                                    </button>
                                    <button
                                      type="button"
                                      className="cu-chat__msg-action-btn"
                                      onClick={() => void navigator.clipboard?.writeText(m.content)}
                                    >
                                      Copy
                                    </button>
                                    {mine && (
                                      <button
                                        type="button"
                                        className="cu-chat__msg-action-btn"
                                        onClick={() => void handleDeleteMessage(m)}
                                      >
                                        Delete
                                      </button>
                                    )}
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>
                        </div>
                      );
                    });
                  })()}
                  {visibleFailed.map((f) => (
                    <div key={f.id} className="cu-chat__msg-row cu-chat__msg-row--mine">
                      <div className="cu-chat__bubble cu-chat__bubble--mine cu-chat__bubble--failed">
                        <div>{f.file ? `${f.file.name} ${f.content}` : f.content}</div>
                        <div className="cu-chat__meta">
                          <span>Failed to send</span>
                          <button
                            type="button"
                            className="cu-btn cu-btn--secondary cu-btn--sm"
                            onClick={() => void sendContent(f.content, f.file, f.id, f.replyToMessageId)}
                          >
                            Retry
                          </button>
                        </div>
                      </div>
                    </div>
                  ))}
                  <div ref={bottomRef} />
                </div>
                {newMsgJumpCount > 0 && (
                  <button type="button" className="cu-chat__jump-btn" onClick={scrollToBottom}>
                    ↓ {newMsgJumpCount} new {newMsgJumpCount === 1 ? 'message' : 'messages'}
                  </button>
                )}
              </div>

              <div className="cu-chat__typing" aria-live="polite">
                {activeTypingNames.length > 0 ? `${activeTypingNames.join(', ')} typing...` : ''}
              </div>

              <div className="cu-chat__composer-wrap">
                {replyTo && (
                  <div className="cu-chat__reply-bar">
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      Replying to <strong>{formatMemberDisplayName(replyTo.senderId, profiles)}</strong>: {replyTo.content}
                    </span>
                    <button type="button" className="cu-btn cu-btn--secondary cu-btn--sm" onClick={() => setReplyTo(null)}>
                      Cancel
                    </button>
                  </div>
                )}

                {pendingFile && (
                  <div className="cu-chat__preview-bar">
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flex: 1, minWidth: 0 }}>
                      {pendingPreviewUrl && pendingFile.type.startsWith('image/') ? (
                        <img src={pendingPreviewUrl} alt={pendingFile.name} className="cu-chat__preview-thumb" />
                      ) : (
                        <span aria-hidden="true">📎</span>
                      )}
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div className="cu-chat__file-name">{pendingFile.name}</div>
                        <div className="cu-chat__meta" style={{ marginTop: 0 }}>
                          {formatBytes(pendingFile.size)}
                          {uploadProgress !== null ? ` · Uploading ${uploadProgress}%` : ' · Ready to send'}
                        </div>
                        {uploadProgress !== null && (
                          <div className="cu-chat__progress">
                            <div className="cu-chat__progress-fill" style={{ width: `${uploadProgress}%` }} />
                          </div>
                        )}
                      </div>
                    </div>
                    <button
                      type="button"
                      className="cu-btn cu-btn--secondary cu-btn--sm"
                      onClick={() => {
                        if (uploadAbortRef.current) uploadAbortRef.current.abort();
                        clearPendingFile();
                      }}
                    >
                      Cancel
                    </button>
                  </div>
                )}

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
                    void sendContent(draft, pendingFile);
                  }}
                >
                  <button
                    type="button"
                    className="cu-chat__icon-btn"
                    aria-label="Toggle emoji picker"
                    onClick={() => setEmojiOpen((prev) => !prev)}
                  >
                    😊
                  </button>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept={ACCEPTED_FILE_TYPES}
                    style={{ display: 'none' }}
                    onChange={(e) => stageFile(e.target.files?.[0] ?? null)}
                  />
                  <button
                    type="button"
                    className="cu-chat__icon-btn"
                    aria-label="Attach file"
                    title="Attach photo, video, audio, or document (max 25 MB)"
                    disabled={sending}
                    onClick={() => fileInputRef.current?.click()}
                  >
                    📎
                  </button>
                  <textarea
                    className="cu-chat__textarea"
                    aria-label="Message"
                    rows={1}
                    placeholder={pendingFile ? 'Add an optional caption...' : 'Type a message... (Enter to send, Shift+Enter for new line)'}
                    value={draft}
                    onChange={(e) => {
                      setDraft(e.target.value);
                      emitTyping(e.target.value);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.shiftKey) {
                        e.preventDefault();
                        void sendContent(draft, pendingFile);
                      }
                    }}
                    onPaste={(e) => {
                      const pasted = e.clipboardData?.files?.[0];
                      if (pasted) {
                        e.preventDefault();
                        stageFile(pasted);
                      }
                    }}
                    disabled={sending}
                  />
                  <button
                    type="submit"
                    className="cu-btn cu-btn--primary"
                    disabled={(!draft.trim() && !pendingFile) || sending}
                  >
                    {sending ? 'Sending...' : 'Send'}
                  </button>
                </form>
              </div>
            </>
          )}
        </div>

        {infoOpen && selected && (
          <aside className="cu-chat__info-panel" aria-label="Conversation info">
            <div className="cu-chat__info-header">
              <strong>Details</strong>
              <button type="button" className="cu-btn cu-btn--secondary cu-btn--sm" onClick={() => setInfoOpen(false)}>
                Close
              </button>
            </div>
            <div className="cu-chat__info-tabs">
              <button
                type="button"
                className={`cu-chat__info-tab${infoTab === 'members' ? ' cu-chat__info-tab--active' : ''}`}
                onClick={() => setInfoTab('members')}
              >
                Members ({selected.participants.length})
              </button>
              <button
                type="button"
                className={`cu-chat__info-tab${infoTab === 'files' ? ' cu-chat__info-tab--active' : ''}`}
                onClick={() => setInfoTab('files')}
              >
                Shared files
              </button>
            </div>
            <div className="cu-chat__info-body">
              {infoTab === 'members' ? (
                selected.participants.map((p) => {
                  const name = formatMemberDisplayName(p.userId, profiles);
                  const online = Boolean(onlineByUserId[p.userId]);
                  return (
                    <div key={p.userId} className="cu-chat__info-member">
                      <span className="cu-chat__avatar-wrap" aria-hidden="true">
                        <span className="cu-chat__avatar cu-chat__avatar--sm">{getInitial(name)}</span>
                        {online && <span className="cu-chat__presence-dot" />}
                      </span>
                      <span>
                        {name}
                        {p.userId === user?.id ? ' (You)' : ''}
                      </span>
                    </div>
                  );
                })
              ) : sharedFiles.length === 0 ? (
                <div className="cu-chat__meta">No shared files yet.</div>
              ) : (
                sharedFiles.map((f) => (
                  <div key={f.messageId} className="cu-chat__file-card">
                    <span aria-hidden="true">{f.messageType === 'IMAGE' ? '🖼️' : '📄'}</span>
                    <div className="cu-chat__file-meta">
                      <div className="cu-chat__file-name">{f.attachmentFilename || f.content}</div>
                      <div className="cu-chat__meta" style={{ marginTop: 0 }}>
                        {formatBytes(f.attachmentSizeBytes)} · {formatTime(f.createdAt)}
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>
          </aside>
        )}
      </section>

      {lightbox && (
        <div
          className="cu-chat__lightbox"
          role="dialog"
          aria-modal="true"
          aria-label={lightbox.alt}
          onClick={() => setLightbox(null)}
        >
          <img src={lightbox.url} alt={lightbox.alt} onClick={(e) => e.stopPropagation()} />
        </div>
      )}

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
              <button type="button" className="cu-btn cu-btn--secondary cu-btn--sm" onClick={() => setNewChatOpen(false)}>
                Close
              </button>
            </div>
            <div style={{ display: 'flex', gap: '0.4rem' }}>
              <input
                type="search"
                className="cu-input"
                aria-label="Search users"
                placeholder="Search users by name or email..."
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
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
                {searchResults.map((u) => {
                  const isFriend = friendIds.has(u.userId);
                  return (
                    <div key={u.userId} className="cu-chat__item-row" style={{ padding: '0.35rem 0' }}>
                      <div style={{ minWidth: 0 }}>
                        <div className="cu-chat__item-name">{u.fullName || u.email}</div>
                        <div className="cu-chat__meta" style={{ marginTop: 0 }}>
                          {isFriend ? 'Friend — Start chat' : 'Add friend first'}
                        </div>
                      </div>
                      {isFriend ? (
                        <button
                          type="button"
                          className="cu-btn cu-btn--primary cu-btn--sm"
                          onClick={() => void handleStartDirect(u.userId)}
                        >
                          Message
                        </button>
                      ) : (
                        <Link to="/friends" className="cu-btn cu-btn--secondary cu-btn--sm" onClick={() => setNewChatOpen(false)}>
                          Friends
                        </Link>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
            {groupsWithoutConversation.length > 0 && (
              <div>
                <div className="cu-chat__meta" style={{ marginBottom: '0.35rem', fontWeight: 600 }}>
                  Open a group chat
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.3rem' }}>
                  {groupsWithoutConversation.map((g) => (
                    <button
                      key={g.groupId}
                      type="button"
                      className="cu-chat__item"
                      style={{ borderRadius: '0.4rem', border: '1px solid var(--cu-color-border)' }}
                      onClick={() => void handleOpenGroup(g.groupId)}
                    >
                      <span className="cu-chat__avatar">{getInitial(g.name)}</span>
                      <span className="cu-chat__item-name">{g.name}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
