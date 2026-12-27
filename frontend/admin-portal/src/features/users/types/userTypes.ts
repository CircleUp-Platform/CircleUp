export type PlatformRole = 'ROLE_USER' | 'ROLE_ADMIN';

export const ROLE_OPTIONS: { value: PlatformRole; label: string }[] = [
  { value: 'ROLE_USER', label: 'ROLE_USER' },
  { value: 'ROLE_ADMIN', label: 'ROLE_ADMIN' },
];

export interface AdminUserResponse {
  id: string;
  email: string;
  role: PlatformRole | string;
  enabled: boolean;
  emailVerified: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface AdminUserPageResponse {
  items: AdminUserResponse[];
  page: number;
  size: number;
  totalElements: number;
  totalPages: number;
  hasNext: boolean;
  hasPrevious: boolean;
}

export interface UpdateUserStatusRequest {
  enabled: boolean;
}

export interface UpdateUserRoleRequest {
  role: PlatformRole;
}

export interface AdminUserSummaryResponse {
  totalUsers: number;
  enabledUsers: number;
  disabledUsers: number;
  adminUsers: number;
}

export type UserSortDirection = 'desc' | 'asc';

export interface ListUsersParams {
  email?: string;
  enabled?: boolean;
  role?: PlatformRole;
  page?: number;
  size?: number;
  sort?: UserSortDirection;
}
