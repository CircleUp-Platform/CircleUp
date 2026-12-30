import { httpClient } from '../../../shared/api/httpClient';
import { getCachedGroups, invalidateGroupsCache } from './groupsCache';
import type {
  CreateGroupRequest,
  GroupDetails,
  GroupMember,
  GroupRole,
  GroupSummary,
  UpdateGroupRequest,
} from '../types';

/**
 * Group Service API module covering all 9 Group & Membership endpoints.
 * Caller identity is derived by the backend from the validated JWT subject.
 */
export const groupsApi = {
  async listGroupsForMember(
    memberUserId: string,
    includeArchived = false,
  ): Promise<GroupSummary[]> {
    return getCachedGroups(memberUserId, includeArchived, async () => {
      const response = await httpClient.get<GroupSummary[]>('/groups', {
        params: includeArchived ? { memberUserId, includeArchived: true } : { memberUserId },
      });
      return response.data;
    });
  },

  async getGroupById(groupId: string): Promise<GroupDetails> {
    const response = await httpClient.get<GroupDetails>(`/groups/${groupId}`);
    return response.data;
  },

  async createGroup(payload: CreateGroupRequest): Promise<GroupDetails> {
    const response = await httpClient.post<GroupDetails>('/groups', payload);
    invalidateGroupsCache();
    return response.data;
  },

  async updateGroup(groupId: string, payload: UpdateGroupRequest): Promise<GroupDetails> {
    const response = await httpClient.put<GroupDetails>(`/groups/${groupId}`, payload);
    invalidateGroupsCache();
    return response.data;
  },

  async archiveGroup(groupId: string): Promise<GroupDetails> {
    const response = await httpClient.post<GroupDetails>(`/groups/${groupId}/archive`);
    invalidateGroupsCache();
    return response.data;
  },

  async listMembers(groupId: string): Promise<GroupMember[]> {
    const response = await httpClient.get<GroupMember[]>(`/groups/${groupId}/members`);
    return response.data;
  },

  async updateMemberRole(
    groupId: string,
    userId: string,
    role: GroupRole,
  ): Promise<GroupMember> {
    const response = await httpClient.patch<GroupMember>(
      `/groups/${groupId}/members/${userId}/role`,
      { role },
    );
    invalidateGroupsCache();
    return response.data;
  },

  async removeMember(groupId: string, userId: string): Promise<void> {
    await httpClient.delete(`/groups/${groupId}/members/${userId}`);
    invalidateGroupsCache();
  },

  async leaveGroup(groupId: string): Promise<void> {
    await httpClient.post(`/groups/${groupId}/leave`);
    invalidateGroupsCache();
  },

  async transferOwnership(groupId: string, newOwnerUserId: string): Promise<GroupDetails> {
    const response = await httpClient.post<GroupDetails>(
      `/groups/${groupId}/transfer-ownership`,
      { newOwnerUserId },
    );
    return response.data;
  },
};
