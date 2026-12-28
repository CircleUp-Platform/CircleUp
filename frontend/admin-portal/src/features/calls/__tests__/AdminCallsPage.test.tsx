import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { AxiosError, AxiosHeaders } from 'axios';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AdminAuthProvider } from '../../../app/providers/AdminAuthProvider';
import { AdminRoutes } from '../../../app/routes';
import * as portalRedirect from '../../auth/utils/portalRedirect';
import { adminCallsApi } from '../api/adminCallsApi';
import { AdminCallsPage } from '../pages/AdminCallsPage';
import type {
  AdminCallDetailResponse,
  AdminCallItemResponse,
  AdminCallPageResponse,
} from '../types/callTypes';

vi.mock('../api/adminCallsApi', () => ({
  adminCallsApi: {
    listCalls: vi.fn(),
    getCall: vi.fn(),
    getSummary: vi.fn(),
    lookupUserNames: vi.fn(),
    lookupGroupsByName: vi.fn(),
  },
}));

const CALL_ONE: AdminCallItemResponse = {
  id: 'call-1111',
  groupId: 'grp-1111',
  createdByUserId: 'usr-1111',
  callType: 'VIDEO',
  status: 'ACTIVE',
  startedAt: '2026-12-20T10:00:00Z',
  endedAt: null,
  endedByUserId: null,
  createdAt: '2026-12-20T10:00:00Z',
  updatedAt: '2026-12-20T10:00:00Z',
};

const CALL_DETAIL: AdminCallDetailResponse = {
  ...CALL_ONE,
  participantSummary: {
    joinedCount: 3,
    leftCount: 2,
    totalCount: 5,
  },
};

const PAGE_ZERO: AdminCallPageResponse = {
  items: [CALL_ONE],
  page: 0,
  size: 20,
  totalElements: 21,
  totalPages: 2,
  hasNext: true,
  hasPrevious: false,
};

