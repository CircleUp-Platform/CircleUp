import { useCallback, useEffect, useState } from 'react';
import { callsApi } from '../../calls/api/callsApi';
import { formatCallDuration, useActiveCall } from '../../calls/context/ActiveCallContext';
import type { CallHistoryItem, CallType } from '../../calls/types';
import { friendsApi } from '../../friends/api/friendsApi';
import type { FriendSummary } from '../../friends/types';
import { groupsApi } from '../../groups/api/groupsApi';
import type { GroupSummary } from '../../groups/types';

function formatCallDateTime(iso: string): { date: string; time: string } {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return { date: '', time: '' };
  const today = new Date();
  const isToday = d.toDateString() === today.toDateString();
  const date = isToday
    ? 'Today'
    : d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  const time = d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  return { date, time };
}

function getInitials(name: string): string {
  const clean = name.trim();
  const parts = clean.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  return clean.slice(0, 2).toUpperCase() || 'U';
}

export function CallsHistoryPanel({
  currentUserId,
  onMissedCountChange,
  onSelectConversation,
}: {
  currentUserId: string;
  onMissedCountChange: (count: number) => void;
  onSelectConversation: (item: CallHistoryItem) => void;
}) {
  const { joinWithResponse } = useActiveCall();
  const [items, setItems] = useState<CallHistoryItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(0);
  const [hasNext, setHasNext] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busyCallKey, setBusyCallKey] = useState<string | null>(null);

  // "New call" picker modal
  const [pickerOpen, setPickerOpen] = useState(false);
  const [friends, setFriends] = useState<FriendSummary[]>([]);
  const [groups, setGroups] = useState<GroupSummary[]>([]);
  const [pickerLoading, setPickerLoading] = useState(false);

  const [ringingCallIds, setRingingCallIds] = useState<Set<string>>(new Set());

  const loadPage = useCallback(
    async (nextPage: number, append: boolean) => {
      if (append) setLoadingMore(true);
      else setLoading(true);
      setError(null);
      try {
        const [res, incoming] = await Promise.all([
          callsApi.getCallHistory(nextPage, 20),
          callsApi.getIncomingCalls().catch(() => []),
        ]);
        setRingingCallIds(new Set(incoming.map((c) => c.callId)));
        setItems((prev) => (append ? [...prev, ...res.items] : res.items));
        setPage(res.page);
        setHasNext(res.hasNext);
        onMissedCountChange(res.missedCount);
      } catch {
        setError('Unable to load call history right now.');
      } finally {
        setLoading(false);
        setLoadingMore(false);
      }
    },
    [onMissedCountChange],
  );

  useEffect(() => {
    const t = window.setTimeout(() => {
      void loadPage(0, false);
    }, 0);
    return () => window.clearTimeout(t);
  }, [loadPage]);

  async function openNewCallPicker() {
    setPickerOpen(true);
    setPickerLoading(true);
    try {
      const [fl, gl] = await Promise.all([
        friendsApi.listFriends(0, 50).catch(() => []),
        currentUserId ? groupsApi.listGroupsForMember(currentUserId).catch(() => []) : Promise.resolve([]),
      ]);
      setFriends(fl);
      setGroups(gl.filter((g) => g.status !== 'ARCHIVED' && !g.archivedAt));
    } finally {
      setPickerLoading(false);
    }
  }

  async function handleCallBack(item: CallHistoryItem) {
    setBusyCallKey(item.callId);
    setError(null);
    try {
      if (item.status === 'ACTIVE') {
        const joined = await callsApi.joinCall(item.callId);
        await joinWithResponse(joined, { video: item.callType === 'VIDEO', title: item.counterpartName });
      } else if (item.groupId) {
        const started = await callsApi.startCall({
          groupId: item.groupId,
          callType: item.callType,
          conversationId: item.conversationId,
        });
        await joinWithResponse(started, { video: item.callType === 'VIDEO', title: item.counterpartName });
      } else if (item.counterpartUserId) {
        const started = await callsApi.startCall({
          recipientUserId: item.counterpartUserId,
          callType: item.callType,
          conversationId: item.conversationId,
        });
        await joinWithResponse(started, { video: item.callType === 'VIDEO', title: item.counterpartName });
      }
      void loadPage(0, false);
    } catch {
      setError('Could not start or join this call.');
    } finally {
      setBusyCallKey(null);
    }
  }

  async function handleStartDirect(userId: string, callType: CallType) {
    setPickerOpen(false);
    try {
      const started = await callsApi.startCall({ recipientUserId: userId, callType });
      await joinWithResponse(started, { video: callType === 'VIDEO' });
      void loadPage(0, false);
    } catch {
      setError('Could not start call.');
    }
  }

  async function handleStartGroup(groupId: string, callType: CallType) {
    setPickerOpen(false);
    try {
      const started = await callsApi.startCall({ groupId, callType });
      await joinWithResponse(started, { video: callType === 'VIDEO' });
      void loadPage(0, false);
    } catch {
      setError('Could not start group call.');
    }
  }

  // Show "Ongoing call · Join" ONLY for active calls that are NOT currently ringing for me
  // (ringing calls display the full-screen IncomingCallOverlay popup instead).
  const activeItems = items.filter((i) => i.status === 'ACTIVE' && !ringingCallIds.has(i.callId));

  return (
    <div className="cu-chat-calls">
      <div className="cu-chat-calls__head">
        <button
          type="button"
          className="cu-btn cu-btn--primary cu-btn--sm"
          style={{ width: '100%' }}
          onClick={() => void openNewCallPicker()}
        >
          + New call
        </button>
      </div>

      {/* Ongoing call banner ONLY when a call is truly ACTIVE */}
      {activeItems.length > 0 && (
        <div className="cu-chat-calls__ongoing" role="region" aria-label="Ongoing call">
          <span>Ongoing call · {activeItems[0].counterpartName}</span>
          <button
            type="button"
            className="cu-btn cu-btn--primary cu-btn--sm"
            disabled={busyCallKey === activeItems[0].callId}
            onClick={() => void handleCallBack(activeItems[0])}
          >
            Join
          </button>
        </div>
      )}

      {error && (
        <p className="cu-chat-calls__error">
          {error}{' '}
          <button type="button" onClick={() => void loadPage(0, false)}>
            Retry
          </button>
        </p>
      )}

      {loading ? (
        <div className="cu-chat-calls__skeletons" aria-hidden="true">
          {[1, 2, 3, 4, 5].map((i) => (
            <div key={i} className="cu-chat-calls__skeleton-row" />
          ))}
        </div>
      ) : items.length === 0 ? (
        <p className="cu-chat-calls__empty">No recent calls yet.</p>
      ) : (
        <div className="cu-chat-calls__list">
          {items.map((item) => {
            const { date, time } = formatCallDateTime(item.startedAt);
            const isMissed = item.direction === 'MISSED';
            const arrow =
              item.direction === 'OUTGOING' ? '↗' : isMissed ? '↙' : '↘';
            return (
              <div
                key={item.callId}
                className="cu-chat-calls__row"
                role="button"
                tabIndex={0}
                onClick={() => onSelectConversation(item)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onSelectConversation(item);
                  }
                }}
              >
                <div className="cu-chat-calls__avatar">
                  {item.counterpartAvatarUrl ? (
                    <img src={item.counterpartAvatarUrl} alt={item.counterpartName} />
                  ) : (
                    <span>{getInitials(item.counterpartName)}</span>
                  )}
                </div>
                <div className="cu-chat-calls__meta">
                  <span className={`cu-chat-calls__name${isMissed ? ' cu-chat-calls__name--missed' : ''}`}>
                    {item.counterpartName}
                  </span>
                  <span className="cu-chat-calls__sub">
                    <span className={isMissed ? 'cu-chat-calls__missed-arrow' : ''}>{arrow}</span>{' '}
                    {isMissed ? 'Missed' : item.direction === 'OUTGOING' ? 'Outgoing' : 'Incoming'}
                    {' · '}
                    {date}, {time}
                    {item.durationSeconds > 0 ? ` · ${formatCallDuration(item.durationSeconds)}` : ''}
                  </span>
                </div>
                <button
                  type="button"
                  className="cu-chat-calls__callback"
                  title={item.status === 'ACTIVE' ? 'Join call' : `Call back (${item.callType.toLowerCase()})`}
                  aria-label={`Call back ${item.counterpartName}`}
                  disabled={busyCallKey === item.callId}
                  onClick={(e) => {
                    e.stopPropagation();
                    void handleCallBack(item);
                  }}
                >
                  {item.callType === 'VIDEO' ? (
                    <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><polygon points="23 7 16 12 23 17 23 7" /><rect x="1" y="5" width="15" height="14" rx="2" /></svg>
                  ) : (
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z" /></svg>
                  )}
                </button>
              </div>
            );
          })}
          {hasNext && (
            <button
              type="button"
              className="cu-btn cu-btn--secondary cu-btn--sm"
              style={{ margin: '0.5rem' }}
              disabled={loadingMore}
              onClick={() => void loadPage(page + 1, true)}
            >
              {loadingMore ? 'Loading...' : 'Load more'}
            </button>
          )}
        </div>
      )}

      {pickerOpen && (
        <div
          className="cu-fmodal-backdrop"
          role="presentation"
          onClick={(e) => {
            if (e.target === e.currentTarget) setPickerOpen(false);
          }}
        >
          <div className="cu-fmodal" role="dialog" aria-modal="true" aria-label="New call">
            <div className="cu-fmodal__header">
              <h3 className="cu-fmodal__title">New call</h3>
              <button type="button" className="cu-fmodal__close" onClick={() => setPickerOpen(false)} aria-label="Close">
                ×
              </button>
            </div>
            <div className="cu-fmodal__body" style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
              {pickerLoading ? (
                <div className="cu-chat-calls__skeleton-row" />
              ) : (
                <>
                  {friends.length > 0 && (
                    <div>
                      <strong style={{ fontSize: '0.8rem', opacity: 0.7 }}>Friends</strong>
                      {friends.map((f) => (
                        <div key={f.userId} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '0.35rem 0' }}>
                          <span>{f.fullName || 'CircleUp Member'}</span>
                          <div style={{ display: 'flex', gap: '0.35rem' }}>
                            <button type="button" className="cu-btn cu-btn--secondary cu-btn--sm" onClick={() => void handleStartDirect(f.userId, 'AUDIO')}>Audio</button>
                            <button type="button" className="cu-btn cu-btn--primary cu-btn--sm" onClick={() => void handleStartDirect(f.userId, 'VIDEO')}>Video</button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                  {groups.length > 0 && (
                    <div>
                      <strong style={{ fontSize: '0.8rem', opacity: 0.7 }}>Groups</strong>
                      {groups.map((g) => (
                        <div key={g.groupId} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '0.35rem 0' }}>
                          <span>{g.name}</span>
                          <div style={{ display: 'flex', gap: '0.35rem' }}>
                            <button type="button" className="cu-btn cu-btn--secondary cu-btn--sm" onClick={() => void handleStartGroup(g.groupId, 'AUDIO')}>Audio</button>
                            <button type="button" className="cu-btn cu-btn--primary cu-btn--sm" onClick={() => void handleStartGroup(g.groupId, 'VIDEO')}>Video</button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
