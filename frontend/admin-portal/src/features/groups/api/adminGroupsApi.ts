import { httpClient } from '../../../shared/api/httpClient';
import type {
  AdminGroupPageResponseDTO,
  AdminGroupSummaryDTO,
  GroupResponseDTO,
  ListAdminGroupsParams,
} from '../types/groupTypes';

interface UserBatchProfile {
  userId: string;
  fullName?: string | null;
}

export const adminGroupsApi = {
  async listGroups(params: ListAdminGroupsParams = {}): Promise<AdminGroupPageResponseDTO> {
    const query: Record<string, string | number> = {
      page: params.page ?? 0,
      size: params.size ?? 20,
      sort: params.sort ?? 'desc',
    };

    const trimmedSearch = params.search?.trim();
    if (trimmedSearch) query.search = trimmedSearch;
    if (params.status) query.status = params.status;

    const response = await httpClient.get<AdminGroupPageResponseDTO>('/groups/admin', {
      params: query,
    });
    return response.data;
  },

  async getGroup(groupId: string): Promise<GroupResponseDTO> {
    const response = await httpClient.get<GroupResponseDTO>(
      `/groups/admin/${encodeURIComponent(groupId)}`,
    );
    return response.data;
  },

  async getSummary(): Promise<AdminGroupSummaryDTO> {
    const response = await httpClient.get<AdminGroupSummaryDTO>('/groups/admin/summary');
    return response.data;
  },

  async lookupUserNames(userIds: string[]): Promise<Record<string, string>> {
    const uniqueIds = Array.from(new Set(userIds.filter((id) => Boolean(id && id.trim()))));
    if (uniqueIds.length === 0) return {};

    try {
      const response = await httpClient.post<UserBatchProfile[]>('/users/batch', {
        userIds: uniqueIds.slice(0, 100),
      });
      const names: Record<string, string> = {};
      for (const profile of response.data ?? []) {
        const trimmed = profile.fullName?.trim();
        if (profile.userId && trimmed) {
          names[profile.userId] = trimmed;
        }
      }
      return names;
    } catch {
      return {};
    }
  },
};
