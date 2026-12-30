import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../../app/providers/authContext';
import { groupsApi } from '../groups/api/groupsApi';
import type { GroupSummary } from '../groups/types';
import { friendsApi } from '../friends/api/friendsApi';
import { coverForGroup } from '../circles/CirclesPage';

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
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!user?.id) return;
    let cancelled = false;
    Promise.allSettled([
      groupsApi.listGroupsForMember(user.id),
      friendsApi.listFriends(0, 50),
      friendsApi.listReceived(0, 50),
    ])
      .then(([gRes, fRes, rRes]) => {
        if (cancelled) return;
        if (gRes.status === 'fulfilled') {
          setGroups(gRes.value.filter((g) => g.status !== 'ARCHIVED' && !g.archivedAt));
        }
        if (fRes.status === 'fulfilled') setFriendCount(fRes.value.length);
        if (rRes.status === 'fulfilled') setPendingCount(rRes.value.length);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [user?.id]);

  const firstName = user?.email?.split('@')[0] || 'there';

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
      <header style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '0.75rem' }}>
        <div>
          <h1 style={{ margin: 0, fontSize: '1.6rem' }}>{getGreeting()}, {firstName}</h1>
          <p style={{ margin: '0.2rem 0 0', fontSize: '0.88rem', color: 'var(--cu-color-text-muted)' }}>
            {groups.length} {groups.length === 1 ? 'circle' : 'circles'} · {friendCount} friends
            {pendingCount > 0 ? ` · ${pendingCount} pending requests` : ''}
          </p>
        </div>
        <div className="cu-home-actions">
          <button type="button" className="cu-btn cu-btn--primary cu-btn--sm" onClick={() => navigate('/chat')}>
            New chat
          </button>
          <button type="button" className="cu-btn cu-btn--secondary cu-btn--sm" onClick={() => navigate('/friends')}>
            Add friend
          </button>
          <button type="button" className="cu-btn cu-btn--secondary cu-btn--sm" onClick={() => navigate('/groups')}>
            New circle
          </button>
        </div>
      </header>

      {/* Summary & Cross-circle links */}
      <div className="cu-home-grid">
        <div className="cu-card" style={{ padding: '1rem', display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
          <strong style={{ fontSize: '0.9rem' }}>Balances</strong>
          <p style={{ margin: 0, fontSize: '0.84rem', color: 'var(--cu-color-text-muted)' }}>
            View and settle shared expenses across all your circles.
          </p>
          <Link to="/expenses" style={{ fontSize: '0.84rem', fontWeight: 600, color: 'var(--cu-color-primary)' }}>
            All my balances →
          </Link>
        </div>

        <div className="cu-card" style={{ padding: '1rem', display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
          <strong style={{ fontSize: '0.9rem' }}>Upcoming events</strong>
          <p style={{ margin: 0, fontSize: '0.84rem', color: 'var(--cu-color-text-muted)' }}>
            See upcoming plans and RSVPs across every circle.
          </p>
          <Link to="/events" style={{ fontSize: '0.84rem', fontWeight: 600, color: 'var(--cu-color-primary)' }}>
            All events →
          </Link>
        </div>

        <div className="cu-card" style={{ padding: '1rem', display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
          <strong style={{ fontSize: '0.9rem' }}>Recent photos</strong>
          <p style={{ margin: 0, fontSize: '0.84rem', color: 'var(--cu-color-text-muted)' }}>
            Browse shared albums and photos from your circles.
          </p>
          <Link to="/media" style={{ fontSize: '0.84rem', fontWeight: 600, color: 'var(--cu-color-primary)' }}>
            Open albums →
          </Link>
        </div>
      </div>

      {/* Circles grid */}
      <section style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <h2 style={{ margin: 0, fontSize: '1.05rem' }}>Your circles</h2>
          <Link to="/circles" style={{ fontSize: '0.84rem', fontWeight: 600, color: 'var(--cu-color-primary)' }}>
            See all
          </Link>
        </div>
        {loading ? (
          <div className="cu-circles-grid">
            <div className="cu-skel" style={{ height: '110px', borderRadius: '0.9rem' }} />
            <div className="cu-skel" style={{ height: '110px', borderRadius: '0.9rem' }} />
          </div>
        ) : groups.length === 0 ? (
          <p style={{ margin: 0, fontSize: '0.88rem', color: 'var(--cu-color-text-muted)' }}>
            You haven't joined any circles yet.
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
                <div className="cu-circle-card__cover" style={{ background: coverForGroup(g.groupId), height: '64px' }}>
                  <span>{g.name}</span>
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
    </div>
  );
}