const PAGE_ONE: AdminCallPageResponse = {
  items: [
    {
      ...CALL_ONE,
      id: 'call-2222',
      callType: 'AUDIO',
      status: 'ENDED',
      endedAt: '2026-12-20T11:00:00Z',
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

describe('AdminCallsPage', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(adminCallsApi.getSummary).mockResolvedValue({
      totalCalls: 14,
      activeCalls: 2,
      endedCalls: 12,
      audioCalls: 6,
      videoCalls: 8,
    });
    vi.mocked(adminCallsApi.lookupUserNames).mockResolvedValue({
      'usr-1111': 'Alice Sharma',
      'usr-2222': 'Rohan Verma',
    });
    vi.mocked(adminCallsApi.lookupGroupsByName).mockResolvedValue({
      ids: ['grp-1111'],
      names: { 'grp-1111': 'CircleUp Team' },
    });
  });

  it('loads summary, paginated list, and aggregate detail without forbidden fields or actions', async () => {
    vi.mocked(adminCallsApi.listCalls)
      .mockResolvedValueOnce(PAGE_ZERO)
      .mockResolvedValueOnce(PAGE_ONE);
    vi.mocked(adminCallsApi.getCall).mockResolvedValueOnce(CALL_DETAIL);

    render(<AdminCallsPage />);

    expect(await screen.findByText('call-1111')).toBeInTheDocument();
    expect(screen.getByText('14')).toBeInTheDocument();
    expect(screen.getByText('2')).toBeInTheDocument();
    expect(screen.getByText('Page 1 of 2')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Actions for call call-1111' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'View details' }));
    const modal = await screen.findByRole('dialog', { name: 'Call Details' });
    expect(modal).toHaveAttribute('aria-modal', 'true');
    expect(await within(modal).findByText('Participant Summary')).toBeInTheDocument();
    expect(within(modal).getByText('CircleUp Team')).toBeInTheDocument();
    expect(within(modal).getByText('Alice Sharma')).toBeInTheDocument();
    expect(within(modal).queryByText('Group ID')).not.toBeInTheDocument();
    expect(within(modal).queryByText('grp-1111')).not.toBeInTheDocument();
    expect(within(modal).getByText('Joined')).toBeInTheDocument();
    expect(within(modal).getByText('Left')).toBeInTheDocument();
    expect(within(modal).getByText('Total')).toBeInTheDocument();
    expect(within(modal).getByText('3')).toBeInTheDocument();
    expect(within(modal).getByText('2')).toBeInTheDocument();
    expect(within(modal).getByText('5')).toBeInTheDocument();
    expect(within(modal).queryByText('Active')).not.toBeInTheDocument();
    expect(within(modal).queryByText('Peak')).not.toBeInTheDocument();
    expect(screen.queryByText(/roomName/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/livekitToken/i)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /join/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /end call/i })).not.toBeInTheDocument();
    // Table remains rendered in background
    expect(screen.getByRole('table')).toBeInTheDocument();

    // Clicking inside modal does not close it
    fireEvent.click(modal);
    expect(screen.getByRole('dialog', { name: 'Call Details' })).toBeInTheDocument();

    // Close via Close button
    fireEvent.click(within(modal).getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog', { name: 'Call Details' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(await screen.findByText('call-2222')).toBeInTheDocument();
  });

  it('supports group name search, filters, date ranges, and sorting', async () => {
    vi.mocked(adminCallsApi.listCalls).mockResolvedValue({
      ...PAGE_ZERO,
      totalElements: 1,
      totalPages: 1,
      hasNext: false,
    });

    render(<AdminCallsPage />);
    expect(await screen.findByText('call-1111')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Group Name'), { target: { value: 'CircleUp' } });
    fireEvent.change(screen.getByLabelText('From date'), { target: { value: '2026-12-01' } });
    fireEvent.change(screen.getByLabelText('To date'), { target: { value: '2026-12-31' } });
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }));

    await waitFor(() => {
      expect(adminCallsApi.lookupGroupsByName).toHaveBeenCalledWith('CircleUp');
      expect(adminCallsApi.listCalls).toHaveBeenLastCalledWith(
        expect.objectContaining({
          groupId: 'grp-1111',
          from: '2026-12-01T00:00:00Z',
          to: '2026-12-31T23:59:59.999Z',
          page: 0,
        }),
      );
    });

    fireEvent.change(screen.getByLabelText('Call type'), { target: { value: 'AUDIO' } });
    fireEvent.change(screen.getByLabelText('Status'), { target: { value: 'ENDED' } });
    fireEvent.change(screen.getByLabelText('Started order'), { target: { value: 'asc' } });

    await waitFor(() => {
      expect(adminCallsApi.listCalls).toHaveBeenLastCalledWith(
        expect.objectContaining({ callType: 'AUDIO', status: 'ENDED', sort: 'asc' }),
      );
    });

    fireEvent.click(screen.getByRole('button', { name: 'Reset' }));
    expect(screen.getByLabelText('Group Name')).toHaveValue('');
  });

  it('closes modal via backdrop and Escape and displays Ended By name with fallbacks', async () => {
    vi.mocked(adminCallsApi.lookupUserNames).mockResolvedValue({});
    vi.mocked(adminCallsApi.lookupGroupsByName).mockResolvedValue({ ids: [], names: {} });
    vi.mocked(adminCallsApi.listCalls).mockResolvedValueOnce({
      ...PAGE_ZERO,
      totalElements: 1,
      totalPages: 1,
      hasNext: false,
    });
    vi.mocked(adminCallsApi.getCall).mockResolvedValue({
      ...CALL_DETAIL,
      status: 'ENDED',
      endedByUserId: 'usr-2222',
    });

    render(<AdminCallsPage />);
    expect(await screen.findByText('call-1111')).toBeInTheDocument();
    expect(screen.getByText('Group unavailable')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Actions for call call-1111' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'View details' }));
    const modal = await screen.findByRole('dialog', { name: 'Call Details' });
    expect(within(modal).getAllByText('Unknown user').length).toBe(2);
    fireEvent.click(screen.getByTestId('call-details-backdrop'));
    expect(screen.queryByRole('dialog', { name: 'Call Details' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Actions for call call-1111' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'View details' }));
    expect(await screen.findByRole('dialog', { name: 'Call Details' })).toBeInTheDocument();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: 'Call Details' })).not.toBeInTheDocument();
  });

  it('handles empty, 400, 401, 403, and 404 states cleanly', async () => {
    vi.mocked(adminCallsApi.listCalls).mockResolvedValueOnce({
      items: [],
      page: 0,
      size: 20,
      totalElements: 0,
      totalPages: 0,
      hasNext: false,
      hasPrevious: false,
    });
    const u1 = render(<AdminCallsPage />);
    expect(await screen.findByText('No call sessions match the current filters.')).toBeInTheDocument();
    u1.unmount();

    vi.mocked(adminCallsApi.listCalls).mockRejectedValueOnce(axiosStatus(400, 'Bad filter'));
    const u2 = render(<AdminCallsPage />);
    expect(await screen.findByText('Bad filter')).toBeInTheDocument();
    u2.unmount();

    vi.mocked(adminCallsApi.listCalls).mockRejectedValueOnce(axiosStatus(401));
    const u3 = render(<AdminCallsPage />);
    expect(await screen.findByText(/Your administrator session has expired/i)).toBeInTheDocument();
    u3.unmount();

    vi.mocked(adminCallsApi.listCalls).mockRejectedValueOnce(axiosStatus(403));
    const u4 = render(<AdminCallsPage />);
    expect(
      await screen.findByText(/Administrator privileges are required to view call metadata/i),
    ).toBeInTheDocument();
    u4.unmount();

    vi.mocked(adminCallsApi.listCalls).mockResolvedValueOnce({
      ...PAGE_ZERO,
      totalElements: 1,
      totalPages: 1,
      hasNext: false,
    });
    vi.mocked(adminCallsApi.getCall).mockRejectedValueOnce(axiosStatus(404));
    render(<AdminCallsPage />);
    expect(await screen.findByText('call-1111')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Actions for call call-1111' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'View details' }));
    expect(await screen.findByText('The requested call session was not found.')).toBeInTheDocument();
  });

  it('protects /calls route for unauthenticated users', async () => {
    const redirectSpy = vi
      .spyOn(portalRedirect, 'redirectToMainLogin')
      .mockImplementation(() => undefined);

    render(
      <MemoryRouter initialEntries={['/calls']}>
        <AdminAuthProvider>
          <AdminRoutes />
        </AdminAuthProvider>
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(redirectSpy).toHaveBeenCalledWith(portalRedirect.buildCentralLoginUrl('/calls'));
    });
    redirectSpy.mockRestore();
  });
});
