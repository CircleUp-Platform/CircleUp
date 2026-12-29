export type FriendshipStatus = 'NONE' | 'REQUEST_SENT' | 'REQUEST_RECEIVED' | 'FRIENDS';

export type FriendRequestStatus = 'PENDING' | 'ACCEPTED' | 'REJECTED' | 'CANCELLED';

export interface FriendCounterpart {
  userId: string;
  fullName: string | null;
  email: string | null;
  profileImage: string | null;
}

export interface FriendRequestResponse {
  requestId: string;
  senderUserId: string;
  receiverUserId: string;
  status: FriendRequestStatus;
  createdAt: string;
  updatedAt: string;
  respondedAt: string | null;
  counterpart: FriendCounterpart | null;
}

export interface FriendSummary {
  userId: string;
  fullName: string | null;
  email: string | null;
  profileImage: string | null;
  friendsSince: string;
  favorite?: boolean;
}

export interface FriendshipStatusResponse {
  userId: string;
  status: FriendshipStatus;
  pendingRequestId: string | null;
}

export interface FriendshipCheckResponse {
  userId1: string;
  userId2: string;
  areFriends: boolean;
  status: 'FRIENDS' | 'NONE';
}

export interface BlockedUser {
  userId: string;
  fullName: string | null;
  profileImage: string | null;
  blockedAt: string;
}

export interface FriendInviteLink {
  inviteId: string;
  token: string | null;
  expiresAt: string;
  revoked: boolean;
  createdAt: string;
}

export interface FavoriteToggleResponse {
  friendUserId: string;
  favorite: boolean;
}

export interface AcceptInviteResponse {
  inviterUserId: string;
  inviterFullName: string | null;
  status: 'FRIENDS' | 'ALREADY_FRIENDS' | 'REQUEST_SENT';
  requestId: string | null;
}
