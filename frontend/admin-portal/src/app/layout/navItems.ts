export interface AdminNavItem {
  label: string;
  to: string;
  group: 'Overview' | 'Manage' | 'Oversight' | 'System';
}

export interface AdminNavGroup {
  label: 'Overview' | 'Manage' | 'Oversight' | 'System';
  items: AdminNavItem[];
}

export const ADMIN_NAV_ITEMS: AdminNavItem[] = [
  { label: 'Dashboard', to: '/dashboard', group: 'Overview' },
  { label: 'Users', to: '/users', group: 'Manage' },
  { label: 'Groups', to: '/groups', group: 'Manage' },
  { label: 'Events', to: '/events', group: 'Manage' },
  { label: 'Media', to: '/media', group: 'Oversight' },
  { label: 'Calls', to: '/calls', group: 'Oversight' },
  { label: 'Moderation Reports', to: '/reports', group: 'Oversight' },
  { label: 'Guardian Consents', to: '/guardian-consents', group: 'Oversight' },
  { label: 'Audit Logs', to: '/audit-logs', group: 'System' },
  { label: 'Platform Rules', to: '/rules', group: 'System' },
  { label: 'Admin Console', to: '/console', group: 'System' },
];

export const ADMIN_NAV_GROUPS: AdminNavGroup[] = [
  {
    label: 'Overview',
    items: ADMIN_NAV_ITEMS.filter((i) => i.group === 'Overview'),
  },
  {
    label: 'Manage',
    items: ADMIN_NAV_ITEMS.filter((i) => i.group === 'Manage'),
  },
  {
    label: 'Oversight',
    items: ADMIN_NAV_ITEMS.filter((i) => i.group === 'Oversight'),
  },
  {
    label: 'System',
    items: ADMIN_NAV_ITEMS.filter((i) => i.group === 'System'),
  },
];

export function getNavItemByPath(pathname: string): AdminNavItem | undefined {
  return ADMIN_NAV_ITEMS.find(
    (item) => pathname === item.to || pathname.startsWith(`${item.to}/`),
  );
}
