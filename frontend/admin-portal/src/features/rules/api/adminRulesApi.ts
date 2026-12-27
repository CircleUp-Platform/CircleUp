import { httpClient } from '../../../shared/api/httpClient';
import type {
  CreateRulePayload,
  ListRulesParams,
  PlatformRule,
  PlatformRuleAudit,
  UpdateRulePayload,
} from '../types/ruleTypes';

export const adminRulesApi = {
  async listRules(params: ListRulesParams = {}): Promise<PlatformRule[]> {
    const query: Record<string, string | boolean> = {};
    if (params.category) query.category = params.category;
    if (params.scopeType) query.scopeType = params.scopeType;
    if (params.scopeId?.trim()) query.scopeId = params.scopeId.trim();
    if (typeof params.enabled === 'boolean') query.enabled = params.enabled;
    if (params.search?.trim()) query.search = params.search.trim();

    const response = await httpClient.get<PlatformRule[]>('/admin/rules', { params: query });
    return response.data;
  },

  async createRule(payload: CreateRulePayload): Promise<PlatformRule> {
    const response = await httpClient.post<PlatformRule>('/admin/rules', payload);
    return response.data;
  },

  async updateRule(ruleId: string, payload: UpdateRulePayload): Promise<PlatformRule> {
    const response = await httpClient.put<PlatformRule>(
      `/admin/rules/${encodeURIComponent(ruleId)}`,
      payload,
    );
    return response.data;
  },

  async updateStatus(ruleId: string, enabled: boolean): Promise<PlatformRule> {
    const response = await httpClient.patch<PlatformRule>(
      `/admin/rules/${encodeURIComponent(ruleId)}/status`,
      { enabled },
    );
    return response.data;
  },

  async getHistory(ruleId: string): Promise<PlatformRuleAudit[]> {
    const response = await httpClient.get<PlatformRuleAudit[]>(
      `/admin/rules/${encodeURIComponent(ruleId)}/history`,
    );
    return response.data;
  },
};
