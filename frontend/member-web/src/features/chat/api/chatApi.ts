import { httpClient } from '../../../shared/api/httpClient';
import type {
  ChatUserSearchResult,
  ConversationResponse,
  MessagePageResponse,
  MessageResponse,
  ParticipantResponse,
  PresenceResponse,
} from '../types/chat';

export const chatApi = {
  async createOrGetDirect(targetUserId: string): Promise<ConversationResponse> {
    const { data } = await httpClient.post<ConversationResponse>('/chat/conversations/direct', {
      targetUserId,
    });
    return data;
  },

  async createOrGetGroup(groupId: string): Promise<ConversationResponse> {
    const { data } = await httpClient.post<ConversationResponse>(
      `/chat/conversations/group/${encodeURIComponent(groupId)}`,
    );
    return data;
  },

  async listConversations(): Promise<ConversationResponse[]> {
    const { data } = await httpClient.get<ConversationResponse[]>('/chat/conversations');
    return data;
  },

  async getConversation(conversationId: string): Promise<ConversationResponse> {
    const { data } = await httpClient.get<ConversationResponse>(
      `/chat/conversations/${encodeURIComponent(conversationId)}`,
    );
    return data;
  },

  async getMessages(
    conversationId: string,
    page = 0,
    size = 30,
  ): Promise<MessagePageResponse> {
    const { data } = await httpClient.get<MessagePageResponse>(
      `/chat/conversations/${encodeURIComponent(conversationId)}/messages`,
      { params: { page, size } },
    );
    return data;
  },

  async sendMessage(conversationId: string, content: string): Promise<MessageResponse> {
    const { data } = await httpClient.post<MessageResponse>(
      `/chat/conversations/${encodeURIComponent(conversationId)}/messages`,
      { content, messageType: 'TEXT' },
    );
    return data;
  },

  async sendImageMessage(
    conversationId: string,
    attachment: {
      mediaId: string;
      mimeType: string;
      sizeBytes: number;
      filename: string;
      caption?: string;
    },
  ): Promise<MessageResponse> {
    const { data } = await httpClient.post<MessageResponse>(
      `/chat/conversations/${encodeURIComponent(conversationId)}/messages`,
      {
        content: attachment.caption?.trim() || attachment.filename,
        messageType: 'IMAGE',
        attachmentMediaId: attachment.mediaId,
        attachmentMimeType: attachment.mimeType,
        attachmentSizeBytes: attachment.sizeBytes,
        attachmentFilename: attachment.filename,
      },
    );
    return data;
  },

  async updateReadPosition(
    conversationId: string,
    lastReadMessageId: string,
  ): Promise<ParticipantResponse> {
    const { data } = await httpClient.put<ParticipantResponse>(
      `/chat/conversations/${encodeURIComponent(conversationId)}/read`,
      { lastReadMessageId },
    );
    return data;
  },

  async searchUsers(query: string, limit = 10): Promise<ChatUserSearchResult[]> {
    const { data } = await httpClient.get<ChatUserSearchResult[]>('/chat/users/search', {
      params: { q: query, limit },
    });
    return data;
  },

  async sendTyping(conversationId: string, typing: boolean): Promise<void> {
    await httpClient.post(`/chat/conversations/${encodeURIComponent(conversationId)}/typing`, {
      typing,
    });
  },

  async heartbeatPresence(): Promise<void> {
    await httpClient.post('/chat/presence/heartbeat');
  },

  async getPresence(userIds: string[]): Promise<PresenceResponse> {
    if (userIds.length === 0) return { online: {} };
    const { data } = await httpClient.get<PresenceResponse>('/chat/presence', {
      params: { userIds: userIds.join(',') },
    });
    return data ?? { online: {} };
  },
};
