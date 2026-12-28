import { httpClient } from '../../../shared/api/httpClient';
import type {
  ModerationDecisionRequest,
  PageResponse,
  ReportResponse,
  ReportStatus,
  ReportTargetType,
} from '../types/reportTypes';

export interface ListReportsParams {
  status?: ReportStatus;
  targetType?: ReportTargetType;
  page?: number;
  size?: number;
}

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

export const adminReportsApi = {
  async listQueue(params: ListReportsParams = {}): Promise<PageResponse<ReportResponse>> {
    const query: Record<string, string | number> = {
      page: params.page ?? 0,
      size: params.size ?? 15,
    };
    if (params.status) query.status = params.status;
    if (params.targetType) query.targetType = params.targetType;
    const response = await httpClient.get<PageResponse<ReportResponse>>('/reports', {
      params: query,
    });
    return response.data;
  },

  async getReport(reportId: string): Promise<ReportResponse> {
    const response = await httpClient.get<ReportResponse>(`/reports/${reportId}`);
    return response.data;
  },

  async startReview(reportId: string): Promise<ReportResponse> {
    const response = await httpClient.post<ReportResponse>(`/reports/${reportId}/review`);
    return response.data;
  },

  async decideReport(
    reportId: string,
    payload: ModerationDecisionRequest,
  ): Promise<ReportResponse> {
    const response = await httpClient.post<ReportResponse>(
      `/reports/${reportId}/decision`,
      payload,
    );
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
        const label = profile.fullName?.trim() || profile.email?.trim();
        if (profile.userId && label) {
          names[profile.userId] = label;
        }
      }
      return names;
    } catch {
      return {};
    }
  },

  async lookupGroupNames(): Promise<Record<string, string>> {
    try {
      const response = await httpClient.get<AdminGroupLookupPage>('/groups/admin', {
        params: { page: 0, size: 100, sort: 'desc' },
      });
      const names: Record<string, string> = {};
      for (const item of response.data?.items ?? []) {
        const name = item.name?.trim();
        if (item.groupId && name) {
          names[item.groupId] = name;
        }
      }
      return names;
    } catch {
      return {};
    }
  },
};
