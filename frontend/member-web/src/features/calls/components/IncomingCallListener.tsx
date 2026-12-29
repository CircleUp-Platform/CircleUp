import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../../../app/providers/authContext';
import { tokenStorage } from '../../../shared/auth/tokenStorage';
import { callsApi } from '../api/callsApi';
import type { CallJoinResponse, IncomingCallResponse } from '../types';
import { createRingtoneController } from '../utils/ringtone';
import { IncomingCallOverlay } from './IncomingCallOverlay';

export interface AcceptedCallNavigationState {
  acceptedCall: CallJoinResponse;
  acceptedGroupName: string | null;
  acceptedNonce: number;
  returnTo?: string;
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
  if (!call.ringExpiresAt) {
    return false;
  }
  const expiresMs = Date.parse(call.ringExpiresAt);
  return Number.isFinite(expiresMs) && expiresMs <= nowMs;
}

function getHttpStatus(error: unknown): number | undefined {
  if (typeof error === 'object' && error !== null && 'response' in error) {
    const resp = (error as { response?: { status?: unknown } }).response;
    if (resp && typeof resp.status === 'number') {
      return resp.status;
    }
  }
  return undefined;
}

export function IncomingCallListener() {
  const { isAuthenticated, user } = useAuth();
  const navigate = useNavigate();
  const [incomingCalls, setIncomingCalls] = useState<IncomingCallResponse[]>([]);
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ringtoneRef = useRef(createRingtoneController());
  const acceptInFlightRef = useRef<string | null>(null);

  const currentUserId = user?.id?.toLowerCase() ?? '';
  const visibleIncoming = incomingCalls.filter(
    (c) => c.callerUserId.toLowerCase() !== currentUserId && !isExpired(c),
  );
  const activeIncoming = visibleIncoming[0];
  const waitingCount = Math.max(0, visibleIncoming.length - 1);

  // Sync ringtone cleanly with visible incoming call
  useEffect(() => {
    const ringtone = ringtoneRef.current;
    if (activeIncoming) {
      ringtone.start();
    } else {
      ringtone.stop();
    }
    return () => ringtone.stop();
  }, [activeIncoming]);

  // Client-side ring expiry cutoff based on persisted ringExpiresAt so missed SSE expiry
  // events never leave a stale overlay or ringtone playing offline.
  useEffect(() => {
    if (!activeIncoming || !activeIncoming.ringExpiresAt) {
      return;
    }
    const expiresMs = Date.parse(activeIncoming.ringExpiresAt);
    if (!Number.isFinite(expiresMs)) {
      return;
    }
    const remainingMs = Math.max(0, expiresMs - Date.now());
    const expiredCallId = activeIncoming.callId;
    const timer = setTimeout(() => {
      ringtoneRef.current.stop();
      setIncomingCalls((prev) => prev.filter((item) => item.callId !== expiredCallId));
      setError(null);
      void callsApi
        .getIncomingCalls()
        .then((list) => {
          const nowMs = Date.now();
          setIncomingCalls(
            list.filter((c) => c.callerUserId.toLowerCase() !== currentUserId && !isExpired(c, nowMs)),
          );
        })
        .catch(() => {
          // Offline; expired call already dismissed locally
        });
    }, remainingMs);

    return () => clearTimeout(timer);
  }, [activeIncoming, currentUserId]);

  // Recover active invitations from authoritative PostgreSQL + subscribe to SSE stream
  useEffect(() => {
    if (!isAuthenticated || !currentUserId) {
      return;
    }

    let cancelled = false;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let controller: AbortController | null = null;
    const ringtone = ringtoneRef.current;

    function upsertIncoming(call: IncomingCallResponse) {
      if (call.callerUserId.toLowerCase() === currentUserId || isExpired(call)) {
        return;
      }
      setIncomingCalls((prev) =>
        prev.some((existing) => existing.callId === call.callId)
          ? prev
          : [call, ...prev],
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
        // Silent fail-open; SSE or next reconnect will recover
      }
    }

    async function connectSse() {
      const token = tokenStorage.getAccessToken();
      if (!token || cancelled) {
        return;
      }
      controller = new AbortController();
      try {
        const response = await fetch('/api/calls/events', {
          method: 'GET',
          headers: {
            Accept: 'text/event-stream',
            Authorization: `Bearer ${token}`,
          },
          signal: controller.signal,
        });
        if (!response.ok || !response.body) {
          throw new Error(`SSE stream returned ${response.status}`);
        }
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
                  new CustomEvent('circleup:call-event', {
                    detail: { eventName, payload },
                  }),
                );
              }
            } catch {
              // Ignore non-JSON keepalive/connected frames
            }
          });
        }
      } catch {
        // Reconnect below if still mounted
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

  if (!activeIncoming) {
    return null;
  }

  async function handleAccept(callId: string) {
    if (acceptInFlightRef.current === callId) {
      return;
    }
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
      };
      navigate('/calls', { state: navState });
    } catch (err) {
      const status = getHttpStatus(err);
      if (status === 409 || status === 404 || status === 410) {
        // Stale/expired/ended invitation: refresh authoritative state and dismiss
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
      // Do NOT silently hide the overlay while backend state may still be RINGING.
      setError('Unable to decline call. Please try again.');
    } finally {
      setIsBusy(false);
    }
  }

  return (
    <IncomingCallOverlay
      call={activeIncoming}
      waitingCount={waitingCount}
      isBusy={isBusy}
      error={error}
      onAccept={(id) => {
        void handleAccept(id);
      }}
      onDecline={(id) => {
        void handleDecline(id);
      }}
    />
  );
}
