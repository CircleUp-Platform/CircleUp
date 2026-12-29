import { httpClient } from '../../../shared/api/httpClient';
import type {
  FriendRequestResponse,
  FriendSummary,
  FriendshipCheckResponse,
  FriendshipStatusResponse,
} from '../types';

export const friendsApi = {
  async sendRequest(recipientUserId: string): Promise<FriendRequestResponse> {
    const { data } = await httpClient.post<FriendRequestResponse>('/users/friends/requests', {
      recipientUserId,
    });
    return data;
  },

  async listReceived(page = 0, size = 20): Promise<FriendRequestResponse[]> {
    const { data } = await httpClient.get<FriendRequestResponse[]>(
      '/users/friends/requests/received',
      { params: { page, size } },
    );
    return Array.isArray(data) ? data : [];
  },

  async listSent(page = 0, size = 20): Promise<FriendRequestResponse[]> {
    const { data } = await httpClient.get<FriendRequestResponse[]>(
      '/users/friends/requests/sent',
      { params: { page, size } },
    );
    return Array.isArray(data) ? data : [];
  },

  async acceptRequest(requestId: string): Promise<FriendRequestResponse> {
    const { data } = await httpClient.post<FriendRequestResponse>(
      `/users/friends/requests/${encodeURIComponent(requestId)}/accept`,
    );
    return data;
  },

  async rejectRequest(requestId: string): Promise<FriendRequestResponse> {
    const { data } = await httpClient.post<FriendRequestResponse>(
      `/users/friends/requests/${encodeURIComponent(requestId)}/reject`,
    );
    return data;
  },

  async cancelRequest(requestId: string): Promise<void> {
    await httpClient.delete(`/users/friends/requests/${encodeURIComponent(requestId)}`);
  },

  async listFriends(page = 0, size = 20): Promise<FriendSummary[]> {
    const { data } = await httpClient.get<FriendSummary[]>('/users/friends', {
      params: { page, size },
    });
    return Array.isArray(data) ? data : [];
  },

  async getStatus(userId: string): Promise<FriendshipStatusResponse> {
    const { data } = await httpClient.get<FriendshipStatusResponse>(
      `/users/friends/${encodeURIComponent(userId)}/status`,
    );
    return data;
  },

  async checkFriendship(userId: string): Promise<FriendshipCheckResponse> {
    const { data } = await httpClient.get<FriendshipCheckResponse>(
      `/users/friends/${encodeURIComponent(userId)}/check`,
    );
    return data;
  },

  async unfriend(userId: string): Promise<void> {
    await httpClient.delete(`/users/friends/${encodeURIComponent(userId)}`);
  },
};
