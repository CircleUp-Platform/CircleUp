import { httpClient } from '../../../shared/api/httpClient';
import type {
  AdminEventDetailResponse,
  AdminEventPageResponse,
  AdminEventSummaryResponse,
  ListAdminEventsParams,
} from '../types/eventTypes';

interface UserBatchProfile {
  userId: string;
  fullName?: string | null;
}

interface AdminGroupLookupItem {
  groupId: string;
  name?: string | null;
}

interface AdminGroupLookupPage {
  items?: AdminGroupLookupItem[];
}

export interface GroupLookupResult {
  ids: string[];
  names: Record<string, string>;
}

export const adminEventsApi = {
  async listEvents(params: ListAdminEventsParams = {}): Promise<AdminEventPageResponse> {
    const query: Record<string, string | number> = {
      page: params.page ?? 0,
      size: params.size ?? 20,
      sort: params.sort ?? 'desc',
    };

    if (params.groupId?.trim()) query.groupId = params.groupId.trim();
    if (params.status) query.status = params.status;
    if (params.search?.trim()) query.search = params.search.trim();
    if (params.from?.trim()) query.from = params.from.trim();
    if (params.to?.trim()) query.to = params.to.trim();

    const response = await httpClient.get<AdminEventPageResponse>('/events/admin', {
      params: query,
    });
    return response.data;
  },

  async getEvent(eventId: string): Promise<AdminEventDetailResponse> {
    const response = await httpClient.get<AdminEventDetailResponse>(
      `/events/admin/${encodeURIComponent(eventId)}`,
    );
    return response.data;
  },

  async getSummary(): Promise<AdminEventSummaryResponse> {
    const response = await httpClient.get<AdminEventSummaryResponse>('/events/admin/summary');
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

  async lookupGroupsByName(search?: string): Promise<GroupLookupResult> {
    try {
      const params: Record<string, string | number> = { page: 0, size: 100, sort: 'desc' };
      const trimmed = search?.trim();
      if (trimmed) params.search = trimmed;

      const response = await httpClient.get<AdminGroupLookupPage>('/groups/admin', { params });
      const ids: string[] = [];
      const names: Record<string, string> = {};
      for (const item of response.data?.items ?? []) {
        if (!item.groupId) continue;
        ids.push(item.groupId);
        const name = item.name?.trim();
        if (name) names[item.groupId] = name;
      }
      return { ids, names };
    } catch {
      return { ids: [], names: {} };
    }
  },
};
