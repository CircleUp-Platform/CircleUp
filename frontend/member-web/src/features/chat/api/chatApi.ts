import { httpClient } from '../../../shared/api/httpClient';
import type {
  ChatUserSearchResult,
  ConversationResponse,
  MessagePageResponse,
  MessageResponse,
  ParticipantResponse,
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
};
