import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../../app/providers/authContext';
import { eventApi } from '../events/api/eventApi';
import type { EventSummaryResponse } from '../events/types/event';
import { expenseApi } from '../expenses/api/expenseApi';
import { friendsApi } from '../friends/api/friendsApi';
import { groupsApi } from '../groups/api/groupsApi';
import type { GroupSummary } from '../groups/types';
import { mediaApi } from '../media/api/mediaApi';
import { fetchCurrentUserProfile } from '../profile/api/profileApi';
import { formatBalanceLabel } from '../../shared/utils/currency';
import { coverForGroup } from '../circles/CirclesPage';
import { CreateCircleDialog } from '../circles/CreateCircleDialog';

function getGreeting(): string {
  const hr = new Date().getHours();
  if (hr < 12) return 'Good morning';
  if (hr < 18) return 'Good afternoon';
  return 'Good evening';
}

export function HomePage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [groups, setGroups] = useState<GroupSummary[]>([]);
  const [friendCount, setFriendCount] = useState(0);
  const [pendingCount, setPendingCount] = useState(0);
  const [netBalance, setNetBalance] = useState<number>(0);
  const [upcomingEvents, setUpcomingEvents] = useState<EventSummaryResponse[]>([]);
  const [recentThumbs, setRecentThumbs] = useState<Array<{ id: string; url: string }>>([]);
  const [displayName, setDisplayName] = useState<string>('');
  const [createOpen, setCreateOpen] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!user?.id) return;
    let cancelled = false;
    fetchCurrentUserProfile()
      .then((p) => {
        if (!cancelled && p.fullName?.trim()) setDisplayName(p.fullName.trim());
      })
      .catch(() => {});
    Promise.allSettled([
      groupsApi.listGroupsForMember(user.id),
      friendsApi.listFriends(0, 50),
      friendsApi.listReceived(0, 50),
    ])
      .then(async ([gRes, fRes, rRes]) => {
        if (cancelled) return;
        const activeGroups =
          gRes.status === 'fulfilled'
            ? gRes.value.filter((g) => g.status !== 'ARCHIVED' && !g.archivedAt)
            : [];
        setGroups(activeGroups);
        if (fRes.status === 'fulfilled') setFriendCount(fRes.value.length);
        if (rRes.status === 'fulfilled') setPendingCount(rRes.value.length);
        setLoading(false);

        const slice = activeGroups.slice(0, 6);
        const [balResults, evtResults, mediaResults] = await Promise.all([
          Promise.allSettled(slice.map((g) => expenseApi.getGroupBalances(g.groupId))),
          Promise.allSettled(slice.map((g) => eventApi.listByGroup(g.groupId))),
          Promise.allSettled(slice.map((g) => mediaApi.listGroupMedia(g.groupId, { page: 0, size: 2 }))),
        ]);
        if (cancelled) return;

        let total = 0;
        for (const br of balResults) {
          if (br.status === 'fulfilled') {
            const row = br.value.balances.find((b) => b.userId === user.id);
            if (row) total += Number(row.netBalance) || 0;
          }
        }
        setNetBalance(total);

        const allEvents: EventSummaryResponse[] = [];
        for (const er of evtResults) {
          if (er.status === 'fulfilled') {
            allEvents.push(...er.value.filter((e) => e.status !== 'CANCELLED'));
          }
        }
        allEvents.sort((a, b) => new Date(a.startTime).getTime() - new Date(b.startTime).getTime());
        setUpcomingEvents(allEvents.slice(0, 3));

        const mediaIds: string[] = [];
        for (const mr of mediaResults) {
          if (mr.status === 'fulfilled') {
            mediaIds.push(...mr.value.items.map((item) => item.id));
          }
        }
        const dlResults = await Promise.allSettled(
          mediaIds.slice(0, 4).map(async (id) => ({ id, url: (await mediaApi.getDownloadUrl(id)).downloadUrl })),
        );
        if (!cancelled) {
          setRecentThumbs(
            dlResults
              .filter((d): d is PromiseFulfilledResult<{ id: string; url: string }> => d.status === 'fulfilled')
              .map((d) => d.value),
          );
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [user?.id]);

  const firstName = displayName ? displayName.split(/\s+/)[0] : user?.email?.split('@')[0] || 'there';

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.15rem' }}>
      <header style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '0.75rem' }}>
        <div>
          <h1 style={{ margin: 0, fontSize: '1.55rem' }}>{getGreeting()}, {firstName}</h1>
          <p style={{ margin: '0.2rem 0 0', fontSize: '0.86rem', color: 'var(--cu-color-text-muted)' }}>
            {groups.length} {groups.length === 1 ? 'circle' : 'circles'} · {friendCount} friends
            {pendingCount > 0 ? ` · ${pendingCount} pending` : ''}
          </p>
        </div>
        <div className="cu-home-actions">
          <button type="button" className="cu-btn cu-btn--primary cu-btn--sm" onClick={() => navigate('/chat')}>
            New chat
          </button>
          <button type="button" className="cu-btn cu-btn--secondary cu-btn--sm" onClick={() => navigate('/friends')}>
            Add friend
          </button>
          <button type="button" className="cu-btn cu-btn--secondary cu-btn--sm" onClick={() => setCreateOpen(true)}>
            New circle
          </button>
        </div>
      </header>

      <div className="cu-home-grid">
        {/* Real balance */}
        <div className="cu-card" style={{ padding: '1rem', display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
          <strong style={{ fontSize: '0.88rem' }}>Balance</strong>
          <span style={{ fontSize: '1.25rem', fontWeight: 700, color: netBalance > 0.005 ? '#16a34a' : netBalance < -0.005 ? '#dc2626' : 'var(--cu-color-text)' }}>
            {formatBalanceLabel(netBalance, { settledLabel: 'All settled up', owedLabel: 'You are owed', oweLabel: 'You owe' })}
          </span>
          <Link to="/expenses" style={{ fontSize: '0.82rem', fontWeight: 600, color: 'var(--cu-color-primary)' }}>
            All my balances →
          </Link>
        </div>

        {/* Real upcoming events */}
        <div className="cu-card" style={{ padding: '1rem', display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
          <strong style={{ fontSize: '0.88rem' }}>Upcoming events</strong>
          {upcomingEvents.length === 0 ? (
            <span style={{ fontSize: '0.82rem', color: 'var(--cu-color-text-muted)' }}>No upcoming events.</span>
          ) : (
            upcomingEvents.map((ev) => (
              <div key={ev.id} style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.82rem', gap: '0.5rem' }}>
                <span style={{ fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{ev.title}</span>
                <span style={{ color: 'var(--cu-color-text-muted)', flexShrink: 0 }}>
                  {new Date(ev.startTime).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}
                </span>
              </div>
            ))
          )}
          <Link to="/events" style={{ fontSize: '0.82rem', fontWeight: 600, color: 'var(--cu-color-primary)' }}>
            All events →
          </Link>
        </div>

        {/* Real photo thumbnails */}
        <div className="cu-card" style={{ padding: '1rem', display: 'flex', flexDirection: 'column', gap: '0.45rem' }}>
          <strong style={{ fontSize: '0.88rem' }}>Recent photos</strong>
          {recentThumbs.length === 0 ? (
            <span style={{ fontSize: '0.82rem', color: 'var(--cu-color-text-muted)' }}>No photos yet.</span>
          ) : (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '0.35rem' }}>
              {recentThumbs.map((p) => (
                <img key={p.id} src={p.url} alt="" style={{ width: '100%', aspectRatio: '1', objectFit: 'cover', borderRadius: '0.45rem' }} />
              ))}
            </div>
          )}
          <Link to="/media" style={{ fontSize: '0.82rem', fontWeight: 600, color: 'var(--cu-color-primary)' }}>
            Open albums →
          </Link>
        </div>
      </div>

      {/* Circles grid */}
      <section style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <h2 style={{ margin: 0, fontSize: '1.02rem' }}>Your circles</h2>
          <Link to="/circles" style={{ fontSize: '0.82rem', fontWeight: 600, color: 'var(--cu-color-primary)' }}>
            See all
          </Link>
        </div>
        {loading ? (
          <div className="cu-circles-grid">
            <div className="cu-skel" style={{ height: '92px', borderRadius: '0.9rem' }} />
            <div className="cu-skel" style={{ height: '92px', borderRadius: '0.9rem' }} />
          </div>
        ) : groups.length === 0 ? (
          <p style={{ margin: 0, fontSize: '0.86rem', color: 'var(--cu-color-text-muted)' }}>
            No circles yet.
          </p>
        ) : (
          <div className="cu-circles-grid">
            {groups.slice(0, 6).map((g) => (
              <button
                key={g.groupId}
                type="button"
                className="cu-circle-card"
                onClick={() => navigate(`/circles/${g.groupId}`)}
              >
                <div className="cu-circle-card__cover" style={{ background: coverForGroup(g.groupId), height: '42px' }}>
                  <span style={{ fontSize: '0.94rem' }}>{g.name}</span>
                </div>
                <div className="cu-circle-card__body">
                  <span style={{ fontSize: '0.8rem', color: 'var(--cu-color-text-muted)' }}>
                    {g.description || 'Open circle'}
                  </span>
                </div>
              </button>
            ))}
          </div>
        )}
      </section>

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
