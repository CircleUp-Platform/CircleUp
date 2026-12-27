import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { locationApi } from '../api/locationApi';
import { useLocationSharing } from '../hooks/useLocationSharing';
import type {
  LiveMemberLocationResponse,
  LocationBroadcastEvent,
  LocationShareSessionResponse,
} from '../types/location';
import type { LocationStompClient } from '../websocket/locationStompClient';

describe('useLocationSharing', () => {
  let watchSuccessCb: PositionCallback | null = null;
  let watchErrorCb: PositionErrorCallback | null = null;
  let watchPositionSpy: ReturnType<typeof vi.fn>;
  let clearWatchSpy: ReturnType<typeof vi.fn>;
  let emittedEventHandler: ((event: LocationBroadcastEvent) => void) | null = null;
  let mockClient: LocationStompClient;
  let unsubscribeSpy: ReturnType<typeof vi.fn<() => void>>;

  const futureExpiry = () => new Date(Date.now() + 30 * 60_000).toISOString();

  beforeEach(() => {
    vi.restoreAllMocks();
    watchSuccessCb = null;
    watchErrorCb = null;
    emittedEventHandler = null;
    watchPositionSpy = vi.fn((success: PositionCallback, error?: PositionErrorCallback) => {
      watchSuccessCb = success;
      watchErrorCb = error ?? null;
      return 42;
    });
    clearWatchSpy = vi.fn();
    Object.defineProperty(navigator, 'geolocation', {
      configurable: true,
      value: {
        watchPosition: watchPositionSpy,
        clearWatch: clearWatchSpy,
      },
    });

    unsubscribeSpy = vi.fn<() => void>();
    mockClient = {
      connect: vi.fn().mockResolvedValue(undefined),
      subscribeGroup: vi.fn((_groupId, onEvent) => {
        emittedEventHandler = onEvent;
        return unsubscribeSpy;
      }),
      unsubscribeGroup: vi.fn(),
      disconnect: vi.fn(),
      isConnected: vi.fn().mockReturnValue(true),
    };
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('loads active session and live locations, treating 404 session as inactive', async () => {
    vi.spyOn(locationApi, 'getMyActiveSession').mockRejectedValue({ status: 404, message: 'Not found' });
    const member: LiveMemberLocationResponse = {
      groupId: 'group-1',
      userId: 'user-2',
      latitude: 12.97,
      longitude: 77.59,
      accuracyMeters: 10,
      updatedAt: '2026-12-27T10:00:00Z',
      expiresAt: futureExpiry(),
    };
    vi.spyOn(locationApi, 'getGroupLiveLocations').mockResolvedValue({
      groupId: 'group-1',
      activeMembers: [member],
    });

    const { result } = renderHook(() =>
      useLocationSharing({
        groupId: 'group-1',
        stompClientFactory: () => mockClient,
      }),
    );

    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.session).toBeNull();
    expect(result.current.isSharing).toBe(false);
    expect(result.current.liveLocations).toEqual([member]);
    expect(result.current.error).toBeNull();
    expect(mockClient.connect).toHaveBeenCalledTimes(1);
  });

  it('starts sharing, throttles geolocation updates to >= 2.5s, and stops cleanly', async () => {
    const activeSession: LocationShareSessionResponse = {
      sessionId: 'sess-1',
      groupId: 'group-1',
      userId: 'user-1',
      status: 'ACTIVE',
      startedAt: new Date().toISOString(),
      expiresAt: futureExpiry(),
      stoppedAt: null,
    };
    vi.spyOn(locationApi, 'getMyActiveSession').mockRejectedValue({ status: 404 });
    vi.spyOn(locationApi, 'getGroupLiveLocations').mockResolvedValue({
      groupId: 'group-1',
      activeMembers: [],
    });
    vi.spyOn(locationApi, 'startOrRenewSession').mockResolvedValue(activeSession);
    vi.spyOn(locationApi, 'stopSession').mockResolvedValue({
      ...activeSession,
      status: 'STOPPED',
      stoppedAt: new Date().toISOString(),
    });
    const updateSpy = vi.spyOn(locationApi, 'updateCoordinate').mockResolvedValue({
      groupId: 'group-1',
      userId: 'user-1',
      latitude: 12.97,
      longitude: 77.59,
      accuracyMeters: 8,
      updatedAt: new Date().toISOString(),
      expiresAt: futureExpiry(),
    });

    const { result } = renderHook(() =>
      useLocationSharing({
        groupId: 'group-1',
        minUpdateIntervalMs: 2500,
        stompClientFactory: () => mockClient,
      }),
    );
    await waitFor(() => expect(result.current.isLoading).toBe(false));

    await act(async () => {
      await result.current.startSharing(30);
    });
    expect(result.current.isSharing).toBe(true);
    expect(watchPositionSpy).toHaveBeenCalledTimes(1);

    const makePos = (lat: number): GeolocationPosition =>
      ({ coords: { latitude: lat, longitude: 77.59, accuracy: 8 } }) as GeolocationPosition;

    const nowSpy = vi.spyOn(Date, 'now').mockReturnValue(10_000);
    act(() => {
      watchSuccessCb?.(makePos(12.97));
      // Within 2.5s -> throttled
      nowSpy.mockReturnValue(11_000);
      watchSuccessCb?.(makePos(12.98));
    });
    await waitFor(() => expect(updateSpy).toHaveBeenCalledTimes(1));
    expect(updateSpy).toHaveBeenCalledWith('group-1', 12.97, 77.59, 8);

    // After 2.5s -> allowed
    nowSpy.mockReturnValue(13_000);
    act(() => {
      watchSuccessCb?.(makePos(12.99));
    });
    await waitFor(() => expect(updateSpy).toHaveBeenCalledTimes(2));

    await act(async () => {
      await result.current.stopSharing();
    });
    expect(result.current.isSharing).toBe(false);
    expect(clearWatchSpy).toHaveBeenCalledWith(42);
  });

  it('surfaces geolocation permission denied errors', async () => {
    vi.spyOn(locationApi, 'getMyActiveSession').mockResolvedValue({
      sessionId: 'sess-1',
      groupId: 'group-1',
      userId: 'user-1',
      status: 'ACTIVE',
      startedAt: new Date().toISOString(),
      expiresAt: futureExpiry(),
      stoppedAt: null,
    });
    vi.spyOn(locationApi, 'getGroupLiveLocations').mockResolvedValue({
      groupId: 'group-1',
      activeMembers: [],
    });

    const { result } = renderHook(() =>
      useLocationSharing({
        groupId: 'group-1',
        stompClientFactory: () => mockClient,
      }),
    );
    await waitFor(() => expect(result.current.isSharing).toBe(true));

    act(() => {
      watchErrorCb?.({ code: 1, message: 'denied' } as GeolocationPositionError);
    });
    expect(result.current.error).toContain('permission was denied');
  });

  it('updates and removes live locations on STOMP events and handles session expiry', async () => {
    const activeSession: LocationShareSessionResponse = {
      sessionId: 'sess-1',
      groupId: 'group-1',
      userId: 'user-1',
      status: 'ACTIVE',
      startedAt: new Date().toISOString(),
      expiresAt: futureExpiry(),
      stoppedAt: null,
    };
    vi.spyOn(locationApi, 'getMyActiveSession').mockResolvedValue(activeSession);
    vi.spyOn(locationApi, 'getGroupLiveLocations').mockResolvedValue({
      groupId: 'group-1',
      activeMembers: [],
    });

    const { result } = renderHook(() =>
      useLocationSharing({
        groupId: 'group-1',
        stompClientFactory: () => mockClient,
      }),
    );
    await waitFor(() => expect(result.current.isSharing).toBe(true));

    act(() => {
      emittedEventHandler?.({
        eventType: 'LOCATION_UPDATED',
        groupId: 'group-1',
        userId: 'user-1',
        latitude: 12.9716,
        longitude: 77.5946,
        accuracyMeters: 5,
        timestamp: '2026-12-27T10:05:00Z',
        expiresAt: futureExpiry(),
      });
    });
    expect(result.current.liveLocations).toHaveLength(1);
    expect(result.current.liveLocations[0].latitude).toBe(12.9716);

    act(() => {
      emittedEventHandler?.({
        eventType: 'SESSION_EXPIRED',
        groupId: 'group-1',
        userId: 'user-1',
        latitude: null,
        longitude: null,
        accuracyMeters: null,
        timestamp: '2026-12-27T10:30:00Z',
        expiresAt: null,
      });
    });
    expect(result.current.liveLocations).toHaveLength(0);
    expect(result.current.isSharing).toBe(false);
    expect(result.current.error).toContain('expired');
  });

  it('cleans up subscriptions on group change and ignores stale async responses', async () => {
    let resolveOldLive: ((value: { groupId: string; activeMembers: LiveMemberLocationResponse[] }) => void) | null = null;
    vi.spyOn(locationApi, 'getMyActiveSession').mockRejectedValue({ status: 404 });
    vi.spyOn(locationApi, 'getGroupLiveLocations').mockImplementation((gid) => {
      if (gid === 'group-1') {
        return new Promise((resolve) => {
          resolveOldLive = resolve;
        });
      }
      return Promise.resolve({ groupId: 'group-2', activeMembers: [] });
    });

    const { result, rerender } = renderHook(
      ({ gid }) =>
        useLocationSharing({
          groupId: gid,
          stompClientFactory: () => mockClient,
        }),
      { initialProps: { gid: 'group-1' } },
    );

    rerender({ gid: 'group-2' });
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(unsubscribeSpy).toHaveBeenCalledTimes(1);
    expect(mockClient.disconnect).toHaveBeenCalledTimes(1);

    // Resolve stale group-1 response after switching to group-2
    act(() => {
      resolveOldLive?.({
        groupId: 'group-1',
        activeMembers: [
          {
            groupId: 'group-1',
            userId: 'stale-user',
            latitude: 1,
            longitude: 2,
            accuracyMeters: 5,
            updatedAt: '2026-12-27T10:00:00Z',
            expiresAt: futureExpiry(),
          },
        ],
      });
    });
    expect(result.current.liveLocations).toHaveLength(0);
  });

  it('removes own live location immediately when session expiry timer fires', async () => {
    vi.useFakeTimers();
    const soon = new Date(Date.now() + 5000).toISOString();
    vi.spyOn(locationApi, 'getMyActiveSession').mockResolvedValue({
      sessionId: 'sess-exp',
      groupId: 'group-1',
      userId: 'user-1',
      status: 'ACTIVE',
      startedAt: new Date().toISOString(),
      expiresAt: soon,
      stoppedAt: null,
    });
    vi.spyOn(locationApi, 'getGroupLiveLocations').mockResolvedValue({
      groupId: 'group-1',
      activeMembers: [
        {
          groupId: 'group-1',
          userId: 'user-1',
          latitude: 12.9716,
          longitude: 77.5946,
          accuracyMeters: 8,
          updatedAt: new Date().toISOString(),
          expiresAt: soon,
        },
        {
          groupId: 'group-1',
          userId: 'user-2',
          latitude: 13.0827,
          longitude: 80.2707,
          accuracyMeters: 12,
          updatedAt: new Date().toISOString(),
          expiresAt: futureExpiry(),
        },
      ],
    });

    const { result } = renderHook(() =>
      useLocationSharing({
        groupId: 'group-1',
        stompClientFactory: () => mockClient,
      }),
    );

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(result.current.isSharing).toBe(true);
    expect(result.current.liveLocations).toHaveLength(2);

    act(() => {
      vi.advanceTimersByTime(5000);
    });
    expect(result.current.isSharing).toBe(false);
    expect(result.current.liveLocations.map((m) => m.userId)).toEqual(['user-2']);
    expect(result.current.error).toContain('expired');
  });

  it('refreshes live locations automatically when WebSocket reconnects after a drop', async () => {
    let onConnChange: ((connected: boolean) => void) | null = null;
    const getLiveSpy = vi
      .spyOn(locationApi, 'getGroupLiveLocations')
      .mockResolvedValue({ groupId: 'group-1', activeMembers: [] });
    vi.spyOn(locationApi, 'getMyActiveSession').mockRejectedValue({ status: 404 });

    const { result } = renderHook(() =>
      useLocationSharing({
        groupId: 'group-1',
        stompClientFactory: (callbacks) => {
          onConnChange = callbacks.onConnectionChange;
          return mockClient;
        },
      }),
    );

    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(getLiveSpy).toHaveBeenCalledTimes(1);

    // First connection does not trigger redundant refresh
    act(() => {
      onConnChange?.(true);
    });
    expect(getLiveSpy).toHaveBeenCalledTimes(1);

    // Simulate disconnect and subsequent reconnect
    getLiveSpy.mockResolvedValueOnce({
      groupId: 'group-1',
      activeMembers: [
        {
          groupId: 'group-1',
          userId: 'user-2',
          latitude: 13.0827,
          longitude: 80.2707,
          accuracyMeters: 10,
          updatedAt: new Date().toISOString(),
          expiresAt: futureExpiry(),
        },
      ],
    });
    act(() => {
      onConnChange?.(false);
    });
    expect(result.current.isConnected).toBe(false);

    act(() => {
      onConnChange?.(true);
    });
    await waitFor(() => {
      expect(getLiveSpy).toHaveBeenCalledTimes(2);
      expect(result.current.isConnected).toBe(true);
      expect(result.current.liveLocations.map((m) => m.userId)).toEqual(['user-2']);
    });
  });
});
