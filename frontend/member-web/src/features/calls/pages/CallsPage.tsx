import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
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
import { groupsApi } from '../../groups/api/groupsApi';
import type { GroupSummary } from '../../groups/types';
import {
  formatMemberDisplayName,
  useMemberProfiles,
} from '../../groups/utils/memberProfiles';
import { EmptyState } from '../../../shared/components/EmptyState';
import { PageHeader } from '../../../shared/components/PageHeader';
import { StatusNotice } from '../../../shared/components/StatusNotice';
import { normalizeApiError } from '../../../shared/api/apiError';
import { callsApi } from '../api/callsApi';
import type { AcceptedCallNavigationState } from '../components/IncomingCallListener';
import type { CallJoinResponse, CallSessionResponse, CallType } from '../types';
import '../styles/calls.css';

interface RemoteMediaState {
  identity: string;
  name: string;
  videoTrack: RemoteTrack | null;
  screenTrack: RemoteTrack | null;
  audioTrack: RemoteTrack | null;
  isMicMuted: boolean;
  isCamMuted: boolean;
  isSpeaking: boolean;
}

function formatCallError(err: unknown): string {
  return normalizeApiError(err).message;
}

function formatDuration(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function initialsFor(label: string): string {
  const cleaned = label.trim();
  if (!cleaned) return 'U';
  const parts = cleaned.split(/\s+/);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return cleaned.slice(0, 2).toUpperCase();
}

function isMediaDevicesAvailable(): boolean {
  return (
    typeof navigator !== 'undefined' &&
    Boolean(navigator.mediaDevices) &&
    typeof navigator.mediaDevices.getUserMedia === 'function'
  );
}

function describeMediaError(err: unknown, device: 'microphone' | 'camera'): string {
  if (err && typeof err === 'object' && 'name' in err) {
    const name = String((err as { name: unknown }).name);
    if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
      return `${device === 'camera' ? 'Camera' : 'Microphone'} permission denied. Allow access in your browser settings to share it.`;
    }
    if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
      return `No ${device} device found on this computer.`;
    }
    if (name === 'NotReadableError' || name === 'TrackStartError') {
      return `${device === 'camera' ? 'Camera' : 'Microphone'} is already in use by another app or tab.`;
    }
  }
  if (err instanceof Error && err.message) {
    return `Unable to access ${device}: ${err.message}`;
  }
  return `Unable to access ${device}.`;
}

function RemoteVideoTile({
  participant,
  avatarUrl,
}: {
  participant: RemoteMediaState;
  avatarUrl?: string | null;
}) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const hasActiveVideo = Boolean(participant.videoTrack && !participant.isCamMuted);

  useEffect(() => {
    const el = videoRef.current;
    const track = participant.videoTrack;
    if (el && track && !participant.isCamMuted) {
      track.attach(el);
      return () => {
        track.detach(el);
      };
    }
    return undefined;
  }, [participant.videoTrack, participant.isCamMuted]);

  useEffect(() => {
    const el = audioRef.current;
    const track = participant.audioTrack;
    if (el && track) {
      track.attach(el);
      return () => {
        track.detach(el);
      };
    }
    return undefined;
  }, [participant.audioTrack]);

  const displayName = participant.name || `Participant ${participant.identity.slice(0, 8)}`;

  return (
    <div
      className={`cu-calls-tile ${participant.isSpeaking ? 'cu-calls-tile--speaking' : ''}`}
      data-testid={`remote-tile-${participant.identity}`}
    >
      {hasActiveVideo ? (
        <video ref={videoRef} className="cu-calls-video" autoPlay playsInline />
      ) : (
        <div className="cu-calls-avatar-fallback">
          <div className="cu-calls-avatar-circle" style={{ overflow: 'hidden' }}>
            {avatarUrl ? (
              <img src={avatarUrl} alt={displayName} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
            ) : (
              initialsFor(displayName)
            )}
          </div>
          <span className="cu-calls-avatar-note">
            {participant.isCamMuted ? 'Camera off' : 'No video'}
          </span>
        </div>
      )}
      <audio ref={audioRef} autoPlay />
      <div className="cu-calls-tile-overlay">
        <span className="cu-calls-tile-label">{displayName}</span>
        {participant.isMicMuted && <span className="cu-calls-state-badge">Muted</span>}
      </div>
    </div>
  );
}

function ScreenShareTile({ track, label }: { track: RemoteTrack | LocalTrack; label: string }) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  useEffect(() => {
    const el = videoRef.current;
    if (el && track) {
      track.attach(el);
      return () => {
        track.detach(el);
      };
    }
    return undefined;
  }, [track]);

  return (
    <div className="cu-calls-tile cu-calls-tile--screenshare" data-testid="screenshare-tile">
      <video ref={videoRef} className="cu-calls-video cu-calls-video--contain" autoPlay playsInline muted />
      <div className="cu-calls-tile-overlay">
        <span className="cu-calls-tile-label">{label} · Screen</span>
      </div>
    </div>
  );
}

function ScreenShareIcon({ active }: { active: boolean }) {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="2" y="3" width="20" height="14" rx="2" />
      <line x1="8" y1="21" x2="16" y2="21" />
      <line x1="12" y1="17" x2="12" y2="21" />
      {active ? (
        <line x1="9" y1="9" x2="15" y2="12" />
      ) : (
        <path d="M12 13V8m0 0-2.5 2.5M12 8l2.5 2.5" />
      )}
    </svg>
  );
}

