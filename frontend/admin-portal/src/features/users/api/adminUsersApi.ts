import { httpClient } from '../../../shared/api/httpClient';
import type {
  AdminUserPageResponse,
  AdminUserResponse,
  AdminUserSummaryResponse,
  ListUsersParams,
  PlatformRole,
} from '../types/userTypes';

export const adminUsersApi = {
  async listUsers(params: ListUsersParams = {}): Promise<AdminUserPageResponse> {
    const query: Record<string, string | number | boolean> = {
      page: params.page ?? 0,
      size: params.size ?? 20,
      sort: params.sort ?? 'desc',
    };

    const trimmedEmail = params.email?.trim();
    if (trimmedEmail) query.email = trimmedEmail;
    if (typeof params.enabled === 'boolean') query.enabled = params.enabled;
    if (params.role) query.role = params.role;

    const response = await httpClient.get<AdminUserPageResponse>('/admin/users', {
      params: query,
    });
    return response.data;
  },

  async getUserSummary(): Promise<AdminUserSummaryResponse> {
    const response = await httpClient.get<AdminUserSummaryResponse>('/admin/users/summary');
    return response.data;
  },

  async getUser(userId: string): Promise<AdminUserResponse> {
    const response = await httpClient.get<AdminUserResponse>(
      `/admin/users/${encodeURIComponent(userId)}`,
    );
    return response.data;
  },

  async updateStatus(userId: string, enabled: boolean): Promise<AdminUserResponse> {
    const response = await httpClient.patch<AdminUserResponse>(
      `/admin/users/${encodeURIComponent(userId)}/status`,
      { enabled },
    );
    return response.data;
  },

  async updateRole(userId: string, role: PlatformRole): Promise<AdminUserResponse> {
    const response = await httpClient.patch<AdminUserResponse>(
      `/admin/users/${encodeURIComponent(userId)}/role`,
      { role },
    );
    return response.data;
  },
};
