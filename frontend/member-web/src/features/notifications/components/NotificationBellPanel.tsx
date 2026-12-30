import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { invitationsApi } from '../../invitations/api/invitationsApi';
import type { Invitation } from '../../invitations/types';
import { notificationsApi } from '../api/notificationsApi';
import type { NotificationResponse } from '../types/notificationTypes';

type BellTab = 'all' | 'invitations';

const HUMAN_LABELS: Record<string, string> = {
  LOCATION_SHARING_STARTED: 'Started sharing live location',
  LOCATION_SHARING_STOPPED: 'Stopped sharing location',
  GROUP_INVITATION: 'Invited you to a circle',
  FRIEND_REQUEST_RECEIVED: 'Sent you a friend request',
  FRIEND_REQUEST_ACCEPTED: 'Accepted your friend request',
  EVENT_CREATED: 'Created a new event',
  EVENT_REMINDER: 'Event starting soon',
  EXPENSE_ADDED: 'Added a shared expense',
  EXPENSE_SETTLED: 'Settled an expense',
  CALL_MISSED: 'Missed call',
  CALL_STARTED: 'Started a call',
  REPORT_SUBMITTED: 'Report submitted for review',
};

function formatHumanType(type: string | null | undefined, title?: string | null): string {
  if (title && title.trim() && !/^[A-Z0-9_]+$/.test(title.trim())) return title.trim();
  if (!type) return 'Notification';
  return (
    HUMAN_LABELS[type] ??
    type
      .toLowerCase()
      .replace(/_/g, ' ')
      .replace(/^\w/, (c) => c.toUpperCase())
  );
}

function dayBucketLabel(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'Earlier';
  const today = new Date();
  const yesterday = new Date();
  yesterday.setDate(today.getDate() - 1);
  if (d.toDateString() === today.toDateString()) return 'Today';
  if (d.toDateString() === yesterday.toDateString()) return 'Yesterday';
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

export function NotificationBellButton({ userId }: { userId: string }) {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<BellTab>('all');
  const [items, setItems] = useState<NotificationResponse[]>([]);
  const [invites, setInvites] = useState<Invitation[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [busyId, setBusyId] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    if (!userId) return;
    try {
      const [notifRes, inviteList] = await Promise.all([
        notificationsApi.listNotifications({ page: 0, size: 30 }).catch(() => null),
        invitationsApi.listInvitationsForUser(userId).catch(() => [] as Invitation[]),
      ]);
      if (notifRes?.content) {
        setItems(notifRes.content);
        setUnreadCount(notifRes.content.filter((n) => !n.read).length);
      }
      setInvites(inviteList.filter((i) => i.status === 'PENDING'));
    } catch {
      // silent best-effort
    }
  }, [userId]);

  useEffect(() => {
    const init = window.setTimeout(() => {
      void loadData();
    }, 0);
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void loadData();
    }, 30_000);
    return () => {
      window.clearTimeout(init);
      window.clearInterval(timer);
    };
  }, [loadData]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  const grouped = useMemo(() => {
    const map = new Map<string, NotificationResponse[]>();
    for (const item of items) {
      const label = dayBucketLabel(item.createdAt);
      const list = map.get(label) ?? [];
      list.push(item);
      map.set(label, list);
    }
    return Array.from(map.entries());
  }, [items]);

  async function handleInviteAction(inv: Invitation, action: 'accept' | 'reject') {
    setBusyId(inv.invitationId);
    try {
      if (action === 'accept') {
        await invitationsApi.acceptInvitation(inv.invitationId, { actingUserId: userId });
      } else {
        await invitationsApi.rejectInvitation(inv.invitationId, { actingUserId: userId });
      }
      setInvites((prev) => prev.filter((x) => x.invitationId !== inv.invitationId));
      void loadData();
    } finally {
      setBusyId(null);
    }
  }

  const badgeTotal = unreadCount + invites.length;

  return (
    <div className="cu-bell-wrap">
      <button
        type="button"
        className="cu-bell-btn"
        aria-label="Notifications"
        title="Notifications"
        aria-expanded={open}
        onClick={() => {
          const next = !open;
          setOpen(next);
          if (next) void loadData();
        }}
      >
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
          <path d="M13.73 21a2 2 0 0 1-3.46 0" />
        </svg>
        {badgeTotal > 0 && (
          <span className="cu-bell-badge" aria-label={`${badgeTotal} unread`}>
            {badgeTotal > 99 ? '99+' : badgeTotal}
          </span>
        )}
      </button>

      {open && (
        <>
          <div className="cu-bell-backdrop" onClick={() => setOpen(false)} />
          <div className="cu-bell-panel" role="dialog" aria-label="Notifications panel">
            <div className="cu-bell-panel__head">
              <strong>Notifications</strong>
              <button type="button" className="cu-bell-close" onClick={() => setOpen(false)} aria-label="Close">
                ×
              </button>
            </div>
            <div className="cu-bell-tabs" role="tablist">
              <button
                type="button"
                role="tab"
                aria-selected={tab === 'all'}
                className={`cu-bell-tab${tab === 'all' ? ' cu-bell-tab--active' : ''}`}
                onClick={() => setTab('all')}
              >
                All
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={tab === 'invitations'}
                className={`cu-bell-tab${tab === 'invitations' ? ' cu-bell-tab--active' : ''}`}
                onClick={() => setTab('invitations')}
              >
                Invitations {invites.length > 0 ? `(${invites.length})` : ''}
              </button>
            </div>

            <div className="cu-bell-body">
              {tab === 'all' ? (
                grouped.length === 0 ? (
                  <p className="cu-bell-empty">All caught up.</p>
                ) : (
                  grouped.map(([day, list]) => (
                    <div key={day} className="cu-bell-group">
                      <div className="cu-bell-day">{day}</div>
                      {list.map((n) => (
                        <button
                          key={n.id}
                          type="button"
                          className={`cu-bell-item${!n.read ? ' cu-bell-item--unread' : ''}`}
                          onClick={() => {
                            setOpen(false);
                            if (n.groupId) navigate(`/circles/${n.groupId}`);
                            else navigate('/notifications');
                          }}
                        >
                          <span className="cu-bell-item__title">{formatHumanType(n.type, n.title)}</span>
                          {n.body && <span className="cu-bell-item__msg">{n.body}</span>}
                        </button>
                      ))}
                    </div>
                  ))
                )
              ) : invites.length === 0 ? (
                <p className="cu-bell-empty">No pending invitations.</p>
              ) : (
                invites.map((inv) => (
                  <div key={inv.invitationId} className="cu-bell-invite">
                    <span className="cu-bell-item__title">Circle invitation</span>
                    <div className="cu-bell-invite__actions">
                      <button
                        type="button"
                        className="cu-btn cu-btn--primary cu-btn--sm"
                        disabled={busyId === inv.invitationId}
                        onClick={() => void handleInviteAction(inv, 'accept')}
                      >
                        Accept
                      </button>
                      <button
                        type="button"
                        className="cu-btn cu-btn--secondary cu-btn--sm"
                        disabled={busyId === inv.invitationId}
                        onClick={() => void handleInviteAction(inv, 'reject')}
                      >
                        Decline
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
