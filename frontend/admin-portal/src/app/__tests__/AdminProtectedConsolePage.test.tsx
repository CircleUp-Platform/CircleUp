import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { AdminAuthProvider } from '../providers/AdminAuthProvider';
import { AdminProtectedConsolePage } from '../pages/AdminProtectedConsolePage';

const EXPECTED_MODULES = [
  { name: 'User Management', href: '/users' },
  { name: 'Group Management', href: '/groups' },
  { name: 'Event Management', href: '/events' },
  { name: 'Media Oversight', href: '/media' },
  { name: 'Call Oversight', href: '/calls' },
  { name: 'Moderation Reports', href: '/reports' },
  { name: 'Audit Logs', href: '/audit-logs' },
  { name: 'Platform Rules', href: '/rules' },
  { name: 'Guardian Consents', href: '/guardian-consents' },
];

describe('AdminProtectedConsolePage', () => {
  it('renders compact Security Boundary and all 9 Admin Module cards with working navigation links', () => {
    render(
      <MemoryRouter initialEntries={['/console']}>
        <AdminAuthProvider
          initialSession={{
            accessToken: 'admin-jwt',
            user: { id: 'admin-1', email: 'admin@circleup.test', roles: ['ROLE_ADMIN'] },
          }}
        >
          <AdminProtectedConsolePage />
        </AdminAuthProvider>
      </MemoryRouter>,
    );

    expect(screen.getByRole('heading', { name: 'Admin Console' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Security Boundary' })).toBeInTheDocument();
    expect(screen.getByText(/admin@circleup\.test/i)).toBeInTheDocument();
    expect(screen.getByText('9 operational modules')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Platform Overview' })).toHaveAttribute(
      'href',
      '/dashboard',
    );

    for (const mod of EXPECTED_MODULES) {
      expect(screen.getByRole('heading', { name: mod.name })).toBeInTheDocument();
      expect(screen.getByRole('link', { name: `Open ${mod.name}` })).toHaveAttribute(
        'href',
        mod.href,
      );
    }
  });
});
