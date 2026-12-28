import { httpClient } from '../../../shared/api/httpClient';
import type {
  AdminCallDetailResponse,
  AdminCallPageResponse,
  AdminCallSummaryResponse,
  ListAdminCallsParams,
} from '../types/callTypes';

export const adminCallsApi = {
  async listCalls(params: ListAdminCallsParams = {}): Promise<AdminCallPageResponse> {
    const query: Record<string, string | number> = {
      page: params.page ?? 0,
      size: params.size ?? 20,
      sort: params.sort ?? 'desc',
    };

    if (params.groupId?.trim()) query.groupId = params.groupId.trim();
    if (params.callType) query.callType = params.callType;
    if (params.status) query.status = params.status;
    if (params.from?.trim()) query.from = params.from.trim();
    if (params.to?.trim()) query.to = params.to.trim();

    const response = await httpClient.get<AdminCallPageResponse>('/calls/admin', {
      params: query,
    });
    return response.data;
  },

  async getCall(callId: string): Promise<AdminCallDetailResponse> {
    const response = await httpClient.get<AdminCallDetailResponse>(
      `/calls/admin/${encodeURIComponent(callId)}`,
    );
    return response.data;
  },

  async getSummary(): Promise<AdminCallSummaryResponse> {
    const response = await httpClient.get<AdminCallSummaryResponse>('/calls/admin/summary');
    return response.data;
  },
};
