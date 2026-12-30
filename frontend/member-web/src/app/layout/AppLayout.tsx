import { useEffect, useRef, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  ActivityIcon,
  BellIcon,
  BrandMarkIcon,
  CalendarIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  CloseIcon,
  HomeIcon,
  ImageIcon,
  LogOutIcon,
  MailIcon,
  MapPinIcon,
  MenuIcon,
  NavChatsIcon,
  NavCirclesIcon,
  NavFriendsIcon,
  NavHomeIcon,
  PhoneIcon,
  SettingsIcon,
  UserIcon,
  WalletIcon,
} from '../../shared/components/Icons';
import { NotificationBellButton } from '../../features/notifications/components/NotificationBellPanel';
import { FloatingCallShell } from '../../features/calls/components/FloatingCallShell';
import { IncomingCallListener } from '../../features/calls/components/IncomingCallListener';
import { ActiveCallProvider } from '../../features/calls/context/ActiveCallContext';
import { chatApi } from '../../features/chat/api/chatApi';
import { fetchCurrentUserProfile } from '../../features/profile/api/profileApi';
import { useAuth } from '../providers/authContext';
import {
  MOBILE_NAV_ITEMS,
  REGISTERED_NAV_ITEMS,
  UPCOMING_NAV_GROUPS,
  type NavIconKey,
} from './navItems';

const SIDEBAR_COLLAPSED_KEY = 'circleup:sidebar-collapsed';

function readInitialCollapsed(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const saved = window.localStorage.getItem(SIDEBAR_COLLAPSED_KEY);
    if (saved === 'true') return true;
    if (saved === 'false') return false;
  } catch {
    // ignore storage errors
  }
  return window.innerWidth <= 1024;
}

function renderNavIcon(icon: NavIconKey, size = 17, filled = false) {
  switch (icon) {
    case 'home':
      return <NavHomeIcon size={size} filled={filled} />;
    case 'profile':
      return <NavFriendsIcon size={size} filled={filled} />;
    case 'groups':
      return <NavCirclesIcon size={size} filled={filled} />;
    case 'invitations':
      return <MailIcon size={size} />;
    case 'expenses':
      return <WalletIcon size={size} />;
    case 'events':
      return <CalendarIcon size={size} />;
    case 'chat':
      return <NavChatsIcon size={size} filled={filled} />;
    case 'media':
      return <ImageIcon size={size} />;
    case 'location':
      return <MapPinIcon size={size} />;
    case 'notifications':
      return <BellIcon size={size} />;
    case 'calls':
      return <PhoneIcon size={size} />;
    case 'reports':
      return <ActivityIcon size={size} />;
    case 'settings':
      return <SettingsIcon size={size} />;
    default:
      return <HomeIcon size={size} />;
  }
}

function getPageTitle(pathname: string): string {
  if (pathname.startsWith('/media/albums/')) {
    return 'Album Details';
  }
  if (pathname === '/expenses' || /^\/groups\/[^/]+\/expenses\/?$/.test(pathname)) {
    return 'Expenses';
  }
  if (pathname === '/events' || /^\/groups\/[^/]+\/events\/?$/.test(pathname)) {
    return 'Events';
  }
  if (pathname.startsWith('/circles/')) {
    return 'Circle';
  }
  switch (pathname) {
    case '/':
    case '/home':
    case '/dashboard':
    case '/workspace':
      return 'Home';
    case '/profile':
      return 'Profile';
    case '/settings':
      return 'Settings';
    case '/friends':
      return 'Friends';
    case '/circles':
    case '/groups':
      return 'Circles';
    case '/invitations':
      return 'Invitations';
    case '/media':
      return 'Media Albums';
    case '/events':
      return 'Events';
    case '/chat':
      return 'Chats';
    case '/calls':
      return 'Calls';
    case '/location':
      return 'Location';
    case '/notifications':
      return 'Notifications';
    case '/reports':
      return 'Reports';
    case '/unauthorized':
      return 'Access Required';
    default:
      return 'CircleUp';
  }
}

function getUserInitial(email: string): string {
  const trimmed = email.trim();
  return trimmed.length > 0 ? trimmed.charAt(0).toUpperCase() : 'M';
}

