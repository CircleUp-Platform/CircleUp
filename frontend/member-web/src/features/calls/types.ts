export type CallType = 'AUDIO' | 'VIDEO';
export type CallStatus = 'ACTIVE' | 'ENDED';
export type ParticipantStatus =
  | 'RINGING'
  | 'JOINED'
  | 'DECLINED'
  | 'LEFT'
  | 'MISSED'
  | 'CANCELLED'
  | 'BUSY'
  | 'NO_ANSWER';

export interface StartCallRequest {
  groupId?: string | null;
  callType: CallType;
  eventId?: string | null;
  recipientUserId?: string | null;
  conversationId?: string | null;
}

export interface CallParticipantResponse {
  id: string;
  callId: string;
  userId: string;
  status: ParticipantStatus;
  joinedAt: string | null;
  leftAt: string | null;
}

export interface CallSessionResponse {
  id: string;
  groupId: string | null;
  eventId?: string | null;
  recipientUserId?: string | null;
  conversationId?: string | null;
  createdByUserId: string;
  roomName: string;
  callType: CallType;
  status: CallStatus;
  startedAt: string;
  endedAt: string | null;
  endedByUserId: string | null;
  participants: CallParticipantResponse[];
}

export interface CallJoinResponse {
  call: CallSessionResponse;
  livekitToken: string | null;
  livekitUrl: string | null;
  tokenExpiresAt: string | null;
}

export interface IncomingCallResponse {
  callId: string;
  groupId: string | null;
  groupName: string | null;
  callerUserId: string;
  callType: CallType;
  startedAt: string;
  ringExpiresAt: string | null;
}

export type CallDirection = 'INCOMING' | 'OUTGOING' | 'MISSED';

export interface CallHistoryItem {
  callId: string;
  groupId: string | null;
  conversationId: string | null;
  createdByUserId: string;
  callType: CallType;
  status: CallStatus;
  direction: CallDirection;
  startedAt: string;
  endedAt: string | null;
  durationSeconds: number;
  counterpartUserId: string | null;
  counterpartName: string;
  counterpartAvatarUrl: string | null;
}

export interface CallHistoryPage {
  items: CallHistoryItem[];
  page: number;
  size: number;
  totalElements: number;
  hasNext: boolean;
  missedCount: number;
}
