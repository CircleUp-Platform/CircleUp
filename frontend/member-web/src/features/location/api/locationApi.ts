import { httpClient } from '../../../shared/api/httpClient';
import type {
  GroupLiveLocationsResponse,
  LiveMemberLocationResponse,
  LocationShareSessionResponse,
  StartShareSessionRequest,
  UpdateCoordinateRequest,
} from '../types/location';

/**
 * Location Service REST API module covering all 5 group-scoped endpoints.
 * Authentication and token refresh are handled by the shared httpClient.
 */
export const locationApi = {
  async startOrRenewSession(
    groupId: string,
    durationMinutes?: number | null,
  ): Promise<LocationShareSessionResponse> {
    const payload: StartShareSessionRequest =
      durationMinutes !== undefined ? { durationMinutes } : {};
    const { data } = await httpClient.post<LocationShareSessionResponse>(
      `/location/groups/${encodeURIComponent(groupId)}/sessions/start`,
      payload,
    );
    return data;
  },

  async stopSession(groupId: string): Promise<LocationShareSessionResponse> {
    const { data } = await httpClient.post<LocationShareSessionResponse>(
      `/location/groups/${encodeURIComponent(groupId)}/sessions/stop`,
    );
    return data;
  },

  async getMyActiveSession(groupId: string): Promise<LocationShareSessionResponse> {
    const { data } = await httpClient.get<LocationShareSessionResponse>(
      `/location/groups/${encodeURIComponent(groupId)}/sessions/me`,
    );
    return data;
  },

  async updateCoordinate(
    groupId: string,
    latitude: number,
    longitude: number,
    accuracyMeters = 0,
  ): Promise<LiveMemberLocationResponse> {
    const payload: UpdateCoordinateRequest = {
      latitude,
      longitude,
      accuracyMeters,
    };
    const { data } = await httpClient.put<LiveMemberLocationResponse>(
      `/location/groups/${encodeURIComponent(groupId)}/coordinates`,
      payload,
    );
    return data;
  },

  async getGroupLiveLocations(groupId: string): Promise<GroupLiveLocationsResponse> {
    const { data } = await httpClient.get<GroupLiveLocationsResponse>(
      `/location/groups/${encodeURIComponent(groupId)}/live`,
    );
    return data;
  },
};
