import type { ComponentType, SVGProps } from 'react';
import { Link } from 'react-router-dom';
import {
  ActivityIcon,
  ArrowRightIcon,
  CalendarIcon,
  FlagIcon,
  ImageIcon,
  LayersIcon,
  PhoneIcon,
  ScaleIcon,
  ShieldIcon,
  UserCheckIcon,
  UsersIcon,
} from '../../shared/components/AdminIcons';
import { PageHeader } from '../../shared/components/PageHeader';
import { useAdminAuth } from '../providers/adminAuthContext';

interface ConsoleModule {
  id: string;
  name: string;
  category: string;
  description: string;
  to: string;
  icon: ComponentType<SVGProps<SVGSVGElement> & { size?: number }>;
}

const CONSOLE_MODULES: ConsoleModule[] = [
  {
    id: 'users',
    name: 'User Management',
    category: 'Identity',
    description: 'Search accounts, manage account status, and update platform roles.',
    to: '/users',
    icon: UsersIcon,
  },
  {
    id: 'groups',
    name: 'Group Management',
    category: 'Community',
    description: 'Inspect platform groups, lifecycle status, and member rosters.',
    to: '/groups',
    icon: LayersIcon,
  },
  {
    id: 'events',
    name: 'Event Management',
    category: 'Events',
    description: 'Inspect scheduled platform events and aggregate RSVP counts.',
    to: '/events',
    icon: CalendarIcon,
  },
  {
    id: 'media',
    name: 'Media Oversight',
    category: 'Storage',
    description: 'Inspect platform media metadata and aggregate storage totals.',
    to: '/media',
    icon: ImageIcon,
  },
  {
    id: 'calls',
    name: 'Call Oversight',
    category: 'Real-Time',
    description: 'Inspect call sessions and aggregate participant counts.',
    to: '/calls',
    icon: PhoneIcon,
  },
  {
    id: 'reports',
    name: 'Moderation Reports',
    category: 'Trust & Safety',
    description: 'Review flagged users and groups along with moderation history.',
    to: '/reports',
    icon: FlagIcon,
  },
  {
    id: 'audit-logs',
    name: 'Audit Logs',
    category: 'Compliance',
    description: 'Inspect authentication and administrative security event records.',
    to: '/audit-logs',
    icon: ActivityIcon,
  },
  {
    id: 'rules',
    name: 'Platform Rules',
    category: 'Governance',
    description: 'Manage dynamic platform rules, policies, and enforcement flags.',
    to: '/rules',
    icon: ScaleIcon,
  },
  {
    id: 'guardian-consents',
    name: 'Guardian Consents',
    category: 'Child Safety',
    description: 'Review minor account guardian consent records and verification status.',
    to: '/guardian-consents',
    icon: UserCheckIcon,
  },
];

export function AdminProtectedConsolePage() {
  const { user } = useAdminAuth();

  return (
    <div className="cu-stack">
      <PageHeader
        id="admin-console-heading"
        title="Admin Console"
        description={`Authenticated workspace${user ? ` for ${user.email}` : ''}. Access is enforced server-side.`}
        meta={<span className="cu-badge cu-badge--success">Admin</span>}
        actions={
          <Link to="/dashboard" className="cu-btn cu-btn--sm">
            <span>Platform Overview</span>
            <ArrowRightIcon size={14} />
          </Link>
        }
      />

      <section className="cu-card cu-console-security" aria-labelledby="security-boundary-heading">
        <div className="cu-console-security-main">
          <span className="cu-stat-icon" aria-hidden="true">
            <ShieldIcon size={18} />
          </span>
          <div className="cu-console-security-copy">
            <h2 id="security-boundary-heading" className="cu-panel-title">
              Security Boundary
            </h2>
            <p className="cu-console-security-text">
              Requires an active Admin session backed by in-memory JWT tokens and rotating{' '}
              <code>HttpOnly</code> refresh cookies. Client-side guards only control UI navigation.
            </p>
          </div>
        </div>

        <div className="cu-console-security-pills" aria-label="Session enforcement details">
          <span className="cu-console-pill">
            <span>Role</span>
            <strong>Admin</strong>
          </span>
          <span className="cu-console-pill">
            <span>Token</span>
            <strong>In-memory JWT</strong>
          </span>
          <span className="cu-console-pill">
            <span>Refresh</span>
            <strong>HttpOnly Cookie</strong>
          </span>
        </div>
      </section>

      <section aria-labelledby="admin-modules-heading">
        <div className="cu-section-head" style={{ marginBottom: 'var(--cu-space-3)' }}>
          <h2 id="admin-modules-heading" className="cu-section-title">
            Admin Modules
          </h2>
          <span className="cu-section-meta cu-tabular">
            {CONSOLE_MODULES.length} operational modules
          </span>
        </div>

        <div className="cu-console-modules-grid">
          {CONSOLE_MODULES.map((module) => {
            const Icon = module.icon;
            return (
              <article key={module.id} className="cu-console-module-card">
                <div className="cu-console-module-top">
                  <span className="cu-quick-icon" aria-hidden="true">
                    <Icon size={18} />
                  </span>
                  <span className="cu-console-module-category">{module.category}</span>
                </div>

                <div className="cu-console-module-body">
                  <h3 className="cu-console-module-title">{module.name}</h3>
                  <p className="cu-console-module-desc">{module.description}</p>
                </div>

                <div className="cu-console-module-footer">
                  <Link
                    to={module.to}
                    className="cu-btn cu-btn--sm cu-console-module-btn"
                    aria-label={`Open ${module.name}`}
                  >
                    <span>Open</span>
                    <ArrowRightIcon size={14} />
                  </Link>
                </div>
              </article>
            );
          })}
        </div>
      </section>
    </div>
  );
}
