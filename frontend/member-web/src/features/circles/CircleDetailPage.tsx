import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useAuth } from '../../app/providers/authContext';
import { StatusNotice } from '../../shared/components/StatusNotice';
import { callsApi } from '../calls/api/callsApi';
import { useActiveCall } from '../calls/context/ActiveCallContext';
import { EventsPage } from '../events';
import { ExpensesPage } from '../expenses';
import { groupsApi } from '../groups/api/groupsApi';
import type { GroupDetails } from '../groups/types';
import { LocationPage } from '../location/pages/LocationPage';
import { MediaAlbumsPage } from '../media/pages/MediaAlbumsPage';
import { coverForGroup } from './CirclesPage';

type CircleTab = 'overview' | 'chat' | 'photos' | 'expenses' | 'events' | 'location';

export function CircleDetailPage() {
  const { groupId = '' } = useParams();
  const { user } = useAuth();
  const navigate = useNavigate();
  const { joinWithResponse } = useActiveCall();

  const [tab, setTab] = useState<CircleTab>('overview');
  const [group, setGroup] = useState<GroupDetails | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!groupId) return;
    let cancelled = false;
    setLoading(true);
    groupsApi
      .getGroupById(groupId)
      .then((g) => {
        if (!cancelled) setGroup(g);
      })
      .catch(() => {
        if (!cancelled) setError('Unable to load this circle.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [groupId]);

  async function startCall(callType: 'AUDIO' | 'VIDEO') {
    if (!groupId) return;
    try {
      const started = await callsApi.startCall({ groupId, callType });
      await joinWithResponse(started, { video: callType === 'VIDEO', title: group?.name ?? 'Circle' });
    } catch {
      setError('Could not start call right now.');
    }
  }

  if (loading) {
    return <div className="cu-skel" style={{ height: '140px', borderRadius: '1rem' }} />;
  }

  if (error || !group) {
    return <StatusNotice tone="danger" title="Circle unavailable" message={error || 'Circle not found.'} />;
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
      <header className="cu-circle-cover" style={{ background: coverForGroup(group.groupId) }}>
        <div>
          <h1 style={{ margin: 0, fontSize: '1.5rem' }}>{group.name}</h1>
          <p style={{ margin: '0.2rem 0 0', opacity: 0.9, fontSize: '0.88rem' }}>
            {group.members.length} {group.members.length === 1 ? 'member' : 'members'}
            {group.description ? ` · ${group.description}` : ''}
          </p>
        </div>
        <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
          <button type="button" className="cu-btn cu-btn--secondary cu-btn--sm" onClick={() => void startCall('AUDIO')}>
            Audio Call
          </button>
          <button type="button" className="cu-btn cu-btn--secondary cu-btn--sm" onClick={() => void startCall('VIDEO')}>
            Video Call
          </button>
        </div>
      </header>

      <div className="cu-circle-tabs" role="tablist" aria-label="Circle sections">
        {(['overview', 'chat', 'photos', 'expenses', 'events', 'location'] as CircleTab[]).map((t) => (
          <button
            key={t}
            type="button"
            role="tab"
            aria-selected={tab === t}
            className={`cu-circle-tab${tab === t ? ' cu-circle-tab--active' : ''}`}
            onClick={() => {
              if (t === 'chat') {
                navigate(`/chat?groupId=${encodeURIComponent(group.groupId)}`);
              } else {
                setTab(t);
              }
            }}
          >
            {t.charAt(0).toUpperCase() + t.slice(1)}
          </button>
        ))}
      </div>

      {tab === 'overview' && (
        <div className="cu-home-grid">
          <div className="cu-card" style={{ padding: '1rem' }}>
            <h3 style={{ margin: '0 0 0.35rem' }}>Members</h3>
            <p style={{ margin: 0, fontSize: '0.88rem', color: 'var(--cu-color-text-muted)' }}>
              {group.members.length} active members in this circle.
            </p>
          </div>
          <div className="cu-card" style={{ padding: '1rem', display: 'flex', gap: '0.5rem', flexWrap: 'wrap', alignItems: 'center' }}>
            <button type="button" className="cu-btn cu-btn--primary cu-btn--sm" onClick={() => navigate(`/chat?groupId=${encodeURIComponent(group.groupId)}`)}>
              Open Chat
            </button>
            <button type="button" className="cu-btn cu-btn--secondary cu-btn--sm" onClick={() => setTab('expenses')}>
              Expenses
            </button>
            <button type="button" className="cu-btn cu-btn--secondary cu-btn--sm" onClick={() => setTab('events')}>
              Events
            </button>
            <button type="button" className="cu-btn cu-btn--secondary cu-btn--sm" onClick={() => setTab('photos')}>
              Photos
            </button>
            <button type="button" className="cu-btn cu-btn--secondary cu-btn--sm" onClick={() => setTab('location')}>
              Location
            </button>
          </div>
        </div>
      )}

      {tab === 'photos' && <MediaAlbumsPage />}
      {tab === 'expenses' && <ExpensesPage />}
      {tab === 'events' && <EventsPage groupId={group.groupId} currentUserId={user?.id} />}
      {tab === 'location' && <LocationPage />}
    </div>
  );
}
