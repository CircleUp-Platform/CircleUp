import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ActivityIcon,
  CalendarIcon,
  CheckCircleIcon,
  DatabaseIcon,
  FlagIcon,
  LayersIcon,
  ServerIcon,
  ShieldIcon,
  TerminalIcon,
  UsersIcon,
} from '../../shared/components/AdminIcons';
import { DashboardStatCard } from '../../features/dashboard/components/DashboardStatCard';
import { QuickActionCard } from '../../features/dashboard/components/QuickActionCard';
import {
  RecentActivityPanel,
  type AdminActivityRecord,
} from '../../features/dashboard/components/RecentActivityPanel';
import {
  ServiceStatusCard,
  type PlatformServiceItem,
} from '../../features/dashboard/components/ServiceStatusCard';
import { adminAuditLogsApi } from '../../features/audit-logs/api/adminAuditLogsApi';
import { adminCallsApi } from '../../features/calls/api/adminCallsApi';
import type { AdminCallSummaryResponse } from '../../features/calls/types/callTypes';
import { adminEventsApi } from '../../features/events/api/adminEventsApi';
import type { AdminEventSummaryResponse } from '../../features/events/types/eventTypes';
import { adminGroupsApi } from '../../features/groups/api/adminGroupsApi';
import type { AdminGroupSummaryDTO } from '../../features/groups/types/groupTypes';
import { adminMediaApi } from '../../features/media/api/adminMediaApi';
import type { AdminMediaSummaryResponse } from '../../features/media/types/mediaTypes';
import { adminReportsApi } from '../../features/reports/api/adminReportsApi';
import { adminUsersApi } from '../../features/users/api/adminUsersApi';
import type { AdminUserSummaryResponse } from '../../features/users/types/userTypes';
import { useAdminAuth } from '../providers/adminAuthContext';

type AsyncState<T> =
  | { status: 'loading' }
  | { status: 'ready'; data: T }
  | { status: 'error' };

const PLATFORM_SERVICES: PlatformServiceItem[] = [
  {
    id: 'auth-service',
    name: 'Auth Service',
    role: 'Identity & JWT',
    state: 'unavailable',
    statusText: 'Status unavailable',
    detail: 'Actuator health endpoint is not exposed through the public /api gateway proxy.',
    icon: <ShieldIcon size={17} />,
  },
  {
    id: 'member-web',
    name: 'Member Web',
    role: 'Frontend Portal',
    state: 'unavailable',
    statusText: 'Status unavailable',
    detail: 'No cross-portal uptime or telemetry probe is configured.',
    icon: <LayersIcon size={17} />,
  },
  {
    id: 'admin-portal',
    name: 'Admin Portal',
    role: 'Frontend Portal',
    state: 'unavailable',
    statusText: 'Status unavailable',
    detail: 'Live availability status is not reported solely from client rendering.',
    icon: <TerminalIcon size={17} />,
  },
  {
    id: 'postgresql',
    name: 'PostgreSQL',
    role: 'Primary Database',
    state: 'unavailable',
    statusText: 'Status unavailable',
    detail: 'Database health is monitored internally and never exposed directly to browsers.',
    icon: <DatabaseIcon size={17} />,
  },
  {
    id: 'valkey',
    name: 'Valkey',
    role: 'Rate Limit & Sessions',
    state: 'unavailable',
    statusText: 'Status unavailable',
    detail: 'Cache and session-store health are monitored internally and not exposed to browsers.',
    icon: <ServerIcon size={17} />,
  },
];

function formatCurrentDate(): string {
  return new Intl.DateTimeFormat('en-US', {
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  }).format(new Date());
}

function formatActivityTimestamp(value: string): string {
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return value;
  return parsed.toLocaleString();
}

