import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../../app/providers/authContext';
import { EmptyState } from '../../shared/components/EmptyState';
import { PageHeader } from '../../shared/components/PageHeader';
import { formatBalanceLabel } from '../../shared/utils/currency';
import { expenseApi } from '../expenses/api/expenseApi';
import { groupsApi } from '../groups/api/groupsApi';
import { GroupPhoto } from '../groups/components/GroupPhoto';
import type { GroupSummary } from '../groups/types';
import { CreateCircleDialog } from './CreateCircleDialog';

// Subtle shades derived purely from the active accent theme variable (no rainbow colors).
const ACCENT_SHADES = [
  'linear-gradient(135deg, var(--cu-color-primary, #0d9488), color-mix(in srgb, var(--cu-color-primary, #0d9488) 78%, #000000))',
  'linear-gradient(135deg, color-mix(in srgb, var(--cu-color-primary, #0d9488) 88%, #ffffff), var(--cu-color-primary, #0d9488))',
  'linear-gradient(135deg, color-mix(in srgb, var(--cu-color-primary, #0d9488) 82%, #000000), color-mix(in srgb, var(--cu-color-primary, #0d9488) 65%, #000000))',
];

export function coverForGroup(id: string): string {
  let hash = 0;
  for (let i = 0; i < id.length; i++) hash = (hash * 31 + id.charCodeAt(i)) | 0;
  return ACCENT_SHADES[Math.abs(hash) % ACCENT_SHADES.length];
}

export function CirclesPage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [groups, setGroups] = useState<GroupSummary[]>([]);
  const [memberCounts, setMemberCounts] = useState<Record<string, number>>({});
  const [balances, setBalances] = useState<Record<string, number>>({});
  const [showArchived, setShowArchived] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!user?.id) return;
    let cancelled = false;
    groupsApi
      .listGroupsForMember(user.id, showArchived)
      .then(async (list) => {
        if (cancelled) return;
        const visible = showArchived
          ? list
          : list.filter((g) => g.status !== 'ARCHIVED' && !g.archivedAt);
        setGroups(visible);
        setLoading(false);

        // Hydrate member counts & my balances in parallel (best-effort)
        const settled = await Promise.allSettled(
          visible.slice(0, 12).map(async (g) => {
            const [m, b] = await Promise.allSettled([
              groupsApi.listMembers(g.groupId),
              expenseApi.getGroupBalances(g.groupId),
            ]);
            const myBalRow =
              b.status === 'fulfilled'
                ? b.value.balances.find((row) => row.userId === user.id)
                : undefined;
            const net = myBalRow ? Number(myBalRow.netBalance) : 0;
            return {
              groupId: g.groupId,
              count: m.status === 'fulfilled' ? m.value.length : 0,
              net: Number.isFinite(net) ? net : 0,
            };
          }),
        );
        if (cancelled) return;
        const nextCounts: Record<string, number> = {};
        const nextBalances: Record<string, number> = {};
        for (const r of settled) {
          if (r.status === 'fulfilled') {
            nextCounts[r.value.groupId] = r.value.count;
            nextBalances[r.value.groupId] = r.value.net;
          }
        }
        setMemberCounts(nextCounts);
        setBalances(nextBalances);
      })
      .catch(() => {
        if (!cancelled) {
          setGroups([]);
          setLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [user?.id, showArchived]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
      <PageHeader
        title="Circles"
        subtitle="Your groups, shared chats, photos, expenses, events, and live locations."
        actions={
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
            <label
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.4rem',
                fontSize: '0.84rem',
                color: 'var(--cu-color-text-muted)',
                cursor: 'pointer',
                userSelect: 'none',
              }}
            >
              <input
                type="checkbox"
                checked={showArchived}
                onChange={(e) => {
                  setLoading(true);
                  setShowArchived(e.target.checked);
                }}
              />
              Show archived
            </label>
            <button type="button" className="cu-btn cu-btn--primary" onClick={() => setCreateOpen(true)}>
              New circle
            </button>
          </div>
        }
      />

      {loading ? (
        <div className="cu-circles-grid">
          {[1, 2, 3].map((i) => (
            <div key={i} className="cu-skel" style={{ height: '124px', borderRadius: '0.9rem' }} />
          ))}
        </div>
      ) : groups.length === 0 ? (
        <EmptyState
          icon={<span aria-hidden="true">◎</span>}
          title={showArchived ? 'No circles found' : 'No circles yet'}
          description="Create your first circle to start chatting, splitting expenses, and planning events together."
          action={
            <button type="button" className="cu-btn cu-btn--primary" onClick={() => setCreateOpen(true)}>
              New circle
            </button>
          }
        />
      ) : (
        <div className="cu-circles-grid">
          {groups.map((g) => {
            const count = memberCounts[g.groupId];
            const net = balances[g.groupId] ?? 0;
            const isArchived = g.status === 'ARCHIVED' || Boolean(g.archivedAt);
            return (
              <button
                key={g.groupId}
                type="button"
                className="cu-circle-card"
                onClick={() => navigate(`/circles/${g.groupId}`)}
              >
                <div className="cu-circle-card__cover" style={{ background: coverForGroup(g.groupId), height: '48px', display: 'flex', alignItems: 'center', gap: '0.55rem' }}>
                  <GroupPhoto
                    photoUrl={g.photoUrl}
                    name={g.name}
                    size={30}
                    style={{ border: '1.5px solid rgba(255,255,255,0.6)', background: 'rgba(255,255,255,0.18)', color: '#FFFFFF' }}
                  />
                  <span style={{ fontSize: '0.96rem', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', flex: 1, textAlign: 'left' }}>
                    {g.name}
                  </span>
                  {isArchived && (
                    <span className="cu-badge" style={{ fontSize: '0.68rem', padding: '0.1rem 0.45rem' }}>
                      Archived
                    </span>
                  )}
                </div>
                <div className="cu-circle-card__body">
                  <span style={{ fontSize: '0.82rem', color: 'var(--cu-color-text-muted)' }}>
                    {g.description || 'Shared circle'}
                  </span>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.78rem', marginTop: '0.2rem' }}>
                    <span style={{ color: 'var(--cu-color-text-muted)' }}>
                      {count !== undefined ? `${count} ${count === 1 ? 'member' : 'members'}` : ''}
                    </span>
                    <span style={{ fontWeight: 600, color: net > 0.005 ? '#16a34a' : net < -0.005 ? '#dc2626' : 'var(--cu-color-text-muted)' }}>
                      {formatBalanceLabel(net)}
                    </span>
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      )}

      <CreateCircleDialog
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        onCreated={(groupId) => {
          setCreateOpen(false);
          navigate(`/circles/${groupId}`);
        }}
      />
    </div>
  );
}
