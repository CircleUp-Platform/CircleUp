export type ConversationType = 'DIRECT' | 'GROUP';
export type MessageType = 'TEXT' | 'SYSTEM' | 'IMAGE' | 'VIDEO' | 'AUDIO' | 'FILE';

export interface ParticipantResponse {
  userId: string;
  joinedAt: string;
  lastReadMessageId: string | null;
  lastReadAt: string | null;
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
  eventType: 'MESSAGE_CREATED' | 'MESSAGE_DELETED' | 'READ_UPDATED' | 'TYPING';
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
