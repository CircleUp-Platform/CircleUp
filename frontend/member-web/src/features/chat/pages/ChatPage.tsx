import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useAuth } from '../../../app/providers/authContext';
import { ApiClientError } from '../../../shared/api/apiError';
import { EmptyState } from '../../../shared/components/EmptyState';
import { ArrowLeftIcon } from '../../../shared/components/Icons';
import { StatusNotice } from '../../../shared/components/StatusNotice';
import { callsApi } from '../../calls/api/callsApi';
import { useActiveCall } from '../../calls/context/ActiveCallContext';
import type { CallHistoryItem, CallSessionResponse } from '../../calls/types';
import { CallsHistoryPanel } from '../components/CallsHistoryPanel';
import { friendsApi } from '../../friends/api/friendsApi';
import type { FriendSummary } from '../../friends/types';
import { groupsApi } from '../../groups/api/groupsApi';
import { GroupPhoto } from '../../groups/components/GroupPhoto';
import type { GroupSummary } from '../../groups/types';
import {
  formatMemberDisplayName,
  useMemberProfiles,
} from '../../groups/utils/memberProfiles';
import { mediaApi } from '../../media/api/mediaApi';
import { chatApi } from '../api/chatApi';
import { AttachMenu, type AttachKind } from '../components/AttachMenu';
import { ChatTicks, type TickState } from '../components/ChatTicks';
import { ForwardModal } from '../components/ForwardModal';
import { GoogleEmoji, renderTextWithGoogleEmojis } from '../components/GoogleEmoji';
import { MessageContextMenu } from '../components/MessageContextMenu';
import { VoiceNotePlayer } from '../components/VoiceNotePlayer';
import '../styles/chat.css';

const FileViewerModal = lazy(() =>
  import('../components/FileViewerModal').then((m) => ({ default: m.FileViewerModal })),
);
const GoogleEmojiPicker = lazy(() =>
  import('../components/GoogleEmojiPicker').then((m) => ({ default: m.GoogleEmojiPicker })),
);
import type {
  ChatUserSearchResult,
  ConversationResponse,
  MessageInfoResponse,
  MessageResponse,
} from '../types/chat';
import { createChatStompClient } from '../websocket/chatStompClient';

const MAX_ATTACHMENT_BYTES = 25 * 1024 * 1024;
const EDIT_WINDOW_MS = 15 * 60 * 1000;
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

function sortConversations(list: ConversationResponse[]): ConversationResponse[] {
  return [...list].sort((a, b) => {
    const aPin = a.pinned ? 1 : 0;
    const bPin = b.pinned ? 1 : 0;
    if (aPin !== bPin) return bPin - aPin;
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

function getCallEntryMeta(call: CallSessionResponse, currentUserId?: string) {
  const outgoing = call.createdByUserId === currentUserId;
  const kind = call.callType === 'VIDEO' ? 'Video' : 'Audio';
  if (call.status === 'ACTIVE') {
    return { text: `${kind} call in progress`, missed: false, outgoing };
  }
  const myPart = call.participants.find((p) => p.userId === currentUserId);
  if (call.participants.some((p) => p.status === 'BUSY')) {
    return { text: `${outgoing ? 'Outgoing' : 'Incoming'} ${kind.toLowerCase()} call · Busy`, missed: true, outgoing };
  }
  if (myPart?.status === 'MISSED' || myPart?.status === 'NO_ANSWER') {
    return { text: `Missed ${kind.toLowerCase()} call`, missed: true, outgoing };
  }
  if (myPart?.status === 'DECLINED') {
    return { text: `Declined ${kind.toLowerCase()} call`, missed: true, outgoing };
  }
  const dur = formatCallDuration(call.startedAt, call.endedAt);
  const dir = outgoing ? 'Outgoing' : 'Incoming';
  return {
    text: dur ? `${dir} ${kind.toLowerCase()} call · ${dur}` : `${dir} ${kind.toLowerCase()} call`,
    missed: false,
    outgoing,
  };
}

function renderLinkifiedText(text: string) {
  const urlRegex = /(https?:\/\/[^\s]+)/g;
  const parts = text.split(urlRegex);
  return parts.map((part, i) =>
    /^https?:\/\//.test(part) ? (
      <a
        key={i}
        href={part}
        target="_blank"
        rel="noopener noreferrer"
        className="cu-chat__link"
      >
        {part}
      </a>
    ) : (
      <span key={i}>{renderTextWithGoogleEmojis(part, 18)}</span>
    ),
  );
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

function MicSvg() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z" />
      <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
      <line x1="12" y1="19" x2="12" y2="22" />
    </svg>
  );
}

function formatListPreview(m: MessageResponse, voiceDuration?: string): string {
  if (m.deletedAt) return 'This message was deleted';
  const isVoice =
    m.messageType === 'AUDIO' ||
    Boolean(m.attachmentMimeType?.startsWith('audio/')) ||
    (m.attachmentFilename || '').startsWith('voice-note-');
  if (isVoice) {
    return voiceDuration ? `Voice message ${voiceDuration}` : 'Voice message';
  }
  if (m.messageType === 'IMAGE') return m.content && m.content !== m.attachmentFilename ? `Photo: ${m.content}` : 'Photo';
  if (m.messageType === 'VIDEO') return 'Video';
  if (m.messageType === 'FILE') return m.attachmentFilename || 'File';
  return m.content;
}

function PrivateAttachmentView({
  msg,
  onOpenViewer,
  onResolvedUrl,
  onVoiceDuration,
}: {
  msg: MessageResponse;
  onOpenViewer: (msg: MessageResponse, url: string) => void;
  onResolvedUrl?: (messageId: string, url: string) => void;
  onVoiceDuration?: (messageId: string, label: string) => void;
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
          if (!cancelled) {
            setObjectUrl(created);
            onResolvedUrl?.(msg.messageId, created);
          }
        })
        .catch(() => {
          if (!cancelled) setError(true);
        });
    } else if (msg.attachmentMediaId) {
      mediaApi
        .getDownloadUrl(msg.attachmentMediaId)
        .then((res) => {
          if (!cancelled) {
            setObjectUrl(res.downloadUrl);
            onResolvedUrl?.(msg.messageId, res.downloadUrl);
          }
        })
        .catch(() => {
          if (!cancelled) setError(true);
        });
    }
    return () => {
      cancelled = true;
      if (created) URL.revokeObjectURL(created);
    };
  }, [msg.conversationId, msg.messageId, msg.hasPrivateAttachment, msg.attachmentMediaId, onResolvedUrl]);

  const filename = msg.attachmentFilename || 'attachment';
  const sizeLabel = formatBytes(msg.attachmentSizeBytes);
  const isPdf = (msg.attachmentMimeType || '').toLowerCase() === 'application/pdf' || filename.toLowerCase().endsWith('.pdf');
  const isAudioMsg =
    msg.messageType === 'AUDIO' ||
    Boolean(msg.attachmentMimeType?.startsWith('audio/')) ||
    filename.startsWith('voice-note-');

  if (error) return <span className="cu-chat__meta">Attachment unavailable</span>;
  if (!objectUrl) return <span className="cu-chat__meta">Loading attachment...</span>;

  if (isAudioMsg) {
    return (
      <VoiceNotePlayer
        src={objectUrl}
        onDuration={(dur) => onVoiceDuration?.(msg.messageId, dur)}
      />
    );
  }
  if (msg.messageType === 'IMAGE') {
    return (
      <div className="cu-chat__image-wrap">
        <img
          src={objectUrl}
          alt={filename}
          className="cu-chat__image"
          onClick={() => onOpenViewer(msg, objectUrl)}
        />
        {msg.content && msg.content !== filename && <div>{renderLinkifiedText(msg.content)}</div>}
      </div>
    );
  }
  if (msg.messageType === 'VIDEO') {
    return (
      <div className="cu-chat__image-wrap">
        <video
          src={objectUrl}
          controls
          className="cu-chat__video"
          onDoubleClick={() => onOpenViewer(msg, objectUrl)}
        />
        {msg.content && msg.content !== filename && <div>{renderLinkifiedText(msg.content)}</div>}
      </div>
    );
  }
  if (isPdf) {
    return (
      <div className="cu-chat__pdf-card" onClick={() => onOpenViewer(msg, objectUrl)} role="button" tabIndex={0}>
        <div className="cu-chat__pdf-thumb" aria-hidden="true">
          <span>PDF</span>
          <span style={{ fontWeight: 500, fontSize: '0.55rem' }}>p.1</span>
        </div>
        <div className="cu-chat__file-meta">
          <div className="cu-chat__file-name" title={filename}>{filename}</div>
          <div className="cu-chat__meta" style={{ marginTop: 0 }}>{sizeLabel} · Click to open</div>
        </div>
      </div>
    );
  }
  return (
    <div className="cu-chat__file-card" onClick={() => onOpenViewer(msg, objectUrl)} style={{ cursor: 'pointer' }}>
      <span aria-hidden="true">📄</span>
      <div className="cu-chat__file-meta">
        <div className="cu-chat__file-name" title={filename}>{filename}</div>
        {sizeLabel && <div className="cu-chat__meta" style={{ marginTop: 0 }}>{sizeLabel}</div>}
      </div>
      <button
        type="button"
        className="cu-btn cu-btn--secondary cu-btn--sm"
        onClick={(e) => {
          e.stopPropagation();
          const a = document.createElement('a');
          a.href = objectUrl;
          a.download = filename;
          document.body.appendChild(a);
          a.click();
          a.remove();
        }}
      >
        Download
      </button>
    </div>
  );
}

