import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { AxiosError, AxiosHeaders } from 'axios';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { adminAuditLogsApi } from '../api/adminAuditLogsApi';
import { AdminAuditLogsPage } from '../pages/AdminAuditLogsPage';
import type { AdminAuditLogPageResponse, AdminAuditLogResponse } from '../types/auditLogTypes';

vi.mock('../api/adminAuditLogsApi', () => ({
  adminAuditLogsApi: {
    listAuditLogs: vi.fn(),
  },
}));

const ENTRY_ONE: AdminAuditLogResponse = {
  id: 'aaaa0001-0000-0000-0000-000000000001',
  userId: 'bbbb0001-0000-0000-0000-000000000001',
  eventType: 'ADMIN_USER_DISABLED',
  outcome: 'SUCCESS',
  eventTimestamp: '2026-12-23T12:00:00Z',
  correlationId: 'corr-123',
  sourceIp: '127.0.0.1',
  userAgent: 'Vitest',
  metadata: 'targetUserId=target-1',
};

const PAGE_ZERO: AdminAuditLogPageResponse = {
  items: [ENTRY_ONE],
  page: 0,
  size: 20,
  totalElements: 21,
  totalPages: 2,
  hasNext: true,
  hasPrevious: false,
};

const PAGE_ONE: AdminAuditLogPageResponse = {
  items: [
    {
      ...ENTRY_ONE,
      id: 'aaaa0002-0000-0000-0000-000000000002',
      eventType: 'LOGIN_FAILURE',
      outcome: 'FAILURE',
      metadata: 'reason=bad_creds',
    },
  ],
  page: 1,
  size: 20,
  totalElements: 21,
  totalPages: 2,
  hasNext: false,
  hasPrevious: true,
};

function axiosStatus(status: number, message = 'Request failed'): AxiosError {
  return new AxiosError(message, 'ERR', undefined, undefined, {
    status,
    statusText: 'Error',
    headers: new AxiosHeaders(),
    config: { headers: new AxiosHeaders() },
    data: { message, code: `HTTP_${status}` },
  });
}

describe('AdminAuditLogsPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('loads audit logs, opens event details modal, and supports pagination', async () => {
    vi.mocked(adminAuditLogsApi.listAuditLogs)
      .mockResolvedValueOnce(PAGE_ZERO)
      .mockResolvedValueOnce(PAGE_ONE);

    render(<AdminAuditLogsPage />);

    expect(await screen.findByText('ADMIN_USER_DISABLED')).toBeInTheDocument();
    expect(screen.getByText('Page 1 of 2')).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'Actor ID' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Actions for event/i }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'View details' }));
    const dialog = await screen.findByRole('dialog', { name: 'Event Details' });
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(screen.getByTestId('audit-details-backdrop')).toBeInTheDocument();
    expect(screen.getByRole('table')).toBeInTheDocument();
    expect(screen.getByText('corr-123')).toBeInTheDocument();
    expect(screen.getByText('targetUserId=target-1')).toBeInTheDocument();
    expect(dialog).toHaveTextContent('Actor ID');
    expect(dialog).not.toHaveTextContent('Actor UUID');

    // Clicking inside the dialog does not dismiss it
    fireEvent.click(dialog);
    expect(screen.getByRole('dialog', { name: 'Event Details' })).toBeInTheDocument();

    // Closing via Close button dismisses modal
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog', { name: 'Event Details' })).not.toBeInTheDocument();

    // Closing via backdrop click dismisses modal
    fireEvent.click(screen.getByRole('button', { name: /Actions for event/i }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'View details' }));
    expect(await screen.findByRole('dialog', { name: 'Event Details' })).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('audit-details-backdrop'));
    expect(screen.queryByRole('dialog', { name: 'Event Details' })).not.toBeInTheDocument();

    // Closing via Escape key dismisses modal
    fireEvent.click(screen.getByRole('button', { name: /Actions for event/i }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'View details' }));
    expect(await screen.findByRole('dialog', { name: 'Event Details' })).toBeInTheDocument();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: 'Event Details' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(await screen.findByText('LOGIN_FAILURE')).toBeInTheDocument();
    expect(adminAuditLogsApi.listAuditLogs).toHaveBeenLastCalledWith(
      expect.objectContaining({ page: 1, size: 20, sort: 'desc' }),
    );
  });

  it('applies event type, outcome, actor ID, and date range filters', async () => {
    vi.mocked(adminAuditLogsApi.listAuditLogs).mockResolvedValue({
      ...PAGE_ZERO,
      totalElements: 1,
      totalPages: 1,
      hasNext: false,
    });

    render(<AdminAuditLogsPage />);
    expect(await screen.findByText('ADMIN_USER_DISABLED')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Event type'), {
      target: { value: 'LOGIN_FAILURE' },
    });
    await waitFor(() => {
      expect(adminAuditLogsApi.listAuditLogs).toHaveBeenLastCalledWith(
        expect.objectContaining({ eventType: 'LOGIN_FAILURE', page: 0 }),
      );
    });

    fireEvent.change(screen.getByLabelText('Outcome'), {
      target: { value: 'FAILURE' },
    });
    await waitFor(() => {
      expect(adminAuditLogsApi.listAuditLogs).toHaveBeenLastCalledWith(
        expect.objectContaining({ outcome: 'FAILURE', page: 0 }),
      );
    });

    fireEvent.change(screen.getByLabelText('From date'), {
      target: { value: '2026-12-01' },
    });
    fireEvent.change(screen.getByLabelText('To date'), {
      target: { value: '2026-12-31' },
    });
    const actorInput = screen.getByLabelText('Actor ID');
    expect(actorInput).toHaveAttribute('placeholder', 'Enter Actor ID');
    fireEvent.change(actorInput, {
      target: { value: ENTRY_ONE.userId },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }));

    await waitFor(() => {
      expect(adminAuditLogsApi.listAuditLogs).toHaveBeenLastCalledWith(
        expect.objectContaining({
          actorId: ENTRY_ONE.userId,
          from: '2026-12-01T00:00:00Z',
          to: '2026-12-31T23:59:59.999Z',
          page: 0,
        }),
      );
    });
  });

  it('shows forbidden message on 403 and empty state when no logs exist', async () => {
    vi.mocked(adminAuditLogsApi.listAuditLogs).mockRejectedValueOnce(axiosStatus(403));

    const { unmount } = render(<AdminAuditLogsPage />);
    expect(
      await screen.findByText(/Administrator privileges are required to view audit logs/i),
    ).toBeInTheDocument();
    unmount();

    vi.mocked(adminAuditLogsApi.listAuditLogs).mockResolvedValueOnce({
      items: [],
      page: 0,
      size: 20,
      totalElements: 0,
      totalPages: 0,
      hasNext: false,
      hasPrevious: false,
    });
    render(<AdminAuditLogsPage />);
    expect(
      await screen.findByText('No audit log events match the current filters.'),
    ).toBeInTheDocument();
  });
});