function MicIcon({ muted }: { muted: boolean }) {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {muted ? (
        <>
          <line x1="2" y1="2" x2="22" y2="22" />
          <path d="M18.89 13.23A7.12 7.12 0 0 0 19 12v-2" />
          <path d="M5 10v2a7 7 0 0 0 12 5" />
          <path d="M15 9.34V5a3 3 0 0 0-5.68-1.33" />
          <path d="M9 9v3a3 3 0 0 0 5.12 2.12" />
          <line x1="12" y1="19" x2="12" y2="22" />
        </>
      ) : (
        <>
          <path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z" />
          <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
          <line x1="12" y1="19" x2="12" y2="22" />
        </>
      )}
    </svg>
  );
}

function CameraIcon({ off }: { off: boolean }) {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {off ? (
        <>
          <path d="M10.66 6H14a2 2 0 0 1 2 2v2.5l5.248-3.062A.5.5 0 0 1 22 7.87v8.196" />
          <path d="M16 16a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h2" />
          <line x1="2" y1="2" x2="22" y2="22" />
        </>
      ) : (
        <>
          <path d="m16 13 5.223 3.482a.5.5 0 0 0 .777-.416V7.87a.5.5 0 0 0-.752-.432L16 10.5" />
          <rect x="2" y="6" width="14" height="12" rx="2" />
        </>
      )}
    </svg>
  );
}

