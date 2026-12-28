export type CallType = 'AUDIO' | 'VIDEO';
export type CallStatus = 'ACTIVE' | 'ENDED';

export const CALL_TYPE_OPTIONS: { value: CallType; label: string }[] = [
  { value: 'AUDIO', label: 'Audio' },
  { value: 'VIDEO', label: 'Video' },
];

export const CALL_STATUS_OPTIONS: { value: CallStatus; label: string }[] = [
  { value: 'ACTIVE', label: 'Active' },
  { value: 'ENDED', label: 'Ended' },
];

export interface AdminCallItemResponse {
  id: string;
  groupId: string;
  createdByUserId: string;
  callType: CallType | string;
  status: CallStatus | string;
  startedAt: string;
  endedAt: string | null;
  endedByUserId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AdminCallPageResponse {
  items: AdminCallItemResponse[];
  page: number;
  size: number;
  totalElements: number;
  totalPages: number;
  hasNext: boolean;
  hasPrevious: boolean;
}

export interface ParticipantSummary {
  joinedCount: number;
  leftCount: number;
  totalCount: number;
}

export interface AdminCallDetailResponse {
  id: string;
  groupId: string;
  createdByUserId: string;
  callType: CallType | string;
  status: CallStatus | string;
  startedAt: string;
  endedAt: string | null;
  endedByUserId: string | null;
  createdAt: string;
  updatedAt: string;
  participantSummary: ParticipantSummary;
}

export interface AdminCallSummaryResponse {
  totalCalls: number;
  activeCalls: number;
  endedCalls: number;
  audioCalls: number;
  videoCalls: number;
}

export type CallSortDirection = 'desc' | 'asc';

export interface ListAdminCallsParams {
  groupId?: string;
  callType?: CallType;
  status?: CallStatus;
  from?: string;
  to?: string;
  page?: number;
  size?: number;
  sort?: CallSortDirection;
}