export function AppLayout() {
  const { isAuthenticated, user, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [collapsed, setCollapsed] = useState<boolean>(readInitialCollapsed);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [profileName, setProfileName] = useState<string>('');
  const [profileImage, setProfileImage] = useState<string>('');
  const [chatUnread, setChatUnread] = useState<number>(0);
  const userMenuRef = useRef<HTMLDivElement | null>(null);

  const pageTitle = getPageTitle(location.pathname);

  useEffect(() => {
    if (!isAuthenticated || !user?.id) {
      setChatUnread(0);
      return;
    }
    let cancelled = false;
    chatApi
      .listConversations()
      .then((list) => {
        if (cancelled) return;
        const total = list.reduce((sum, c) => sum + (Number(c.unreadCount) || 0), 0);
        setChatUnread(total);
      })
      .catch(() => {
        // non-fatal
      });
    return () => {
      cancelled = true;
    };
  }, [isAuthenticated, user?.id, location.pathname]);

  useEffect(() => {
    if (!isAuthenticated || !user?.id) {
      setProfileName('');
      setProfileImage('');
      return;
    }
    let cancelled = false;
    fetchCurrentUserProfile()
      .then((p) => {
        if (cancelled) return;
        setProfileName(p.fullName?.trim() || '');
        setProfileImage(p.profileImage?.trim() || '');
      })
      .catch(() => {
        // non-fatal: fall back to email initial
      });
    return () => {
      cancelled = true;
    };
  }, [isAuthenticated, user?.id]);

  useEffect(() => {
    const mq = window.matchMedia('(max-width: 1024px)');
    const onResize = (e: MediaQueryListEvent) => {
      if (e.matches) {
        setCollapsed(true);
      }
    };
    mq.addEventListener('change', onResize);
    return () => mq.removeEventListener('change', onResize);
  }, []);

  function toggleCollapsed() {
    setCollapsed((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(SIDEBAR_COLLAPSED_KEY, String(next));
      } catch {
        // ignore storage errors
      }
      return next;
    });
  }

  useEffect(() => {
    if (!userMenuOpen) return;
    function handleOutsideClick(event: MouseEvent) {
      if (userMenuRef.current && !userMenuRef.current.contains(event.target as Node)) {
        setUserMenuOpen(false);
      }
    }
    function handleKey(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setUserMenuOpen(false);
      }
    }
    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('keydown', handleKey);
    };
  }, [userMenuOpen]);

  function handleSignOut() {
    setDrawerOpen(false);
    setUserMenuOpen(false);
    void logout().finally(() => {
      navigate('/login', { replace: true });
    });
  }

  function closeDrawer() {
    setDrawerOpen(false);
  }

  const displayInitial = profileName
    ? profileName.charAt(0).toUpperCase()
    : user
      ? getUserInitial(user.email)
      : 'M';

  const shellClassName = collapsed ? 'cu-shell cu-shell--collapsed' : 'cu-shell';
  const sidebarClassName = [
    'cu-sidebar',
    drawerOpen ? 'cu-sidebar--open' : '',
    collapsed ? 'cu-sidebar--collapsed' : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <ActiveCallProvider>
    <div className={shellClassName}>
      <div
        className={drawerOpen ? 'cu-sidebar-backdrop cu-sidebar-backdrop--open' : 'cu-sidebar-backdrop'}
        onClick={closeDrawer}
        aria-hidden="true"
      />

      <aside
        className={sidebarClassName}
        aria-label="Primary navigation"
      >
        <button
          type="button"
          className="cu-sidebar-edge-toggle"
          onClick={toggleCollapsed}
          aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
        >
          {collapsed ? <ChevronRightIcon size={14} /> : <ChevronLeftIcon size={14} />}
        </button>

        <div className="cu-sidebar-header">
          <Link
            to="/dashboard"
            className="cu-brand cu-brand--inverse cu-sidebar-brand"
            onClick={closeDrawer}
            title={collapsed ? 'CircleUp' : undefined}
          >
            <span className="cu-brand-mark">
              <BrandMarkIcon size={18} />
            </span>
            <span className="cu-sidebar-brand-text">CircleUp</span>
          </Link>
          <button
            type="button"
            className="cu-sidebar-close"
            onClick={closeDrawer}
            aria-label="Close navigation menu"
          >
            <CloseIcon size={18} />
          </button>
        </div>

        <nav className="cu-nav cu-sidebar-nav">
          <div className="cu-nav-group">
            {REGISTERED_NAV_ITEMS.map((item) => {
              const showBadge = item.icon === 'chat' && chatUnread > 0;
              return (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.to === '/dashboard'}
                  onClick={closeDrawer}
                  title={collapsed ? item.label : undefined}
                  aria-label={showBadge ? `${item.label}, ${chatUnread} unread` : item.label}
                  className={({ isActive }) =>
                    isActive || (item.to === '/dashboard' && location.pathname === '/workspace')
                      ? 'cu-nav-link cu-sidebar-nav-item cu-nav-link--active'
                      : 'cu-nav-link cu-sidebar-nav-item'
                  }
                >
                  {({ isActive }) => (
                    <>
                      <span className="cu-sidebar-icon-slot">
                        {renderNavIcon(
                          item.icon,
                          24,
                          isActive || (item.to === '/dashboard' && location.pathname === '/workspace'),
                        )}
                        {showBadge && (
                          <span className="cu-sidebar-unread-badge" aria-hidden="true">
                            {chatUnread > 99 ? '99+' : chatUnread}
                          </span>
                        )}
                      </span>
                      <span className="cu-sidebar-item-label">{item.label}</span>
                    </>
                  )}
                </NavLink>
              );
            })}
          </div>

          {UPCOMING_NAV_GROUPS.map((group) => (
            <div key={group.section} className="cu-nav-group">
              <div className="cu-nav-section cu-sidebar-label">{group.section}</div>
              {group.items.map((item) => (
                <span
                  key={item.label}
                  className="cu-nav-item--soon"
                  title={`${item.label} is coming soon`}
                  aria-disabled="true"
                >
                  <span className="cu-nav-item-left">
                    {renderNavIcon(item.icon, 22)}
                    <span className="cu-sidebar-label">{item.label}</span>
                  </span>
                </span>
              ))}
            </div>
          ))}
        </nav>

        {isAuthenticated && user && (
          <div className="cu-sidebar-footer" ref={userMenuRef}>
            <button
              type="button"
              className="cu-sidebar-profile-trigger"
              aria-haspopup="menu"
              aria-expanded={userMenuOpen}
              aria-label="Account menu"
              title={profileName || user.email}
              onClick={() => setUserMenuOpen((open) => !open)}
            >
              <span className="cu-sidebar-avatar-circle">
                {profileImage ? (
                  <img
                    src={profileImage}
                    alt={profileName || user.email}
                    className="cu-user-avatar cu-user-avatar--img"
                  />
                ) : (
                  <span className="cu-user-avatar" aria-hidden="true">
                    {displayInitial}
                  </span>
                )}
              </span>
              <span className="cu-sidebar-profile-meta">
                <span className="cu-sidebar-profile-name">
                  {profileName || user.email}
                </span>
                <span className="cu-sidebar-profile-sub">View profile</span>
              </span>
            </button>
            {userMenuOpen ? (
              <div className="cu-sidebar-user-popover" role="menu">
                <div className="cu-user-menu-header">
                  {profileName && (
                    <span className="cu-user-menu-name">{profileName}</span>
                  )}
                  <span className="cu-user-menu-email">{user.email}</span>
                </div>
                <Link
                  to="/profile"
                  role="menuitem"
                  className="cu-user-menu-item"
                  onClick={() => {
                    setUserMenuOpen(false);
                    closeDrawer();
                  }}
                >
                  <UserIcon size={16} />
                  <span>Profile</span>
                </Link>
                <Link
                  to="/settings"
                  role="menuitem"
                  className="cu-user-menu-item"
                  onClick={() => {
                    setUserMenuOpen(false);
                    closeDrawer();
                  }}
                >
                  <SettingsIcon size={16} />
                  <span>Settings</span>
                </Link>
                <button
                  type="button"
                  role="menuitem"
                  className="cu-user-menu-item cu-user-menu-item--danger"
                  onClick={handleSignOut}
                >
                  <LogOutIcon size={16} />
                  <span>Sign Out</span>
                </button>
              </div>
            ) : null}
          </div>
        )}
      </aside>

      <div className="cu-main">
        <header className="cu-topbar">
          <div className="cu-topbar-left">
            <button
              type="button"
              className="cu-menu-btn"
              onClick={() => setDrawerOpen(true)}
              aria-label="Open navigation menu"
              aria-expanded={drawerOpen}
            >
              <MenuIcon size={19} />
            </button>
            <div className="cu-breadcrumb" aria-label="Breadcrumb">
              <span className="cu-breadcrumb-root">CircleUp</span>
              <span className="cu-breadcrumb-sep" aria-hidden="true">
                /
              </span>
              <span className="cu-breadcrumb-current">{pageTitle}</span>
            </div>
          </div>

          <div className="cu-topbar-actions">
            {isAuthenticated && user ? (
              <NotificationBellButton userId={user.id} />
            ) : (
              <>
                <Link to="/login" className="cu-btn cu-btn--ghost cu-btn--sm">
                  Sign In
                </Link>
                <Link to="/register" className="cu-btn cu-btn--primary cu-btn--sm">
                  Create Account
                </Link>
              </>
            )}
          </div>
        </header>

        <main
          className={
            location.pathname === '/chat'
              ? 'cu-content cu-content--flush'
              : 'cu-content cu-content--with-bottom-nav'
          }
        >
          <Outlet />
        </main>

        {isAuthenticated && (
          <nav className="cu-bottom-nav" aria-label="Mobile navigation">
            {MOBILE_NAV_ITEMS.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.to === '/dashboard'}
                aria-label={`${item.label} mobile`}
                className={({ isActive }) =>
                  isActive || (item.to === '/dashboard' && location.pathname === '/workspace')
                    ? 'cu-bottom-nav-link cu-bottom-nav-link--active'
                    : 'cu-bottom-nav-link'
                }
              >
                {renderNavIcon(item.icon, 20)}
                <span>{item.label}</span>
              </NavLink>
            ))}
          </nav>
        )}
        {isAuthenticated && <IncomingCallListener />}
        {isAuthenticated && <FloatingCallShell />}
      </div>
    </div>
    </ActiveCallProvider>
  );
}
