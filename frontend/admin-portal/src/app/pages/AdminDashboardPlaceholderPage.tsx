import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRightIcon,
  CalendarIcon,
  CheckCircleIcon,
  DatabaseIcon,
  FlagIcon,
  ImageIcon,
  LayersIcon,
  PhoneIcon,
  RefreshIcon,
  ServerIcon,
  ShieldIcon,
  TerminalIcon,
  UsersIcon,
} from '../../shared/components/AdminIcons';
import { PageHeader } from '../../shared/components/PageHeader';
import { CardSkeleton, ErrorState } from '../../shared/components/TableStates';
import { formatDisplayDate, shortenId } from '../../shared/utils/formatters';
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

type AsyncState<T> =
  | { status: 'loading' }
  | { status: 'ready'; data: T }
  | { status: 'error' };

const PLATFORM_SERVICES: PlatformServiceItem[] = [
  {
    id: 'identity',
    name: 'Authentication',
    role: 'Sign-in & tokens',
    state: 'unavailable',
    statusText: 'Not monitored',
    detail: 'Health probe is not exposed to the browser.',
    icon: <ShieldIcon size={16} />,
  },
  {
    id: 'member-web',
    name: 'Member Web',
    role: 'Web application',
    state: 'unavailable',
    statusText: 'Not monitored',
    detail: 'No cross-app uptime check is configured.',
    icon: <LayersIcon size={16} />,
  },
  {
    id: 'admin-portal',
    name: 'Admin Portal',
    role: 'Admin workspace',
    state: 'unavailable',
    statusText: 'Not monitored',
    detail: 'Client rendering alone does not confirm backend health.',
    icon: <TerminalIcon size={16} />,
  },
  {
    id: 'database',
    name: 'Primary Database',
    role: 'Persistent storage',
    state: 'unavailable',
    statusText: 'Not monitored',
    detail: 'Monitored internally and not exposed to browsers.',
    icon: <DatabaseIcon size={16} />,
  },
  {
    id: 'cache',
    name: 'Session Cache',
    role: 'Rate limits & sessions',
    state: 'unavailable',
    statusText: 'Not monitored',
    detail: 'Monitored internally and not exposed to browsers.',
    icon: <ServerIcon size={16} />,
  },
];

function formatActivityAction(eventType: string, outcome: string): string {
  const readable = eventType
    .toLowerCase()
    .split('_')
    .map((word) => (word ? `${word[0].toUpperCase()}${word.slice(1)}` : ''))
    .join(' ');
  const status = outcome === 'SUCCESS' ? 'Success' : 'Failed';
  return `${readable} (${status})`;
}