export function ChatPage() {
  const { user } = useAuth();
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
  const [editingMsg, setEditingMsg] = useState<MessageResponse | null>(null);
  const [ctxMenu, setCtxMenu] = useState<{
    msg: MessageResponse;
    rect: { left: number; top: number; right: number; bottom: number };
    canEditNow: boolean;
  } | null>(null);
  const [reactPickerMsgId, setReactPickerMsgId] = useState<string | null>(null);
  const [attachOpen, setAttachOpen] = useState(false);
  const [extraFiles, setExtraFiles] = useState<File[]>([]);
  const [voiceDurations, setVoiceDurations] = useState<Record<string, string>>({});
  const [deleteTarget, setDeleteTarget] = useState<MessageResponse | null>(null);
  const [infoModal, setInfoModal] = useState<MessageInfoResponse | null>(null);
  const [selectMode, setSelectMode] = useState(false);
  const [selectedMsgIds, setSelectedMsgIds] = useState<Set<string>>(new Set());
  const [forwardMsgIds, setForwardMsgIds] = useState<string[] | null>(null);
  const [viewer, setViewer] = useState<{ msg: MessageResponse; url: string } | null>(null);
  const [listTab, setListTab] = useState<'all' | 'direct' | 'groups'>('all');
  const [mainTab, setMainTab] = useState<'chats' | 'calls'>(() =>
    searchParams.get('tab') === 'calls' ? 'calls' : 'chats',
  );
  const [missedCallsCount, setMissedCallsCount] = useState(0);
  const { joinWithResponse } = useActiveCall();
  const [memberProfileId, setMemberProfileId] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [reloadNonce, setReloadNonce] = useState(0);
  const [recording, setRecording] = useState(false);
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
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordedChunksRef = useRef<Blob[]>([]);
  const [resolvedUrls, setResolvedUrls] = useState<Record<string, string>>({});
  const typingTimeoutRef = useRef<number | null>(null);
  const lastTypingSentRef = useRef<number>(0);
  const handledDirectParamRef = useRef<string | null>(null);
  const nearBottomRef = useRef(true);
  const longPressTimerRef = useRef<number | null>(null);
  const conversationsRef = useRef<ConversationResponse[]>([]);
  const profilesRef = useRef<typeof profiles>({});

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
  const pinnedMsg = useMemo(
    () => messages.find((m) => m.pinned && !m.deletedAt) ?? null,
    [messages],
  );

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

  useEffect(() => {
    conversationsRef.current = conversations;
  }, [conversations]);

  useEffect(() => {
    profilesRef.current = profiles;
  }, [profiles]);

  const groupNameById = useMemo(() => {
    const map = new Map<string, string>();
    groups.forEach((g) => {
      if (g.groupId && g.name) {
        map.set(g.groupId.toLowerCase(), g.name);
      }
    });
    return map;
  }, [groups]);

  // Lazily fetch names for any GROUP conversation whose groupId isn't in `groups` yet
  useEffect(() => {
    const missingIds = Array.from(
      new Set(
        conversations
          .filter((c) => c.type === 'GROUP' && c.groupId && !groupNameById.has(c.groupId.toLowerCase()))
          .map((c) => c.groupId as string),
      ),
    );
    if (missingIds.length === 0) return;
    let cancelled = false;
    void Promise.allSettled(missingIds.map((id) => groupsApi.getGroupById(id))).then((results) => {
      if (cancelled) return;
      const fetched: GroupSummary[] = [];
      for (const r of results) {
        if (r.status === 'fulfilled' && r.value?.groupId) {
          fetched.push({
            groupId: r.value.groupId,
            name: r.value.name,
            description: r.value.description,
            createdByUserId: r.value.createdByUserId,
            createdAt: r.value.createdAt,
          });
        }
      }
      if (fetched.length > 0) {
        setGroups((prev) => {
          const seen = new Set(prev.map((g) => g.groupId.toLowerCase()));
          const additions = fetched.filter((g) => !seen.has(g.groupId.toLowerCase()));
          return additions.length > 0 ? [...prev, ...additions] : prev;
        });
      }
    });
    return () => {
      cancelled = true;
    };
  }, [conversations, groupNameById]);

  const getConversationTitle = useCallback(
    (c: ConversationResponse) => {
      if (c.type === 'GROUP' && c.groupId) {
        return groupNameById.get(c.groupId.toLowerCase()) ?? 'Group chat';
      }
      const other = c.participants.find((p) => p.userId !== user?.id);
      return other ? formatMemberDisplayName(other.userId, profiles) : 'Direct Message';
    },
    [groupNameById, profiles, user?.id],
  );

  const groupPhotoById = useMemo(() => {
    const map = new Map<string, string>();
    groups.forEach((g) => {
      if (g.photoUrl) {
        map.set(g.groupId.toLowerCase(), g.photoUrl);
      }
    });
    return map;
  }, [groups]);

  const getConversationAvatar = useCallback(
    (c: ConversationResponse, size = 40) => {
      const title = getConversationTitle(c);
      if (c.type === 'GROUP' && c.groupId) {
        return (
          <GroupPhoto
            photoUrl={groupPhotoById.get(c.groupId.toLowerCase()) ?? null}
            name={title}
            size={size}
          />
        );
      }
      const other = c.participants.find((p) => p.userId !== user?.id);
      const profile = other ? profiles[other.userId] : undefined;
      const avatarUrl = profile?.profileImage?.trim();
      if (avatarUrl) {
        return (
          <img
            src={avatarUrl}
            alt={title}
            className="cu-chat__avatar"
            style={{ width: size, height: size, objectFit: 'cover' }}
          />
        );
      }
      return (
        <span className="cu-chat__avatar" style={{ width: size, height: size }}>
          {getInitial(title)}
        </span>
      );
    },
    [getConversationTitle, groupPhotoById, profiles, user?.id],
  );

  const isDirectOtherOnline = useCallback(
    (c: ConversationResponse): boolean => {
      if (c.type !== 'DIRECT') return false;
      const other = c.participants.find((p) => p.userId !== user?.id);
      return other ? Boolean(onlineByUserId[other.userId]) : false;
    },
    [onlineByUserId, user?.id],
  );

  const tabUnreadCounts = useMemo(() => {
    let all = 0;
    let direct = 0;
    let group = 0;
    conversations.forEach((c) => {
      const u = c.unreadCount ?? 0;
      all += u;
      if (c.type === 'DIRECT') direct += u;
      else group += u;
    });
    return { all, direct, groups: group };
  }, [conversations]);

  const filteredConversations = useMemo(() => {
    const seen = new Set<string>();
    const deduped = sortConversations(conversations).filter((c) => {
      if (listTab === 'direct' && c.type !== 'DIRECT') return false;
      if (listTab === 'groups' && c.type !== 'GROUP') return false;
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
  }, [conversations, filterQuery, getConversationTitle, listTab]);

  const existingGroupIds = useMemo(
    () => new Set(conversations.filter((c) => c.type === 'GROUP' && c.groupId).map((c) => c.groupId as string)),
    [conversations],
  );
  const groupsWithoutConversation = useMemo(
    () => groups.filter((g) => !existingGroupIds.has(g.groupId)),
    [groups, existingGroupIds],
  );

  const onResolvedUrl = useCallback((messageId: string, url: string) => {
    setResolvedUrls((prev) => (prev[messageId] === url ? prev : { ...prev, [messageId]: url }));
  }, []);

  // Draft persistence per conversation
  useEffect(() => {
    if (!selectedId) return;
    try {
      const saved = window.localStorage.getItem(`cu:chat:draft:${selectedId}`) ?? '';
      const handle = window.setTimeout(() => setDraft(saved), 0);
      return () => window.clearTimeout(handle);
    } catch {
      return undefined;
    }
  }, [selectedId]);

  const updateDraft = (val: string) => {
    setDraft(val);
    if (selectedId && !editingMsg) {
      try {
        if (val) window.localStorage.setItem(`cu:chat:draft:${selectedId}`, val);
        else window.localStorage.removeItem(`cu:chat:draft:${selectedId}`);
      } catch {
        // ignore storage quota errors
      }
    }
  };

  useEffect(() => {
    if (!ctxMenu) return;
    const close = () => setCtxMenu(null);
    window.addEventListener('click', close);
    return () => window.removeEventListener('click', close);
  }, [ctxMenu]);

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
      setConversations(sortConversations(await chatApi.listConversations()));
    } catch {
      // ignore transient reconnect failure
    }
  }, []);

  // Initial load with instant localStorage cache hydration for fast open
  useEffect(() => {
    const userId = user?.id;
    if (!userId) return;
    const cacheKey = `cu:chat:convs:${userId}`;
    let cancelled = false;
    const loadInitialData = () => {
      if (cancelled) return;
      try {
        const raw = window.localStorage.getItem(cacheKey);
        if (raw) {
          const cached = JSON.parse(raw) as ConversationResponse[];
          if (Array.isArray(cached) && cached.length > 0) {
            setConversations(sortConversations(cached));
            setLoading(false);
          }
        }
      } catch {
        // ignore corrupt cache
      }
      void (async () => {
        const [convRes, groupRes, friendsRes] = await Promise.allSettled([
          chatApi.listConversations(),
          groupsApi.listGroupsForMember(userId),
          friendsApi.listFriends(0, 50),
        ]);
        if (cancelled) return;
        setNotice(null);
        if (convRes.status === 'fulfilled') {
          const sorted = sortConversations(convRes.value);
          setConversations(sorted);
          try {
            window.localStorage.setItem(cacheKey, JSON.stringify(sorted.slice(0, 40)));
          } catch {
            // ignore quota error
          }
        } else {
          setNotice('Chat Service is not reachable yet. Confirm chat-service is started.');
        }
        if (groupRes.status === 'fulfilled') setGroups(groupRes.value);
        if (friendsRes.status === 'fulfilled') setFriends(friendsRes.value);
        setLoading(false);
      })();
    };
    queueMicrotask(loadInitialData);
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

  // Messages + single stable STOMP subscription (does NOT depend on conversations/profiles!)
  useEffect(() => {
    if (!selectedId) return;
    let cancelled = false;

    const fetchLatest = async (mergeOnly: boolean) => {
      try {
        const res = await chatApi.getMessages(selectedId, 0, 30);
        if (cancelled) return;
        const chronological = [...res.items].reverse();
        if (mergeOnly) {
          setMessages((prev) => {
            const byId = new Map(prev.map((m) => [m.messageId, m]));
            chronological.forEach((m) => byId.set(m.messageId, m));
            return Array.from(byId.values()).sort(
              (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime(),
            );
          });
        } else {
          setMessages(chronological);
          setPage(0);
          setHasMore(res.hasNext);
        }
        setLoadError(null);
        const last = chronological[chronological.length - 1];
        if (last) void chatApi.updateReadPosition(selectedId, last.messageId).catch(() => {});
        setConversations((prev) =>
          prev.map((c) => (c.conversationId === selectedId ? { ...c, unreadCount: 0 } : c)),
        );
      } catch (err) {
        if (!cancelled && !mergeOnly) {
          setLoadError(
            err instanceof ApiClientError && err.status === 403
              ? 'You no longer have access to this conversation.'
              : 'Could not load messages.',
          );
        }
      } finally {
        if (!cancelled && !mergeOnly) setLoadingMessages(false);
      }
    };

    queueMicrotask(() => {
      if (cancelled) return;
      setLoadingMessages(true);
      setLoadError(null);
      void fetchLatest(false);
    });

    const client = createChatStompClient({
      onConnectionChange: (isUp) => {
        if (!cancelled) setConnected(isUp);
      },
      onReconnected: () => {
        if (!cancelled) {
          void fetchLatest(true);
          void refreshConversations();
        }
      },
      onError: () => {
        // silent reconnect handles transient socket errors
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
        const conv = conversationsRef.current.find((c) => c.conversationId === incoming.conversationId);
        if (
          incoming.senderId !== user?.id &&
          document.hidden &&
          !conv?.muted &&
          typeof Notification !== 'undefined' &&
          Notification.permission === 'granted'
        ) {
          new Notification(formatMemberDisplayName(incoming.senderId, profilesRef.current), {
            body: formatListPreview(incoming),
          });
        }
        setConversations((prev) =>
          sortConversations(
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
      } else if (
        (event.eventType === 'MESSAGE_DELETED' || event.eventType === 'MESSAGE_UPDATED') &&
        event.message
      ) {
        const updated = event.message;
        setMessages((prev) => prev.map((m) => (m.messageId === updated.messageId ? updated : m)));
        if (event.eventType === 'MESSAGE_DELETED') {
          setSharedFiles((prev) => prev.filter((m) => m.messageId !== updated.messageId));
        }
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
  }, [selectedId, user?.id, refreshConversations, reloadNonce]);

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
    setEditingMsg(null);
    setSelectMode(false);
    setSelectedMsgIds(new Set());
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
    if (nearBottomRef.current && newMsgJumpCount > 0) setNewMsgJumpCount(0);
    if (el.scrollTop < 48 && hasMore && !loadingOlder) void handleLoadOlder();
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
        sortConversations(prev.some((c) => c.conversationId === conv.conversationId) ? prev : [conv, ...prev]),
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
        sortConversations(prev.some((c) => c.conversationId === conv.conversationId) ? prev : [conv, ...prev]),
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
      sortConversations(
        prev.map((c) =>
          c.conversationId === convId ? { ...c, lastMessage: sent, updatedAt: sent.createdAt } : c,
        ),
      ),
    );
  };

  const sendContent = async (content: string, file?: File | null, retryId?: string, retryReplyId?: string | null) => {
    const trimmed = content.trim();
    if (!selectedId || sending) return;
    if (editingMsg && !file && !retryId) {
      setSending(true);
      try {
        const edited = await chatApi.editMessage(selectedId, editingMsg.messageId, trimmed);
        setMessages((prev) => prev.map((m) => (m.messageId === edited.messageId ? edited : m)));
        setEditingMsg(null);
        updateDraft('');
      } catch (err) {
        setNotice(err instanceof ApiClientError ? err.message : 'Unable to edit message.');
      } finally {
        setSending(false);
      }
      return;
    }
    if (!trimmed && !file) return;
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
        updateDraft('');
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
          updateDraft('');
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

  const toggleVoiceRecording = async () => {
    if (recording && mediaRecorderRef.current) {
      mediaRecorderRef.current.stop();
      setRecording(false);
      return;
    }
    if (typeof MediaRecorder === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setNotice('Voice note recording is not supported in this browser.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mime = MediaRecorder.isTypeSupported('audio/webm') ? 'audio/webm' : 'audio/ogg';
      const rec = new MediaRecorder(stream, { mimeType: mime });
      recordedChunksRef.current = [];
      rec.ondataavailable = (evt) => {
        if (evt.data.size > 0) recordedChunksRef.current.push(evt.data);
      };
      rec.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(recordedChunksRef.current, { type: mime });
        const ext = mime.includes('ogg') ? 'ogg' : 'webm';
        const file = new File([blob], `voice-note-${Date.now()}.${ext}`, { type: mime });
        stageFile(file);
      };
      mediaRecorderRef.current = rec;
      rec.start();
      setRecording(true);
    } catch {
      setNotice('Microphone permission denied.');
    }
  };

  const handleToggleConvPref = async (conv: ConversationResponse, prefs: { muted?: boolean; pinned?: boolean }) => {
    try {
      const updated = await chatApi.updatePreferences(conv.conversationId, prefs);
      setConversations((prev) =>
        sortConversations(prev.map((c) => (c.conversationId === updated.conversationId ? updated : c))),
      );
    } catch {
      setNotice('Could not update chat preference.');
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
      void joinWithResponse(resp, { video: type === 'VIDEO', returnTo, title: getConversationTitle(selected) });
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
      void joinWithResponse(resp, { video: resp.call.callType === 'VIDEO', returnTo, title: getConversationTitle(selected) });
    } catch {
      setNotice('Unable to join the active call.');
    }
  };

  const openCtxMenu = (
    msg: MessageResponse,
    rect: { left: number; top: number; right: number; bottom: number },
    now: number,
  ) => {
    const canEditNow =
      msg.senderId === user?.id &&
      !msg.deletedAt &&
      msg.messageType === 'TEXT' &&
      now - new Date(msg.createdAt).getTime() <= EDIT_WINDOW_MS;
    setCtxMenu({ msg, rect, canEditNow });
  };

  const handleAttachPick = (kind: AttachKind) => {
    const input = fileInputRef.current;
    if (!input) return;
    if (kind === 'document') {
      input.accept = '.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.zip';
      input.removeAttribute('capture');
    } else if (kind === 'media') {
      input.accept = 'image/jpeg,image/png,image/webp,image/gif,video/mp4,video/webm,video/quicktime';
      input.removeAttribute('capture');
    } else if (kind === 'camera') {
      input.accept = 'image/*';
      input.setAttribute('capture', 'environment');
    } else {
      input.accept = 'audio/mpeg,audio/wav,audio/ogg,audio/mp4,audio/webm';
      input.removeAttribute('capture');
    }
    input.click();
  };

  const handleVoiceDuration = useCallback((messageId: string, label: string) => {
    setVoiceDurations((prev) => (prev[messageId] === label ? prev : { ...prev, [messageId]: label }));
  }, []);

  const getTickState = (m: MessageResponse): TickState => {
    if (!selected) return 'sent';
    const others = selected.participants.filter((p) => p.userId !== user?.id);
    if (others.length === 0) return 'sent';
    const msgTime = new Date(m.createdAt).getTime();
    const allRead = others.every(
      (p) => p.lastReadMessageId === m.messageId || Boolean(p.lastReadAt && new Date(p.lastReadAt).getTime() >= msgTime),
    );
    if (allRead) return 'read';
    const anyReadOrOnline = others.some(
      (p) => Boolean(onlineByUserId[p.userId]) || Boolean(p.lastReadAt && new Date(p.lastReadAt).getTime() >= msgTime),
    );
    return anyReadOrOnline ? 'delivered' : 'sent';
  };

  const activeGroupCall = useMemo(
    () => (selected?.type === 'GROUP' ? conversationCalls.find((c) => c.status === 'ACTIVE') ?? null : null),
    [selected, conversationCalls],
  );

  const allChatImages = useMemo(
    () =>
      messages
        .filter((m) => m.messageType === 'IMAGE' && !m.deletedAt && Boolean(resolvedUrls[m.messageId]))
        .map((m) => ({ message: m, url: resolvedUrls[m.messageId] })),
    [messages, resolvedUrls],
  );

  const activeTypingNames = Object.entries(typingByUserId)
    .filter(([uid, isTyping]) => isTyping && uid !== user?.id)
    .map(([uid]) => formatMemberDisplayName(uid, profiles));

  const visibleFailed = failedDrafts.filter((f) => f.conversationId === selectedId);
  const canCopyMsg = (m: MessageResponse) => {
    if (m.deletedAt) return false;
    const isFile = m.hasPrivateAttachment || Boolean(m.attachmentMediaId);
    if (!isFile) return Boolean(m.content);
    return Boolean(m.content && m.content !== m.attachmentFilename);
  };

  return (
    <div className="cu-chat-shell">
      {notice && <StatusNotice tone="warning" title="Chat notice" message={notice} />}

      <section
        className={`cu-chat${selectedId ? ' cu-chat--has-selection' : ''}${infoOpen && selected ? ' cu-chat--with-info' : ''}`}
        aria-label="CircleUp Chat"
      >
        <aside className="cu-chat__sidebar">
          <div className="cu-chat__sidebar-header">
            <div className="cu-chat__main-tabs" role="tablist" aria-label="Chats and Calls">
              <button
                type="button"
                role="tab"
                aria-selected={mainTab === 'chats'}
                className={`cu-chat__main-tab${mainTab === 'chats' ? ' cu-chat__main-tab--active' : ''}`}
                onClick={() => {
                  setMainTab('chats');
                  if (searchParams.get('tab')) {
                    const next = new URLSearchParams(searchParams);
                    next.delete('tab');
                    setSearchParams(next, { replace: true });
                  }
                }}
              >
                Chats
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mainTab === 'calls'}
                className={`cu-chat__main-tab${mainTab === 'calls' ? ' cu-chat__main-tab--active' : ''}`}
                onClick={() => {
                  setMainTab('calls');
                  const next = new URLSearchParams(searchParams);
                  next.set('tab', 'calls');
                  setSearchParams(next, { replace: true });
                }}
              >
                <span>Calls</span>
                {missedCallsCount > 0 && (
                  <span className="cu-chat__missed-badge" aria-label={`${missedCallsCount} missed calls`}>
                    {missedCallsCount > 99 ? '99+' : missedCallsCount}
                  </span>
                )}
              </button>
            </div>

            {mainTab === 'chats' && (
              <>
                <div className="cu-chat__sidebar-top">
                  <h1 className="cu-chat__sidebar-title">Chats</h1>
                  <button type="button" className="cu-btn cu-btn--primary cu-btn--sm" onClick={() => setNewChatOpen(true)}>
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
                <div className="cu-chat__tabs" role="tablist" aria-label="Conversation filters">
                  {(['all', 'direct', 'groups'] as const).map((tab) => {
                    const label = tab === 'all' ? 'All' : tab === 'direct' ? 'Direct' : 'Groups';
                    const count = tabUnreadCounts[tab];
                    return (
                      <button
                        key={tab}
                        type="button"
                        role="tab"
                        aria-selected={listTab === tab}
                        className={`cu-chat__tab${listTab === tab ? ' cu-chat__tab--active' : ''}`}
                        onClick={() => setListTab(tab)}
                      >
                        <span>{label}</span>
                        {count > 0 && <span className="cu-chat__unread">{count > 99 ? '99+' : count}</span>}
                      </button>
                    );
                  })}
                </div>
              </>
            )}
          </div>

          {mainTab === 'calls' ? (
            <CallsHistoryPanel
              currentUserId={user?.id ?? ''}
              onMissedCountChange={setMissedCallsCount}
              onSelectConversation={(item: CallHistoryItem) => {
                if (item.conversationId) {
                  setSelectedId(item.conversationId);
                  setMainTab('chats');
                } else if (item.groupId) {
                  void chatApi.createOrGetGroup(item.groupId).then((conv) => {
                    setSelectedId(conv.conversationId);
                    setMainTab('chats');
                  }).catch(() => {});
                } else if (item.counterpartUserId) {
                  void chatApi.createOrGetDirect(item.counterpartUserId).then((conv) => {
                    setSelectedId(conv.conversationId);
                    setMainTab('chats');
                  }).catch(() => {});
                }
              }}
            />
          ) : (
          <div className="cu-chat__list" role="list">
            {loading ? (
              <div style={{ padding: '0.85rem', display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                <div className="cu-skel" style={{ height: '2.6rem' }} />
                <div className="cu-skel" style={{ height: '2.6rem' }} />
                <div className="cu-skel" style={{ height: '2.6rem' }} />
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
                      {getConversationAvatar(c, 40)}
                      {online && <span className="cu-chat__presence-dot" />}
                    </span>
                    <div className="cu-chat__item-body">
                      <div className="cu-chat__item-row">
                        <span className="cu-chat__item-name">
                          {c.pinned ? '📌 ' : ''}
                          {title}
                        </span>
                        <span className="cu-chat__meta" style={{ marginTop: 0 }}>
                          {c.muted ? '🔇 ' : ''}
                          {formatTime(timeIso)}
                        </span>
                      </div>
                      <div className="cu-chat__item-row">
                        <span className="cu-chat__item-preview">
                          {c.lastMessage
                            ? renderTextWithGoogleEmojis(
                                c.type === 'GROUP' && lastSender
                                  ? `${lastSender}: ${formatListPreview(c.lastMessage, voiceDurations[c.lastMessage.messageId])}`
                                  : formatListPreview(c.lastMessage, voiceDurations[c.lastMessage.messageId]),
                                15,
                              )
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
          )}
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
            const dropped = e.dataTransfer.files?.[0];
            if (selected && dropped) stageFile(dropped);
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
                    className="cu-chat__icon-btn cu-chat__back"
                    onClick={() => setSelectedId(null)}
                    aria-label="Back to conversations"
                    title="Back to conversations"
                  >
                    <ArrowLeftIcon size={18} />
                  </button>
                  <span className="cu-chat__avatar-wrap" aria-hidden="true">
                    {getConversationAvatar(selected, 40)}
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
                  <button type="button" className="cu-chat__icon-btn" onClick={() => void handleStartCall('AUDIO')} aria-label="Start voice call" title="Voice call">
                    <PhoneSvg />
                  </button>
                  <button type="button" className="cu-chat__icon-btn" onClick={() => void handleStartCall('VIDEO')} aria-label="Start video call" title="Video call">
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
                    title="Details"
                  >
                    <InfoSvg />
                  </button>
                </div>
              </header>

              {pinnedMsg && (
                <div className="cu-chat__pinned-bar" onClick={() => jumpToMessage(pinnedMsg.messageId)}>
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    📌 <strong>Pinned:</strong> {pinnedMsg.content}
                  </span>
                </div>
              )}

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
                    <button type="button" className="cu-btn cu-btn--secondary cu-btn--sm" onClick={() => { setChatSearchOpen(false); setChatSearchHits([]); setChatSearchQuery(''); }}>
                      Close
                    </button>
                  </div>
                  {chatSearchHits.length > 0 && (
                    <div className="cu-chat__search-results">
                      {chatSearchHits.map((hit) => (
                        <button key={hit.messageId} type="button" className="cu-chat__search-hit" onClick={() => jumpToMessage(hit.messageId)}>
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
                  <button type="button" className="cu-btn cu-btn--primary cu-btn--sm" onClick={() => void handleJoinActiveCall(activeGroupCall.id)}>
                    Join call
                  </button>
                </div>
              )}

              <div className="cu-chat__messages-wrap">
                <div className="cu-chat__messages" ref={messagesRef} onScroll={handleMessagesScroll}>
                  {loadingMessages && messages.length === 0 && (
                    <div style={{ padding: '1rem', display: 'flex', flexDirection: 'column', gap: '0.7rem' }}>
                      <div className="cu-skel" style={{ width: '48%', height: '2.2rem' }} />
                      <div className="cu-skel" style={{ width: '56%', height: '2.2rem', alignSelf: 'flex-end' }} />
                      <div className="cu-skel" style={{ width: '40%', height: '2.2rem' }} />
                    </div>
                  )}
                  {loadError && (
                    <div className="cu-chat__inline-retry" role="status">
                      <span>{loadError}</span>
                      <button
                        type="button"
                        className="cu-btn cu-btn--secondary cu-btn--sm"
                        onClick={() => setReloadNonce((n) => n + 1)}
                      >
                        Retry
                      </button>
                    </div>
                  )}
                  {loadingOlder && <div className="cu-chat__meta" style={{ alignSelf: 'center' }}>Loading older messages...</div>}
                  {(() => {
                    type TimelineItem =
                      | { kind: 'msg'; time: number; msg: MessageResponse }
                      | { kind: 'call'; time: number; call: CallSessionResponse };
                    const items: TimelineItem[] = [
                      ...messages.map((msg) => ({ kind: 'msg' as const, time: new Date(msg.createdAt).getTime(), msg })),
                      ...conversationCalls.map((call) => ({ kind: 'call' as const, time: new Date(call.startedAt).getTime(), call })),
                    ].sort((a, b) => a.time - b.time);

                    let prevDateLabel: string | null = null;
                    let prevSenderId: string | null = null;
                    return items.map((item) => {
                      const iso = item.kind === 'msg' ? item.msg.createdAt : item.call.startedAt;
                      const dateLabel = formatDateLabel(iso);
                      const showDateSep = dateLabel && dateLabel !== prevDateLabel;
                      prevDateLabel = dateLabel;

                      if (item.kind === 'call') {
                        prevSenderId = null;
                        const entry = getCallEntryMeta(item.call, user?.id);
                        return (
                          <div key={`call-${item.call.id}`} style={{ display: 'flex', flexDirection: 'column' }}>
                            {showDateSep && <span className="cu-chat__date-sep">{dateLabel}</span>}
                            <div className={`cu-chat__call-entry${entry.missed ? ' cu-chat__call-entry--missed' : ''}`}>
                              {item.call.callType === 'VIDEO' ? <VideoSvg /> : <PhoneSvg />}
                              <span>{entry.outgoing ? '↗' : '↙'} {entry.text}</span>
                              <span>· {formatTime(item.call.startedAt)}</span>
                              <button
                                type="button"
                                className="cu-chat__msg-action-btn"
                                onClick={() => void handleStartCall(item.call.callType)}
                              >
                                Call again
                              </button>
                            </div>
                          </div>
                        );
                      }

                      const m = item.msg;
                      const mine = m.senderId === user?.id;
                      const isDeleted = Boolean(m.deletedAt);
                      const grouped = !showDateSep && prevSenderId === m.senderId;
                      prevSenderId = m.senderId;
                      const senderName = formatMemberDisplayName(m.senderId, profiles);
                      const replied = m.replyToMessageId ? messageById.get(m.replyToMessageId) : null;
                      const isAttachment = !isDeleted && (m.hasPrivateAttachment || Boolean(m.attachmentMediaId));

                      return (
                        <div key={m.messageId} id={`chat-msg-${m.messageId}`} style={{ display: 'flex', flexDirection: 'column' }}>
                          {showDateSep && <span className="cu-chat__date-sep">{dateLabel}</span>}
                          <div className={`cu-chat__msg-row${mine ? ' cu-chat__msg-row--mine' : ''}${grouped ? ' cu-chat__msg-row--grouped' : ''}`}>
                            {selectMode && !isDeleted && (
                              <input
                                type="checkbox"
                                checked={selectedMsgIds.has(m.messageId)}
                                onChange={() =>
                                  setSelectedMsgIds((prev) => {
                                    const next = new Set(prev);
                                    if (next.has(m.messageId)) next.delete(m.messageId);
                                    else next.add(m.messageId);
                                    return next;
                                  })
                                }
                              />
                            )}
                            {!mine && selected.type === 'GROUP' && (
                              <span className="cu-chat__avatar cu-chat__avatar--sm" title={senderName} aria-hidden="true">
                                {getInitial(senderName)}
                              </span>
                            )}
                            <div
                              className={`cu-chat__bubble${mine ? ' cu-chat__bubble--mine' : ''}${isDeleted ? ' cu-chat__bubble--deleted' : ''}${highlightMsgId === m.messageId ? ' cu-chat__bubble--highlight' : ''}`}
                              onContextMenu={(e) => {
                                if (isDeleted) return;
                                e.preventDefault();
                                openCtxMenu(m, { left: e.clientX, top: e.clientY, right: e.clientX + 1, bottom: e.clientY + 1 }, Date.now());
                              }}
                              onTouchStart={(e) => {
                                if (isDeleted) return;
                                const t = e.touches[0];
                                longPressTimerRef.current = window.setTimeout(
                                  () => openCtxMenu(m, { left: t.clientX, top: t.clientY, right: t.clientX + 1, bottom: t.clientY + 1 }, Date.now()),
                                  500,
                                );
                              }}
                              onTouchEnd={() => {
                                if (longPressTimerRef.current) window.clearTimeout(longPressTimerRef.current);
                              }}
                            >
                              {!isDeleted && (
                                <button
                                  type="button"
                                  className="cu-chat__chevron"
                                  aria-label="Message actions"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    const r = e.currentTarget.getBoundingClientRect();
                                    openCtxMenu(m, { left: r.left, top: r.top, right: r.right, bottom: r.bottom }, Date.now());
                                  }}
                                >
                                  ▾
                                </button>
                              )}
                              {!mine && selected.type === 'GROUP' && !grouped && (
                                <div className="cu-chat__meta" style={{ marginTop: 0, marginBottom: '0.15rem', fontWeight: 600 }}>
                                  {senderName}
                                </div>
                              )}
                              {m.forwarded && !isDeleted && (
                                <div className="cu-chat__forwarded">↱ Forwarded</div>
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
                                  onOpenViewer={(msg, url) => setViewer({ msg, url })}
                                  onResolvedUrl={onResolvedUrl}
                                  onVoiceDuration={handleVoiceDuration}
                                />
                              ) : (
                                <div style={{ whiteSpace: 'pre-wrap' }}>{renderLinkifiedText(m.content)}</div>
                              )}
                              <div className="cu-chat__meta">
                                {m.pinned && !isDeleted && <span title="Pinned">📌</span>}
                                {m.starredByMe && !isDeleted && <span title="Starred">⭐</span>}
                                {m.editedAt && !isDeleted && <span>edited</span>}
                                <span>{formatTime(m.createdAt)}</span>
                                {mine && !isDeleted && <ChatTicks state={getTickState(m)} />}
                              </div>
                              {!isDeleted && m.reactions && m.reactions.length > 0 && (
                                <div className="cu-chat__reactions">
                                  {m.reactions.map((r) => (
                                    <button
                                      key={r.emoji}
                                      type="button"
                                      className={`cu-chat__reaction-pill${r.reactedByMe ? ' cu-chat__reaction-pill--mine' : ''}`}
                                      onClick={() =>
                                        void chatApi
                                          .toggleReaction(selected.conversationId, m.messageId, r.emoji)
                                          .then((u) => setMessages((prev) => prev.map((x) => (x.messageId === u.messageId ? u : x))))
                                      }
                                    >
                                      <GoogleEmoji emoji={r.emoji} size={16} /> <span>{r.count}</span>
                                    </button>
                                  ))}
                                </div>
                              )}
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
                          <ChatTicks state="failed" />
                          <button type="button" className="cu-btn cu-btn--secondary cu-btn--sm" onClick={() => void sendContent(f.content, f.file, f.id, f.replyToMessageId)}>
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

              {selectMode && (
                <div className="cu-chat__forward-bar">
                  <span>{selectedMsgIds.size} selected</span>
                  <div style={{ display: 'flex', gap: '0.4rem' }}>
                    <button
                      type="button"
                      className="cu-btn cu-btn--primary cu-btn--sm"
                      disabled={selectedMsgIds.size === 0}
                      onClick={() => setForwardMsgIds(Array.from(selectedMsgIds))}
                    >
                      Forward
                    </button>
                    <button
                      type="button"
                      className="cu-btn cu-btn--secondary cu-btn--sm"
                      onClick={() => { setSelectMode(false); setSelectedMsgIds(new Set()); }}
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}

              <div className="cu-chat__typing" aria-live="polite">
                {activeTypingNames.length > 0 ? `${activeTypingNames.join(', ')} typing...` : ''}
              </div>

              <div className="cu-chat__composer-wrap">
                {editingMsg && (
                  <div className="cu-chat__reply-bar">
                    <span>Editing message</span>
                    <button type="button" className="cu-btn cu-btn--secondary cu-btn--sm" onClick={() => { setEditingMsg(null); updateDraft(''); }}>
                      Cancel
                    </button>
                  </div>
                )}
                {replyTo && (
                  <div className="cu-chat__reply-bar">
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      Replying to <strong>{formatMemberDisplayName(replyTo.senderId, profiles)}</strong>: {renderTextWithGoogleEmojis(replyTo.content, 16)}
                    </span>
                    <button type="button" className="cu-btn cu-btn--secondary cu-btn--sm" onClick={() => setReplyTo(null)}>
                      Cancel
                    </button>
                  </div>
                )}
                {(pendingFile || extraFiles.length > 0) && (
                  <div className="cu-preview-strip">
                    <div className="cu-preview-grid">
                      {pendingFile && (
                        <div className="cu-preview-item">
                          {pendingPreviewUrl && pendingFile.type.startsWith('image/') ? (
                            <img src={pendingPreviewUrl} alt={pendingFile.name} className="cu-chat__preview-thumb" />
                          ) : (
                            <span aria-hidden="true">📎</span>
                          )}
                          <div style={{ minWidth: 0, flex: 1 }}>
                            <div className="cu-chat__file-name">{pendingFile.name}</div>
                            <div className="cu-chat__meta" style={{ marginTop: 0 }}>
                              {formatBytes(pendingFile.size)}
                              {uploadProgress !== null ? ` · ${uploadProgress}%` : ''}
                            </div>
                          </div>
                          <button
                            type="button"
                            className="cu-chat__msg-action-btn"
                            aria-label="Remove attachment"
                            onClick={() => {
                              if (uploadAbortRef.current) uploadAbortRef.current.abort();
                              clearPendingFile();
                            }}
                          >
                            ✕
                          </button>
                        </div>
                      )}
                      {extraFiles.map((f, idx) => (
                        <div key={`${f.name}-${idx}`} className="cu-preview-item">
                          <span aria-hidden="true">📎</span>
                          <div style={{ minWidth: 0, flex: 1 }}>
                            <div className="cu-chat__file-name">{f.name}</div>
                            <div className="cu-chat__meta" style={{ marginTop: 0 }}>{formatBytes(f.size)}</div>
                          </div>
                          <button
                            type="button"
                            className="cu-chat__msg-action-btn"
                            aria-label={`Remove ${f.name}`}
                            onClick={() => setExtraFiles((prev) => prev.filter((_, i) => i !== idx))}
                          >
                            ✕
                          </button>
                        </div>
                      ))}
                      <button
                        type="button"
                        className="cu-btn cu-btn--secondary cu-btn--sm"
                        onClick={() => fileInputRef.current?.click()}
                      >
                        + Add more
                      </button>
                    </div>
                    {uploadProgress !== null && (
                      <div className="cu-chat__progress">
                        <div className="cu-chat__progress-fill" style={{ width: `${uploadProgress}%` }} />
                      </div>
                    )}
                  </div>
                )}
                {emojiOpen && (
                  <div className="cu-emoji-popover-pos">
                    <Suspense fallback={<div className="cu-chat__modal">Loading emojis...</div>}>
                      <GoogleEmojiPicker
                        onSelect={(emoji) => {
                          updateDraft(draft + emoji);
                        }}
                      />
                    </Suspense>
                  </div>
                )}
                <form
                  className="cu-chat__composer"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void (async () => {
                      await sendContent(draft, pendingFile);
                      for (const ef of extraFiles) {
                        await sendContent('', ef);
                      }
                      setExtraFiles([]);
                    })();
                  }}
                >
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept={ACCEPTED_FILE_TYPES}
                    style={{ display: 'none' }}
                    onChange={(e) => {
                      const f = e.target.files?.[0] ?? null;
                      if (!f) return;
                      if (!pendingFile) stageFile(f);
                      else setExtraFiles((prev) => [...prev, f]);
                      e.target.value = '';
                    }}
                  />
                  <div className="cu-composer-pill">
                    <button
                      type="button"
                      className="cu-composer-icon-btn"
                      aria-label="Toggle emoji picker"
                      title="Emoji"
                      onClick={() => {
                        setAttachOpen(false);
                        setEmojiOpen((prev) => !prev);
                      }}
                    >
                      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <circle cx="12" cy="12" r="10" />
                        <path d="M8 14s1.5 2 4 2 4-2 4-2" />
                        <line x1="9" y1="9" x2="9.01" y2="9" />
                        <line x1="15" y1="9" x2="15.01" y2="9" />
                      </svg>
                    </button>
                    <AttachMenu
                      open={attachOpen}
                      onToggle={() => {
                        setEmojiOpen(false);
                        setAttachOpen((v) => !v);
                      }}
                      onClose={() => setAttachOpen(false)}
                      onPick={handleAttachPick}
                      disabled={sending}
                    />
                    <textarea
                      className="cu-chat__textarea"
                      aria-label="Message"
                      rows={1}
                      placeholder={pendingFile ? 'Add a caption...' : 'Message'}
                      value={draft}
                      onChange={(e) => {
                        updateDraft(e.target.value);
                        emitTyping(e.target.value);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && !e.shiftKey) {
                          e.preventDefault();
                          void (async () => {
                            await sendContent(draft, pendingFile);
                            for (const ef of extraFiles) {
                              await sendContent('', ef);
                            }
                            setExtraFiles([]);
                          })();
                        }
                      }}
                      onPaste={(e) => {
                        const pasted = e.clipboardData?.files?.[0];
                        if (pasted) {
                          e.preventDefault();
                          if (!pendingFile) stageFile(pasted);
                          else setExtraFiles((prev) => [...prev, pasted]);
                        }
                      }}
                      disabled={sending}
                    />
                  </div>
                  {draft.trim() || pendingFile || extraFiles.length > 0 || editingMsg ? (
                    <button
                      type="submit"
                      className="cu-composer-primary-fab"
                      aria-label={editingMsg ? 'Save edit' : 'Send'}
                      title={editingMsg ? 'Save' : 'Send'}
                      disabled={sending}
                    >
                      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <line x1="22" y1="2" x2="11" y2="13" />
                        <polygon points="22 2 15 22 11 13 2 9 22 2" />
                      </svg>
                    </button>
                  ) : (
                    <button
                      type="button"
                      className={`cu-composer-primary-fab${recording ? ' cu-composer-primary-fab--recording' : ''}`}
                      aria-label={recording ? 'Stop voice note' : 'Record voice note'}
                      title={recording ? 'Stop recording' : 'Voice note'}
                      disabled={sending}
                      onClick={() => void toggleVoiceRecording()}
                    >
                      <MicSvg />
                    </button>
                  )}
                </form>
              </div>
            </>
          )}
        </div>

        {infoOpen && selected && (
          <aside className="cu-chat__info-panel" aria-label="Conversation info">
            <div className="cu-chat__info-header">
              <strong>Details</strong>
              <button type="button" className="cu-btn cu-btn--secondary cu-btn--sm" onClick={() => setInfoOpen(false)}>Close</button>
            </div>
            <div style={{ display: 'flex', gap: '0.4rem', padding: '0.5rem 0.85rem', borderBottom: '1px solid var(--cu-color-border)' }}>
              <button type="button" className="cu-btn cu-btn--secondary cu-btn--sm" onClick={() => void handleToggleConvPref(selected, { muted: !selected.muted })}>
                {selected.muted ? 'Unmute' : 'Mute'}
              </button>
              <button type="button" className="cu-btn cu-btn--secondary cu-btn--sm" onClick={() => void handleToggleConvPref(selected, { pinned: !selected.pinned })}>
                {selected.pinned ? 'Unpin chat' : 'Pin chat'}
              </button>
              {typeof Notification !== 'undefined' && Notification.permission === 'default' && (
                <button type="button" className="cu-btn cu-btn--secondary cu-btn--sm" onClick={() => void Notification.requestPermission()}>
                  Alerts
                </button>
              )}
            </div>
            <div className="cu-chat__info-tabs">
              <button type="button" className={`cu-chat__info-tab${infoTab === 'members' ? ' cu-chat__info-tab--active' : ''}`} onClick={() => setInfoTab('members')}>
                Members ({selected.participants.length})
              </button>
              <button type="button" className={`cu-chat__info-tab${infoTab === 'files' ? ' cu-chat__info-tab--active' : ''}`} onClick={() => setInfoTab('files')}>
                Shared files
              </button>
            </div>
            <div className="cu-chat__info-body">
              {infoTab === 'members' ? (
                selected.participants.map((p) => {
                  const name = formatMemberDisplayName(p.userId, profiles);
                  const online = Boolean(onlineByUserId[p.userId]);
                  return (
                    <button
                      key={p.userId}
                      type="button"
                      className="cu-chat__info-member"
                      style={{ border: 'none', background: 'transparent', padding: '0.25rem 0', textAlign: 'left', cursor: p.userId !== user?.id ? 'pointer' : 'default', color: 'var(--cu-color-text)' }}
                      onClick={() => {
                        if (p.userId !== user?.id) setMemberProfileId(p.userId);
                      }}
                    >
                      <span className="cu-chat__avatar-wrap" aria-hidden="true">
                        {profiles[p.userId]?.profileImage ? (
                          <img
                            src={profiles[p.userId]?.profileImage ?? ''}
                            alt={name}
                            className="cu-chat__avatar cu-chat__avatar--sm"
                            style={{ objectFit: 'cover' }}
                          />
                        ) : (
                          <span className="cu-chat__avatar cu-chat__avatar--sm">{getInitial(name)}</span>
                        )}
                        {online && <span className="cu-chat__presence-dot" />}
                      </span>
                      <span>{name}{p.userId === user?.id ? ' (You)' : ''}</span>
                    </button>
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

      {ctxMenu && selected && (
        <MessageContextMenu
          message={ctxMenu.msg}
          anchorRect={ctxMenu.rect}
          isGroup={selected.type === 'GROUP'}
          isMine={ctxMenu.msg.senderId === user?.id}
          canCopy={canCopyMsg(ctxMenu.msg)}
          canEdit={ctxMenu.canEditNow}
          onReact={(em) => {
            void chatApi
              .toggleReaction(selected.conversationId, ctxMenu.msg.messageId, em)
              .then((u) => setMessages((prev) => prev.map((x) => (x.messageId === u.messageId ? u : x))));
          }}
          onOpenFullEmojiPicker={() => setReactPickerMsgId(ctxMenu.msg.messageId)}
          onReply={() => setReplyTo(ctxMenu.msg)}
          onReplyPrivately={() => {
            const senderId = ctxMenu.msg.senderId;
            const snippet = ctxMenu.msg.content.slice(0, 80);
            void handleStartDirect(senderId).then(() => updateDraft(`> ${snippet}\n`));
          }}
          onForward={() => setForwardMsgIds([ctxMenu.msg.messageId])}
          onSelectForward={() => {
            setSelectMode(true);
            setSelectedMsgIds(new Set([ctxMenu.msg.messageId]));
          }}
          onCopy={() => void navigator.clipboard?.writeText(ctxMenu.msg.content)}
          onEdit={() => {
            setEditingMsg(ctxMenu.msg);
            updateDraft(ctxMenu.msg.content);
          }}
          onStar={() => {
            void chatApi
              .toggleStar(selected.conversationId, ctxMenu.msg.messageId)
              .then((u) => setMessages((prev) => prev.map((x) => (x.messageId === u.messageId ? u : x))));
          }}
          onPin={() => {
            void chatApi
              .togglePinMessage(selected.conversationId, ctxMenu.msg.messageId)
              .then((u) => setMessages((prev) => prev.map((x) => (x.messageId === u.messageId ? u : x))));
          }}
          onInfo={() => {
            void chatApi.getMessageInfo(selected.conversationId, ctxMenu.msg.messageId).then(setInfoModal);
          }}
          onDelete={() => setDeleteTarget(ctxMenu.msg)}
          onClose={() => setCtxMenu(null)}
        />
      )}

      {reactPickerMsgId && selected && (
        <div className="cu-react-picker-backdrop" onClick={() => setReactPickerMsgId(null)}>
          <Suspense fallback={<div className="cu-chat__modal">Loading emojis...</div>}>
            <GoogleEmojiPicker
              onSelect={(em) => {
                const mid = reactPickerMsgId;
                setReactPickerMsgId(null);
                void chatApi
                  .toggleReaction(selected.conversationId, mid, em)
                  .then((u) => setMessages((prev) => prev.map((x) => (x.messageId === u.messageId ? u : x))));
              }}
            />
          </Suspense>
        </div>
      )}

      {deleteTarget && selected && (
        <div className="cu-chat__modal-backdrop" role="dialog" aria-modal="true" aria-label="Delete message" onClick={() => setDeleteTarget(null)}>
          <div className="cu-chat__modal" onClick={(e) => e.stopPropagation()}>
            <strong>Delete message?</strong>
            <button
              type="button"
              className="cu-btn cu-btn--secondary"
              onClick={() => {
                void chatApi.hideMessageForMe(selected.conversationId, deleteTarget.messageId).then(() => {
                  setMessages((prev) => prev.filter((m) => m.messageId !== deleteTarget.messageId));
                  setDeleteTarget(null);
                });
              }}
            >
              Delete for me
            </button>
            {deleteTarget.senderId === user?.id && (
              <button
                type="button"
                className="cu-btn cu-btn--primary"
                style={{ background: 'var(--cu-danger, #dc2626)' }}
                onClick={() => {
                  void chatApi.deleteMessage(selected.conversationId, deleteTarget.messageId).then((deleted) => {
                    setMessages((prev) => prev.map((m) => (m.messageId === deleted.messageId ? deleted : m)));
                    setSharedFiles((prev) => prev.filter((m) => m.messageId !== deleted.messageId));
                    setDeleteTarget(null);
                  });
                }}
              >
                Delete for everyone
              </button>
            )}
            <button type="button" className="cu-btn cu-btn--secondary" onClick={() => setDeleteTarget(null)}>Cancel</button>
          </div>
        </div>
      )}

      {infoModal && (
        <div className="cu-chat__modal-backdrop" role="dialog" aria-modal="true" aria-label="Message info" onClick={() => setInfoModal(null)}>
          <div className="cu-chat__modal" onClick={(e) => e.stopPropagation()}>
            <div className="cu-chat__item-row">
              <strong>Message info</strong>
              <button type="button" className="cu-btn cu-btn--secondary cu-btn--sm" onClick={() => setInfoModal(null)}>Close</button>
            </div>
            <div className="cu-chat__meta">Sent: {new Date(infoModal.sentAt).toLocaleString()}</div>
            {infoModal.editedAt && <div className="cu-chat__meta">Edited: {new Date(infoModal.editedAt).toLocaleString()}</div>}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
              {infoModal.participants.map((p) => (
                <div key={p.userId} className="cu-chat__item-row" style={{ fontSize: '0.84rem' }}>
                  <span>{formatMemberDisplayName(p.userId, profiles)}</span>
                  <span className="cu-chat__meta" style={{ marginTop: 0 }}>
                    {p.read && p.readAt ? `Read ${formatTime(p.readAt)}` : 'Not read yet'}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {forwardMsgIds && (
        <ForwardModal
          conversations={conversations}
          getTitle={getConversationTitle}
          count={forwardMsgIds.length}
          onConfirm={async (targetIds) => {
            await chatApi.forwardMessages(forwardMsgIds, targetIds);
            setSelectMode(false);
            setSelectedMsgIds(new Set());
            setNotice(`Forwarded to ${targetIds.length} ${targetIds.length === 1 ? 'chat' : 'chats'}.`);
          }}
          onClose={() => setForwardMsgIds(null)}
        />
      )}

      {viewer && (
        <Suspense fallback={<div className="cu-viewer-backdrop" style={{ alignItems: 'center', justifyContent: 'center' }}>Loading viewer...</div>}>
          <FileViewerModal
            message={viewer.msg}
            objectUrl={viewer.url}
            allImages={allChatImages}
            onSelectImage={(msg, url) => setViewer({ msg, url })}
            onForward={(msg) => {
              setViewer(null);
              setForwardMsgIds([msg.messageId]);
            }}
            onClose={() => setViewer(null)}
          />
        </Suspense>
      )}

      {memberProfileId && (
        <div className="cu-chat__modal-backdrop" role="dialog" aria-modal="true" aria-label="Member profile" onClick={() => setMemberProfileId(null)}>
          <div className="cu-chat__modal" onClick={(e) => e.stopPropagation()}>
            <div className="cu-chat__item-row">
              <strong>{formatMemberDisplayName(memberProfileId, profiles)}</strong>
              <button type="button" className="cu-btn cu-btn--secondary cu-btn--sm" onClick={() => setMemberProfileId(null)}>Close</button>
            </div>
            <div className="cu-chat__meta" style={{ marginTop: 0 }}>
              {onlineByUserId[memberProfileId] ? 'Online' : 'Offline'}
            </div>
            {friendIds.has(memberProfileId) ? (
              <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="cu-btn cu-btn--primary"
                  onClick={() => {
                    const id = memberProfileId;
                    setMemberProfileId(null);
                    setInfoOpen(false);
                    void handleStartDirect(id);
                  }}
                >
                  Message
                </button>
                <button
                  type="button"
                  className="cu-btn cu-btn--secondary"
                  onClick={() => {
                    const id = memberProfileId;
                    setMemberProfileId(null);
                    void callsApi.startCall({ recipientUserId: id, callType: 'AUDIO' }).then((resp) => {
                      if (resp.livekitToken) {
                        void joinWithResponse(resp, { video: false });
                      } else {
                        setNotice('User is currently busy on another call.');
                      }
                    }).catch(() => setNotice('Unable to start audio call.'));
                  }}
                >
                  Audio call
                </button>
                <button
                  type="button"
                  className="cu-btn cu-btn--secondary"
                  onClick={() => {
                    const id = memberProfileId;
                    setMemberProfileId(null);
                    void callsApi.startCall({ recipientUserId: id, callType: 'VIDEO' }).then((resp) => {
                      if (resp.livekitToken) {
                        void joinWithResponse(resp, { video: true });
                      } else {
                        setNotice('User is currently busy on another call.');
                      }
                    }).catch(() => setNotice('Unable to start video call.'));
                  }}
                >
                  Video call
                </button>
              </div>
            ) : (
              <button
                type="button"
                className="cu-btn cu-btn--primary"
                onClick={() => {
                  const id = memberProfileId;
                  void friendsApi.sendRequest(id).then(() => {
                    setNotice('Friend request sent.');
                    setMemberProfileId(null);
                  }).catch(() => setNotice('Could not send friend request.'));
                }}
              >
                Add friend
              </button>
            )}
          </div>
        </div>
      )}

      {newChatOpen && (
        <div className="cu-chat__modal-backdrop" role="dialog" aria-modal="true" aria-label="New chat" onClick={() => setNewChatOpen(false)}>
          <div className="cu-chat__modal" onClick={(e) => e.stopPropagation()}>
            <div className="cu-chat__item-row">
              <strong>New chat</strong>
              <button type="button" className="cu-btn cu-btn--secondary cu-btn--sm" onClick={() => setNewChatOpen(false)}>Close</button>
            </div>
            <div style={{ display: 'flex', gap: '0.4rem' }}>
              <input
                type="search"
                className="cu-input"
                aria-label="Search users"
                placeholder="Search users by name or email..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') void handleSearch(); }}
              />
              <button type="button" className="cu-btn cu-btn--secondary" onClick={() => void handleSearch()}>Find</button>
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
                        <button type="button" className="cu-btn cu-btn--primary cu-btn--sm" onClick={() => void handleStartDirect(u.userId)}>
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
                <div className="cu-chat__meta" style={{ marginBottom: '0.35rem', fontWeight: 600 }}>Open a group chat</div>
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
