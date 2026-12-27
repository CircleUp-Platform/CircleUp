import { useCallback, useEffect, useRef, useState } from 'react';
import { locationApi } from '../api/locationApi';
import type {
  LiveMemberLocationResponse,
  LocationBroadcastEvent,
  LocationShareSessionResponse,
} from '../types/location';
import {
  createLocationStompClient,
  type LocationStompClient,
} from '../websocket/locationStompClient';

export const DEFAULT_MIN_UPDATE_INTERVAL_MS = 2500;

export interface UseLocationSharingOptions {
  groupId: string | null;
  minUpdateIntervalMs?: number;
  stompClientFactory?: (callbacks: {
    onError: (message: string) => void;
    onConnectionChange: (connected: boolean) => void;
  }) => LocationStompClient;
}

export interface UseLocationSharingResult {
  session: LocationShareSessionResponse | null;
  liveLocations: LiveMemberLocationResponse[];
  isLoading: boolean;
  isSharing: boolean;
  isConnected: boolean;
  error: string | null;
  startSharing: (durationMinutes?: number | null) => Promise<void>;
  stopSharing: () => Promise<void>;
  refreshLocations: () => Promise<void>;
}

function getErrorMessage(err: unknown, fallback: string): string {
  if (err && typeof err === 'object' && 'message' in err) {
    const msg = (err as { message?: unknown }).message;
    if (typeof msg === 'string' && msg.trim()) {
      return msg;
    }
  }
  return fallback;
}

function getErrorStatus(err: unknown): number | undefined {
  if (err && typeof err === 'object' && 'status' in err) {
    const status = (err as { status?: unknown }).status;
    if (typeof status === 'number') {
      return status;
    }
  }
  return undefined;
}

function getGeolocationErrorMessage(error: GeolocationPositionError): string {
  if (error.code === 1) {
    return 'Location permission was denied. Enable location access to share your position.';
  }
  if (error.code === 2) {
    return 'Unable to determine your current location.';
  }
  if (error.code === 3) {
    return 'Location request timed out. Please try again.';
  }
  return 'Failed to read your location.';
}

