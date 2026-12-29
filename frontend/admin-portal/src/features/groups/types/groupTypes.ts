export type GroupStatus = 'ACTIVE' | 'ARCHIVED';

export const GROUP_STATUS_OPTIONS: { value: GroupStatus; label: string }[] = [
  { value: 'ACTIVE', label: 'Active' },
  { value: 'ARCHIVED', label: 'Archived' },
];

export interface AdminGroupItemDTO {
  groupId: string;
  name: string;
  description: string | null;
  createdByUserId: string;
  status: GroupStatus | string;
  memberCount: number;
  createdAt: string;
  updatedAt: string;
  archivedAt: string | null;
}

export interface AdminGroupPageResponseDTO {
  items: AdminGroupItemDTO[];
  page: number;
  size: number;
  totalElements: number;
  totalPages: number;
  hasNext: boolean;
  hasPrevious: boolean;
}

export interface GroupMemberDTO {
  userId: string;
  role: string;
  memberSince: string;
}

export interface GroupResponseDTO {
  groupId: string;
  name: string;
  description: string | null;
  createdByUserId: string;
  createdAt: string;
  members: GroupMemberDTO[];
  status: GroupStatus | string;
  archivedAt: string | null;
  updatedAt: string;
}

export interface AdminGroupSummaryDTO {
  totalGroups: number;
  activeGroups: number;
  archivedGroups: number;
}

export type GroupSortDirection = 'desc' | 'asc';

export interface ListAdminGroupsParams {
  search?: string;
  status?: GroupStatus;
  page?: number;
  size?: number;
  sort?: GroupSortDirection;
}
