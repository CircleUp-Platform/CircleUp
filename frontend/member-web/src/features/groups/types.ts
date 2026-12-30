/**
 * Groups feature types, mirroring Group Service DTOs:
 * - GET    /api/groups?includeArchived=false -> GroupSummary[]
 * - GET    /api/groups/{groupId}             -> GroupDetails
 * - POST   /api/groups                       -> GroupDetails
 * - PUT    /api/groups/{groupId}             -> GroupDetails
 * - POST   /api/groups/{groupId}/archive     -> GroupDetails
 * - GET    /api/groups/{groupId}/members     -> GroupMember[]
 * - PATCH  /api/groups/{groupId}/members/{userId}/role -> GroupMember
 * - DELETE /api/groups/{groupId}/members/{userId}      -> 204
 * - POST   /api/groups/{groupId}/leave                 -> 204
 */
export type GroupStatus = 'ACTIVE' | 'ARCHIVED';
export type GroupRole = 'OWNER' | 'ADMIN' | 'MEMBER';
export type GroupType = 'MAJOR_ONLY' | 'MINOR_ONLY' | 'COMMON';

export const MAX_GROUP_MEMBERS = 8;

export interface GroupMember {
  userId: string;
  role: string;
  memberSince: string | null;
}

export interface GroupSummary {
  groupId: string;
  name: string;
  description: string | null;
  photoUrl?: string | null;
  createdByUserId: string;
  createdAt: string | null;
  groupType?: GroupType;
  status?: GroupStatus;
  archivedAt?: string | null;
  updatedAt?: string | null;
}

export interface GroupDetails {
  groupId: string;
  name: string;
  description: string | null;
  photoUrl?: string | null;
  createdByUserId: string;
  createdAt: string | null;
  members: GroupMember[];
  groupType?: GroupType;
  status?: GroupStatus;
  archivedAt?: string | null;
  updatedAt?: string | null;
}

export interface CreateGroupRequest {
  name: string;
  description?: string;
  photoUrl?: string | null;
  createdByUserId?: string;
  groupType?: GroupType;
}

export interface AdminRoleTransferResponse {
  transferId: string;
  groupId: string;
  outgoingAdminUserId: string;
  promotedAdminUserId: string | null;
  status: string;
  deadlineAt: string | null;
  resolvedAt: string | null;
}

export interface UpdateGroupRequest {
  name?: string;
  description?: string;
  photoUrl?: string | null;
}

export interface UpdateMemberRoleRequest {
  role: GroupRole;
}
