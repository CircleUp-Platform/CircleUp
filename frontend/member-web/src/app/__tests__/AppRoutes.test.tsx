import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { AuthProvider } from '../providers/AuthProvider';
import { REGISTERED_NAV_ITEMS, UPCOMING_NAV_GROUPS } from '../layout/navItems';
import { AppRoutes } from '../routes';

describe('Member Web AppRoutes', () => {
  it('redirects unauthenticated visitors on / to the unified /login entry page', () => {
    render(
      <MemoryRouter initialEntries={['/']}>
        <AuthProvider>
          <AppRoutes />
        </AuthProvider>
      </MemoryRouter>,
    );

    expect(screen.getByRole('heading', { name: 'Sign in to CircleUp' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Create Account' })).toBeInTheDocument();
  });

  it('redirects authenticated ROLE_USER visitors on / to /dashboard', async () => {
    render(
      <MemoryRouter initialEntries={['/']}>
        <AuthProvider
          initialSession={{
            accessToken: 'member-jwt',
            user: { id: 'u-1', email: 'member@circleup.test', roles: ['ROLE_USER'] },
          }}
        >
          <AppRoutes />
        </AuthProvider>
      </MemoryRouter>,
    );

    expect(
      await screen.findByRole('heading', { name: /good (morning|afternoon|evening)/i }, { timeout: 5000 }),
    ).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Your circles' })).toBeInTheDocument();
    expect(screen.queryByText(/Agent 2/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Sprint 3/i)).not.toBeInTheDocument();
  });

  it('renders NotFoundPage for unknown routes', () => {
    render(
      <MemoryRouter initialEntries={['/unknown-route']}>
        <AuthProvider>
          <AppRoutes />
        </AuthProvider>
      </MemoryRouter>,
    );

    expect(screen.getByRole('heading', { name: 'Page Not Found' })).toBeInTheDocument();
  });

  it('protects /media and /media/albums/:albumId for unauthenticated visitors and allows ROLE_USER', async () => {
    const { unmount } = render(
      <MemoryRouter initialEntries={['/media']}>
        <AuthProvider>
          <AppRoutes />
        </AuthProvider>
      </MemoryRouter>,
    );

    expect(screen.getByRole('heading', { name: 'Sign in to CircleUp' })).toBeInTheDocument();
    unmount();

    render(
      <MemoryRouter initialEntries={['/media']}>
        <AuthProvider
          initialSession={{
            accessToken: 'member-jwt',
            user: { id: 'u-1', email: 'member@circleup.test', roles: ['ROLE_USER'] },
          }}
        >
          <AppRoutes />
        </AuthProvider>
      </MemoryRouter>,
    );

    expect(
      await screen.findByRole('heading', { name: 'Media Albums' }, { timeout: 5000 }),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Circles' })).toHaveAttribute('href', '/circles');
  });

  it('mounts Profile, Groups, and Invitations routes using authenticated user.id without placeholder notices', () => {
    const session = {
      accessToken: 'member-jwt',
      user: { id: 'auth-uuid-42', email: 'member@circleup.test', roles: ['ROLE_USER'] },
    };

    const routes = ['/profile', '/groups', '/invitations'];
    for (const path of routes) {
      const { unmount } = render(
        <MemoryRouter initialEntries={[path]}>
          <AuthProvider initialSession={session}>
            <AppRoutes />
          </AuthProvider>
        </MemoryRouter>,
      );

      expect(screen.queryByText(/Waiting on Agent 1 \/ Agent 2/i)).not.toBeInTheDocument();
      unmount();
    }
  });

  it('protects /expenses and /groups/:groupId/expenses for unauthenticated visitors and allows ROLE_USER', async () => {
    const { unmount } = render(
      <MemoryRouter initialEntries={['/expenses']}>
        <AuthProvider>
          <AppRoutes />
        </AuthProvider>
      </MemoryRouter>,
    );

    expect(screen.getByRole('heading', { name: 'Sign in to CircleUp' })).toBeInTheDocument();
    unmount();

    const { unmount: unmountNested } = render(
      <MemoryRouter initialEntries={['/groups/11111111-1111-4111-8111-111111111111/expenses']}>
        <AuthProvider>
          <AppRoutes />
        </AuthProvider>
      </MemoryRouter>,
    );

    expect(screen.getByRole('heading', { name: 'Sign in to CircleUp' })).toBeInTheDocument();
    unmountNested();

    render(
      <MemoryRouter initialEntries={['/expenses']}>
        <AuthProvider
          initialSession={{
            accessToken: 'member-jwt',
            user: { id: 'u-1', email: 'member@circleup.test', roles: ['ROLE_USER'] },
          }}
        >
          <AppRoutes />
        </AuthProvider>
      </MemoryRouter>,
    );

    expect(
      await screen.findByRole('heading', { name: 'Group Expenses' }, { timeout: 5000 }),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Circles' })).toHaveAttribute('href', '/circles');
  });

  it('protects /location for unauthenticated visitors and allows ROLE_USER', async () => {
    const { unmount } = render(
      <MemoryRouter initialEntries={['/location']}>
        <AuthProvider>
          <AppRoutes />
        </AuthProvider>
      </MemoryRouter>,
    );

    expect(screen.getByRole('heading', { name: 'Sign in to CircleUp' })).toBeInTheDocument();
    unmount();

    render(
      <MemoryRouter initialEntries={['/location']}>
        <AuthProvider
          initialSession={{
            accessToken: 'member-jwt',
            user: { id: 'u-1', email: 'member@circleup.test', roles: ['ROLE_USER'] },
          }}
        >
          <AppRoutes />
        </AuthProvider>
      </MemoryRouter>,
    );

    expect(
      await screen.findByRole('heading', { name: 'Location Sharing' }, { timeout: 5000 }),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Circles' })).toHaveAttribute('href', '/circles');
    expect(REGISTERED_NAV_ITEMS.some((item) => item.to === '/circles' && item.label === 'Circles')).toBe(true);
    expect(
      UPCOMING_NAV_GROUPS.flatMap((group) => group.items).some((item) => item.label === 'Location'),
    ).toBe(false);
  });
});
