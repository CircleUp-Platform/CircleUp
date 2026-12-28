import { httpClient } from '../../../shared/api/httpClient';
import type {
  AdminMediaItemResponse,
  AdminMediaPageResponse,
  AdminMediaSummaryResponse,
  ListAdminMediaParams,
} from '../types/mediaTypes';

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
};
