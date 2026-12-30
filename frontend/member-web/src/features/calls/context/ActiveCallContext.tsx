import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  ConnectionQuality,
  ConnectionState,
  Room,
  RoomEvent,
  Track,
  type LocalTrack,
  type LocalTrackPublication,
  type Participant,
  type RemoteParticipant,
  type RemoteTrack,
  type RemoteTrackPublication,
} from 'livekit-client';
import { useAuth } from '../../../app/providers/authContext';
import { normalizeApiError } from '../../../shared/api/apiError';
import { fetchUsersBatch } from '../../profile/api/profileApi';
import { callsApi } from '../api/callsApi';
import type { CallJoinResponse, CallSessionResponse } from '../types';

export interface RemoteMediaState {
  identity: string;
  name: string;
  avatarUrl: string | null;
  videoTrack: RemoteTrack | null;
  screenTrack: RemoteTrack | null;
  audioTrack: RemoteTrack | null;
  isMicMuted: boolean;
  isCamMuted: boolean;
  isSpeaking: boolean;
  connectionQuality: ConnectionQuality;
}

export interface FloatingReaction {
  id: string;
  emoji: string;
  senderName: string;
  leftPercent: number;
}

export interface ActiveCallContextValue {
  activeCall: CallSessionResponse | null;
  callTitle: string | null;
  connState: ConnectionState;
  isConnecting: boolean;
  isMinimized: boolean;
  setMinimized: (value: boolean) => void;
  micEnabled: boolean;
  camEnabled: boolean;
  screenShareEnabled: boolean;
  facingMode: 'user' | 'environment';
  blurEnabled: boolean;
  lowLightEnabled: boolean;
  handRaised: boolean;
  raisedHands: Set<string>;
  pinnedIdentity: string | null;
  setPinnedIdentity: (identity: string | null) => void;
  localVideoTrack: LocalTrack | null;
  localScreenTrack: LocalTrack | null;
  localQuality: ConnectionQuality;
  remoteParticipants: RemoteMediaState[];
  activeSpeakerIds: Set<string>;
  elapsedSeconds: number;
  reactions: FloatingReaction[];
  error: string | null;
  mediaWarning: string | null;
  statusMessage: string | null;
  returnToPath: string | null;
  clearError: () => void;
  clearStatus: () => void;
  joinWithResponse: (
    response: CallJoinResponse,
    options?: { video?: boolean; returnTo?: string | null; title?: string | null },
  ) => Promise<void>;
  toggleMic: () => Promise<void>;
  toggleCam: () => Promise<void>;
  flipCamera: () => Promise<void>;
  toggleScreenShare: () => Promise<void>;
  toggleBlur: () => void;
  toggleLowLight: () => void;
  toggleRaiseHand: () => Promise<void>;
  sendReaction: (emoji: string) => Promise<void>;
  leaveCall: () => Promise<void>;
  endCallForEveryone: () => Promise<void>;
}

const ActiveCallContext = createContext<ActiveCallContextValue | null>(null);

export function useActiveCall(): ActiveCallContextValue {
  const ctx = useContext(ActiveCallContext);
  if (!ctx) {
    throw new Error('useActiveCall must be used inside ActiveCallProvider');
  }
  return ctx;
}

function parseAvatarFromMetadata(metadata?: string | null): string | null {
  if (!metadata) return null;
  try {
    const parsed = JSON.parse(metadata) as { avatarUrl?: unknown };
    return typeof parsed.avatarUrl === 'string' && parsed.avatarUrl.trim() ? parsed.avatarUrl.trim() : null;
  } catch {
    return null;
  }
}

function describeMediaError(err: unknown, device: 'microphone' | 'camera'): string {
  if (err && typeof err === 'object' && 'name' in err) {
    const name = String((err as { name: unknown }).name);
    if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
      return `${device === 'camera' ? 'Camera' : 'Microphone'} permission denied.`;
    }
    if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
      return `No ${device} found on this device.`;
    }
    if (name === 'NotReadableError' || name === 'TrackStartError') {
      return `${device === 'camera' ? 'Camera' : 'Microphone'} is busy in another app.`;
    }
  }
  return `Unable to access ${device}.`;
}

