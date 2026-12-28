import { httpClient } from '../../../shared/api/httpClient';
import type {
  AdminEventDetailResponse,
  AdminEventPageResponse,
  AdminEventSummaryResponse,
  ListAdminEventsParams,
} from '../types/eventTypes';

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
};
