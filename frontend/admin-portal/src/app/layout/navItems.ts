export interface AdminNavItem {
  label: string;
  to: string;
}

export const ADMIN_NAV_ITEMS: AdminNavItem[] = [
  { label: 'Admin Dashboard', to: '/dashboard' },
  { label: 'User Management', to: '/users' },
  { label: 'Group Management', to: '/groups' },
  { label: 'Event Management', to: '/events' },
  { label: 'Media Oversight', to: '/media' },
  { label: 'Call Oversight', to: '/calls' },
  { label: 'Moderation Reports', to: '/reports' },
  { label: 'Audit Logs', to: '/audit-logs' },
  { label: 'Platform Rules', to: '/rules' },
  { label: 'Guardian Consents', to: '/guardian-consents' },
  { label: 'Admin Console', to: '/console' },
];