export function formatCallDuration(seconds: number): string {
  const hrs = Math.floor(seconds / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  const secs = seconds % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function ActiveCallProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const [activeCall, setActiveCall] = useState<CallSessionResponse | null>(null);
  const [callTitle, setCallTitle] = useState<string | null>(null);
  const [connState, setConnState] = useState<ConnectionState>(ConnectionState.Disconnected);
  const [isConnecting, setIsConnecting] = useState(false);
  const [isMinimized, setIsMinimized] = useState(false);
  const [micEnabled, setMicEnabled] = useState(false);
  const [camEnabled, setCamEnabled] = useState(false);
  const [screenShareEnabled, setScreenShareEnabled] = useState(false);
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('user');
  const [blurEnabled, setBlurEnabled] = useState(false);
  const [lowLightEnabled, setLowLightEnabled] = useState(false);
  const [handRaised, setHandRaised] = useState(false);
  const [raisedHands, setRaisedHands] = useState<Set<string>>(new Set());
  const [pinnedIdentity, setPinnedIdentity] = useState<string | null>(null);
  const [localVideoTrack, setLocalVideoTrack] = useState<LocalTrack | null>(null);
  const [localScreenTrack, setLocalScreenTrack] = useState<LocalTrack | null>(null);
  const [localQuality, setLocalQuality] = useState<ConnectionQuality>(ConnectionQuality.Good);
  const [remoteParticipants, setRemoteParticipants] = useState<RemoteMediaState[]>([]);
  const [activeSpeakerIds, setActiveSpeakerIds] = useState<Set<string>>(new Set());
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [reactions, setReactions] = useState<FloatingReaction[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [mediaWarning, setMediaWarning] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [returnToPath, setReturnToPath] = useState<string | null>(null);

  const roomRef = useRef<Room | null>(null);
  const speakersRef = useRef<Set<string>>(new Set());
  const activeCallRef = useRef<CallSessionResponse | null>(null);
  const profileCacheRef = useRef<Map<string, { name: string; avatarUrl: string | null }>>(new Map());
  const endedIdsRef = useRef<Set<string>>(new Set());
  const reactionTimersRef = useRef<number[]>([]);

  useEffect(() => {
    activeCallRef.current = activeCall;
  }, [activeCall]);

  // Warn before refreshing or closing the browser tab while in an active call
  useEffect(() => {
    if (!activeCall) return undefined;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [activeCall]);

  // Live duration timer
  useEffect(() => {
    if (!activeCall || connState !== ConnectionState.Connected) return undefined;
    const startedMs = new Date(activeCall.startedAt).getTime();
    const tick = () => {
      setElapsedSeconds(Math.max(0, Math.floor((Date.now() - startedMs) / 1000)));
    };
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [activeCall, connState]);

  const spawnReaction = useCallback((emoji: string, senderName: string) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const leftPercent = 18 + Math.random() * 64;
    setReactions((prev) => [...prev.slice(-14), { id, emoji, senderName, leftPercent }]);
    const timer = window.setTimeout(() => {
      setReactions((prev) => prev.filter((r) => r.id !== id));
    }, 3200);
    reactionTimersRef.current.push(timer);
  }, []);

  const hydrateMissingProfiles = useCallback(async (identities: string[]) => {
    const missing = identities.filter((id) => id && !profileCacheRef.current.has(id));
    if (missing.length === 0) return;
    try {
      const profiles = await fetchUsersBatch(missing);
      let changed = false;
      for (const p of profiles) {
        if (p.userId) {
          profileCacheRef.current.set(p.userId, {
            name: p.fullName || 'CircleUp user',
            avatarUrl: p.profileImage ?? null,
          });
          changed = true;
        }
      }
      if (changed && roomRef.current) {
        setRemoteParticipants((prev) =>
          prev.map((item) => {
            const cached = profileCacheRef.current.get(item.identity);
            return cached
              ? {
                  ...item,
                  name: item.name && item.name !== 'CircleUp user' ? item.name : cached.name,
                  avatarUrl: item.avatarUrl || cached.avatarUrl,
                }
              : item;
          }),
        );
      }
    } catch {
      // Best-effort profile hydration
    }
  }, []);

  const syncRemoteParticipants = useCallback(
    (room: Room) => {
      const list: RemoteMediaState[] = [];
      const identitiesToHydrate: string[] = [];
      room.remoteParticipants.forEach((p: RemoteParticipant) => {
        let videoTrack: RemoteTrack | null = null;
        let screenTrack: RemoteTrack | null = null;
        let audioTrack: RemoteTrack | null = null;
        let isMicMuted = true;
        let isCamMuted = true;

        p.trackPublications.forEach((pub: RemoteTrackPublication) => {
          if (pub.source === Track.Source.Camera) {
            if (pub.track && pub.isSubscribed) videoTrack = pub.track;
            isCamMuted = pub.isMuted || !pub.track;
          } else if (pub.source === Track.Source.ScreenShare) {
            if (pub.track && pub.isSubscribed && !pub.isMuted) screenTrack = pub.track;
          } else if (pub.source === Track.Source.Microphone) {
            if (pub.track && pub.isSubscribed) audioTrack = pub.track;
            isMicMuted = pub.isMuted;
          }
        });

        const tokenName = p.name?.trim();
        const tokenAvatar = parseAvatarFromMetadata(p.metadata);
        const cached = profileCacheRef.current.get(p.identity);
        const resolvedName = tokenName || cached?.name || 'CircleUp user';
        const resolvedAvatar = tokenAvatar || cached?.avatarUrl || null;
        if (!tokenName || !resolvedAvatar) {
          identitiesToHydrate.push(p.identity);
        }

        list.push({
          identity: p.identity,
          name: resolvedName,
          avatarUrl: resolvedAvatar,
          videoTrack,
          screenTrack,
          audioTrack,
          isMicMuted,
          isCamMuted,
          isSpeaking: speakersRef.current.has(p.identity),
          connectionQuality: p.connectionQuality ?? ConnectionQuality.Unknown,
        });
      });
      setRemoteParticipants(list);
      if (identitiesToHydrate.length > 0) {
        void hydrateMissingProfiles(identitiesToHydrate);
      }
    },
    [hydrateMissingProfiles],
  );

  const detachAndDisconnectRoom = useCallback(async () => {
    const room = roomRef.current;
    roomRef.current = null;
    if (room) {
      try {
        room.removeAllListeners();
        room.localParticipant.trackPublications.forEach((pub: LocalTrackPublication) => {
          if (pub.track) pub.track.stop();
        });
        await room.disconnect();
      } catch {
        // Ignore teardown errors
      }
    }
    reactionTimersRef.current.forEach((t) => window.clearTimeout(t));
    reactionTimersRef.current = [];
    setLocalVideoTrack(null);
    setLocalScreenTrack(null);
    setRemoteParticipants([]);
    setActiveSpeakerIds(new Set());
    speakersRef.current = new Set();
    setRaisedHands(new Set());
    setHandRaised(false);
    setPinnedIdentity(null);
    setReactions([]);
    setMicEnabled(false);
    setCamEnabled(false);
    setScreenShareEnabled(false);
    setElapsedSeconds(0);
    setConnState(ConnectionState.Disconnected);
    setIsMinimized(false);
  }, []);

  // Listen for SSE CALL_ENDED events relayed from IncomingCallListener
  useEffect(() => {
    function onCallEvent(event: Event) {
      const detail = (event as CustomEvent<{ eventName?: string; payload?: Record<string, unknown> }>).detail;
      if (!detail?.eventName || !detail.payload) return;
      if (detail.eventName === 'CALL_ENDED') {
        const endedId = typeof detail.payload.callId === 'string' ? detail.payload.callId : null;
        if (endedId && activeCallRef.current?.id === endedId) {
          endedIdsRef.current.add(endedId);
          setActiveCall(null);
          setStatusMessage('Call ended.');
          void detachAndDisconnectRoom();
        }
      }
    }
    window.addEventListener('circleup:call-event', onCallEvent);
    return () => window.removeEventListener('circleup:call-event', onCallEvent);
  }, [detachAndDisconnectRoom]);

  const joinWithResponse = useCallback(
    async (
      response: CallJoinResponse,
      options?: { video?: boolean; returnTo?: string | null; title?: string | null },
    ) => {
      if (!response.livekitToken || !response.livekitUrl) {
        setError('Unable to join call: missing connection token.');
        return;
      }
      if (endedIdsRef.current.has(response.call.id)) return;

      setError(null);
      setMediaWarning(null);
      setStatusMessage(null);
      setIsConnecting(true);
      setIsMinimized(false);
      setCallTitle(options?.title?.trim() || null);
      setReturnToPath(options?.returnTo ?? null);
      await detachAndDisconnectRoom();

      const room = new Room({ adaptiveStream: true, dynacast: true });
      roomRef.current = room;

      const sync = () => {
        if (roomRef.current === room) syncRemoteParticipants(room);
      };

      room.on(RoomEvent.ConnectionStateChanged, (state: ConnectionState) => {
        setConnState(state);
      });
      room.on(RoomEvent.ParticipantConnected, sync);
      room.on(RoomEvent.ParticipantDisconnected, (p: RemoteParticipant) => {
        setRaisedHands((prev) => {
          if (!prev.has(p.identity)) return prev;
          const next = new Set(prev);
          next.delete(p.identity);
          return next;
        });
        setPinnedIdentity((prev) => (prev === p.identity ? null : prev));
        sync();
      });
      room.on(RoomEvent.ParticipantMetadataChanged, sync);
      room.on(RoomEvent.ParticipantNameChanged, sync);
      room.on(RoomEvent.ConnectionQualityChanged, (quality, participant) => {
        if (participant.identity === room.localParticipant.identity) {
          setLocalQuality(quality);
        } else {
          sync();
        }
      });
      room.on(RoomEvent.TrackSubscribed, sync);
      room.on(RoomEvent.TrackUnsubscribed, sync);
      room.on(RoomEvent.TrackMuted, sync);
      room.on(RoomEvent.TrackUnmuted, sync);
      room.on(RoomEvent.LocalTrackPublished, (pub: LocalTrackPublication) => {
        if (pub.source === Track.Source.Camera && pub.track) {
          setLocalVideoTrack(pub.track);
          setCamEnabled(true);
        }
        if (pub.source === Track.Source.ScreenShare && pub.track) {
          setLocalScreenTrack(pub.track);
          setScreenShareEnabled(true);
        }
      });
      room.on(RoomEvent.LocalTrackUnpublished, (pub: LocalTrackPublication) => {
        if (pub.source === Track.Source.Camera) {
          setLocalVideoTrack(null);
          setCamEnabled(false);
        }
        if (pub.source === Track.Source.ScreenShare) {
          setLocalScreenTrack(null);
          setScreenShareEnabled(false);
        }
      });
      room.on(RoomEvent.ActiveSpeakersChanged, (speakers: Participant[]) => {
        const next = new Set(speakers.map((s) => s.identity));
        speakersRef.current = next;
        setActiveSpeakerIds(next);
        sync();
      });
      room.on(RoomEvent.DataReceived, (payload: Uint8Array, participant?: RemoteParticipant) => {
        try {
          const msg = JSON.parse(new TextDecoder().decode(payload)) as {
            type?: string;
            emoji?: string;
            raised?: boolean;
          };
          const senderId = participant?.identity ?? '';
          const senderName =
            participant?.name?.trim() ||
            profileCacheRef.current.get(senderId)?.name ||
            'CircleUp user';
          if (msg.type === 'reaction' && typeof msg.emoji === 'string') {
            spawnReaction(msg.emoji, senderName);
          } else if (msg.type === 'hand' && senderId) {
            setRaisedHands((prev) => {
              const next = new Set(prev);
              if (msg.raised) next.add(senderId);
              else next.delete(senderId);
              return next;
            });
          }
        } catch {
          // Ignore malformed data packets
        }
      });
      room.on(RoomEvent.Disconnected, () => {
        setConnState(ConnectionState.Disconnected);
        const current = activeCallRef.current;
        if (current) {
          void callsApi
            .getCall(current.id)
            .then((latest) => {
              if (latest.status === 'ENDED' && activeCallRef.current?.id === current.id) {
                endedIdsRef.current.add(current.id);
                setActiveCall(null);
                setStatusMessage('Call ended.');
                void detachAndDisconnectRoom();
              }
            })
            .catch(() => {
              // ignore transient network check failure
            });
        }
      });

      try {
        await room.connect(response.livekitUrl, response.livekitToken);
        setActiveCall(response.call);
        setConnState(room.state);
        syncRemoteParticipants(room);

        // Enable mic (best effort)
        try {
          await room.localParticipant.setMicrophoneEnabled(true);
          setMicEnabled(true);
        } catch (err) {
          setMicEnabled(false);
          setMediaWarning(describeMediaError(err, 'microphone'));
        }

        // Enable camera if VIDEO call and not explicitly disabled
        const wantVideo = options?.video ?? response.call.callType === 'VIDEO';
        if (wantVideo) {
          try {
            await room.localParticipant.setCameraEnabled(true, { facingMode: 'user' });
            const camPub = room.localParticipant.getTrackPublication(Track.Source.Camera);
            setLocalVideoTrack(camPub?.track ?? null);
            setCamEnabled(true);
          } catch (err) {
            setCamEnabled(false);
            setMediaWarning((prev) => prev || describeMediaError(err, 'camera'));
          }
        }
      } catch (err) {
        await detachAndDisconnectRoom();
        setActiveCall(null);
        setError(err instanceof Error ? err.message : 'Unable to connect to call server.');
      } finally {
        setIsConnecting(false);
      }
    },
    [detachAndDisconnectRoom, spawnReaction, syncRemoteParticipants],
  );

  const toggleMic = useCallback(async () => {
    const room = roomRef.current;
    if (!room) return;
    const next = !micEnabled;
    try {
      await room.localParticipant.setMicrophoneEnabled(next);
      setMicEnabled(next);
    } catch (err) {
      setMediaWarning(describeMediaError(err, 'microphone'));
    }
  }, [micEnabled]);

  const toggleCam = useCallback(async () => {
    const room = roomRef.current;
    if (!room) return;
    const next = !camEnabled;
    try {
      await room.localParticipant.setCameraEnabled(next, next ? { facingMode } : undefined);
      const camPub = room.localParticipant.getTrackPublication(Track.Source.Camera);
      setLocalVideoTrack(next ? (camPub?.track ?? null) : null);
      setCamEnabled(next);
    } catch (err) {
      setMediaWarning(describeMediaError(err, 'camera'));
    }
  }, [camEnabled, facingMode]);

  const flipCamera = useCallback(async () => {
    const room = roomRef.current;
    if (!room || !camEnabled) return;
    const nextMode = facingMode === 'user' ? 'environment' : 'user';
    try {
      await room.localParticipant.setCameraEnabled(false);
      await room.localParticipant.setCameraEnabled(true, { facingMode: nextMode });
      const camPub = room.localParticipant.getTrackPublication(Track.Source.Camera);
      setLocalVideoTrack(camPub?.track ?? null);
      setFacingMode(nextMode);
    } catch (err) {
      setMediaWarning(describeMediaError(err, 'camera'));
    }
  }, [camEnabled, facingMode]);

  const toggleScreenShare = useCallback(async () => {
    const room = roomRef.current;
    if (!room) return;
    const next = !screenShareEnabled;
    try {
      await room.localParticipant.setScreenShareEnabled(
        next,
        next
          ? ({ selfBrowserSurface: 'exclude' } as Parameters<
              typeof room.localParticipant.setScreenShareEnabled
            >[1])
          : undefined,
      );
      const pub = room.localParticipant.getTrackPublication(Track.Source.ScreenShare);
      setLocalScreenTrack(next ? (pub?.track ?? null) : null);
      setScreenShareEnabled(next);
    } catch {
      // User cancelled screen picker or browser blocked it
    }
  }, [screenShareEnabled]);

  const publishDataJson = useCallback(async (payload: Record<string, unknown>) => {
    const room = roomRef.current;
    if (!room || room.state !== ConnectionState.Connected) return;
    try {
      const encoded = new TextEncoder().encode(JSON.stringify(payload));
      await room.localParticipant.publishData(encoded, { reliable: true });
    } catch {
      // ignore transient data send failure
    }
  }, []);

  const sendReaction = useCallback(
    async (emoji: string) => {
      spawnReaction(emoji, user?.email?.split('@')[0] || 'You');
      await publishDataJson({ type: 'reaction', emoji });
    },
    [publishDataJson, spawnReaction, user?.email],
  );

  const toggleRaiseHand = useCallback(async () => {
    const next = !handRaised;
    setHandRaised(next);
    const myId = user?.id ?? roomRef.current?.localParticipant.identity ?? '';
    if (myId) {
      setRaisedHands((prev) => {
        const copy = new Set(prev);
        if (next) copy.add(myId);
        else copy.delete(myId);
        return copy;
      });
    }
    await publishDataJson({ type: 'hand', raised: next });
  }, [handRaised, publishDataJson, user?.id]);

  const leaveCall = useCallback(async () => {
    const call = activeCallRef.current;
    await detachAndDisconnectRoom();
    setActiveCall(null);
    if (call) {
      try {
        await callsApi.leaveCall(call.id);
      } catch (err) {
        setError(normalizeApiError(err).message);
      }
    }
    setStatusMessage('You left the call.');
  }, [detachAndDisconnectRoom]);

  const endCallForEveryone = useCallback(async () => {
    const call = activeCallRef.current;
    await detachAndDisconnectRoom();
    setActiveCall(null);
    if (call) {
      endedIdsRef.current.add(call.id);
      try {
        await callsApi.endCall(call.id);
      } catch (err) {
        setError(normalizeApiError(err).message);
      }
    }
    setStatusMessage('Call ended for everyone.');
  }, [detachAndDisconnectRoom]);

  const value = useMemo<ActiveCallContextValue>(
    () => ({
      activeCall,
      callTitle,
      connState,
      isConnecting,
      isMinimized,
      setMinimized: setIsMinimized,
      micEnabled,
      camEnabled,
      screenShareEnabled,
      facingMode,
      blurEnabled,
      lowLightEnabled,
      handRaised,
      raisedHands,
      pinnedIdentity,
      setPinnedIdentity,
      localVideoTrack,
      localScreenTrack,
      localQuality,
      remoteParticipants,
      activeSpeakerIds,
      elapsedSeconds,
      reactions,
      error,
      mediaWarning,
      statusMessage,
      returnToPath,
      clearError: () => setError(null),
      clearStatus: () => setStatusMessage(null),
      joinWithResponse,
      toggleMic,
      toggleCam,
      flipCamera,
      toggleScreenShare,
      toggleBlur: () => setBlurEnabled((v) => !v),
      toggleLowLight: () => setLowLightEnabled((v) => !v),
      toggleRaiseHand,
      sendReaction,
      leaveCall,
      endCallForEveryone,
    }),
    [
      activeCall,
      callTitle,
      connState,
      isConnecting,
      isMinimized,
      micEnabled,
      camEnabled,
      screenShareEnabled,
      facingMode,
      blurEnabled,
      lowLightEnabled,
      handRaised,
      raisedHands,
      pinnedIdentity,
      localVideoTrack,
      localScreenTrack,
      localQuality,
      remoteParticipants,
      activeSpeakerIds,
      elapsedSeconds,
      reactions,
      error,
      mediaWarning,
      statusMessage,
      returnToPath,
      joinWithResponse,
      toggleMic,
      toggleCam,
      flipCamera,
      toggleScreenShare,
      toggleRaiseHand,
      sendReaction,
      leaveCall,
      endCallForEveryone,
    ],
  );

  return <ActiveCallContext.Provider value={value}>{children}</ActiveCallContext.Provider>;
}
