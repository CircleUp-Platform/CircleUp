import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { eventApi } from '../api/eventApi';

interface ReminderItem {
  id: string;
  offsetMinutes: number;
  scheduledFor: string;
  status: 'PENDING' | 'SENT' | 'CANCELLED' | 'FAILED';
  sentAt: string | null;
}

interface EventCallItem {
  id: string;
  status: 'ACTIVE' | 'ENDED';
  callType: 'AUDIO' | 'VIDEO';
}

export function EventReminderAndCallPanel({
  eventId,
  groupId,
  isCancelled,
}: {
  eventId: string;
  groupId: string;
  isCancelled: boolean;
}) {
  const navigate = useNavigate();
  const [reminders, setReminders] = useState<ReminderItem[]>([]);
  const [eventCall, setEventCall] = useState<EventCallItem | null>(null);
  const [callUnavailable, setCallUnavailable] = useState(false);
  const [startingCall, setStartingCall] = useState(false);
  const [callError, setCallError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    if (typeof eventApi.listReminders === 'function') {
      eventApi
        .listReminders(eventId)
        .then((rows) => {
          if (!cancelled && Array.isArray(rows)) {
            setReminders(rows);
          }
        })
        .catch(() => {
          // Non-blocking: reminder info is supplemental
        });
    }
    if (typeof eventApi.getEventCall === 'function') {
      eventApi
        .getEventCall(groupId, eventId)
        .then((call) => {
          if (!cancelled) {
            setEventCall(call ?? null);
            setCallUnavailable(false);
          }
        })
        .catch(() => {
          if (!cancelled) {
            setCallUnavailable(true);
          }
        });
    }
    return () => {
      cancelled = true;
    };
  }, [eventId, groupId]);

  async function handleStartOrJoin() {
    setCallError(null);
    if (eventCall?.status === 'ACTIVE') {
      navigate('/chat?tab=calls', { state: { groupId, eventId, callId: eventCall.id } });
      return;
    }
    setStartingCall(true);
    try {
      const started = await eventApi.startEventCall(groupId, eventId, 'VIDEO');
      navigate('/chat?tab=calls', { state: { groupId, eventId, callId: started.session.id } });
    } catch {
      setCallError('Unable to start event call right now. An active call may already exist or calling is unavailable.');
    } finally {
      setStartingCall(false);
    }
  }

  return (
    <div style={{ marginTop: '0.75rem', padding: '0.75rem', border: '1px solid var(--cu-border, #e5e7eb)', borderRadius: '0.5rem' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
        <div>
          <strong>Reminder &amp; Event Call</strong>
          <div className="cu-muted" style={{ fontSize: '0.85rem' }}>
            {reminders.length > 0
              ? `Reminder: ${reminders[0].offsetMinutes} min before start (${reminders[0].status})`
              : 'No scheduled reminder'}
            {' · '}
            Call:{' '}
            {callUnavailable
              ? 'Unavailable'
              : eventCall
                ? eventCall.status
                : 'Not started'}
          </div>
        </div>
        {!isCancelled && !callUnavailable && (
          <button
            type="button"
            className={eventCall?.status === 'ACTIVE' ? 'cu-btn cu-btn--primary cu-btn--sm' : 'cu-btn cu-btn--sm'}
            disabled={startingCall}
            onClick={() => void handleStartOrJoin()}
          >
            {startingCall
              ? 'Starting...'
              : eventCall?.status === 'ACTIVE'
                ? 'Join Active Call'
                : 'Start Event Call'}
          </button>
        )}
      </div>
      {callError && (
        <p className="cu-field-error" role="alert" style={{ marginTop: '0.5rem' }}>
          {callError}
        </p>
      )}
    </div>
  );
}
