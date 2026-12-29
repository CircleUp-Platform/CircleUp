import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../../../app/providers/authContext';
import { tokenStorage } from '../../../shared/auth/tokenStorage';
import { chatApi } from '../../chat/api/chatApi';
import { getMemberInitials, useMemberProfiles } from '../../groups/utils/memberProfiles';
import { callsApi } from '../api/callsApi';
import type { CallJoinResponse, IncomingCallResponse } from '../types';
import { createRingtoneController } from '../utils/ringtone';
import { IncomingCallOverlay, type CallerDisplayInfo } from './IncomingCallOverlay';

export interface AcceptedCallNavigationState {
  acceptedCall: CallJoinResponse;
  acceptedGroupName: string | null;
  acceptedNonce: number;
  returnTo?: string;
  acceptWithoutVideo?: boolean;
}

function parseSseChunk(
  buffer: string,
  onEvent: (eventName: string, data: string) => void,
): string {
  const normalized = buffer.replace(/\r\n/g, '\n');
  const blocks = normalized.split('\n\n');
  const remainder = blocks.pop() ?? '';
  for (const block of blocks) {
    let eventName = 'message';
    const dataLines: string[] = [];
    for (const line of block.split('\n')) {
      if (line.startsWith('event:')) {
        eventName = line.slice(6).trim();
      } else if (line.startsWith('data:')) {
        dataLines.push(line.slice(5).trim());
      }
    }
    if (dataLines.length > 0) {
      onEvent(eventName, dataLines.join('\n'));
    }
  }
  return remainder;
}

function isExpired(call: IncomingCallResponse, nowMs = Date.now()): boolean {
  if (!call.ringExpiresAt) return false;
  const expiresMs = Date.parse(call.ringExpiresAt);
  return Number.isFinite(expiresMs) && expiresMs <= nowMs;
}

function getHttpStatus(error: unknown): number | undefined {
  if (typeof error === 'object' && error !== null && 'response' in error) {
    const resp = (error as { response?: { status?: unknown } }).response;
    if (resp && typeof resp.status === 'number') return resp.status;
  }
  return undefined;
}