export function AdminDashboardPlaceholderPage() {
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
  const [lastUpdated, setLastUpdated] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const runFetch = useCallback(() => {
    return Promise.allSettled([
      adminUsersApi
        .getUserSummary()
        .then((data) => setUserSummary({ status: 'ready', data }))
        .catch(() => setUserSummary({ status: 'error' })),
      adminReportsApi
        .listQueue({ status: 'PENDING', page: 0, size: 1 })
        .then((page) => setPendingReports({ status: 'ready', data: page.totalElements }))
        .catch(() => setPendingReports({ status: 'error' })),
      adminGroupsApi
        .getSummary()
        .then((data) => setGroupSummary({ status: 'ready', data }))
        .catch(() => setGroupSummary({ status: 'error' })),
      adminEventsApi
        .getSummary()
        .then((data) => setEventSummary({ status: 'ready', data }))
        .catch(() => setEventSummary({ status: 'error' })),
      adminMediaApi
        .getSummary()
        .then((data) => setMediaSummary({ status: 'ready', data }))
        .catch(() => setMediaSummary({ status: 'error' })),
      adminCallsApi
        .getSummary()
        .then((data) => setCallSummary({ status: 'ready', data }))
        .catch(() => setCallSummary({ status: 'error' })),
      adminAuditLogsApi
        .listAuditLogs({ page: 0, size: 5, sort: 'desc' })
        .then((page) => {
          const records: AdminActivityRecord[] = page.items.map((entry) => ({
            id: entry.id,
            actor: entry.userId ? `Actor ${shortenId(entry.userId)}` : 'System',
            action: formatActivityAction(entry.eventType, entry.outcome),
            timestamp: formatDisplayDate(entry.eventTimestamp),
          }));
          setActivity({ status: 'ready', data: records });
        })
        .catch(() => setActivity({ status: 'error' })),
    ]);
  }, []);

  const loadAll = useCallback(() => {
    setRefreshing(true);
    void runFetch().then(() => {
      setLastUpdated(new Date().toISOString());
      setRefreshing(false);
    });
  }, [runFetch]);

  useEffect(() => {
    let active = true;
    void runFetch().then(() => {
      if (!active) return;
      setLastUpdated(new Date().toISOString());
    });
    return () => {
      active = false;
    };
  }, [runFetch]);

  const metricsLoading =
    userSummary.status === 'loading' &&
    groupSummary.status === 'loading' &&
    eventSummary.status === 'loading' &&
    mediaSummary.status === 'loading' &&
    callSummary.status === 'loading';

  const userData = userSummary.status === 'ready' ? userSummary.data : null;
  const pendingCount = pendingReports.status === 'ready' ? pendingReports.data : null;

  return (
    <div className="cu-stack">
      <PageHeader
        id="admin-overview-heading"
        title="Dashboard"
        description="Overview of platform activity, items needing attention, and recent audit events."
        actions={
          <>
            {lastUpdated ? (
              <span className="cu-section-meta cu-tabular">
                Last updated {formatDisplayDate(lastUpdated)}
              </span>
            ) : null}
            <button
              type="button"
              className="cu-btn cu-btn--sm"
              onClick={() => loadAll()}
              disabled={refreshing}
            >
              <RefreshIcon size={14} />
              <span>{refreshing ? 'Refreshing...' : 'Refresh'}</span>
            </button>
          </>
        }
      />

      <section aria-labelledby="needs-action-heading">
        <h2 id="needs-action-heading" className="cu-section-title" style={{ marginBottom: 'var(--cu-space-3)' }}>
          Needs Attention
        </h2>
        <div
          className={
            pendingCount && pendingCount > 0
              ? 'cu-action-banner'
              : 'cu-action-banner cu-action-banner--clear'
          }
        >
          <div className="cu-action-banner-main">
            <span className="cu-action-banner-icon" aria-hidden="true">
              {pendingCount && pendingCount > 0 ? (
                <FlagIcon size={18} />
              ) : (
                <CheckCircleIcon size={18} />
              )}
            </span>
            <div>
              <h3 className="cu-action-banner-title cu-tabular">
                {pendingReports.status === 'loading'
                  ? 'Checking pending moderation reports...'
                  : pendingReports.status === 'error'
                    ? 'Pending moderation reports unavailable'
                    : pendingCount && pendingCount > 0
                      ? `${pendingCount} pending moderation ${pendingCount === 1 ? 'report' : 'reports'}`
                      : 'No pending moderation reports'}
              </h3>
              <p className="cu-action-banner-desc">
                {pendingReports.status === 'error'
                  ? 'Could not load the moderation queue right now.'
                  : pendingCount && pendingCount > 0
                    ? 'Review and resolve flagged users or groups awaiting moderator action.'
                    : 'The moderation queue is clear right now.'}
              </p>
            </div>
          </div>

          <Link to="/reports" className={pendingCount && pendingCount > 0 ? 'cu-btn cu-btn--primary cu-btn--sm' : 'cu-btn cu-btn--sm'}>
            <span>Review Reports</span>
            <ArrowRightIcon size={14} />
          </Link>
        </div>
      </section>

      <section aria-labelledby="platform-metrics-heading">
        <div className="cu-section-header">
          <h2 id="platform-metrics-heading" className="cu-section-title">
            Platform Metrics
          </h2>
          <span className="cu-section-meta">Select any card to open its management view</span>
        </div>

        {metricsLoading ? (
          <CardSkeleton count={6} />
        ) : (
          <div className="cu-stats-grid">
            <Link to="/users" className="cu-stat-card cu-stat-card--link">
              <div className="cu-stat-top">
                <span className="cu-stat-label">Users</span>
                <span className="cu-stat-icon" aria-hidden="true">
                  <UsersIcon size={17} />
                </span>
              </div>
              <div className={userData ? 'cu-stat-value' : 'cu-stat-value cu-stat-value--unavailable'}>
                {userData ? userData.totalUsers : userSummary.status === 'loading' ? '—' : 'Unavailable'}
              </div>
              <p className="cu-stat-desc cu-tabular">
                {userData
                  ? `${userData.enabledUsers} enabled · ${userData.disabledUsers} disabled`
                  : 'Registered accounts'}
              </p>
            </Link>

            <Link to="/users" className="cu-stat-card cu-stat-card--link">
              <div className="cu-stat-top">
                <span className="cu-stat-label">Administrators</span>
                <span className="cu-stat-icon" aria-hidden="true">
                  <ShieldIcon size={17} />
                </span>
              </div>
              <div className={userData ? 'cu-stat-value' : 'cu-stat-value cu-stat-value--unavailable'}>
                {userData ? userData.adminUsers : userSummary.status === 'loading' ? '—' : 'Unavailable'}
              </div>
              <p className="cu-stat-desc">Accounts with Admin access</p>
            </Link>

            <Link to="/groups" className="cu-stat-card cu-stat-card--link">
              <div className="cu-stat-top">
                <span className="cu-stat-label">Groups</span>
                <span className="cu-stat-icon" aria-hidden="true">
                  <LayersIcon size={17} />
                </span>
              </div>
              <div
                className={
                  groupSummary.status === 'ready'
                    ? 'cu-stat-value'
                    : 'cu-stat-value cu-stat-value--unavailable'
                }
              >
                {groupSummary.status === 'ready'
                  ? groupSummary.data.totalGroups
                  : groupSummary.status === 'loading'
                    ? '—'
                    : 'Unavailable'}
              </div>
              <p className="cu-stat-desc cu-tabular">
                {groupSummary.status === 'ready'
                  ? `${groupSummary.data.activeGroups} active · ${groupSummary.data.archivedGroups} archived`
                  : 'Platform groups'}
              </p>
            </Link>

            <Link to="/events" className="cu-stat-card cu-stat-card--link">
              <div className="cu-stat-top">
                <span className="cu-stat-label">Events</span>
                <span className="cu-stat-icon" aria-hidden="true">
                  <CalendarIcon size={17} />
                </span>
              </div>
              <div
                className={
                  eventSummary.status === 'ready'
                    ? 'cu-stat-value'
                    : 'cu-stat-value cu-stat-value--unavailable'
                }
              >
                {eventSummary.status === 'ready'
                  ? eventSummary.data.totalEvents
                  : eventSummary.status === 'loading'
                    ? '—'
                    : 'Unavailable'}
              </div>
              <p className="cu-stat-desc cu-tabular">
                {eventSummary.status === 'ready'
                  ? `${eventSummary.data.upcomingEvents} upcoming · ${eventSummary.data.cancelledEvents} cancelled`
                  : 'Scheduled events'}
              </p>
            </Link>

            <Link to="/media" className="cu-stat-card cu-stat-card--link">
              <div className="cu-stat-top">
                <span className="cu-stat-label">Media</span>
                <span className="cu-stat-icon" aria-hidden="true">
                  <ImageIcon size={17} />
                </span>
              </div>
              <div
                className={
                  mediaSummary.status === 'ready'
                    ? 'cu-stat-value'
                    : 'cu-stat-value cu-stat-value--unavailable'
                }
              >
                {mediaSummary.status === 'ready'
                  ? mediaSummary.data.totalItems
                  : mediaSummary.status === 'loading'
                    ? '—'
                    : 'Unavailable'}
              </div>
              <p className="cu-stat-desc cu-tabular">
                {mediaSummary.status === 'ready'
                  ? `${mediaSummary.data.readyItems} ready · ${mediaSummary.data.failedItems} failed`
                  : 'Uploaded items'}
              </p>
            </Link>

            <Link to="/calls" className="cu-stat-card cu-stat-card--link">
              <div className="cu-stat-top">
                <span className="cu-stat-label">Calls</span>
                <span className="cu-stat-icon" aria-hidden="true">
                  <PhoneIcon size={17} />
                </span>
              </div>
              <div
                className={
                  callSummary.status === 'ready'
                    ? 'cu-stat-value'
                    : 'cu-stat-value cu-stat-value--unavailable'
                }
              >
                {callSummary.status === 'ready'
                  ? callSummary.data.totalCalls
                  : callSummary.status === 'loading'
                    ? '—'
                    : 'Unavailable'}
              </div>
              <p className="cu-stat-desc cu-tabular">
                {callSummary.status === 'ready'
                  ? `${callSummary.data.activeCalls} active · ${callSummary.data.endedCalls} ended`
                  : 'Call sessions'}
              </p>
            </Link>
          </div>
        )}
      </section>

      <div className="cu-two-col">
        <section className="cu-card" aria-labelledby="platform-services-heading">
          <div className="cu-panel-header">
            <div>
              <h2 id="platform-services-heading" className="cu-panel-title">
                Platform Services
              </h2>
              <p className="cu-panel-subtitle">
                Status is only reported from verified health probes.
              </p>
            </div>
            <span className="cu-badge cu-badge--muted">Not monitored</span>
          </div>
          <ServiceStatusCard services={PLATFORM_SERVICES} />
        </section>

        <section className="cu-card" aria-labelledby="recent-activity-heading">
          <div className="cu-panel-header">
            <div>
              <h2 id="recent-activity-heading" className="cu-panel-title">
                Recent Admin Activity
              </h2>
              <p className="cu-panel-subtitle">Latest security and administrative events.</p>
            </div>
            <Link to="/audit-logs" className="cu-btn cu-btn--sm">
              View All
            </Link>
          </div>
          {activity.status === 'loading' ? (
            <p className="cu-muted">Loading recent activity...</p>
          ) : activity.status === 'error' ? (
            <ErrorState
              title="Activity unavailable"
              message="Recent audit activity could not be loaded."
              onRetry={() => loadAll()}
            />
          ) : (
            <RecentActivityPanel records={activity.data} />
          )}
        </section>
      </div>
    </div>
  );
}