export function useLocationSharing({
  groupId,
  minUpdateIntervalMs = DEFAULT_MIN_UPDATE_INTERVAL_MS,
  stompClientFactory,
}: UseLocationSharingOptions): UseLocationSharingResult {
  const [session, setSession] = useState<LocationShareSessionResponse | null>(null);
  const [liveLocations, setLiveLocations] = useState<LiveMemberLocationResponse[]>([]);
  const [isLoading, setIsLoading] = useState(Boolean(groupId));
  const [isConnected, setIsConnected] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [previousGroupId, setPreviousGroupId] = useState(groupId);

  if (previousGroupId !== groupId) {
    setPreviousGroupId(groupId);
    setSession(null);
    setLiveLocations([]);
    setIsConnected(false);
    setError(null);
    setIsLoading(Boolean(groupId));
  }

  const activeGroupRef = useRef<string | null>(groupId);
  const requestGenRef = useRef(0);
  const watchIdRef = useRef<number | null>(null);
  const inFlightUpdateRef = useRef(false);
  const lastUpdateSentAtRef = useRef(0);
  const stompClientRef = useRef<LocationStompClient | null>(null);
  const hasConnectedOnceRef = useRef(false);
  const sessionRef = useRef<LocationShareSessionResponse | null>(null);
  const stompFactoryRef = useRef(stompClientFactory);

  useEffect(() => {
    stompFactoryRef.current = stompClientFactory;
  }, [stompClientFactory]);

  useEffect(() => {
    sessionRef.current = session;
  }, [session]);

  const stopWatcher = useCallback(() => {
    if (watchIdRef.current !== null) {
      if (typeof navigator !== 'undefined' && navigator.geolocation) {
        navigator.geolocation.clearWatch(watchIdRef.current);
      }
      watchIdRef.current = null;
    }
    inFlightUpdateRef.current = false;
  }, []);

  const refreshLocations = useCallback(async () => {
    const currentGroup = activeGroupRef.current;
    if (!currentGroup) {
      return;
    }
    const gen = requestGenRef.current;
    try {
      const response = await locationApi.getGroupLiveLocations(currentGroup);
      if (activeGroupRef.current === currentGroup && requestGenRef.current === gen) {
        setLiveLocations(response.activeMembers);
      }
    } catch (err) {
      if (activeGroupRef.current === currentGroup && requestGenRef.current === gen) {
        setError(getErrorMessage(err, 'Failed to load live locations.'));
      }
    }
  }, []);

  const handleBroadcastEvent = useCallback(
    (event: LocationBroadcastEvent, expectedGroupId: string, expectedGen: number) => {
      if (activeGroupRef.current !== expectedGroupId || requestGenRef.current !== expectedGen) {
        return;
      }

      if (event.eventType === 'LOCATION_UPDATED') {
        if (
          typeof event.latitude !== 'number' ||
          typeof event.longitude !== 'number' ||
          typeof event.accuracyMeters !== 'number'
        ) {
          return;
        }
        const updated: LiveMemberLocationResponse = {
          groupId: event.groupId,
          userId: event.userId,
          latitude: event.latitude,
          longitude: event.longitude,
          accuracyMeters: event.accuracyMeters,
          updatedAt: event.timestamp,
          expiresAt: event.expiresAt ?? event.timestamp,
        };
        setLiveLocations((prev) => {
          const next = prev.filter((item) => item.userId !== updated.userId);
          next.push(updated);
          return next;
        });
        return;
      }

      // SESSION_STOPPED or SESSION_EXPIRED
      setLiveLocations((prev) => prev.filter((item) => item.userId !== event.userId));
      if (sessionRef.current && sessionRef.current.userId === event.userId) {
        stopWatcher();
        setSession(null);
        if (event.eventType === 'SESSION_EXPIRED') {
          setError('Your location sharing session has expired.');
        }
      }
    },
    [stopWatcher],
  );

  // Load session, live locations, and open STOMP subscription per selected group
  useEffect(() => {
    activeGroupRef.current = groupId;
    const gen = ++requestGenRef.current;
    stopWatcher();
    lastUpdateSentAtRef.current = 0;

    hasConnectedOnceRef.current = false;

    if (!groupId) {
      return;
    }

    let disposed = false;

    const loadInitial = async () => {
      const [sessionResult, liveResult] = await Promise.allSettled([
        locationApi.getMyActiveSession(groupId),
        locationApi.getGroupLiveLocations(groupId),
      ]);

      if (disposed || activeGroupRef.current !== groupId || requestGenRef.current !== gen) {
        return;
      }

      if (sessionResult.status === 'fulfilled') {
        const loaded = sessionResult.value;
        const expiresAtMs = Date.parse(loaded.expiresAt);
        if (loaded.status === 'ACTIVE' && (Number.isNaN(expiresAtMs) || expiresAtMs > Date.now())) {
          setSession(loaded);
        } else {
          setSession(null);
        }
      } else if (getErrorStatus(sessionResult.reason) !== 404) {
        setError(getErrorMessage(sessionResult.reason, 'Failed to load sharing session.'));
      }

      if (liveResult.status === 'fulfilled') {
        setLiveLocations(liveResult.value.activeMembers);
      } else if (getErrorStatus(liveResult.reason) !== 404) {
        setError((prev) => prev ?? getErrorMessage(liveResult.reason, 'Failed to load live locations.'));
      }

      setIsLoading(false);
    };

    void loadInitial();

    const handleConnectionChange = (connected: boolean) => {
      if (disposed || activeGroupRef.current !== groupId) {
        return;
      }
      setIsConnected(connected);
      if (connected) {
        if (hasConnectedOnceRef.current) {
          void refreshLocations();
        } else {
          hasConnectedOnceRef.current = true;
        }
      }
    };

    const factory = stompFactoryRef.current;
    const client = factory
      ? factory({
          onError: (message) => {
            if (!disposed && activeGroupRef.current === groupId) {
              setError(message);
            }
          },
          onConnectionChange: handleConnectionChange,
        })
      : createLocationStompClient({
          onError: (message) => {
            if (!disposed && activeGroupRef.current === groupId) {
              setError(message);
            }
          },
          onConnectionChange: handleConnectionChange,
        });

    stompClientRef.current = client;
    const unsubscribe = client.subscribeGroup(groupId, (event) => {
      handleBroadcastEvent(event, groupId, gen);
    });
    void client.connect().catch(() => {
      // Connection errors are surfaced via onError callback.
    });

    return () => {
      disposed = true;
      stopWatcher();
      unsubscribe();
      client.disconnect();
      if (stompClientRef.current === client) {
        stompClientRef.current = null;
      }
    };
  }, [groupId, handleBroadcastEvent, refreshLocations, stopWatcher]);

  // Manage browser geolocation watcher & expiry timer while sharing is active
  const isSharing = session?.status === 'ACTIVE';

  useEffect(() => {
    if (!groupId || !isSharing || !session) {
      stopWatcher();
      return;
    }

    const gen = requestGenRef.current;
    const expiresAtMs = Date.parse(session.expiresAt);
    let expiryTimer: ReturnType<typeof setTimeout> | null = null;

    if (!Number.isNaN(expiresAtMs)) {
      const expiringUserId = session.userId;
      const remainingMs = expiresAtMs - Date.now();
      const expireSession = () => {
        if (activeGroupRef.current === groupId && requestGenRef.current === gen) {
          stopWatcher();
          setSession(null);
          setLiveLocations((prev) => prev.filter((item) => item.userId !== expiringUserId));
          setError('Your location sharing session has expired.');
        }
      };

      if (remainingMs <= 0) {
        expiryTimer = setTimeout(expireSession, 0);
        return;
      }
      expiryTimer = setTimeout(expireSession, remainingMs);
    }

    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      return () => {
        if (expiryTimer !== null) {
          clearTimeout(expiryTimer);
        }
      };
    }

    const id = navigator.geolocation.watchPosition(
      (position) => {
        if (activeGroupRef.current !== groupId || requestGenRef.current !== gen) {
          return;
        }
        const now = Date.now();
        if (
          inFlightUpdateRef.current ||
          now - lastUpdateSentAtRef.current < minUpdateIntervalMs
        ) {
          return;
        }

        inFlightUpdateRef.current = true;
        lastUpdateSentAtRef.current = now;
        const { latitude, longitude, accuracy } = position.coords;

        void locationApi
          .updateCoordinate(groupId, latitude, longitude, Number.isFinite(accuracy) ? accuracy : 0)
          .then((saved) => {
            if (activeGroupRef.current !== groupId || requestGenRef.current !== gen) {
              return;
            }
            setLiveLocations((prev) => {
              const next = prev.filter((item) => item.userId !== saved.userId);
              next.push(saved);
              return next;
            });
          })
          .catch((err) => {
            if (activeGroupRef.current !== groupId || requestGenRef.current !== gen) {
              return;
            }
            if (getErrorStatus(err) === 404) {
              const expiredUserId = sessionRef.current?.userId;
              stopWatcher();
              setSession(null);
              if (expiredUserId) {
                setLiveLocations((prev) => prev.filter((item) => item.userId !== expiredUserId));
              }
              setError('Your location sharing session has expired.');
              return;
            }
            setError(getErrorMessage(err, 'Failed to publish location update.'));
          })
          .finally(() => {
            inFlightUpdateRef.current = false;
          });
      },
      (geoError) => {
        if (activeGroupRef.current !== groupId || requestGenRef.current !== gen) {
          return;
        }
        setError(getGeolocationErrorMessage(geoError));
      },
      {
        enableHighAccuracy: true,
        maximumAge: 5000,
        timeout: 15000,
      },
    );
    watchIdRef.current = id;

    return () => {
      if (expiryTimer !== null) {
        clearTimeout(expiryTimer);
      }
      stopWatcher();
    };
  }, [groupId, isSharing, session, minUpdateIntervalMs, stopWatcher]);

  const startSharing = useCallback(
    async (durationMinutes?: number | null) => {
      const currentGroup = activeGroupRef.current;
      if (!currentGroup) {
        return;
      }
      const gen = requestGenRef.current;
      setError(null);
      try {
        const started = await locationApi.startOrRenewSession(currentGroup, durationMinutes);
        if (activeGroupRef.current === currentGroup && requestGenRef.current === gen) {
          lastUpdateSentAtRef.current = 0;
          setSession(started);
        }
      } catch (err) {
        if (activeGroupRef.current === currentGroup && requestGenRef.current === gen) {
          setError(getErrorMessage(err, 'Failed to start location sharing.'));
        }
      }
    },
    [],
  );

  const stopSharing = useCallback(async () => {
    const currentGroup = activeGroupRef.current;
    if (!currentGroup) {
      return;
    }
    const gen = requestGenRef.current;
    const stoppingUserId = sessionRef.current?.userId ?? null;
    setError(null);
    stopWatcher();
    try {
      await locationApi.stopSession(currentGroup);
      if (activeGroupRef.current === currentGroup && requestGenRef.current === gen) {
        setSession(null);
        if (stoppingUserId) {
          setLiveLocations((prev) => prev.filter((item) => item.userId !== stoppingUserId));
        }
      }
    } catch (err) {
      if (activeGroupRef.current === currentGroup && requestGenRef.current === gen) {
        if (getErrorStatus(err) === 404) {
          setSession(null);
          if (stoppingUserId) {
            setLiveLocations((prev) => prev.filter((item) => item.userId !== stoppingUserId));
          }
          return;
        }
        setError(getErrorMessage(err, 'Failed to stop location sharing.'));
      }
    }
  }, [stopWatcher]);

  return {
    session,
    liveLocations,
    isLoading,
    isSharing,
    isConnected,
    error: isSharing && (typeof navigator === 'undefined' || !navigator.geolocation)
      ? 'Geolocation is not supported by this browser.'
      : error,
    startSharing,
    stopSharing,
    refreshLocations,
  };
}
