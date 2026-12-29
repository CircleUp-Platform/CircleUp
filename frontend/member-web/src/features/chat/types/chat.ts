export type ConversationType = 'DIRECT' | 'GROUP';
export type MessageType = 'TEXT' | 'SYSTEM' | 'IMAGE' | 'VIDEO' | 'AUDIO' | 'FILE';

export interface ParticipantResponse {
  userId: string;
  joinedAt: string;
  lastReadMessageId: string | null;
  lastReadAt: string | null;
}

export interface ReactionSummary {
  emoji: string;
  count: number;
  reactedByMe: boolean;
}

export interface MessageInfoResponse {
  messageId: string;
  sentAt: string;
  editedAt: string | null;
  participants: Array<{ userId: string; read: boolean; readAt: string | null }>;
}

export interface MessageResponse {
  messageId: string;
  conversationId: string;
  senderId: string;
  content: string;
  messageType: MessageType;
  createdAt: string;
  editedAt: string | null;
  deletedAt: string | null;
  attachmentMediaId?: string | null;
  attachmentMimeType?: string | null;
  attachmentSizeBytes?: number | null;
  attachmentFilename?: string | null;
  replyToMessageId?: string | null;
  attachmentCategory?: string | null;
  hasPrivateAttachment?: boolean;
  forwarded?: boolean;
  pinned?: boolean;
  starredByMe?: boolean;
  reactions?: ReactionSummary[];
}

export interface ConversationResponse {
  conversationId: string;
  type: ConversationType;
  groupId: string | null;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  participants: ParticipantResponse[];
  lastMessage: MessageResponse | null;
  unreadCount?: number;
  muted?: boolean;
  pinned?: boolean;
}

export interface MessagePageResponse {
  items: MessageResponse[];
  page: number;
  size: number;
  totalElements: number;
  totalPages: number;
  hasNext: boolean;
}

export interface ChatUserSearchResult {
  userId: string;
  fullName: string | null;
  email: string;
  avatarUrl: string | null;
}

export interface ChatBroadcastEvent {
  eventType: 'MESSAGE_CREATED' | 'MESSAGE_UPDATED' | 'MESSAGE_DELETED' | 'READ_UPDATED' | 'TYPING';
  conversationId: string;
  message: MessageResponse | null;
  userId: string;
  lastReadMessageId: string | null;
  timestamp: string;
  typing?: boolean | null;
}

export interface PresenceResponse {
  online: Record<string, boolean>;
}
