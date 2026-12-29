import { httpClient } from '../../../shared/api/httpClient';
import type {
  AcceptInviteResponse,
  BlockedUser,
  FavoriteToggleResponse,
  FriendInviteLink,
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

  async listReceived(page = 0, size = 50): Promise<FriendRequestResponse[]> {
    const { data } = await httpClient.get<FriendRequestResponse[]>(
      '/users/friends/requests/received',
      { params: { page, size } },
    );
    return Array.isArray(data) ? data : [];
  },

  async listSent(page = 0, size = 50): Promise<FriendRequestResponse[]> {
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

  async listFriends(page = 0, size = 50): Promise<FriendSummary[]> {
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

  async setFavorite(userId: string, favorite: boolean): Promise<FavoriteToggleResponse> {
    const { data } = await httpClient.put<FavoriteToggleResponse>(
      `/users/friends/${encodeURIComponent(userId)}/favorite`,
      null,
      { params: { favorite } },
    );
    return data;
  },

  async blockUser(userId: string): Promise<void> {
    await httpClient.post(`/users/friends/blocks/${encodeURIComponent(userId)}`);
  },

  async unblockUser(userId: string): Promise<void> {
    await httpClient.delete(`/users/friends/blocks/${encodeURIComponent(userId)}`);
  },

  async listBlocked(): Promise<BlockedUser[]> {
    const { data } = await httpClient.get<BlockedUser[]>('/users/friends/blocks');
    return Array.isArray(data) ? data : [];
  },

  async createInviteLink(ttlHours = 72): Promise<FriendInviteLink> {
    const { data } = await httpClient.post<FriendInviteLink>('/users/friends/invites', null, {
      params: { ttlHours },
    });
    return data;
  },

  async listInviteLinks(): Promise<FriendInviteLink[]> {
    const { data } = await httpClient.get<FriendInviteLink[]>('/users/friends/invites');
    return Array.isArray(data) ? data : [];
  },

  async revokeInviteLink(inviteId: string): Promise<void> {
    await httpClient.delete(`/users/friends/invites/${encodeURIComponent(inviteId)}`);
  },

  async acceptInviteLink(token: string): Promise<AcceptInviteResponse> {
    const { data } = await httpClient.post<AcceptInviteResponse>(
      `/users/friends/invites/${encodeURIComponent(token)}/accept`,
    );
    return data;
  },
};
