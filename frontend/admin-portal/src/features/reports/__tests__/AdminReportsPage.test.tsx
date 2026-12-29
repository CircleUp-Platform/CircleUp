import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { AxiosError, AxiosHeaders } from 'axios';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { adminReportsApi } from '../api/adminReportsApi';
import { AdminReportsPage } from '../pages/AdminReportsPage';
import type { PageResponse, ReportResponse } from '../types/reportTypes';

vi.mock('../api/adminReportsApi', () => ({
  adminReportsApi: {
    listQueue: vi.fn(),
    getReport: vi.fn(),
    startReview: vi.fn(),
    decideReport: vi.fn(),
    lookupUserNames: vi.fn(),
    lookupGroupNames: vi.fn(),
  },
}));

const SAMPLE: ReportResponse = {
  id: 'aaaa1111-1111-1111-1111-111111111111',
  reporterUserId: 'bbbb2222-2222-2222-2222-222222222222',
  targetType: 'GROUP',
  targetId: 'cccc3333-3333-3333-3333-333333333333',
  reason: 'HARASSMENT',
  description: 'Abusive group name',
  status: 'PENDING',
  assignedAdminId: null,
  resolutionNote: null,
  resolvedAt: null,
  resolvedByUserId: null,
  createdAt: '2026-12-23T12:00:00Z',
  updatedAt: '2026-12-23T12:00:00Z',
  moderationActions: [],
};

const PAGE: PageResponse<ReportResponse> = {
  content: [SAMPLE],
  page: 0,
  size: 15,
  totalElements: 1,
  totalPages: 1,
  first: true,
  last: true,
};

function axiosStatus(status: number): AxiosError {
  return new AxiosError('err', 'ERR', undefined, undefined, {
    status,
    statusText: 'Error',
    headers: new AxiosHeaders(),
    config: { headers: new AxiosHeaders() },
    data: {},
  });
}

describe('AdminReportsPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(adminReportsApi.lookupUserNames).mockResolvedValue({
      'bbbb2222-2222-2222-2222-222222222222': 'Alice Sharma',
      'admin-1111': 'Priya Admin',
      'dddd4444-4444-4444-4444-444444444444': 'Rohan Verma',
    });
    vi.mocked(adminReportsApi.lookupGroupNames).mockResolvedValue({
      'cccc3333-3333-3333-3333-333333333333': 'CircleUp Team',
    });
  });

  it('loads queue, opens centered details modal with names, resolves report with actor name, and closes modal', async () => {
    const resolved: ReportResponse = {
      ...SAMPLE,
      status: 'RESOLVED',
      resolutionNote: 'Reviewed and closed.',
      moderationActions: [
        {
          id: 'act-1',
          reportId: SAMPLE.id,
          actorUserId: 'admin-1111',
          actionType: 'RESOLVE',
          fromStatus: 'PENDING',
          toStatus: 'RESOLVED',
          note: 'Reviewed and closed.',
          createdAt: '2026-12-23T12:10:00Z',
        },
      ],
    };

    vi.mocked(adminReportsApi.listQueue).mockResolvedValue(PAGE);
    vi.mocked(adminReportsApi.getReport).mockResolvedValueOnce(SAMPLE);
    vi.mocked(adminReportsApi.decideReport).mockResolvedValueOnce(resolved);

    render(<AdminReportsPage />);
    expect(await screen.findByText(/GROUP · HARASSMENT/i)).toBeInTheDocument();
    expect(await screen.findByText(/Reporter: Alice Sharma/i)).toBeInTheDocument();
    expect(screen.getByText(/Target: CircleUp Team/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'View details' }));
    const modal = await screen.findByRole('dialog', { name: /Report aaaa1111/i });
    expect(modal).toHaveAttribute('aria-modal', 'true');
    expect(await within(modal).findByText('Abusive group name')).toBeInTheDocument();

    // Clicking inside modal does not close it
    fireEvent.click(modal);
    expect(screen.getByRole('dialog', { name: /Report aaaa1111/i })).toBeInTheDocument();

    fireEvent.click(within(modal).getByRole('button', { name: /^Resolve$/ }));
    fireEvent.change(within(modal).getByLabelText(/Resolution note/i), {
      target: { value: 'Reviewed and closed.' },
    });
    fireEvent.click(within(modal).getByRole('button', { name: /^Confirm Decision$/ }));

    expect(await within(modal).findByText('Report marked as Resolved.')).toBeInTheDocument();
    await waitFor(() => {
      const auditHeading = within(modal).getByRole('heading', { name: /^Audit History$/ });
      const auditList = auditHeading.parentElement?.querySelector('ul');
      expect(auditList).not.toBeNull();
      const scoped = within(auditList as HTMLUListElement);
      expect(scoped.getByText('RESOLVE', { exact: true })).toBeInTheDocument();
      expect(scoped.getByText(/PENDING → RESOLVED/)).toBeInTheDocument();
      expect(scoped.getByText(/Actor: Priya Admin/)).toBeInTheDocument();
    });

    // Close via Close button
    fireEvent.click(within(modal).getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog', { name: /Report aaaa1111/i })).not.toBeInTheDocument();

    // Reopen and close via backdrop click
    vi.mocked(adminReportsApi.getReport).mockResolvedValueOnce(SAMPLE);
    fireEvent.click(screen.getByRole('button', { name: 'View details' }));
    expect(await screen.findByRole('dialog', { name: /Report aaaa1111/i })).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('report-details-backdrop'));
    expect(screen.queryByRole('dialog', { name: /Report aaaa1111/i })).not.toBeInTheDocument();

    // Reopen and close via Escape key
    vi.mocked(adminReportsApi.getReport).mockResolvedValueOnce(SAMPLE);
    fireEvent.click(screen.getByRole('button', { name: 'View details' }));
    expect(await screen.findByRole('dialog', { name: /Report aaaa1111/i })).toBeInTheDocument();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: /Report aaaa1111/i })).not.toBeInTheDocument();
  });

  it('resolves USER target names and falls back gracefully when names are missing', async () => {
    const userReport: ReportResponse = {
      ...SAMPLE,
      id: 'eeee5555-5555-5555-5555-555555555555',
      targetType: 'USER',
      targetId: 'dddd4444-4444-4444-4444-444444444444',
    };
    vi.mocked(adminReportsApi.listQueue).mockResolvedValueOnce({
      ...PAGE,
      content: [userReport],
    });
    render(<AdminReportsPage />);
    expect(await screen.findByText(/Target: Rohan Verma/i)).toBeInTheDocument();

    vi.mocked(adminReportsApi.lookupUserNames).mockResolvedValue({});
    vi.mocked(adminReportsApi.lookupGroupNames).mockResolvedValue({});
    vi.mocked(adminReportsApi.listQueue).mockResolvedValueOnce(PAGE);
    render(<AdminReportsPage />);
    expect(await screen.findByText(/Reporter: Unknown User/i)).toBeInTheDocument();
    expect(screen.getByText(/Target: Unknown Group/i)).toBeInTheDocument();
  });

  it('shows forbidden message on 403', async () => {
    vi.mocked(adminReportsApi.listQueue).mockRejectedValueOnce(axiosStatus(403));
    render(<AdminReportsPage />);
    expect(await screen.findByText(/Administrator privileges are required/i)).toBeInTheDocument();
  });
});
