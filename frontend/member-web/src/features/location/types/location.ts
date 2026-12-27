export type ShareSessionStatus = 'ACTIVE' | 'STOPPED' | 'EXPIRED';

export type LocationBroadcastEventType =
  | 'LOCATION_UPDATED'
  | 'SESSION_STOPPED'
  | 'SESSION_EXPIRED';

export interface StartShareSessionRequest {
  durationMinutes?: number | null;
}

export interface LocationShareSessionResponse {
  sessionId: string;
  groupId: string;
  userId: string;
  status: ShareSessionStatus;
  startedAt: string;
  expiresAt: string;
  stoppedAt: string | null;
}

export interface UpdateCoordinateRequest {
  latitude: number;
  longitude: number;
  accuracyMeters: number;
}

export interface LiveMemberLocationResponse {
  groupId: string;
  userId: string;
  latitude: number;
  longitude: number;
  accuracyMeters: number;
  updatedAt: string;
  expiresAt: string;
}

export interface GroupLiveLocationsResponse {
  groupId: string;
  activeMembers: LiveMemberLocationResponse[];
}

export interface LocationBroadcastEvent {
  eventType: LocationBroadcastEventType;
  groupId: string;
  userId: string;
  latitude: number | null;
  longitude: number | null;
  accuracyMeters: number | null;
  timestamp: string;
  expiresAt: string | null;
}