export function CallsPage() {
  const { user } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [groups, setGroups] = useState<GroupSummary[]>([]);
  const [selectedGroupId, setSelectedGroupId] = useState<string>('');
  const [calls, setCalls] = useState<CallSessionResponse[]>([]);
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [mediaWarning, setMediaWarning] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const [activeCall, setActiveCall] = useState<CallSessionResponse | null>(null);
  const [activeGroupNameOverride, setActiveGroupNameOverride] = useState<string | null>(null);
  const [connState, setConnState] = useState<ConnectionState>(ConnectionState.Disconnected);
  const [isConnecting, setIsConnecting] = useState<boolean>(false);
  const [micEnabled, setMicEnabled] = useState<boolean>(false);
  const [camEnabled, setCamEnabled] = useState<boolean>(false);
  const [screenShareEnabled, setScreenShareEnabled] = useState<boolean>(false);
  const [localVideoTrack, setLocalVideoTrack] = useState<LocalTrack | null>(null);
  const [remoteParticipants, setRemoteParticipants] = useState<RemoteMediaState[]>([]);
  const [activeSpeakerIds, setActiveSpeakerIds] = useState<Set<string>>(new Set());
  const [elapsedSeconds, setElapsedSeconds] = useState<number>(0);

  const roomRef = useRef<Room | null>(null);
  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const mountedRef = useRef<boolean>(true);
  const speakersRef = useRef<Set<string>>(new Set());
  const consumedNonceRef = useRef<number | null>(null);
  const activeCallIdRef = useRef<string | null>(null);
  const activeGroupIdRef = useRef<string | null>(null);
  const returnToRef = useRef<string | null>(null);
  const endedCallIdsRef = useRef<Set<string>>(new Set());

  // Attach the actual local video track whenever the <video> element or track updates.
  // Storing the track in state avoids the race where LocalTrackPublished fires before
  // the active-call <video> element is mounted in the DOM.
  useEffect(() => {
    const el = localVideoRef.current;
    if (el && localVideoTrack && camEnabled) {
      localVideoTrack.attach(el);
      return () => {
        localVideoTrack.detach(el);
      };
    }
    return undefined;
  }, [localVideoTrack, camEnabled, activeCall]);

  // Live call duration timer
  useEffect(() => {
    if (!activeCall || connState !== ConnectionState.Connected) {
      return undefined;
    }
    const startedMs = new Date(activeCall.startedAt).getTime();
    const update = () => {
      const diff = Math.max(0, Math.floor((Date.now() - startedMs) / 1000));
      setElapsedSeconds(diff);
    };
    update();
    const timer = window.setInterval(update, 1000);
    return () => window.clearInterval(timer);
  }, [activeCall, connState]);

  const detachAndDisconnectRoom = useCallback(async () => {
    const room = roomRef.current;
    roomRef.current = null;
    if (room) {
      try {
        room.removeAllListeners();
        room.localParticipant.trackPublications.forEach((pub: LocalTrackPublication) => {
          if (pub.track) {
            if (localVideoRef.current) {
              pub.track.detach(localVideoRef.current);
            }
            pub.track.stop();
          }
        });
        await room.disconnect();
      } catch {
        // Ignore teardown errors during unmount/leave
      }
    }
    if (mountedRef.current) {
      setLocalVideoTrack(null);
      setRemoteParticipants([]);
      setMicEnabled(false);
      setCamEnabled(false);
      setScreenShareEnabled(false);
      setElapsedSeconds(0);
      setConnState(ConnectionState.Disconnected);
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      void detachAndDisconnectRoom();
    };
  }, [detachAndDisconnectRoom]);

  const loadGroupCalls = useCallback(async (groupId: string) => {
    if (!groupId) {
      setCalls([]);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const list = await callsApi.listGroupCalls(groupId);
      if (mountedRef.current) {
        setCalls(list);
      }
    } catch (err) {
      if (mountedRef.current) {
        setError(formatCallError(err));
      }
    } finally {
      if (mountedRef.current) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    if (!user?.id) return;
    let cancelled = false;
    groupsApi
      .listGroupsForMember(user.id)
      .then((list) => {
        if (cancelled) return;
        setGroups(list);
        if (list.length > 0) {
          setSelectedGroupId((prev) => prev || list[0].groupId);
        }
      })
      .catch((err) => {
        if (!cancelled) setError(formatCallError(err));
      });
    return () => {
      cancelled = true;
    };
  }, [user?.id]);

  useEffect(() => {
    if (!selectedGroupId) return;
    let cancelled = false;
    callsApi
      .listGroupCalls(selectedGroupId)
      .then((list) => {
        if (!cancelled) {
          setCalls(list);
          setError(null);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(formatCallError(err));
        }
      });
    return () => {
      cancelled = true;
    };
  }, [selectedGroupId]);

  useEffect(() => {
    activeCallIdRef.current = activeCall?.id ?? null;
    activeGroupIdRef.current = activeCall?.groupId ?? selectedGroupId ?? null;
  }, [activeCall, selectedGroupId]);

  const exitEndedCall = useCallback(
    async (endedCallId: string, reason: string | null) => {
      endedCallIdsRef.current.add(endedCallId);
      const groupToRefresh = activeGroupIdRef.current || selectedGroupId;
      activeCallIdRef.current = null;
      if (mountedRef.current) {
        setActiveCall(null);
        setActiveGroupNameOverride(null);
        setElapsedSeconds(0);
        setConnState(ConnectionState.Disconnected);
        setIsConnecting(false);
        setStatusMessage(
          reason === 'ALL_INVITEES_TERMINAL'
            ? 'Call ended because no other group members joined.'
            : 'Call ended.',
        );
      }
      const returnTarget = returnToRef.current;
      returnToRef.current = null;
      navigate(returnTarget || location.pathname, { replace: true, state: null });
      await detachAndDisconnectRoom();
      if (mountedRef.current && !returnTarget && groupToRefresh) {
        void loadGroupCalls(groupToRefresh);
      }
    },
    [detachAndDisconnectRoom, loadGroupCalls, location.pathname, navigate, selectedGroupId],
  );

  // Listen for SSE call lifecycle events relayed from IncomingCallListener (single SSE stream).
  // Automatically exits active call UI, stops timer, disconnects LiveKit, and refreshes history
  // when the backend ends the call (manual end or caller-alone auto-end after decline/timeout).
  useEffect(() => {
    function onCallEvent(event: Event) {
      const detail = (event as CustomEvent<{ eventName?: string; payload?: Record<string, unknown> }>).detail;
      if (!detail?.eventName || !detail.payload) {
        return;
      }
      const eventCallId = typeof detail.payload.callId === 'string' ? detail.payload.callId : null;
      const eventGroupId = typeof detail.payload.groupId === 'string' ? detail.payload.groupId : null;
      const reason = typeof detail.payload.reason === 'string' ? detail.payload.reason : null;

      if (detail.eventName === 'CALL_ENDED' && eventCallId) {
        endedCallIdsRef.current.add(eventCallId);
        const currentId = activeCallIdRef.current ?? activeCall?.id ?? null;
        if (currentId && eventCallId === currentId) {
          void exitEndedCall(eventCallId, reason);
          return;
        }
      }

      if (
        (detail.eventName === 'CALL_ENDED' || detail.eventName === 'CALL_PARTICIPANT_UPDATED') &&
        selectedGroupId &&
        eventGroupId === selectedGroupId
      ) {
        void loadGroupCalls(selectedGroupId);
      }
    }

    window.addEventListener('circleup:call-event', onCallEvent);
    return () => window.removeEventListener('circleup:call-event', onCallEvent);
  }, [activeCall, selectedGroupId, exitEndedCall, loadGroupCalls]);

  const syncAllRemoteParticipants = useCallback((room: Room) => {
    if (!mountedRef.current) return;
    const next: RemoteMediaState[] = [];
    room.remoteParticipants.forEach((participant: RemoteParticipant) => {
      let videoTrack: RemoteTrack | null = null;
      let screenTrack: RemoteTrack | null = null;
      let audioTrack: RemoteTrack | null = null;
      let isMicMuted = true;
      let isCamMuted = true;

      participant.trackPublications.forEach((pub: RemoteTrackPublication) => {
        if (pub.source === Track.Source.ScreenShare && pub.kind === Track.Kind.Video) {
          if (pub.isSubscribed && pub.track && !pub.isMuted) {
            screenTrack = pub.track;
          }
        } else if (pub.kind === Track.Kind.Video) {
          isCamMuted = pub.isMuted || !pub.track;
          if (pub.isSubscribed && pub.track) {
            videoTrack = pub.track;
          }
        } else if (pub.kind === Track.Kind.Audio) {
          isMicMuted = pub.isMuted || !pub.track;
          if (pub.isSubscribed && pub.track) {
            audioTrack = pub.track;
          }
        }
      });

      next.push({
        identity: participant.identity,
        name: participant.name || `Participant ${participant.identity.slice(0, 8)}`,
        videoTrack,
        screenTrack,
        audioTrack,
        isMicMuted,
        isCamMuted,
        isSpeaking: speakersRef.current.has(participant.identity),
      });
    });
    setRemoteParticipants(next);
  }, []);

  const syncLocalVideoTrack = useCallback((room: Room) => {
    if (!mountedRef.current) return;
    const camPub = room.localParticipant.getTrackPublication(Track.Source.Camera);
    const track = camPub?.track ?? null;
    setLocalVideoTrack(track);
    setCamEnabled(Boolean(track && !camPub?.isMuted));
    const micPub = room.localParticipant.getTrackPublication(Track.Source.Microphone);
    setMicEnabled(Boolean(micPub?.track && !micPub?.isMuted));
    const screenPub = room.localParticipant.getTrackPublication(Track.Source.ScreenShare);
    const sTrack = screenPub?.track ?? null;
    setScreenShareEnabled(Boolean(sTrack && !screenPub?.isMuted));
  }, []);

  const acquireLocalMedia = useCallback(async (room: Room, wantVideo: boolean) => {
    if (!isMediaDevicesAvailable()) {
      setMediaWarning(
        'Camera and microphone are unavailable in this browser context. Open CircleUp on http://localhost:5173 or HTTPS to share audio and video. You remain connected in listen-only mode.',
      );
      setMicEnabled(false);
      setCamEnabled(false);
      setLocalVideoTrack(null);
      return;
    }

    const warnings: string[] = [];

    try {
      await room.localParticipant.setMicrophoneEnabled(true);
      if (mountedRef.current) setMicEnabled(true);
    } catch (err) {
      warnings.push(describeMediaError(err, 'microphone'));
      if (mountedRef.current) setMicEnabled(false);
    }

    if (wantVideo) {
      try {
        await room.localParticipant.setCameraEnabled(true);
        const camPub = room.localParticipant.getTrackPublication(Track.Source.Camera);
        if (mountedRef.current) {
          setLocalVideoTrack(camPub?.track ?? null);
          setCamEnabled(Boolean(camPub?.track));
        }
      } catch (err) {
        warnings.push(describeMediaError(err, 'camera'));
        if (mountedRef.current) {
          setCamEnabled(false);
          setLocalVideoTrack(null);
        }
      }
    } else if (mountedRef.current) {
      setCamEnabled(false);
      setLocalVideoTrack(null);
    }

    if (warnings.length > 0 && mountedRef.current) {
      setMediaWarning(warnings.join(' '));
    }
  }, []);

  const connectToLiveKit = useCallback(
    async (joinResp: CallJoinResponse, forceWantVideo?: boolean) => {
      if (endedCallIdsRef.current.has(joinResp.call.id)) {
        await exitEndedCall(joinResp.call.id, 'ALL_INVITEES_TERMINAL');
        return;
      }
      await detachAndDisconnectRoom();
      if (endedCallIdsRef.current.has(joinResp.call.id)) {
        await exitEndedCall(joinResp.call.id, 'ALL_INVITEES_TERMINAL');
        return;
      }
      setMediaWarning(null);
      activeCallIdRef.current = joinResp.call.id;
      activeGroupIdRef.current = joinResp.call.groupId;
      setActiveCall(joinResp.call);
      setIsConnecting(true);

      const callId = joinResp.call.id;
      const room = new Room({ adaptiveStream: true, dynacast: true });
      roomRef.current = room;

      const syncRemote = () => {
        if (roomRef.current === room) syncAllRemoteParticipants(room);
      };
      const syncLocal = () => {
        if (roomRef.current === room) syncLocalVideoTrack(room);
      };

      room.on(RoomEvent.ConnectionStateChanged, (state) => {
        if (mountedRef.current && roomRef.current === room && activeCallIdRef.current === callId) {
          setConnState(state);
        }
      });
      room.on(RoomEvent.ParticipantConnected, syncRemote);
      room.on(RoomEvent.ParticipantDisconnected, syncRemote);
      room.on(RoomEvent.TrackSubscribed, syncRemote);
      room.on(RoomEvent.TrackUnsubscribed, syncRemote);
      room.on(RoomEvent.TrackMuted, (pub, participant) => {
        if (participant === room.localParticipant) syncLocal();
        else if (pub) syncRemote();
      });
      room.on(RoomEvent.TrackUnmuted, (pub, participant) => {
        if (participant === room.localParticipant) syncLocal();
        else if (pub) syncRemote();
      });
      room.on(RoomEvent.LocalTrackPublished, syncLocal);
      room.on(RoomEvent.LocalTrackUnpublished, syncLocal);
      room.on(RoomEvent.ActiveSpeakersChanged, (speakers: Participant[]) => {
        if (roomRef.current !== room) return;
        const ids = new Set(speakers.map((s) => s.identity));
        speakersRef.current = ids;
        if (mountedRef.current) {
          setActiveSpeakerIds(ids);
          syncRemote();
        }
      });
      room.on(RoomEvent.Disconnected, () => {
        if (!mountedRef.current || roomRef.current !== room) {
          return;
        }
        setConnState(ConnectionState.Disconnected);
        setRemoteParticipants([]);
        setLocalVideoTrack(null);
        // Self-heal if server deleted the LiveKit room (auto-end / manual end) and SSE was delayed or missed.
        if (endedCallIdsRef.current.has(callId)) {
          void exitEndedCall(callId, 'ALL_INVITEES_TERMINAL');
          return;
        }
        void callsApi
          .getCall(callId)
          .then((latest) => {
            if (
              mountedRef.current &&
              activeCallIdRef.current === callId &&
              latest.status === 'ENDED'
            ) {
              void exitEndedCall(callId, 'ALL_INVITEES_TERMINAL');
            }
          })
          .catch(() => {
            // Keep existing disconnected notice if API is temporarily unreachable
          });
      });

      try {
        if (!joinResp.livekitUrl || !joinResp.livekitToken) {
          throw new Error('Call connection details are unavailable.');
        }
        await room.connect(joinResp.livekitUrl, joinResp.livekitToken);
        if (
          !mountedRef.current ||
          roomRef.current !== room ||
          endedCallIdsRef.current.has(callId)
        ) {
          await room.disconnect();
          return;
        }
        syncAllRemoteParticipants(room);
        await acquireLocalMedia(
          room,
          forceWantVideo !== undefined ? forceWantVideo : joinResp.call.callType === 'VIDEO',
        );
        if (mountedRef.current && roomRef.current === room && activeCallIdRef.current === callId) {
          setStatusMessage(
            `Connected to ${joinResp.call.callType.toLowerCase()} room.`,
          );
        }
      } finally {
        if (mountedRef.current && roomRef.current === room) {
          setIsConnecting(false);
        }
      }
    },
    [acquireLocalMedia, detachAndDisconnectRoom, exitEndedCall, syncAllRemoteParticipants, syncLocalVideoTrack],
  );

  const handleStartCall = async (callType: CallType) => {
    if (!selectedGroupId || isConnecting) return;
    setError(null);
    setMediaWarning(null);
    setStatusMessage(null);
    setActiveGroupNameOverride(null);
    try {
      const resp = await callsApi.startCall({ groupId: selectedGroupId, callType });
      await connectToLiveKit(resp);
      await loadGroupCalls(selectedGroupId);
    } catch (err) {
      await detachAndDisconnectRoom();
      setActiveCall(null);
      setError(formatCallError(err));
    }
  };

  // Auto-join LiveKit immediately when arriving from IncomingCallListener Accept
  useEffect(() => {
    const navState = location.state as AcceptedCallNavigationState | null;
    if (!navState?.acceptedCall || typeof navState.acceptedNonce !== 'number') {
      return;
    }
    if (consumedNonceRef.current === navState.acceptedNonce) {
      return;
    }
    consumedNonceRef.current = navState.acceptedNonce;

    const { acceptedCall, acceptedGroupName, returnTo, acceptWithoutVideo } = navState;
    returnToRef.current = returnTo ?? null;
    setSelectedGroupId(acceptedCall.call.groupId ?? '');
    setActiveGroupNameOverride(acceptedGroupName ?? null);
    setError(null);
    setMediaWarning(null);
    setStatusMessage(null);
    navigate(location.pathname, { replace: true, state: null });

    void connectToLiveKit(
      acceptedCall,
      acceptedCall.call.callType === 'VIDEO' && !acceptWithoutVideo,
    )
      .then(() => (acceptedCall.call.groupId ? loadGroupCalls(acceptedCall.call.groupId) : undefined))
      .catch(async (err) => {
        await detachAndDisconnectRoom();
        if (mountedRef.current) {
          setActiveCall(null);
          setActiveGroupNameOverride(null);
          setError(formatCallError(err));
        }
      });
  }, [location.state, location.pathname, navigate, connectToLiveKit, detachAndDisconnectRoom, loadGroupCalls]);

  const handleJoinCall = async (callId: string) => {
    if (isConnecting) return;
    setError(null);
    setMediaWarning(null);
    setStatusMessage(null);
    try {
      const resp = await callsApi.joinCall(callId);
      await connectToLiveKit(resp);
      await loadGroupCalls(selectedGroupId);
    } catch (err) {
      await detachAndDisconnectRoom();
      setActiveCall(null);
      setError(formatCallError(err));
    }
  };

  const handleToggleMic = async () => {
    const room = roomRef.current;
    if (!room) return;
    if (!isMediaDevicesAvailable()) {
      setMediaWarning(
        'Microphone requires HTTPS or http://localhost:5173.',
      );
      return;
    }
    const next = !micEnabled;
    try {
      await room.localParticipant.setMicrophoneEnabled(next);
      setMicEnabled(next);
      setMediaWarning(null);
    } catch (err) {
      setMediaWarning(describeMediaError(err, 'microphone'));
    }
  };

  const handleToggleCam = async () => {
    const room = roomRef.current;
    if (!room) return;
    if (!isMediaDevicesAvailable()) {
      setMediaWarning(
        'Camera requires HTTPS or http://localhost:5173.',
      );
      return;
    }
    const next = !camEnabled;
    try {
      await room.localParticipant.setCameraEnabled(next);
      syncLocalVideoTrack(room);
      setMediaWarning(null);
    } catch (err) {
      setMediaWarning(describeMediaError(err, 'camera'));
    }
  };

  const handleToggleScreenShare = async () => {
    const room = roomRef.current;
    if (!room) return;
    if (!isMediaDevicesAvailable() || typeof navigator.mediaDevices.getDisplayMedia !== 'function') {
      setMediaWarning('Screen sharing is not available in this browser context.');
      return;
    }
    const next = !screenShareEnabled;
    try {
      if (next) {
        await room.localParticipant.setScreenShareEnabled(true, {
          audio: false,
          selfBrowserSurface: 'exclude',
        });
      } else {
        await room.localParticipant.setScreenShareEnabled(false);
      }
      syncLocalVideoTrack(room);
      setMediaWarning(null);
    } catch (err) {
      if (err instanceof Error && err.name === 'NotAllowedError') {
        setMediaWarning('Screen sharing permission was cancelled.');
      } else {
        setMediaWarning('Unable to toggle screen sharing.');
      }
    }
  };

  const handleLeaveCall = async () => {
    if (!activeCall) return;
    const callId = activeCall.id;
    const returnTarget = returnToRef.current;
    returnToRef.current = null;
    setError(null);
    setMediaWarning(null);
    await detachAndDisconnectRoom();
    try {
      await callsApi.leaveCall(callId);
      setStatusMessage('You left the call.');
    } catch (err) {
      setError(formatCallError(err));
    } finally {
      setActiveCall(null);
      if (returnTarget) {
        navigate(returnTarget, { replace: true });
      } else if (selectedGroupId) {
        await loadGroupCalls(selectedGroupId);
      }
    }
  };

  const handleEndCall = async () => {
    if (!activeCall) return;
    const callId = activeCall.id;
    const returnTarget = returnToRef.current;
    returnToRef.current = null;
    setError(null);
    setMediaWarning(null);
    await detachAndDisconnectRoom();
    try {
      await callsApi.endCall(callId);
      setStatusMessage('Call ended for all participants.');
    } catch (err) {
      setError(formatCallError(err));
    } finally {
      setActiveCall(null);
      if (returnTarget) {
        navigate(returnTarget, { replace: true });
      } else if (selectedGroupId) {
        await loadGroupCalls(selectedGroupId);
      }
    }
  };

  const allParticipantIds = [
    ...(user?.id ? [user.id] : []),
    ...remoteParticipants.map((p) => p.identity),
    ...(activeCall ? activeCall.participants.map((p) => p.userId) : []),
  ];
  const { profiles: callProfiles } = useMemberProfiles(allParticipantIds);

  const resolveDisplayName = (userId: string, fallback?: string): string => {
    const profile = callProfiles[userId];
    if (profile?.fullName?.trim()) return profile.fullName.trim();
    if (fallback && !fallback.startsWith('Participant ') && !fallback.startsWith('Member ')) {
      return fallback;
    }
    const formatted = formatMemberDisplayName(userId, callProfiles);
    if (formatted && !formatted.startsWith('Member ') && !formatted.startsWith('User ')) {
      return formatted;
    }
    return 'CircleUp user';
  };

  const isCreator = Boolean(activeCall && user?.id && activeCall.createdByUserId === user.id);
  const selectedGroupName =
    activeGroupNameOverride?.trim() ||
    groups.find((g) => g.groupId === (activeCall?.groupId ?? selectedGroupId))?.name ||
    (activeCall && !activeCall.groupId ? 'Direct Call' : 'Group Call');
  const isConnected = connState === ConnectionState.Connected;
  const connectedCount = (isConnected ? 1 : 0) + remoteParticipants.length;
  const localLabel = user?.id
    ? resolveDisplayName(user.id, user.email ? user.email.split('@')[0] : 'You')
    : 'You';
  const localIsSpeaking = Boolean(user?.id && activeSpeakerIds.has(user.id));
  const remoteScreenSharer = remoteParticipants.find((p) => p.screenTrack) ?? null;
  const hasScreenStage = Boolean(screenShareEnabled || remoteScreenSharer);

  const connectionLabel =
    connState === ConnectionState.Connected
      ? 'Connected'
      : connState === ConnectionState.Reconnecting
        ? 'Reconnecting...'
        : connState === ConnectionState.Connecting || isConnecting
          ? 'Connecting...'
          : 'Disconnected';

  return (
    <section className="cu-calls-page">
      <PageHeader
        title="Group Calls"
        subtitle="Real-time audio and video calls powered by LiveKit WebRTC."
      />

      {error && <StatusNotice tone="danger" title="Call error" message={error} />}
      {mediaWarning && <StatusNotice tone="warning" title="Media notice" message={mediaWarning} />}
      {statusMessage && !activeCall && (
        <StatusNotice tone="neutral" title="Call status" message={statusMessage} />
      )}

      <div className="cu-calls-card">
        <div className="cu-calls-launcher">
          <div className="cu-calls-group-field">
            <label htmlFor="calls-group-select" className="cu-calls-label">
              Group
            </label>
            <select
              id="calls-group-select"
              className="cu-input"
              value={selectedGroupId}
              onChange={(e) => setSelectedGroupId(e.target.value)}
              disabled={Boolean(activeCall)}
            >
              {groups.map((g) => (
                <option key={g.groupId} value={g.groupId}>
                  {g.name}
                </option>
              ))}
            </select>
          </div>
          <div className="cu-calls-launcher-actions">
            <button
              type="button"
              className="cu-btn cu-btn-primary"
              disabled={!selectedGroupId || Boolean(activeCall) || isConnecting}
              onClick={() => void handleStartCall('AUDIO')}
            >
              Start Audio Call
            </button>
            <button
              type="button"
              className="cu-btn cu-btn-primary"
              disabled={!selectedGroupId || Boolean(activeCall) || isConnecting}
              onClick={() => void handleStartCall('VIDEO')}
            >
              Start Video Call
            </button>
            <button
              type="button"
              className="cu-btn cu-btn-secondary"
              disabled={!selectedGroupId || loading}
              onClick={() => void loadGroupCalls(selectedGroupId)}
            >
              Refresh
            </button>
          </div>
        </div>
      </div>

      {activeCall && (
        <div
          className="cu-calls-stage cu-calls-stage--fullscreen"
          data-testid="active-call-panel"
          role="dialog"
          aria-modal="true"
          aria-label={`${selectedGroupName} active ${activeCall.callType.toLowerCase()} call`}
        >
          <div className="cu-calls-stage-header">
            <div className="cu-calls-stage-title">
              <span className="cu-calls-stage-group">{selectedGroupName}</span>
              <span className="cu-calls-pill cu-calls-pill--amber">{activeCall.callType}</span>
              <span
                className={`cu-calls-pill ${isConnected ? 'cu-calls-pill--live' : 'cu-calls-pill--warn'}`}
              >
                <span className="cu-calls-dot" />
                {connectionLabel}
              </span>
            </div>
            <div className="cu-calls-stage-metrics">
              <span data-testid="connected-count">
                {connectedCount} connected
              </span>
              <span>·</span>
              <span>{formatDuration(elapsedSeconds)}</span>
            </div>
          </div>

          {mediaWarning && (
            <div className="cu-calls-stage-notice" role="status">
              {mediaWarning}
            </div>
          )}

          {hasScreenStage ? (
            <div className="cu-calls-stage-body--sharing">
              <div className="cu-calls-screen-main">
                {remoteScreenSharer && remoteScreenSharer.screenTrack ? (
                  <ScreenShareTile
                    track={remoteScreenSharer.screenTrack}
                    label={resolveDisplayName(remoteScreenSharer.identity, remoteScreenSharer.name)}
                  />
                ) : (
                  <div className="cu-calls-sharing-self-card" data-testid="sharing-self-card">
                    <ScreenShareIcon active />
                    <h3>You are sharing your screen</h3>
                    <p>Other participants can see your shared screen right now.</p>
                    <button
                      type="button"
                      className="cu-calls-ctrl-btn cu-calls-ctrl-btn--off"
                      onClick={() => void handleToggleScreenShare()}
                    >
                      Stop Sharing
                    </button>
                  </div>
                )}
              </div>

              <aside className="cu-calls-side-strip" aria-label="Participants">
                <div
                  className={`cu-calls-tile ${localIsSpeaking ? 'cu-calls-tile--speaking' : ''}`}
                  data-testid="local-video-tile"
                >
                  {camEnabled && localVideoTrack ? (
                    <video
                      ref={localVideoRef}
                      className="cu-calls-video cu-calls-video--mirror"
                      autoPlay
                      playsInline
                      muted
                    />
                  ) : (
                    <div className="cu-calls-avatar-fallback">
                      <div className="cu-calls-avatar-circle">{initialsFor(localLabel)}</div>
                      <span className="cu-calls-avatar-note">
                        {isConnecting ? 'Connecting media...' : 'Camera off'}
                      </span>
                    </div>
                  )}
                  <div className="cu-calls-tile-overlay">
                    <span className="cu-calls-tile-label">You ({localLabel})</span>
                    {!micEnabled && <span className="cu-calls-state-badge">Muted</span>}
                  </div>
                </div>

                {remoteParticipants.map((p) => (
                  <RemoteVideoTile
                    key={p.identity}
                    avatarUrl={callProfiles[p.identity]?.profileImage ?? null}
                    participant={{
                      ...p,
                      name: resolveDisplayName(p.identity, p.name),
                    }}
                  />
                ))}
              </aside>
            </div>
          ) : (
            <div
              className={`cu-calls-grid cu-calls-grid--fullscreen ${remoteParticipants.length === 0 ? 'cu-calls-grid--solo' : ''} ${connectedCount >= 5 ? 'cu-calls-grid--many' : ''}`}
            >
              <div
                className={`cu-calls-tile ${localIsSpeaking ? 'cu-calls-tile--speaking' : ''}`}
                data-testid="local-video-tile"
              >
                {camEnabled && localVideoTrack ? (
                  <video
                    ref={localVideoRef}
                    className="cu-calls-video cu-calls-video--mirror"
                    autoPlay
                    playsInline
                    muted
                  />
                ) : (
                  <div className="cu-calls-avatar-fallback">
                    <div className="cu-calls-avatar-circle">{initialsFor(localLabel)}</div>
                    <span className="cu-calls-avatar-note">
                      {isConnecting ? 'Connecting media...' : 'Camera off'}
                    </span>
                  </div>
                )}
                <div className="cu-calls-tile-overlay">
                  <span className="cu-calls-tile-label">You ({localLabel})</span>
                  {!micEnabled && <span className="cu-calls-state-badge">Muted</span>}
                </div>
              </div>

              {remoteParticipants.map((p) => (
                <RemoteVideoTile
                  key={p.identity}
                  avatarUrl={callProfiles[p.identity]?.profileImage ?? null}
                  participant={{
                    ...p,
                    name: resolveDisplayName(p.identity, p.name),
                  }}
                />
              ))}
            </div>
          )}

          {isConnected && remoteParticipants.length === 0 && (
            <div className="cu-calls-waiting-banner">
              Waiting for other group members to join this call.
            </div>
          )}

          <div className="cu-calls-control-bar">
            <button
              type="button"
              className={`cu-calls-ctrl-btn ${!micEnabled ? 'cu-calls-ctrl-btn--off' : ''}`}
              onClick={() => void handleToggleMic()}
              aria-label={micEnabled ? 'Mute microphone' : 'Unmute microphone'}
              disabled={!isConnected}
            >
              <MicIcon muted={!micEnabled} />
              {micEnabled ? 'Mute' : 'Unmute'}
            </button>
            <button
              type="button"
              className={`cu-calls-ctrl-btn ${!camEnabled ? 'cu-calls-ctrl-btn--off' : ''}`}
              onClick={() => void handleToggleCam()}
              aria-label={camEnabled ? 'Disable camera' : 'Enable camera'}
              disabled={!isConnected}
            >
              <CameraIcon off={!camEnabled} />
              {camEnabled ? 'Camera Off' : 'Camera On'}
            </button>
            <button
              type="button"
              className={`cu-calls-ctrl-btn ${screenShareEnabled ? 'cu-calls-ctrl-btn--active' : ''}`}
              onClick={() => void handleToggleScreenShare()}
              aria-label={screenShareEnabled ? 'Stop screen share' : 'Share screen'}
              disabled={!isConnected}
            >
              <ScreenShareIcon active={screenShareEnabled} />
              {screenShareEnabled ? 'Stop Share' : 'Share Screen'}
            </button>
            <button
              type="button"
              className="cu-calls-ctrl-btn cu-calls-ctrl-btn--hangup"
              onClick={() => void handleLeaveCall()}
              aria-label="Leave call"
            >
              <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                <path d="M12 9c-1.6 0-3.15.25-4.6.72v3.1c0 .39-.23.74-.56.9-.98.49-1.87 1.12-2.66 1.85-.18.18-.43.28-.7.28-.28 0-.53-.11-.71-.29L.29 13.08a.996.996 0 0 1 0-1.41C3.34 8.78 7.46 7 12 7s8.66 1.78 11.71 4.67c.18.18.29.43.29.71s-.11.53-.29.71l-2.48 2.48c-.18.18-.43.29-.71.29-.27 0-.52-.11-.7-.28a11.27 11.27 0 0 0-2.67-1.85.996.996 0 0 1-.56-.9v-3.1C15.15 9.25 13.6 9 12 9z" />
              </svg>
              Leave Call
            </button>
            {isCreator && (
              <button
                type="button"
                className="cu-calls-ctrl-btn cu-calls-ctrl-btn--hangup"
                onClick={() => void handleEndCall()}
                aria-label="End call for everyone"
              >
                <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                  <path d="M12 9c-1.6 0-3.15.25-4.6.72v3.1c0 .39-.23.74-.56.9-.98.49-1.87 1.12-2.66 1.85-.18.18-.43.28-.7.28-.28 0-.53-.11-.71-.29L.29 13.08a.996.996 0 0 1 0-1.41C3.34 8.78 7.46 7 12 7s8.66 1.78 11.71 4.67c.18.18.29.43.29.71s-.11.53-.29.71l-2.48 2.48c-.18.18-.43.29-.71.29-.27 0-.52-.11-.7-.28a11.27 11.27 0 0 0-2.67-1.85.996.996 0 0 1-.56-.9v-3.1C15.15 9.25 13.6 9 12 9z" />
                </svg>
                End Call
              </button>
            )}
          </div>
        </div>
      )}

      <div className="cu-calls-card">
        <h3 className="cu-calls-section-title">Group Call History</h3>
        {loading ? (
          <p className="cu-calls-muted">Loading calls...</p>
        ) : calls.length === 0 ? (
          <EmptyState
            icon={<span aria-hidden="true">📞</span>}
            title="No calls yet"
            description="Start an audio or video call with members of this group."
          />
        ) : (
          <div className="cu-calls-history-list">
            {calls.map((c) => (
              <div key={c.id} className="cu-calls-history-row">
                <div className="cu-calls-history-meta">
                  <div className="cu-calls-history-heading">
                    <span>{c.callType} Call</span>
                    <span
                      className={`cu-calls-status-tag ${c.status === 'ACTIVE' ? 'cu-calls-status-tag--active' : ''}`}
                    >
                      {c.status}
                    </span>
                    {c.participants.some((p) => p.status === 'BUSY') && (
                      <span className="cu-calls-status-tag cu-calls-status-tag--warn">BUSY</span>
                    )}
                    {c.participants.some((p) => p.status === 'NO_ANSWER') && (
                      <span className="cu-calls-status-tag cu-calls-status-tag--warn">NO ANSWER</span>
                    )}
                    {c.participants.some((p) => p.status === 'MISSED') && (
                      <span className="cu-calls-status-tag cu-calls-status-tag--warn">MISSED</span>
                    )}
                  </div>
                  <span className="cu-calls-muted">
                    Started {new Date(c.startedAt).toLocaleString()} · {c.participants.length} joined (history)
                  </span>
                </div>
                {c.status === 'ACTIVE' &&
                  (!activeCall || activeCall.id !== c.id) &&
                  !c.participants.some(
                    (p) =>
                      p.userId === user?.id &&
                      (p.status === 'DECLINED' ||
                        p.status === 'CANCELLED' ||
                        p.status === 'MISSED'),
                  ) && (
                    <button
                      type="button"
                      className="cu-btn cu-btn-primary"
                      disabled={isConnecting}
                      onClick={() => void handleJoinCall(c.id)}
                    >
                      Join Call
                    </button>
                  )}
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