export function IncomingCallListener() {
  const { isAuthenticated, user } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [incomingCalls, setIncomingCalls] = useState<IncomingCallResponse[]>([]);
  const [missedCall, setMissedCall] = useState<{ call: IncomingCallResponse; name: string } | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ringtoneRef = useRef(createRingtoneController());
  const acceptInFlightRef = useRef<string | null>(null);

  const currentUserId = user?.id?.toLowerCase() ?? '';
  const visibleIncoming = incomingCalls.filter(
    (c) => c.callerUserId.toLowerCase() !== currentUserId && !isExpired(c),
  );
  const activeIncoming = visibleIncoming[0];
  const waitingCount = Math.max(0, visibleIncoming.length - 1);

  const callerIds = useMemo(
    () => (activeIncoming ? [activeIncoming.callerUserId] : []),
    [activeIncoming],
  );
  const { profiles } = useMemberProfiles(callerIds);

  const callerInfo: CallerDisplayInfo = useMemo(() => {
    if (!activeIncoming) {
      return { name: 'CircleUp user', avatarUrl: null, initials: 'CU' };
    }
    const p = profiles[activeIncoming.callerUserId];
    const name = p?.fullName?.trim() || 'CircleUp user';
    const avatarUrl = p?.profileImage?.trim() || null;
    const initials = getMemberInitials(name, p?.email) || 'CU';
    return { name, avatarUrl, initials };
  }, [activeIncoming, profiles]);

  // Sync ringtone + mobile vibration cleanly
  useEffect(() => {
    const ringtone = ringtoneRef.current;
    let vibTimer: number | null = null;
    if (activeIncoming && !isMuted) {
      ringtone.start();
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        try {
          navigator.vibrate([300, 150, 300]);
          vibTimer = window.setInterval(() => navigator.vibrate?.([300, 150, 300]), 2200);
        } catch {
          // ignore unsupported vibration errors
        }
      }
    } else {
      ringtone.stop();
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        try { navigator.vibrate(0); } catch { /* ignore */ }
      }
    }
    return () => {
      ringtone.stop();
      if (vibTimer) window.clearInterval(vibTimer);
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        try { navigator.vibrate(0); } catch { /* ignore */ }
      }
    };
  }, [activeIncoming, isMuted]);

  // Flashing tab title + browser notification when hidden
  useEffect(() => {
    if (!activeIncoming) return undefined;
    const originalTitle = document.title;
    const alertLabel = `Incoming call from ${callerInfo.name}`;
    let flip = false;
    const titleTimer = window.setInterval(() => {
      if (document.hidden) {
        flip = !flip;
        document.title = flip ? alertLabel : originalTitle;
      } else {
        document.title = originalTitle;
      }
    }, 1000);
    if (document.hidden && typeof Notification !== 'undefined' && Notification.permission === 'granted') {
      try {
        new Notification(alertLabel, {
          body: activeIncoming.callType === 'VIDEO' ? 'CircleUp video call' : 'CircleUp audio call',
        });
      } catch {
        // ignore notification errors
      }
    }
    return () => {
      window.clearInterval(titleTimer);
      document.title = originalTitle;
    };
  }, [activeIncoming, callerInfo.name]);

  // Client-side ring expiry cutoff -> show Missed call toast with Call back
  useEffect(() => {
    if (!activeIncoming || !activeIncoming.ringExpiresAt) return undefined;
    const expiresMs = Date.parse(activeIncoming.ringExpiresAt);
    if (!Number.isFinite(expiresMs)) return undefined;
    const remainingMs = Math.max(0, expiresMs - Date.now());
    const expiredCall = activeIncoming;
    const timer = window.setTimeout(() => {
      ringtoneRef.current.stop();
      setIncomingCalls((prev) => prev.filter((item) => item.callId !== expiredCall.callId));
      setMissedCall({ call: expiredCall, name: callerInfo.name });
      setError(null);
    }, remainingMs);
    return () => window.clearTimeout(timer);
  }, [activeIncoming, callerInfo.name]);

  // Recover active invitations + subscribe to SSE stream
  useEffect(() => {
    if (!isAuthenticated || !currentUserId) return undefined;

    let cancelled = false;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let controller: AbortController | null = null;
    const ringtone = ringtoneRef.current;

    function upsertIncoming(call: IncomingCallResponse) {
      if (call.callerUserId.toLowerCase() === currentUserId || isExpired(call)) return;
      setMissedCall(null);
      setIsMuted(false);
      setIncomingCalls((prev) =>
        prev.some((existing) => existing.callId === call.callId) ? prev : [call, ...prev],
      );
    }

    function removeCall(callId: string) {
      setIncomingCalls((prev) => prev.filter((item) => item.callId !== callId));
    }

    async function recoverIncoming() {
      try {
        const list = await callsApi.getIncomingCalls();
        if (!cancelled) {
          const nowMs = Date.now();
          setIncomingCalls(
            list.filter((c) => c.callerUserId.toLowerCase() !== currentUserId && !isExpired(c, nowMs)),
          );
        }
      } catch {
        // fail-open
      }
    }

    async function connectSse() {
      const token = tokenStorage.getAccessToken();
      if (!token || cancelled) return;
      controller = new AbortController();
      try {
        const response = await fetch('/api/calls/events', {
          method: 'GET',
          headers: { Accept: 'text/event-stream', Authorization: `Bearer ${token}` },
          signal: controller.signal,
        });
        if (!response.ok || !response.body) throw new Error(`SSE ${response.status}`);
        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        while (!cancelled) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          buffer = parseSseChunk(buffer, (eventName, rawData) => {
            try {
              const payload = JSON.parse(rawData) as Record<string, unknown>;
              if (eventName === 'CALL_INCOMING' && typeof payload.callId === 'string') {
                upsertIncoming(payload as unknown as IncomingCallResponse);
              } else if (
                (eventName === 'CALL_ENDED' || eventName === 'CALL_EXPIRED') &&
                typeof payload.callId === 'string'
              ) {
                removeCall(payload.callId);
              }
              if (
                eventName === 'CALL_ENDED' ||
                eventName === 'CALL_EXPIRED' ||
                eventName === 'CALL_PARTICIPANT_UPDATED'
              ) {
                window.dispatchEvent(
                  new CustomEvent('circleup:call-event', { detail: { eventName, payload } }),
                );
              }
            } catch {
              // ignore keepalive frames
            }
          });
        }
      } catch {
        // reconnect below
      }
      if (!cancelled) {
        reconnectTimer = setTimeout(() => {
          void recoverIncoming();
          void connectSse();
        }, 3000);
      }
    }

    void recoverIncoming();
    void connectSse();

    return () => {
      cancelled = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      controller?.abort();
      ringtone.stop();
    };
  }, [isAuthenticated, currentUserId]);

  async function handleAccept(callId: string, options?: { withoutVideo?: boolean }) {
    if (acceptInFlightRef.current === callId) return;
    acceptInFlightRef.current = callId;
    setIsBusy(true);
    setError(null);
    ringtoneRef.current.stop();
    const acceptedGroupName =
      incomingCalls.find((item) => item.callId === callId)?.groupName ?? null;
    try {
      const joinResp = await callsApi.acceptCall(callId);
      setIncomingCalls((prev) => prev.filter((item) => item.callId !== callId));
      const navState: AcceptedCallNavigationState = {
        acceptedCall: joinResp,
        acceptedGroupName,
        acceptedNonce: Date.now(),
        returnTo: `${window.location.pathname}${window.location.search}`,
        acceptWithoutVideo: options?.withoutVideo,
      };
      navigate('/calls', { state: navState });
    } catch (err) {
      const status = getHttpStatus(err);
      if (status === 409 || status === 404 || status === 410) {
        try {
          const fresh = await callsApi.getIncomingCalls();
          const nowMs = Date.now();
          setIncomingCalls(
            fresh.filter(
              (c) =>
                c.callId !== callId &&
                c.callerUserId.toLowerCase() !== currentUserId &&
                !isExpired(c, nowMs),
            ),
          );
        } catch {
          setIncomingCalls((prev) => prev.filter((item) => item.callId !== callId));
        }
        setError(null);
      } else {
        setError('Unable to accept call. Please check your connection and try again.');
      }
    } finally {
      acceptInFlightRef.current = null;
      setIsBusy(false);
    }
  }

  async function handleDecline(callId: string) {
    setIsBusy(true);
    setError(null);
    ringtoneRef.current.stop();
    try {
      await callsApi.declineCall(callId);
      setIncomingCalls((prev) => prev.filter((item) => item.callId !== callId));
    } catch {
      setError('Unable to decline call. Please try again.');
    } finally {
      setIsBusy(false);
    }
  }

  async function handleQuickMessage(callId: string, text: string) {
    const target = incomingCalls.find((c) => c.callId === callId);
    await handleDecline(callId);
    if (!target) return;
    try {
      const conv = target.groupId
        ? await chatApi.createOrGetGroup(target.groupId)
        : await chatApi.createOrGetDirect(target.callerUserId);
      await chatApi.sendMessage(conv.conversationId, text);
    } catch {
      // silent fail-open if chat unavailable
    }
  }

  async function handleCallBack() {
    if (!missedCall) return;
    const mc = missedCall.call;
    setMissedCall(null);
    try {
      const resp = mc.groupId
        ? await callsApi.startCall({ groupId: mc.groupId, callType: mc.callType })
        : await callsApi.startCall({ recipientUserId: mc.callerUserId, callType: mc.callType });
      if (resp.livekitToken) {
        navigate('/calls', {
          state: {
            acceptedCall: resp,
            acceptedGroupName: mc.groupName ?? missedCall.name,
            acceptedNonce: Date.now(),
            returnTo: `${window.location.pathname}${window.location.search}`,
          } satisfies AcceptedCallNavigationState,
        });
      }
    } catch {
      // ignore call back failure
    }
  }

  if (!activeIncoming && missedCall) {
    return (
      <div className="cu-missed-toast" role="status">
        <span>Missed call from <strong>{missedCall.name}</strong></span>
        <div style={{ display: 'flex', gap: '0.4rem' }}>
          <button type="button" className="cu-btn cu-btn--primary cu-btn--sm" onClick={() => void handleCallBack()}>
            Call back
          </button>
          <button type="button" className="cu-btn cu-btn--secondary cu-btn--sm" onClick={() => setMissedCall(null)}>
            Dismiss
          </button>
        </div>
      </div>
    );
  }

  if (!activeIncoming) return null;

  const isAlreadyOnCallScreen = location.pathname === '/calls';

  return (
    <IncomingCallOverlay
      call={activeIncoming}
      caller={callerInfo}
      waitingCount={waitingCount}
      isBusy={isBusy}
      isMuted={isMuted}
      compactBanner={isAlreadyOnCallScreen}
      error={error}
      onToggleMute={() => setIsMuted((m) => !m)}
      onAccept={(id, opts) => void handleAccept(id, opts)}
      onDecline={(id) => void handleDecline(id)}
      onQuickMessage={(id, text) => void handleQuickMessage(id, text)}
    />
  );
}
