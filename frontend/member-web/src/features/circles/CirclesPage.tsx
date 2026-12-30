import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../../app/providers/authContext';
import { EmptyState } from '../../shared/components/EmptyState';
import { PageHeader } from '../../shared/components/PageHeader';
import { groupsApi } from '../groups/api/groupsApi';
import type { GroupSummary } from '../groups/types';

const COVER_PALETTE = [
  'linear-gradient(135deg, #0d9488, #0f766e)',
  'linear-gradient(135deg, #0284c7, #0369a1)',
  'linear-gradient(135deg, #16a34a, #15803d)',
  'linear-gradient(135deg, #db2777, #9d174d)',
  'linear-gradient(135deg, #7c3aed, #5b21b6)',
  'linear-gradient(135deg, #d97706, #b45309)',
];

export function coverForGroup(id: string): string {
  let hash = 0;
  for (let i = 0; i < id.length; i++) hash = (hash * 31 + id.charCodeAt(i)) | 0;
  return COVER_PALETTE[Math.abs(hash) % COVER_PALETTE.length];
}

export function CirclesPage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [groups, setGroups] = useState<GroupSummary[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!user?.id) return;
    let cancelled = false;
    groupsApi
      .listGroupsForMember(user.id)
      .then((list) => {
        if (!cancelled) setGroups(list.filter((g) => g.status !== 'ARCHIVED' && !g.archivedAt));
      })
      .catch(() => {
        if (!cancelled) setGroups([]);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [user?.id]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
      <PageHeader
        title="Circles"
        subtitle="Your groups, shared chats, photos, expenses, events, and live locations."
        actions={
          <button type="button" className="cu-btn cu-btn--primary" onClick={() => navigate('/groups')}>
            Manage / Create Circle
          </button>
        }
      />

      {loading ? (
        <div className="cu-circles-grid">
          {[1, 2, 3].map((i) => (
            <div key={i} className="cu-skel" style={{ height: '148px', borderRadius: '0.95rem' }} />
          ))}
        </div>
      ) : groups.length === 0 ? (
        <EmptyState
          icon={<span aria-hidden="true">🟢</span>}
          title="No circles yet"
          description="Create your first circle to start chatting, splitting expenses, and planning events together."
          action={
            <button type="button" className="cu-btn cu-btn--primary" onClick={() => navigate('/groups')}>
              Create Circle
            </button>
          }
        />
      ) : (
        <div className="cu-circles-grid">
          {groups.map((g) => (
            <button
              key={g.groupId}
              type="button"
              className="cu-circle-card"
              onClick={() => navigate(`/circles/${g.groupId}`)}
            >
              <div className="cu-circle-card__cover" style={{ background: coverForGroup(g.groupId) }}>
                <span>{g.name}</span>
              </div>
              <div className="cu-circle-card__body">
                <span style={{ fontSize: '0.84rem', color: 'var(--cu-color-text-muted)' }}>
                  {g.description || 'Tap to open chat, photos, expenses, events & location'}
                </span>
              </div>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
