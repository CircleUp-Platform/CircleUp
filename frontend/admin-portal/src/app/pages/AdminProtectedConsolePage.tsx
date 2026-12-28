import { Link } from 'react-router-dom';
import {
  ActivityIcon,
  ArrowRightIcon,
  CalendarIcon,
  CheckCircleIcon,
  DatabaseIcon,
  FlagIcon,
  LayersIcon,
  ServerIcon,
  ShieldIcon,
  UsersIcon,
} from '../../shared/components/AdminIcons';
import { useAdminAuth } from '../providers/adminAuthContext';

export function AdminProtectedConsolePage() {
  const { user } = useAdminAuth();

  return (
    <div className="cu-stack">
      <section className="cu-overview-hero" aria-labelledby="admin-console-heading">
        <div className="cu-overview-copy">
          <div className="cu-overview-kicker">
            <span className="cu-badge cu-badge--primary">Protected Console</span>
            <span className="cu-badge cu-badge--success">
              <CheckCircleIcon size={12} />
              <span>ROLE_ADMIN verified</span>
            </span>
          </div>
          <h1 id="admin-console-heading" className="cu-overview-title">
            Admin Console
          </h1>
          <p className="cu-overview-subtitle">
            Authenticated administrator workspace{user ? ` for ${user.email}` : ''}. Authoritative
            authorization is enforced by backend services.
          </p>
        </div>

        <Link to="/dashboard" className="cu-btn">
          <span>Platform Overview</span>
          <ArrowRightIcon size={15} />
        </Link>
      </section>

      <div className="cu-two-col">
        <article className="cu-card">
          <div className="cu-panel-header">
            <div>
              <h2 className="cu-panel-title">Security Boundary</h2>
              <p className="cu-panel-subtitle">Session &amp; role enforcement status.</p>
            </div>
            <span className="cu-stat-icon" aria-hidden="true">
              <ShieldIcon size={18} />
            </span>
          </div>
          <p className="cu-muted" style={{ marginBottom: 0 }}>
            This console requires an active <code>ROLE_ADMIN</code> session backed by in-memory
            JWT tokens and rotating <code>HttpOnly</code> refresh cookies. Client-side guards only
            control UI navigation.
          </p>
        </article>

        <article className="cu-card">
          <div className="cu-panel-header">
            <div>
              <h2 className="cu-panel-title">Admin Modules</h2>
              <p className="cu-panel-subtitle">Available and planned operational tools.</p>
            </div>
          </div>
          <ul className="cu-service-list">
            <li className="cu-service-row">
              <div className="cu-service-main">
                <span className="cu-service-icon" aria-hidden="true">
                  <UsersIcon size={16} />
                </span>
                <div className="cu-service-meta">
                  <div className="cu-service-name">User Management</div>
                  <p className="cu-service-detail">Search accounts, manage status and platform roles.</p>
                </div>
              </div>
              <Link to="/users" className="cu-btn cu-btn--sm">
                Open
              </Link>
            </li>
            <li className="cu-service-row">
              <div className="cu-service-main">
                <span className="cu-service-icon" aria-hidden="true">
                  <LayersIcon size={16} />
                </span>
                <div className="cu-service-meta">
                  <div className="cu-service-name">Group Management</div>
                  <p className="cu-service-detail">Inspect platform groups, status, and membership.</p>
                </div>
              </div>
              <Link to="/groups" className="cu-btn cu-btn--sm">
                Open
              </Link>
            </li>
            <li className="cu-service-row">
              <div className="cu-service-main">
                <span className="cu-service-icon" aria-hidden="true">
                  <CalendarIcon size={16} />
                </span>
                <div className="cu-service-meta">
                  <div className="cu-service-name">Event Management</div>
                  <p className="cu-service-detail">Inspect platform events and aggregate RSVP counts.</p>
                </div>
              </div>
              <Link to="/events" className="cu-btn cu-btn--sm">
                Open
              </Link>
            </li>
            <li className="cu-service-row">
              <div className="cu-service-main">
                <span className="cu-service-icon" aria-hidden="true">
                  <DatabaseIcon size={16} />
                </span>
                <div className="cu-service-meta">
                  <div className="cu-service-name">Media Oversight</div>
                  <p className="cu-service-detail">Inspect platform media metadata and storage totals.</p>
                </div>
              </div>
              <Link to="/media" className="cu-btn cu-btn--sm">
                Open
              </Link>
            </li>
            <li className="cu-service-row">
              <div className="cu-service-main">
                <span className="cu-service-icon" aria-hidden="true">
                  <ServerIcon size={16} />
                </span>
                <div className="cu-service-meta">
                  <div className="cu-service-name">Call Oversight</div>
                  <p className="cu-service-detail">Inspect call sessions and aggregate participant counts.</p>
                </div>
              </div>
              <Link to="/calls" className="cu-btn cu-btn--sm">
                Open
              </Link>
            </li>
            <li className="cu-service-row">
              <div className="cu-service-main">
                <span className="cu-service-icon" aria-hidden="true">
                  <FlagIcon size={16} />
                </span>
                <div className="cu-service-meta">
                  <div className="cu-service-name">Moderation Reports</div>
                  <p className="cu-service-detail">Review flagged users/groups and moderation history.</p>
                </div>
              </div>
              <Link to="/reports" className="cu-btn cu-btn--sm">
                Open
              </Link>
            </li>
            <li className="cu-service-row">
              <div className="cu-service-main">
                <span className="cu-service-icon" aria-hidden="true">
                  <ActivityIcon size={16} />
                </span>
                <div className="cu-service-meta">
                  <div className="cu-service-name">Audit Logs</div>
                  <p className="cu-service-detail">Inspect authentication and admin security events.</p>
                </div>
              </div>
              <Link to="/audit-logs" className="cu-btn cu-btn--sm">
                Open
              </Link>
            </li>
          </ul>
        </article>
      </div>
    </div>
  );
}
