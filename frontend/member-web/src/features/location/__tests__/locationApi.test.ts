import { beforeEach, describe, expect, it, vi } from 'vitest';
import { httpClient } from '../../../shared/api/httpClient';
import { locationApi } from '../api/locationApi';
import type {
  GroupLiveLocationsResponse,
  LiveMemberLocationResponse,
  LocationShareSessionResponse,
} from '../types/location';

describe('locationApi', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  const sampleSession: LocationShareSessionResponse = {
    sessionId: 'session-1',
    groupId: 'group-1',
    userId: 'user-1',
    status: 'ACTIVE',
    startedAt: '2026-12-27T10:00:00Z',
    expiresAt: '2026-12-27T11:00:00Z',
    stoppedAt: null,
  };

  it('starts or renews a sharing session with durationMinutes or empty payload', async () => {
    const postSpy = vi.spyOn(httpClient, 'post').mockResolvedValue({ data: sampleSession });

    await expect(locationApi.startOrRenewSession('group-1', 30)).resolves.toEqual(sampleSession);
    expect(postSpy).toHaveBeenCalledWith('/location/groups/group-1/sessions/start', {
      durationMinutes: 30,
    });

    await expect(locationApi.startOrRenewSession('group-1')).resolves.toEqual(sampleSession);
    expect(postSpy).toHaveBeenLastCalledWith('/location/groups/group-1/sessions/start', {});
  });

  it('stops the active session and fetches the current session', async () => {
    const stoppedSession: LocationShareSessionResponse = {
      ...sampleSession,
      status: 'STOPPED',
      stoppedAt: '2026-12-27T10:15:00Z',
    };
    const postSpy = vi.spyOn(httpClient, 'post').mockResolvedValue({ data: stoppedSession });
    const getSpy = vi.spyOn(httpClient, 'get').mockResolvedValue({ data: sampleSession });

    await expect(locationApi.stopSession('group-1')).resolves.toEqual(stoppedSession);
    expect(postSpy).toHaveBeenCalledWith('/location/groups/group-1/sessions/stop');

    await expect(locationApi.getMyActiveSession('group-1')).resolves.toEqual(sampleSession);
    expect(getSpy).toHaveBeenCalledWith('/location/groups/group-1/sessions/me');
  });

  it('updates coordinates with latitude, longitude, and accuracyMeters', async () => {
    const memberLocation: LiveMemberLocationResponse = {
      groupId: 'group-1',
      userId: 'user-1',
      latitude: 12.9716,
      longitude: 77.5946,
      accuracyMeters: 12.5,
      updatedAt: '2026-12-27T10:05:00Z',
      expiresAt: '2026-12-27T11:00:00Z',
    };
    const putSpy = vi.spyOn(httpClient, 'put').mockResolvedValue({ data: memberLocation });

    await expect(
      locationApi.updateCoordinate('group-1', 12.9716, 77.5946, 12.5),
    ).resolves.toEqual(memberLocation);
    expect(putSpy).toHaveBeenCalledWith('/location/groups/group-1/coordinates', {
      latitude: 12.9716,
      longitude: 77.5946,
      accuracyMeters: 12.5,
    });

    await expect(locationApi.updateCoordinate('group-1', 12.97, 77.59)).resolves.toEqual(
      memberLocation,
    );
    expect(putSpy).toHaveBeenLastCalledWith('/location/groups/group-1/coordinates', {
      latitude: 12.97,
      longitude: 77.59,
      accuracyMeters: 0,
    });
  });

  it('retrieves group live locations and encodes groupId in URL paths', async () => {
    const liveResponse: GroupLiveLocationsResponse = {
      groupId: 'group/1',
      activeMembers: [],
    };
    const getSpy = vi.spyOn(httpClient, 'get').mockResolvedValue({ data: liveResponse });

    await expect(locationApi.getGroupLiveLocations('group/1')).resolves.toEqual(liveResponse);
    expect(getSpy).toHaveBeenCalledWith('/location/groups/group%2F1/live');
  });

  it('propagates normalized API errors from httpClient', async () => {
    const apiError = {
      status: 403,
      code: 'FORBIDDEN',
      message: 'You must be a member of this group to access location sharing.',
    };
    vi.spyOn(httpClient, 'get').mockRejectedValue(apiError);

    await expect(locationApi.getGroupLiveLocations('group-1')).rejects.toEqual(apiError);
  });
});
