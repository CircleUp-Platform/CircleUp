import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AdminAuthProvider } from '../../../app/providers/AdminAuthProvider';
import { AdminRoutes } from '../../../app/routes';
import { adminAuditLogsApi } from '../../audit-logs/api/adminAuditLogsApi';
import { adminCallsApi } from '../../calls/api/adminCallsApi';
import { adminEventsApi } from '../../events/api/adminEventsApi';
import { adminGroupsApi } from '../../groups/api/adminGroupsApi';
import { adminMediaApi } from '../../media/api/adminMediaApi';
import { adminReportsApi } from '../../reports/api/adminReportsApi';
import { adminUsersApi } from '../../users/api/adminUsersApi';

vi.mock('../../users/api/adminUsersApi', () => ({
  adminUsersApi: {
    getUserSummary: vi.fn(),
    listUsers: vi.fn(),
    getUser: vi.fn(),
    updateStatus: vi.fn(),
    updateRole: vi.fn(),
  },
}));

vi.mock('../../reports/api/adminReportsApi', () => ({
  adminReportsApi: {
    listQueue: vi.fn(),
    getReport: vi.fn(),
    startReview: vi.fn(),
    decideReport: vi.fn(),
  },
}));

vi.mock('../../audit-logs/api/adminAuditLogsApi', () => ({
  adminAuditLogsApi: {
    listAuditLogs: vi.fn(),
  },
}));

vi.mock('../../groups/api/adminGroupsApi', () => ({
  adminGroupsApi: {
    getSummary: vi.fn(),
    listGroups: vi.fn(),
    getGroup: vi.fn(),
  },
}));

vi.mock('../../events/api/adminEventsApi', () => ({
  adminEventsApi: {
    getSummary: vi.fn(),
    listEvents: vi.fn(),
    getEvent: vi.fn(),
  },
}));

vi.mock('../../media/api/adminMediaApi', () => ({
  adminMediaApi: {
    getSummary: vi.fn(),
    listMedia: vi.fn(),
    getMedia: vi.fn(),
  },
}));

vi.mock('../../calls/api/adminCallsApi', () => ({
  adminCallsApi: {
    getSummary: vi.fn(),
    listCalls: vi.fn(),
    getCall: vi.fn(),
  },
}));

