import { useState } from 'react';
import { httpClient } from '../../../shared/api/httpClient';
import { eventApi } from '../../events/api/eventApi';
import { locationApi } from '../../location/api/locationApi';
import type { RemoteMediaState } from '../context/ActiveCallContext';

type PlanTab = 'expense' | 'event' | 'location';

export function PlanTogetherPanel({
  groupId,
  currentUserId,
  participants,
  onClose,
}: {
  groupId: string | null;
  currentUserId: string;
  participants: RemoteMediaState[];
  onClose: () => void;
}) {
  const [tab, setTab] = useState<PlanTab>('expense');
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Expense form
  const [expDesc, setExpDesc] = useState('');
  const [expAmount, setExpAmount] = useState('');

  // Event form
  const [evtTitle, setEvtTitle] = useState('');
  const [evtStart, setEvtStart] = useState('');
  const [evtLocation, setEvtLocation] = useState('');

  // Preselected call participants (self + remote participants)
  const preselectedIds = Array.from(
    new Set([currentUserId, ...participants.map((p) => p.identity)].filter(Boolean)),
  );

  async function submitExpense(e: React.FormEvent) {
    e.preventDefault();
    if (!groupId) {
      setError('Expenses require a group call.');
      return;
    }
    const total = Number(expAmount);
    if (!expDesc.trim() || !Number.isFinite(total) || total <= 0) {
      setError('Enter a description and positive amount.');
      return;
    }
    setBusy(true);
    setError(null);
    setFeedback(null);
    try {
      await httpClient.post('/expenses', {
        groupId,
        description: expDesc.trim(),
        totalAmount: total,
        splitType: 'EQUAL',
        paidByUserId: currentUserId,
        expenseDate: new Date().toISOString().slice(0, 10),
        participants: preselectedIds.map((userId) => ({ userId })),
      });
      setExpDesc('');
      setExpAmount('');
      setFeedback(`Split expense created for ${preselectedIds.length} participants.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create expense.');
    } finally {
      setBusy(false);
    }
  }

  async function submitEvent(e: React.FormEvent) {
    e.preventDefault();
    if (!groupId) {
      setError('Events require a group call.');
      return;
    }
    if (!evtTitle.trim() || !evtStart) {
      setError('Enter an event title and date/time.');
      return;
    }
    setBusy(true);
    setError(null);
    setFeedback(null);
    try {
      const startIso = new Date(evtStart).toISOString();
      await eventApi.create({
        groupId,
        title: evtTitle.trim(),
        startTime: startIso,
        location: evtLocation.trim() || undefined,
      });
      setEvtTitle('');
      setEvtStart('');
      setEvtLocation('');
      setFeedback('Event created for the group.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create event.');
    } finally {
      setBusy(false);
    }
  }

  async function dropLocationPin() {
    if (!groupId) {
      setError('Location pins require a group call.');
      return;
    }
    if (!navigator.geolocation) {
      setError('Geolocation is not supported in this browser.');
      return;
    }
    setBusy(true);
    setError(null);
    setFeedback(null);
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        try {
          await locationApi.startOrRenewSession(groupId, 30);
          await locationApi.updateCoordinate(
            groupId,
            pos.coords.latitude,
            pos.coords.longitude,
            pos.coords.accuracy || 0,
          );
          setFeedback('Location pin shared with the group for 30 minutes.');
        } catch (err) {
          setError(err instanceof Error ? err.message : 'Could not share location pin.');
        } finally {
          setBusy(false);
        }
      },
      () => {
        setError('Location permission denied.');
        setBusy(false);
      },
      { timeout: 10000 },
    );
  }

  return (
    <aside className="cu-plan-panel" role="dialog" aria-label="Plan together">
      <div className="cu-plan-panel__header">
        <h3>Plan together</h3>
        <button type="button" className="cu-plan-panel__close" onClick={onClose} aria-label="Close panel">
          ×
        </button>
      </div>

      <div className="cu-plan-panel__tabs" role="tablist">
        {(['expense', 'event', 'location'] as PlanTab[]).map((t) => (
          <button
            key={t}
            type="button"
            role="tab"
            aria-selected={tab === t}
            className={`cu-plan-panel__tab${tab === t ? ' cu-plan-panel__tab--active' : ''}`}
            onClick={() => {
              setTab(t);
              setError(null);
              setFeedback(null);
            }}
          >
            {t === 'expense' ? 'Expense' : t === 'event' ? 'Event' : 'Location'}
          </button>
        ))}
      </div>

      <div className="cu-plan-panel__body">
        {!groupId && (
          <p className="cu-plan-panel__note">
            Plan together actions are available in group calls.
          </p>
        )}
        {error && <p className="cu-plan-panel__error">{error}</p>}
        {feedback && <p className="cu-plan-panel__success">{feedback}</p>}

        {tab === 'expense' && (
          <form className="cu-plan-panel__form" onSubmit={(e) => void submitExpense(e)}>
            <p className="cu-plan-panel__note">
              Preselected: {preselectedIds.length} call {preselectedIds.length === 1 ? 'participant' : 'participants'} (equal split).
            </p>
            <input
              type="text"
              placeholder="What was it for?"
              value={expDesc}
              onChange={(e) => setExpDesc(e.target.value)}
            />
            <input
              type="number"
              step="0.01"
              min="0.01"
              placeholder="Total amount"
              value={expAmount}
              onChange={(e) => setExpAmount(e.target.value)}
            />
            <button type="submit" className="cu-btn cu-btn--primary cu-btn--sm" disabled={busy || !groupId}>
              {busy ? 'Saving...' : 'Split expense'}
            </button>
          </form>
        )}

        {tab === 'event' && (
          <form className="cu-plan-panel__form" onSubmit={(e) => void submitEvent(e)}>
            <input
              type="text"
              placeholder="Event title"
              value={evtTitle}
              onChange={(e) => setEvtTitle(e.target.value)}
            />
            <input
              type="datetime-local"
              value={evtStart}
              onChange={(e) => setEvtStart(e.target.value)}
            />
            <input
              type="text"
              placeholder="Location (optional)"
              value={evtLocation}
              onChange={(e) => setEvtLocation(e.target.value)}
            />
            <button type="submit" className="cu-btn cu-btn--primary cu-btn--sm" disabled={busy || !groupId}>
              {busy ? 'Creating...' : 'Create event'}
            </button>
          </form>
        )}

        {tab === 'location' && (
          <div className="cu-plan-panel__form">
            <p className="cu-plan-panel__note">
              Share your current location pin with this group for 30 minutes.
            </p>
            <button
              type="button"
              className="cu-btn cu-btn--primary cu-btn--sm"
              disabled={busy || !groupId}
              onClick={() => void dropLocationPin()}
            >
              {busy ? 'Sharing...' : 'Drop location pin'}
            </button>
          </div>
        )}
      </div>
    </aside>
  );
}
