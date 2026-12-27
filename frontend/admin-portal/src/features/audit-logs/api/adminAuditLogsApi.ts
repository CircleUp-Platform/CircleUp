import { httpClient } from '../../../shared/api/httpClient';
import type { AdminAuditLogPageResponse, ListAuditLogsParams } from '../types/auditLogTypes';

export const adminAuditLogsApi = {
  async listAuditLogs(params: ListAuditLogsParams = {}): Promise<AdminAuditLogPageResponse> {
    const query: Record<string, string | number> = {
      page: params.page ?? 0,
      size: params.size ?? 20,
      sort: params.sort ?? 'desc',
    };

    if (params.eventType?.trim()) query.eventType = params.eventType.trim();
    if (params.actorId?.trim()) query.actorId = params.actorId.trim();
    if (params.outcome) query.outcome = params.outcome;
    if (params.from?.trim()) query.from = params.from.trim();
    if (params.to?.trim()) query.to = params.to.trim();

    const response = await httpClient.get<AdminAuditLogPageResponse>('/admin/audit-logs', {
      params: query,
    });
    return response.data;
  },
};