describe('Admin Dashboard (Platform Overview)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(adminUsersApi.getUserSummary).mockResolvedValue({
      totalUsers: 12,
      enabledUsers: 10,
      disabledUsers: 2,
      adminUsers: 3,
    });
    vi.mocked(adminReportsApi.listQueue).mockResolvedValue({
      content: [],
      page: 0,
      size: 1,
      totalElements: 4,
      totalPages: 4,
      first: true,
      last: false,
    });
    vi.mocked(adminGroupsApi.getSummary).mockResolvedValue({
      totalGroups: 9,
      activeGroups: 7,
      archivedGroups: 2,
    });
    vi.mocked(adminEventsApi.getSummary).mockResolvedValue({
      totalEvents: 15,
      upcomingEvents: 6,
      cancelledEvents: 3,
    });
    vi.mocked(adminMediaApi.getSummary).mockResolvedValue({
      totalItems: 25,
      readyItems: 20,
      pendingItems: 3,
      failedItems: 2,
      imageCount: 18,
      videoCount: 7,
      totalStorageBytes: 4096,
    });
    vi.mocked(adminCallsApi.getSummary).mockResolvedValue({
      totalCalls: 8,
      activeCalls: 1,
      endedCalls: 7,
      audioCalls: 3,
      videoCalls: 5,
    });
    vi.mocked(adminAuditLogsApi.listAuditLogs).mockResolvedValue({
      items: [
        {
          id: 'log-1',
          userId: 'admin-1',
          eventType: 'ADMIN_USER_ENABLED',
          outcome: 'SUCCESS',
          eventTimestamp: '2026-12-23T12:00:00Z',
          correlationId: 'corr-1',
          sourceIp: '127.0.0.1',
          userAgent: 'Test',
          metadata: null,
        },
      ],
      page: 0,
      size: 5,
      totalElements: 1,
      totalPages: 1,
      hasNext: false,
      hasPrevious: false,
    });
  });

  function renderAuthenticatedDashboard() {
    return render(
      <MemoryRouter initialEntries={['/dashboard']}>
        <AdminAuthProvider
          initialSession={{
            accessToken: 'admin-jwt',
            user: { id: 'admin-1', email: 'admin@circleup.test', roles: ['ROLE_ADMIN'] },
          }}
        >
          <AdminRoutes />
        </AdminAuthProvider>
      </MemoryRouter>,
    );
  }

  it('renders Platform Overview hero with live metrics and recent audit activity', async () => {
    renderAuthenticatedDashboard();

    expect(screen.getByRole('heading', { name: 'Platform Overview' })).toBeInTheDocument();
    expect(screen.getByText('Active ROLE_ADMIN')).toBeInTheDocument();

    expect(await screen.findByText('12')).toBeInTheDocument();
    expect(screen.getByText('10 / 2')).toBeInTheDocument();
    expect(screen.getByText('3')).toBeInTheDocument();
    expect(screen.getByText('7')).toBeInTheDocument();
    expect(screen.getByText('6')).toBeInTheDocument();
    expect(screen.getByText('25')).toBeInTheDocument();
    expect(screen.getByText('1')).toBeInTheDocument();
    expect(screen.getByText('4')).toBeInTheDocument();
    expect(screen.getByText('ADMIN_USER_ENABLED (SUCCESS)')).toBeInTheDocument();
    expect(screen.getAllByText('Live Data')).toHaveLength(8);
  });

  it('shows honest unavailable states when metrics and activity fail to load', async () => {
    vi.mocked(adminUsersApi.getUserSummary).mockRejectedValueOnce(new Error('down'));
    vi.mocked(adminGroupsApi.getSummary).mockRejectedValueOnce(new Error('down'));
    vi.mocked(adminEventsApi.getSummary).mockRejectedValueOnce(new Error('down'));
    vi.mocked(adminMediaApi.getSummary).mockRejectedValueOnce(new Error('down'));
    vi.mocked(adminCallsApi.getSummary).mockRejectedValueOnce(new Error('down'));
    vi.mocked(adminReportsApi.listQueue).mockRejectedValueOnce(new Error('down'));
    vi.mocked(adminAuditLogsApi.listAuditLogs).mockRejectedValueOnce(new Error('down'));

    renderAuthenticatedDashboard();

    expect(await screen.findAllByText('Unavailable')).toHaveLength(16);
    expect(screen.getByText('Recent audit activity is currently unavailable.')).toBeInTheDocument();
  });

  it('renders Platform Services without fabricating healthy statuses', async () => {
    renderAuthenticatedDashboard();

    expect(screen.getByText('Auth Service')).toBeInTheDocument();
    expect(screen.getByText('Member Web')).toBeInTheDocument();
    expect(screen.getByText('Admin Portal')).toBeInTheDocument();
    expect(screen.getByText('PostgreSQL')).toBeInTheDocument();
    expect(screen.getByText('Valkey')).toBeInTheDocument();

    expect(screen.getAllByText('Status unavailable')).toHaveLength(5);
    expect(await screen.findByText('12')).toBeInTheDocument();
  });

  it('links Admin Console, User Management, Moderation Reports, and Audit Logs', async () => {
    renderAuthenticatedDashboard();

    expect(screen.getByRole('link', { name: /Admin Console.*Open/i })).toHaveAttribute(
      'href',
      '/console',
    );
    expect(screen.getByRole('link', { name: /User Management.*Open/i })).toHaveAttribute(
      'href',
      '/users',
    );
    expect(screen.getByRole('link', { name: /Group Management.*Open/i })).toHaveAttribute(
      'href',
      '/groups',
    );
    expect(screen.getByRole('link', { name: /Event Management.*Open/i })).toHaveAttribute(
      'href',
      '/events',
    );
    expect(screen.getByRole('link', { name: /Media Oversight.*Open/i })).toHaveAttribute(
      'href',
      '/media',
    );
    expect(screen.getByRole('link', { name: /Call Oversight.*Open/i })).toHaveAttribute(
      'href',
      '/calls',
    );
    expect(screen.getByRole('link', { name: /Moderation Reports.*Open/i })).toHaveAttribute(
      'href',
      '/reports',
    );
    expect(screen.getByRole('link', { name: /Audit Logs.*Open/i })).toHaveAttribute(
      'href',
      '/audit-logs',
    );

    expect(screen.getByRole('link', { name: 'Platform Rules' })).toHaveAttribute('href', '/rules');
    expect(screen.queryByText('Coming Soon')).not.toBeInTheDocument();
    expect(await screen.findByText('12')).toBeInTheDocument();
  });
});
