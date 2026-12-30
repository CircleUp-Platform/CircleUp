import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../../../app/providers/authContext';
import { normalizeApiError } from '../../../shared/api/apiError';
import { EmptyState } from '../../../shared/components/EmptyState';
import { PageHeader } from '../../../shared/components/PageHeader';
import { StatusNotice } from '../../../shared/components/StatusNotice';
import { groupsApi } from '../../groups/api/groupsApi';
import type { GroupSummary } from '../../groups/types';
import { callsApi } from '../api/callsApi';
import { ActiveCallStage } from '../components/ActiveCallStage';
import type { AcceptedCallNavigationState } from '../components/IncomingCallListener';
import { formatCallDuration, useActiveCall } from '../context/ActiveCallContext';
import type { CallJoinResponse, CallSessionResponse, CallType } from '../types';
import '../styles/calls.css';

interface DirectCallNavState {
  activeCall?: CallJoinResponse;
  returnToChatId?: string;
}

export function CallsPage() {
  const { user } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const {
    activeCall,
    isMinimized,
    setMinimized,
    isConnecting,
    error: callError,
    mediaWarning,
    statusMessage,
    clearError,
    joinWithResponse,
    endCallForEveryone,
  } = useActiveCall();

  const [groups, setGroups] = useState<GroupSummary[]>([]);
  const [selectedGroupId, setSelectedGroupId] = useState('');
  const [calls, setCalls] = useState<CallSessionResponse[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeGroupNameOverride, setActiveGroupNameOverride] = useState<string | null>(null);
  const [renderNow] = useState(() => Date.now());
  const consumedNonceRef = useRef<number | null>(null);
  const consumedDirectIdRef = useRef<string | null>(null);

  const loadGroupCalls = useCallback(async (groupId: string) => {
    if (!groupId) {
      setCalls([]);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const list = await callsApi.listGroupCalls(groupId);
      setCalls(list);
    } catch (err) {
      setError(normalizeApiError(err).message);
    } finally {
      setLoading(false);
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
        if (list.length > 0) setSelectedGroupId((prev) => prev || list[0].groupId);
      })
      .catch((err) => {
        if (!cancelled) setError(normalizeApiError(err).message);
      });
    return () => {
      cancelled = true;
    };
  }, [user?.id]);

  useEffect(() => {
    if (!selectedGroupId) return;
    const t = window.setTimeout(() => {
      void loadGroupCalls(selectedGroupId);
    }, 0);
    return () => window.clearTimeout(t);
  }, [selectedGroupId, loadGroupCalls]);

  // Accept incoming call navigation state
  useEffect(() => {
    const navState = location.state as (AcceptedCallNavigationState & DirectCallNavState) | null;
    if (!navState) return;

    const t = window.setTimeout(() => {
      if (navState.acceptedCall && typeof navState.acceptedNonce === 'number') {
        if (consumedNonceRef.current === navState.acceptedNonce) return;
        consumedNonceRef.current = navState.acceptedNonce;
        if (navState.acceptedGroupName) setActiveGroupNameOverride(navState.acceptedGroupName);
        if (navState.acceptedCall.call.groupId) setSelectedGroupId(navState.acceptedCall.call.groupId);
        void joinWithResponse(navState.acceptedCall, {
          video: navState.acceptWithoutVideo ? false : navState.acceptedCall.call.callType === 'VIDEO',
          returnTo: navState.returnTo ?? null,
        });
        return;
      }

      if (navState.activeCall && navState.activeCall.call?.id) {
        if (consumedDirectIdRef.current === navState.activeCall.call.id) return;
        consumedDirectIdRef.current = navState.activeCall.call.id;
        void joinWithResponse(navState.activeCall, {
          video: navState.activeCall.call.callType === 'VIDEO',
          returnTo: navState.returnToChatId ? `/chat` : null,
        });
      }
    }, 0);
    return () => window.clearTimeout(t);
  }, [location.state, joinWithResponse]);

  async function handleStartCall(callType: CallType) {
    if (!selectedGroupId) {
      setError('Select a group first.');
      return;
    }
    setError(null);
    clearError();
    try {
      const joined = await callsApi.startCall({ groupId: selectedGroupId, callType });
      await joinWithResponse(joined, { video: callType === 'VIDEO' });
      void loadGroupCalls(selectedGroupId);
    } catch (err) {
      setError(normalizeApiError(err).message);
    }
  }

  async function handleJoinCall(callId: string, callType: CallType) {
    setError(null);
    clearError();
    try {
      const joined = await callsApi.joinCall(callId);
      await joinWithResponse(joined, { video: callType === 'VIDEO' });
    } catch (err) {
      setError(normalizeApiError(err).message);
    }
  }

  const activeGroupName =
    activeGroupNameOverride ||
    groups.find((g) => g.groupId === (activeCall?.groupId || selectedGroupId))?.name ||
    null;

  // Render full-screen redesigned call stage when active and not minimized
  if (activeCall && !isMinimized) {
    return (
      <ActiveCallStage
        groupName={activeGroupName}
        onAddPerson={() => {
          setMinimized(true);
          navigate('/friends');
        }}
      />
    );
  }

  return (
    <div className="cu-calls-page">
      <PageHeader
        title="Calls"
        subtitle="Start or join group audio and video calls powered by LiveKit."
      />

      {(error || callError) && (
        <StatusNotice tone="danger" title="Call error" message={error || callError || ''} />
      )}
      {mediaWarning && <StatusNotice tone="warning" title="Media" message={mediaWarning} />}
      {statusMessage && <StatusNotice tone="neutral" title="Call status" message={statusMessage} />}

      {activeCall && isMinimized && (
        <div className="cu-card" style={{ padding: '0.85rem 1rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
          <span>Active call in progress (minimized)</span>
          <button type="button" className="cu-btn cu-btn--primary cu-btn--sm" onClick={() => setMinimized(false)}>
            Return to full screen
          </button>
        </div>
      )}

      <div className="cu-card" style={{ padding: '1rem', marginBottom: '1rem' }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.75rem', alignItems: 'center' }}>
          <label htmlFor="cu-calls-group-select" style={{ fontWeight: 600 }}>
            Group
          </label>
          <select
            id="cu-calls-group-select"
            className="cu-input"
            style={{ maxWidth: '280px' }}
            value={selectedGroupId}
            onChange={(e) => setSelectedGroupId(e.target.value)}
          >
            {groups.length === 0 && <option value="">No groups available</option>}
            {groups.map((g) => (
              <option key={g.groupId} value={g.groupId}>
                {g.name}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="cu-btn cu-btn--secondary"
            disabled={!selectedGroupId || isConnecting}
            onClick={() => void handleStartCall('AUDIO')}
          >
            Start Audio Call
          </button>
          <button
            type="button"
            className="cu-btn cu-btn--primary"
            disabled={!selectedGroupId || isConnecting}
            onClick={() => void handleStartCall('VIDEO')}
          >
            Start Video Call
          </button>
        </div>
      </div>

      {loading ? (
        <StatusNotice title="Loading calls" message="Fetching call history..." />
      ) : calls.length === 0 ? (
        <EmptyState
          icon={<span aria-hidden="true">📞</span>}
          title="No calls yet"
          description="Start an audio or video call for your selected group."
        />
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
          {calls.map((c) => {
            const isActive = c.status === 'ACTIVE';
            const myParticipant = c.participants?.find((p) => p.userId === user?.id);
            const iDeclined = myParticipant?.status === 'DECLINED';
            const startedMs = new Date(c.startedAt).getTime();
            const endedMs = c.endedAt ? new Date(c.endedAt).getTime() : renderNow;
            const durSec = Math.max(0, Math.floor((endedMs - startedMs) / 1000));
            return (
              <article
                key={c.id}
                className="cu-card"
                style={{
                  padding: '0.85rem 1rem',
                  display: 'flex',
                  flexWrap: 'wrap',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '0.75rem',
                }}
              >
                <div>
                  <strong>{c.callType === 'VIDEO' ? 'Video Call' : 'Audio Call'}</strong>
                  <span style={{ marginLeft: '0.5rem', fontSize: '0.8rem', opacity: 0.75 }}>
                    {isActive ? 'Active now' : `Ended · ${formatCallDuration(durSec)}`}
                  </span>
                </div>
                <div style={{ display: 'flex', gap: '0.5rem' }}>
                  {isActive && !iDeclined && (
                    <>
                      <button
                        type="button"
                        className="cu-btn cu-btn--primary cu-btn--sm"
                        disabled={isConnecting}
                        onClick={() => void handleJoinCall(c.id, c.callType)}
                      >
                        Join Call
                      </button>
                      {c.createdByUserId === user?.id && activeCall?.id === c.id && (
                        <button
                          type="button"
                          className="cu-btn cu-btn--danger cu-btn--sm"
                          onClick={() => void endCallForEveryone()}
                        >
                          End for everyone
                        </button>
                      )}
                    </>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
