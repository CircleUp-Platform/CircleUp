import { httpClient } from '../../../shared/api/httpClient';
import type {
  ChatUserSearchResult,
  ConversationResponse,
  MessageInfoResponse,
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

  async sendMessage(
    conversationId: string,
    content: string,
    replyToMessageId?: string | null,
  ): Promise<MessageResponse> {
    const { data } = await httpClient.post<MessageResponse>(
      `/chat/conversations/${encodeURIComponent(conversationId)}/messages`,
      {
        content,
        messageType: 'TEXT',
        ...(replyToMessageId ? { replyToMessageId } : {}),
      },
    );
    return data;
  },

  async uploadAttachment(
    conversationId: string,
    file: File,
    options?: {
      caption?: string;
      replyToMessageId?: string | null;
      onProgress?: (percent: number) => void;
      signal?: AbortSignal;
    },
  ): Promise<MessageResponse> {
    const form = new FormData();
    form.append('file', file);
    if (options?.caption?.trim()) {
      form.append('caption', options.caption.trim());
    }
    if (options?.replyToMessageId) {
      form.append('replyToMessageId', options.replyToMessageId);
    }
    const { data } = await httpClient.post<MessageResponse>(
      `/chat/conversations/${encodeURIComponent(conversationId)}/attachments`,
      form,
      {
        headers: { 'Content-Type': 'multipart/form-data' },
        signal: options?.signal,
        onUploadProgress: (evt) => {
          if (evt.total && options?.onProgress) {
            options.onProgress(Math.min(100, Math.round((evt.loaded / evt.total) * 100)));
          }
        },
      },
    );
    return data;
  },

  async fetchAttachmentBlob(conversationId: string, messageId: string): Promise<Blob> {
    const { data } = await httpClient.get<Blob>(
      `/chat/conversations/${encodeURIComponent(conversationId)}/messages/${encodeURIComponent(messageId)}/attachment`,
      { responseType: 'blob' },
    );
    return data;
  },

  async deleteMessage(conversationId: string, messageId: string): Promise<MessageResponse> {
    const { data } = await httpClient.delete<MessageResponse>(
      `/chat/conversations/${encodeURIComponent(conversationId)}/messages/${encodeURIComponent(messageId)}`,
    );
    return data;
  },

  async editMessage(conversationId: string, messageId: string, content: string): Promise<MessageResponse> {
    const { data } = await httpClient.patch<MessageResponse>(
      `/chat/conversations/${encodeURIComponent(conversationId)}/messages/${encodeURIComponent(messageId)}`,
      { content },
    );
    return data;
  },

  async hideMessageForMe(conversationId: string, messageId: string): Promise<void> {
    await httpClient.post(
      `/chat/conversations/${encodeURIComponent(conversationId)}/messages/${encodeURIComponent(messageId)}/hide`,
    );
  },

  async toggleReaction(conversationId: string, messageId: string, emoji: string): Promise<MessageResponse> {
    const { data } = await httpClient.post<MessageResponse>(
      `/chat/conversations/${encodeURIComponent(conversationId)}/messages/${encodeURIComponent(messageId)}/reactions`,
      { emoji },
    );
    return data;
  },

  async toggleStar(conversationId: string, messageId: string): Promise<MessageResponse> {
    const { data } = await httpClient.post<MessageResponse>(
      `/chat/conversations/${encodeURIComponent(conversationId)}/messages/${encodeURIComponent(messageId)}/star`,
    );
    return data;
  },

  async togglePinMessage(conversationId: string, messageId: string): Promise<MessageResponse> {
    const { data } = await httpClient.post<MessageResponse>(
      `/chat/conversations/${encodeURIComponent(conversationId)}/messages/${encodeURIComponent(messageId)}/pin`,
    );
    return data;
  },

  async getMessageInfo(conversationId: string, messageId: string): Promise<MessageInfoResponse> {
    const { data } = await httpClient.get<MessageInfoResponse>(
      `/chat/conversations/${encodeURIComponent(conversationId)}/messages/${encodeURIComponent(messageId)}/info`,
    );
    return data;
  },

  async updatePreferences(
    conversationId: string,
    prefs: { muted?: boolean; pinned?: boolean },
  ): Promise<ConversationResponse> {
    const { data } = await httpClient.patch<ConversationResponse>(
      `/chat/conversations/${encodeURIComponent(conversationId)}/preferences`,
      prefs,
    );
    return data;
  },

  async forwardMessages(messageIds: string[], targetConversationIds: string[]): Promise<MessageResponse[]> {
    const { data } = await httpClient.post<MessageResponse[]>('/chat/messages/forward', {
      messageIds,
      targetConversationIds,
    });
    return data;
  },

  async searchMessages(conversationId: string, query: string): Promise<MessageResponse[]> {
    const { data } = await httpClient.get<MessageResponse[]>(
      `/chat/conversations/${encodeURIComponent(conversationId)}/messages/search`,
      { params: { q: query } },
    );
    return data;
  },

  async listSharedAttachments(conversationId: string): Promise<MessageResponse[]> {
    const { data } = await httpClient.get<MessageResponse[]>(
      `/chat/conversations/${encodeURIComponent(conversationId)}/attachments`,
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
