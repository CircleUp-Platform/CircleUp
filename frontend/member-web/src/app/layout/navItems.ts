export type NavIconKey =
  | 'home'
  | 'profile'
  | 'groups'
  | 'circles'
  | 'invitations'
  | 'expenses'
  | 'events'
  | 'chat'
  | 'media'
  | 'location'
  | 'notifications'
  | 'calls'
  | 'reports'
  | 'settings';

export interface RegisteredNavItem {
  label: string;
  to: string;
  icon: NavIconKey;
}

export interface UpcomingNavItem {
  label: string;
  icon: NavIconKey;
}

export interface UpcomingNavGroup {
  section: string;
  items: UpcomingNavItem[];
}

// Primary slim icon rail: Home, Chats, Circles, Friends
export const REGISTERED_NAV_ITEMS: RegisteredNavItem[] = [
  { label: 'Home', to: '/home', icon: 'home' },
  { label: 'Chats', to: '/chat', icon: 'chat' },
  { label: 'Circles', to: '/circles', icon: 'groups' },
  { label: 'Friends', to: '/friends', icon: 'profile' },
];

// Mobile bottom tab bar: Home, Chats, Circles, Friends, You
export const MOBILE_NAV_ITEMS: RegisteredNavItem[] = [
  { label: 'Home', to: '/home', icon: 'home' },
  { label: 'Chats', to: '/chat', icon: 'chat' },
  { label: 'Circles', to: '/circles', icon: 'groups' },
  { label: 'Friends', to: '/friends', icon: 'profile' },
  { label: 'You', to: '/settings', icon: 'settings' },
];

export const UPCOMING_NAV_GROUPS: UpcomingNavGroup[] = [];
