import { httpClient } from '../../../shared/api/httpClient';
import type {
  AdminMediaItemResponse,
  AdminMediaPageResponse,
  AdminMediaSummaryResponse,
  ListAdminMediaParams,
} from '../types/mediaTypes';

interface UserProfileItem {
  userId: string;
  fullName?: string | null;
  email?: string | null;
}

interface AdminGroupLookupItem {
  groupId: string;
  name?: string | null;
}

interface AdminGroupLookupPage {
  items?: AdminGroupLookupItem[];
}

export interface LookupResult {
  ids: string[];
  names: Record<string, string>;
}

function formatUserLabel(profile: UserProfileItem): string | null {
  const fullName = profile.fullName?.trim();
  const email = profile.email?.trim();
  if (fullName) return fullName;
  if (email) return email;
  return null;
}

export const adminMediaApi = {
  async listMedia(params: ListAdminMediaParams = {}): Promise<AdminMediaPageResponse> {
    const query: Record<string, string | number> = {
      page: params.page ?? 0,
      size: params.size ?? 20,
      sort: params.sort ?? 'desc',
    };

    if (params.groupId?.trim()) query.groupId = params.groupId.trim();
    if (params.uploadedBy?.trim()) query.uploadedBy = params.uploadedBy.trim();
    if (params.mediaType) query.mediaType = params.mediaType;
    if (params.uploadStatus) query.uploadStatus = params.uploadStatus;
    if (params.search?.trim()) query.search = params.search.trim();
    if (params.from?.trim()) query.from = params.from.trim();
    if (params.to?.trim()) query.to = params.to.trim();

    const response = await httpClient.get<AdminMediaPageResponse>('/media/admin', {
      params: query,
    });
    return response.data;
  },

  async getMedia(mediaId: string): Promise<AdminMediaItemResponse> {
    const response = await httpClient.get<AdminMediaItemResponse>(
      `/media/admin/${encodeURIComponent(mediaId)}`,
    );
    return response.data;
  },

  async getSummary(): Promise<AdminMediaSummaryResponse> {
    const response = await httpClient.get<AdminMediaSummaryResponse>('/media/admin/summary');
    return response.data;
  },

  async lookupUserNames(userIds: string[]): Promise<Record<string, string>> {
    const uniqueIds = Array.from(new Set(userIds.filter((id) => Boolean(id && id.trim()))));
    if (uniqueIds.length === 0) return {};

    try {
      const response = await httpClient.post<UserProfileItem[]>('/users/batch', {
        userIds: uniqueIds.slice(0, 100),
      });
      const names: Record<string, string> = {};
      for (const profile of response.data ?? []) {
        const label = formatUserLabel(profile);
        if (profile.userId && label) {
          names[profile.userId] = label;
        }
      }
      return names;
    } catch {
      return {};
    }
  },

  async searchUsersByNameOrEmail(query: string): Promise<LookupResult> {
    const trimmed = query.trim();
    if (!trimmed) return { ids: [], names: {} };

    try {
      const response = await httpClient.get<UserProfileItem[]>('/users/search', {
        params: { q: trimmed, limit: 20 },
      });
      const ids: string[] = [];
      const names: Record<string, string> = {};
      for (const profile of response.data ?? []) {
        if (!profile.userId) continue;
        ids.push(profile.userId);
        const label = formatUserLabel(profile);
        if (label) names[profile.userId] = label;
      }
      return { ids, names };
    } catch {
      return { ids: [], names: {} };
    }
  },

  async lookupGroupsByName(search?: string): Promise<LookupResult> {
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
