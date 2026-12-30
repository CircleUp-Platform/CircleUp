import { httpClient } from '../../../shared/api/httpClient';
import type {
  CallHistoryPage,
  CallJoinResponse,
  CallParticipantResponse,
  CallSessionResponse,
  IncomingCallResponse,
  StartCallRequest,
} from '../types';

/**
 * Call Service API client matching CallController (/api/calls).
 * Uses the shared Axios httpClient so Bearer JWT auth and 401 handling apply automatically.
 */
export const callsApi = {
  async startCall(payload: StartCallRequest): Promise<CallJoinResponse> {
    const response = await httpClient.post<CallJoinResponse>('/calls', payload);
    return response.data;
  },

  async joinCall(callId: string): Promise<CallJoinResponse> {
    const response = await httpClient.post<CallJoinResponse>(`/calls/${callId}/join`);
    return response.data;
  },

  async acceptCall(callId: string): Promise<CallJoinResponse> {
    const response = await httpClient.post<CallJoinResponse>(`/calls/${callId}/accept`);
    return response.data;
  },

  async declineCall(callId: string): Promise<CallParticipantResponse> {
    const response = await httpClient.post<CallParticipantResponse>(`/calls/${callId}/decline`);
    return response.data;
  },

  async getIncomingCalls(): Promise<IncomingCallResponse[]> {
    const response = await httpClient.get<IncomingCallResponse[]>('/calls/incoming');
    return response.data;
  },

  async leaveCall(callId: string): Promise<CallParticipantResponse> {
    const response = await httpClient.post<CallParticipantResponse>(`/calls/${callId}/leave`);
    return response.data;
  },

  async endCall(callId: string): Promise<CallSessionResponse> {
    const response = await httpClient.post<CallSessionResponse>(`/calls/${callId}/end`);
    return response.data;
  },

  async getCall(callId: string): Promise<CallSessionResponse> {
    const response = await httpClient.get<CallSessionResponse>(`/calls/${callId}`);
    return response.data;
  },

  async listGroupCalls(groupId: string): Promise<CallSessionResponse[]> {
    const response = await httpClient.get<CallSessionResponse[]>(`/calls/groups/${groupId}`);
    return response.data;
  },

  async listConversationCalls(conversationId: string): Promise<CallSessionResponse[]> {
    const response = await httpClient.get<CallSessionResponse[]>(
      `/calls/conversations/${conversationId}`,
    );
    return response.data;
  },

  async getCallHistory(page = 0, size = 20): Promise<CallHistoryPage> {
    const response = await httpClient.get<CallHistoryPage>('/calls/history', {
      params: { page, size },
    });
    return response.data;
  },
};
