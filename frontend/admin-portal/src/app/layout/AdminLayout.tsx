import { useEffect, useRef, useState } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import { MAIN_LOGIN_URL, redirectToMainLogin } from '../../features/auth/utils/portalRedirect';
import {
  ActivityIcon,
  CalendarIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  CloseIcon,
  DashboardIcon,
  FlagIcon,
  ImageIcon,
  LayersIcon,
  LogOutIcon,
  MenuIcon,
  MoonIcon,
  PanelLeftCloseIcon,
  PanelLeftOpenIcon,
  PhoneIcon,
  ScaleIcon,
  ShieldIcon,
  SunIcon,
  TerminalIcon,
  UserCheckIcon,
  UserIcon,
  UsersIcon,
} from '../../shared/components/AdminIcons';
import { useAdminAuth } from '../providers/adminAuthContext';
import { useTheme } from '../providers/themeContext';
import { ADMIN_NAV_GROUPS, getNavItemByPath } from './navItems';

const SIDEBAR_STORAGE_KEY = 'circleup-admin-sidebar-collapsed';

function readCollapsedInitial(): boolean {
  try {
    return window.localStorage.getItem(SIDEBAR_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

function renderNavIcon(path: string) {
  switch (path) {
    case '/dashboard':
      return <DashboardIcon size={17} />;
    case '/users':
      return <UsersIcon size={17} />;
    case '/groups':
      return <LayersIcon size={17} />;
    case '/events':
      return <CalendarIcon size={17} />;
    case '/media':
      return <ImageIcon size={17} />;
    case '/calls':
      return <PhoneIcon size={17} />;
    case '/reports':
      return <FlagIcon size={17} />;
    case '/guardian-consents':
      return <UserCheckIcon size={17} />;
    case '/audit-logs':
      return <ActivityIcon size={17} />;
    case '/rules':
      return <ScaleIcon size={17} />;
    case '/console':
      return <TerminalIcon size={17} />;
    default:
      return <TerminalIcon size={17} />;
  }
}

export function AdminLayout() {
  const { isAuthenticated, isAdmin, user, logout } = useAdminAuth();
  const { theme, toggleTheme } = useTheme();
  const location = useLocation();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [collapsed, setCollapsed] = useState<boolean>(readCollapsedInitial);
  const [profileOpen, setProfileOpen] = useState(false);
  const profileRef = useRef<HTMLDivElement | null>(null);

  const currentNav = getNavItemByPath(location.pathname);

  useEffect(() => {
    try {
      window.localStorage.setItem(SIDEBAR_STORAGE_KEY, String(collapsed));
    } catch {
      // Ignore storage errors in restricted browsing contexts.
    }
  }, [collapsed]);

  useEffect(() => {
    if (!profileOpen) return;

    function handleClickOutside(event: MouseEvent) {
      if (profileRef.current && !profileRef.current.contains(event.target as Node)) {
        setProfileOpen(false);
      }
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setProfileOpen(false);
      }
    }

    document.addEventListener('mousedown', handleClickOutside);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [profileOpen]);

  function handleSignOut() {
    setProfileOpen(false);
    setDrawerOpen(false);
    void logout().finally(() => {
      redirectToMainLogin(MAIN_LOGIN_URL);
    });
  }

  function closeDrawer() {
    setDrawerOpen(false);
  }

  const sidebarClasses = [
    'cu-sidebar',
    drawerOpen ? 'cu-sidebar--open' : '',
    collapsed ? 'cu-sidebar--collapsed' : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div className="cu-shell">
      <div
        className={drawerOpen ? 'cu-sidebar-backdrop cu-sidebar-backdrop--open' : 'cu-sidebar-backdrop'}
        onClick={closeDrawer}
        aria-hidden="true"
      />

      <aside className={sidebarClasses} aria-label="Admin navigation">
        <div className="cu-sidebar-header">
          <Link to="/dashboard" className="cu-brand" onClick={closeDrawer} title="CircleUp Admin">
            <span className="cu-brand-mark" aria-hidden="true">
              <ShieldIcon size={16} />
            </span>
            <span className="cu-brand-label">CircleUp</span>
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

        <nav className="cu-nav">
          {ADMIN_NAV_GROUPS.map((group) => (
            <div key={group.label} style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
              <div className="cu-nav-section">{group.label}</div>
              {group.items.map((item) => (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.to === '/dashboard'}
                  onClick={closeDrawer}
                  title={collapsed ? item.label : undefined}
                  aria-label={item.label}
                  className={({ isActive }) =>
                    isActive ? 'cu-nav-link cu-nav-link--active' : 'cu-nav-link'
                  }
                >
                  <span className="cu-nav-item-left">
                    {renderNavIcon(item.to)}
                    <span className="cu-nav-label">{item.label}</span>
                  </span>
                </NavLink>
              ))}
            </div>
          ))}
        </nav>

        <div className="cu-sidebar-footer">
          <button
            type="button"
            className="cu-sidebar-collapse-btn"
            onClick={() => setCollapsed((prev) => !prev)}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          >
            {collapsed ? <PanelLeftOpenIcon size={17} /> : <PanelLeftCloseIcon size={17} />}
            <span className="cu-nav-label">Collapse</span>
          </button>
        </div>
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

            <nav className="cu-breadcrumbs" aria-label="Breadcrumb">
              <Link to="/dashboard" className="cu-breadcrumb-link">
                Admin
              </Link>
              {currentNav ? (
                <>
                  <ChevronRightIcon size={14} />
                  <span className="cu-breadcrumb-current" aria-current="page">
                    {currentNav.label}
                  </span>
                </>
              ) : null}
            </nav>
          </div>

          <div className="cu-topbar-actions">
            <button
              type="button"
              className="cu-icon-btn"
              onClick={toggleTheme}
              aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
              title={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
            >
              {theme === 'dark' ? <SunIcon size={17} /> : <MoonIcon size={17} />}
            </button>

            {isAuthenticated && user ? (
              <div ref={profileRef} className="cu-profile-menu">
                <button
                  type="button"
                  className="cu-profile-trigger"
                  onClick={() => setProfileOpen((prev) => !prev)}
                  aria-haspopup="menu"
                  aria-expanded={profileOpen}
                  aria-label="Account menu"
                >
                  <span className="cu-profile-avatar" aria-hidden="true">
                    <UserIcon size={14} />
                  </span>
                  <span className="cu-profile-trigger-email">{user.email}</span>
                  <ChevronDownIcon size={14} />
                </button>

                {profileOpen ? (
                  <div className="cu-profile-popover" role="menu">
                    <div className="cu-profile-meta">
                      <span className="cu-profile-email">{user.email}</span>
                      <span>
                        {isAdmin ? (
                          <span className="cu-badge cu-badge--primary">Admin</span>
                        ) : (
                          <span className="cu-badge cu-badge--warning">No admin role</span>
                        )}
                      </span>
                    </div>
                    <button
                      type="button"
                      role="menuitem"
                      className="cu-btn cu-btn--sm cu-btn--ghost cu-btn--block"
                      style={{ justifyContent: 'flex-start' }}
                      onClick={handleSignOut}
                    >
                      <LogOutIcon size={15} />
                      <span>Sign Out</span>
                    </button>
                  </div>
                ) : null}
              </div>
            ) : (
              <a href={MAIN_LOGIN_URL} className="cu-btn cu-btn--primary cu-btn--sm">
                Sign In
              </a>
            )}
          </div>
        </header>

        <main className="cu-content">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