export function AdminDashboardPlaceholderPage() {
  const { isAuthenticated, isAdmin, user } = useAdminAuth();
  const todayLabel = formatCurrentDate();

  const [userSummary, setUserSummary] = useState<AsyncState<AdminUserSummaryResponse>>({
    status: 'loading',
  });
  const [pendingReports, setPendingReports] = useState<AsyncState<number>>({
    status: 'loading',
  });
  const [groupSummary, setGroupSummary] = useState<AsyncState<AdminGroupSummaryDTO>>({
    status: 'loading',
  });
  const [eventSummary, setEventSummary] = useState<AsyncState<AdminEventSummaryResponse>>({
    status: 'loading',
  });
  const [mediaSummary, setMediaSummary] = useState<AsyncState<AdminMediaSummaryResponse>>({
    status: 'loading',
  });
  const [callSummary, setCallSummary] = useState<AsyncState<AdminCallSummaryResponse>>({
    status: 'loading',
  });
  const [activity, setActivity] = useState<AsyncState<AdminActivityRecord[]>>({
    status: 'loading',
  });

  useEffect(() => {
    let active = true;

    adminUsersApi
      .getUserSummary()
      .then((summary) => {
        if (!active) return;
        setUserSummary({ status: 'ready', data: summary });
      })
      .catch(() => {
        if (!active) return;
        setUserSummary({ status: 'error' });
      });

    adminReportsApi
      .listQueue({ status: 'PENDING', page: 0, size: 1 })
      .then((page) => {
        if (!active) return;
        setPendingReports({ status: 'ready', data: page.totalElements });
      })
      .catch(() => {
        if (!active) return;
        setPendingReports({ status: 'error' });
      });

    adminGroupsApi
      .getSummary()
      .then((summary) => {
        if (!active) return;
        setGroupSummary({ status: 'ready', data: summary });
      })
      .catch(() => {
        if (!active) return;
        setGroupSummary({ status: 'error' });
      });

    adminEventsApi
      .getSummary()
      .then((summary) => {
        if (!active) return;
        setEventSummary({ status: 'ready', data: summary });
      })
      .catch(() => {
        if (!active) return;
        setEventSummary({ status: 'error' });
      });

    adminMediaApi
      .getSummary()
      .then((summary) => {
        if (!active) return;
        setMediaSummary({ status: 'ready', data: summary });
      })
      .catch(() => {
        if (!active) return;
        setMediaSummary({ status: 'error' });
      });

    adminCallsApi
      .getSummary()
      .then((summary) => {
        if (!active) return;
        setCallSummary({ status: 'ready', data: summary });
      })
      .catch(() => {
        if (!active) return;
        setCallSummary({ status: 'error' });
      });

    adminAuditLogsApi
      .listAuditLogs({ page: 0, size: 5, sort: 'desc' })
      .then((page) => {
        if (!active) return;
        const records: AdminActivityRecord[] = page.items.map((entry) => ({
          id: entry.id,
          actor: entry.userId ? `Actor ${entry.userId}` : 'System',
          action: `${entry.eventType} (${entry.outcome})`,
          timestamp: formatActivityTimestamp(entry.eventTimestamp),
        }));
        setActivity({ status: 'ready', data: records });
      })
      .catch(() => {
        if (!active) return;
        setActivity({ status: 'error' });
      });

    return () => {
      active = false;
    };
  }, []);

  const userSummaryReady = userSummary.status === 'ready' ? userSummary.data : null;

  return (
    <div className="cu-stack">
      <section className="cu-overview-hero" aria-labelledby="admin-overview-heading">
        <div className="cu-overview-copy">
          <div className="cu-overview-kicker">
            <span className="cu-badge cu-badge--primary">CircleUp Administration</span>
            <span className="cu-overview-date">{todayLabel}</span>
          </div>
          <h1 id="admin-overview-heading" className="cu-overview-title">
            Platform Overview
          </h1>
          <p className="cu-overview-subtitle">
            Monitor CircleUp&apos;s platform activity and administration status from one place.
          </p>
        </div>

        <div className="cu-session-box" aria-label="Current administrator session">
          <div className="cu-session-row">
            <span className="cu-session-label">Administrator</span>
            <span className="cu-session-value">{user?.email ?? 'Unavailable'}</span>
          </div>
          <div className="cu-session-row">
            <span className="cu-session-label">Session Status</span>
            {isAuthenticated && isAdmin ? (
              <span className="cu-badge cu-badge--success">
                <CheckCircleIcon size={12} />
                <span>Active ROLE_ADMIN</span>
              </span>
            ) : (
              <span className="cu-badge cu-badge--warning">Inactive</span>
            )}
          </div>
        </div>
      </section>

      <section aria-labelledby="platform-metrics-heading">
        <div className="cu-section-header">
          <h2 id="platform-metrics-heading" className="cu-section-title">
            Platform Metrics
          </h2>
          <span className="cu-section-meta">Live counts from Auth, Group, Event &amp; Report services</span>
        </div>
        <div className="cu-stats-grid">
          <DashboardStatCard
            label="Total Registered Users"
            value={
              userSummaryReady
                ? String(userSummaryReady.totalUsers)
                : userSummary.status === 'loading'
                  ? 'Loading...'
                  : 'Unavailable'
            }
            statusLabel={
              userSummaryReady
                ? 'Live Data'
                : userSummary.status === 'loading'
                  ? 'Loading'
                  : 'Unavailable'
            }
            description="Total accounts stored in Auth Service."
            icon={<UsersIcon size={18} />}
            availability={userSummaryReady ? 'connected' : 'unavailable'}
          />
          <DashboardStatCard
            label="Enabled / Disabled Users"
            value={
              userSummaryReady
                ? `${userSummaryReady.enabledUsers} / ${userSummaryReady.disabledUsers}`
                : userSummary.status === 'loading'
                  ? 'Loading...'
                  : 'Unavailable'
            }
            statusLabel={
              userSummaryReady
                ? 'Live Data'
                : userSummary.status === 'loading'
                  ? 'Loading'
                  : 'Unavailable'
            }
            description="Active vs. disabled accounts in Auth Service."
            icon={<ShieldIcon size={18} />}
            availability={userSummaryReady ? 'connected' : 'unavailable'}
          />
          <DashboardStatCard
            label="Total Admin Accounts"
            value={
              userSummaryReady
                ? String(userSummaryReady.adminUsers)
                : userSummary.status === 'loading'
                  ? 'Loading...'
                  : 'Unavailable'
            }
            statusLabel={
              userSummaryReady
                ? 'Live Data'
                : userSummary.status === 'loading'
                  ? 'Loading'
                  : 'Unavailable'
            }
            description="Accounts holding ROLE_ADMIN."
            icon={<TerminalIcon size={18} />}
            availability={userSummaryReady ? 'connected' : 'unavailable'}
          />
          <DashboardStatCard
            label="Active Groups"
            value={
              groupSummary.status === 'ready'
                ? String(groupSummary.data.activeGroups)
                : groupSummary.status === 'loading'
                  ? 'Loading...'
                  : 'Unavailable'
            }
            statusLabel={
              groupSummary.status === 'ready'
                ? 'Live Data'
                : groupSummary.status === 'loading'
                  ? 'Loading'
                  : 'Unavailable'
            }
            description={
              groupSummary.status === 'ready'
                ? `${groupSummary.data.totalGroups} total (${groupSummary.data.archivedGroups} archived).`
                : 'Active groups stored in Group Service.'
            }
            icon={<LayersIcon size={18} />}
            availability={groupSummary.status === 'ready' ? 'connected' : 'unavailable'}
          />
          <DashboardStatCard
            label="Upcoming Events"
            value={
              eventSummary.status === 'ready'
                ? String(eventSummary.data.upcomingEvents)
                : eventSummary.status === 'loading'
                  ? 'Loading...'
                  : 'Unavailable'
            }
            statusLabel={
              eventSummary.status === 'ready'
                ? 'Live Data'
                : eventSummary.status === 'loading'
                  ? 'Loading'
                  : 'Unavailable'
            }
            description={
              eventSummary.status === 'ready'
                ? `${eventSummary.data.totalEvents} total (${eventSummary.data.cancelledEvents} cancelled).`
                : 'Upcoming scheduled events in Event Service.'
            }
            icon={<CalendarIcon size={18} />}
            availability={eventSummary.status === 'ready' ? 'connected' : 'unavailable'}
          />
          <DashboardStatCard
            label="Media Items"
            value={
              mediaSummary.status === 'ready'
                ? String(mediaSummary.data.totalItems)
                : mediaSummary.status === 'loading'
                  ? 'Loading...'
                  : 'Unavailable'
            }
            statusLabel={
              mediaSummary.status === 'ready'
                ? 'Live Data'
                : mediaSummary.status === 'loading'
                  ? 'Loading'
                  : 'Unavailable'
            }
            description={
              mediaSummary.status === 'ready'
                ? `${mediaSummary.data.readyItems} ready (${mediaSummary.data.failedItems} failed).`
                : 'Metadata tracked in Media Service.'
            }
            icon={<DatabaseIcon size={18} />}
            availability={mediaSummary.status === 'ready' ? 'connected' : 'unavailable'}
          />
          <DashboardStatCard
            label="Active Calls"
            value={
              callSummary.status === 'ready'
                ? String(callSummary.data.activeCalls)
                : callSummary.status === 'loading'
                  ? 'Loading...'
                  : 'Unavailable'
            }
            statusLabel={
              callSummary.status === 'ready'
                ? 'Live Data'
                : callSummary.status === 'loading'
                  ? 'Loading'
                  : 'Unavailable'
            }
            description={
              callSummary.status === 'ready'
                ? `${callSummary.data.totalCalls} total (${callSummary.data.endedCalls} ended).`
                : 'Call sessions tracked in Call Service.'
            }
            icon={<ServerIcon size={18} />}
            availability={callSummary.status === 'ready' ? 'connected' : 'unavailable'}
          />
          <DashboardStatCard
            label="Pending Moderation Reports"
            value={
              pendingReports.status === 'ready'
                ? String(pendingReports.data)
                : pendingReports.status === 'loading'
                  ? 'Loading...'
                  : 'Unavailable'
            }
            statusLabel={
              pendingReports.status === 'ready'
                ? 'Live Data'
                : pendingReports.status === 'loading'
                  ? 'Loading'
                  : 'Unavailable'
            }
            description="Reports currently awaiting moderation review."
            icon={<FlagIcon size={18} />}
            availability={pendingReports.status === 'ready' ? 'connected' : 'unavailable'}
          />
        </div>
      </section>

      <div className="cu-two-col">
        <section className="cu-card" aria-labelledby="platform-services-heading">
          <div className="cu-panel-header">
            <div>
              <h2 id="platform-services-heading" className="cu-panel-title">
                Platform Services
              </h2>
              <p className="cu-panel-subtitle">
                Infrastructure health is reported only from verified endpoints.
              </p>
            </div>
            <span className="cu-badge cu-badge--muted">Monitoring pending</span>
          </div>
          <ServiceStatusCard services={PLATFORM_SERVICES} />
        </section>

        <section className="cu-card" aria-labelledby="recent-activity-heading">
          <div className="cu-panel-header">
            <div>
              <h2 id="recent-activity-heading" className="cu-panel-title">
                Recent Admin Activity
              </h2>
              <p className="cu-panel-subtitle">
                Latest security and administrative events from Auth Service.
              </p>
            </div>
            <Link to="/audit-logs" className="cu-btn cu-btn--sm">
              View All
            </Link>
          </div>
          {activity.status === 'loading' ? (
            <p className="cu-muted">Loading recent activity...</p>
          ) : activity.status === 'error' ? (
            <p className="cu-muted">Recent audit activity is currently unavailable.</p>
          ) : (
            <RecentActivityPanel records={activity.data} />
          )}
        </section>
      </div>

      <section aria-labelledby="quick-admin-links-heading">
        <div className="cu-section-header">
          <h2 id="quick-admin-links-heading" className="cu-section-title">
            Quick Administration Links
          </h2>
          <span className="cu-section-meta">Available administration workspaces</span>
        </div>
        <div className="cu-quick-grid">
          <QuickActionCard
            title="Admin Console"
            description="Open the protected ROLE_ADMIN operational console shell."
            icon={<TerminalIcon size={18} />}
            badgeText="Available"
            to="/console"
          />
          <QuickActionCard
            title="User Management"
            description="Review registered accounts, status flags, and role assignments."
            icon={<UsersIcon size={18} />}
            badgeText="Available"
            to="/users"
          />
          <QuickActionCard
            title="Group Management"
            description="Inspect platform groups, status, and membership records."
            icon={<LayersIcon size={18} />}
            badgeText="Available"
            to="/groups"
          />
          <QuickActionCard
            title="Event Management"
            description="Inspect platform events and aggregate RSVP participation."
            icon={<CalendarIcon size={18} />}
            badgeText="Available"
            to="/events"
          />
          <QuickActionCard
            title="Media Oversight"
            description="Inspect read-only media metadata and storage totals."
            icon={<DatabaseIcon size={18} />}
            badgeText="Available"
            to="/media"
          />
          <QuickActionCard
            title="Call Oversight"
            description="Inspect call sessions and aggregate participant counts."
            icon={<ServerIcon size={18} />}
            badgeText="Available"
            to="/calls"
          />
          <QuickActionCard
            title="Moderation Reports"
            description="Review flagged content and resolve member reports."
            icon={<FlagIcon size={18} />}
            badgeText="Available"
            to="/reports"
          />
          <QuickActionCard
            title="Audit Logs"
            description="Inspect authentication and administrative security audit logs."
            icon={<ActivityIcon size={18} />}
            badgeText="Available"
            to="/audit-logs"
          />
        </div>
      </section>
    </div>
  );
}
