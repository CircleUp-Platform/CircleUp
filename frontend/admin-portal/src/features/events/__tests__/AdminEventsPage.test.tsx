import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { AxiosError, AxiosHeaders } from 'axios';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AdminAuthProvider } from '../../../app/providers/AdminAuthProvider';
import { AdminRoutes } from '../../../app/routes';
import * as portalRedirect from '../../auth/utils/portalRedirect';
import { adminEventsApi } from '../api/adminEventsApi';
import { AdminEventsPage } from '../pages/AdminEventsPage';
import type {
  AdminEventDetailResponse,
  AdminEventItemResponse,
  AdminEventPageResponse,
} from '../types/eventTypes';

vi.mock('../api/adminEventsApi', () => ({
  adminEventsApi: {
    listEvents: vi.fn(),
    getEvent: vi.fn(),
    getSummary: vi.fn(),
    lookupUserNames: vi.fn(),
    lookupGroupsByName: vi.fn(),
  },
}));

const EVENT_ONE: AdminEventItemResponse = {
  id: 'evt-1111',
  groupId: 'grp-1111',
  title: 'Ooty Meetup',
  location: 'Town Hall',
  startTime: '2026-12-28T10:00:00Z',
  endTime: '2026-12-28T12:00:00Z',
  rsvpDeadline: '2026-12-27T18:00:00Z',
  maxAttendees: 50,
  createdByUserId: 'usr-creator-1',
  status: 'SCHEDULED',
  createdAt: '2026-12-20T10:00:00Z',
  updatedAt: '2026-12-21T10:00:00Z',
};

const EVENT_DETAIL: AdminEventDetailResponse = {
  ...EVENT_ONE,
  description: 'Annual meetup description',
  rsvpSummary: {
    goingCount: 12,
    maybeCount: 3,
    notGoingCount: 2,
    totalCount: 17,
  },
};

const PAGE_ZERO: AdminEventPageResponse = {
  items: [EVENT_ONE],
  page: 0,
  size: 20,
  totalElements: 21,
  totalPages: 2,
  hasNext: true,
  hasPrevious: false,
};

const PAGE_ONE: AdminEventPageResponse = {
  items: [
    {
      ...EVENT_ONE,
      id: 'evt-2222',
      title: 'Cancelled Planning Call',
      status: 'CANCELLED',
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

describe('AdminEventsPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(adminEventsApi.lookupUserNames).mockResolvedValue({
      'usr-creator-1': 'Priya Nair',
    });
    vi.mocked(adminEventsApi.lookupGroupsByName).mockResolvedValue({
      ids: ['grp-1111'],
      names: { 'grp-1111': 'CircleUp Team' },
    });
  });

  it('loads paginated events list and supports pagination', async () => {
    vi.mocked(adminEventsApi.listEvents)
      .mockResolvedValueOnce(PAGE_ZERO)
      .mockResolvedValueOnce(PAGE_ONE);

    render(<AdminEventsPage />);

    expect(await screen.findByText('Ooty Meetup')).toBeInTheDocument();
    expect(screen.getByText('evt-1111')).toBeInTheDocument();
    expect(screen.getByText('Page 1 of 2')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(await screen.findByText('Cancelled Planning Call')).toBeInTheDocument();
    expect(adminEventsApi.listEvents).toHaveBeenLastCalledWith(
      expect.objectContaining({ page: 1, size: 20, sort: 'desc' }),
    );
  });

  it('supports title search, group name search, status, date range, and sort filters', async () => {
    vi.mocked(adminEventsApi.listEvents).mockResolvedValue({
      ...PAGE_ZERO,
      totalElements: 1,
      totalPages: 1,
      hasNext: false,
    });

    render(<AdminEventsPage />);
    expect(await screen.findByText('Ooty Meetup')).toBeInTheDocument();
    expect(await screen.findByText('CircleUp Team')).toBeInTheDocument();
    expect(await screen.findByText('Priya Nair')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Search by title'), {
      target: { value: '  Meetup  ' },
    });
    fireEvent.change(screen.getByLabelText('Group Name'), {
      target: { value: '  CircleUp  ' },
    });
    fireEvent.change(screen.getByLabelText('From date'), {
      target: { value: '2026-12-01' },
    });
    fireEvent.change(screen.getByLabelText('To date'), {
      target: { value: '2026-12-31' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }));

    await waitFor(() => {
      expect(adminEventsApi.lookupGroupsByName).toHaveBeenCalledWith('CircleUp');
      expect(adminEventsApi.listEvents).toHaveBeenLastCalledWith(
        expect.objectContaining({
          search: 'Meetup',
          groupId: 'grp-1111',
          from: '2026-12-01T00:00:00Z',
          to: '2026-12-31T23:59:59.999Z',
          page: 0,
        }),
      );
    });

    fireEvent.change(screen.getByLabelText('Status'), {
      target: { value: 'CANCELLED' },
    });
    await waitFor(() => {
      expect(adminEventsApi.listEvents).toHaveBeenLastCalledWith(
        expect.objectContaining({ status: 'CANCELLED', page: 0 }),
      );
    });

    fireEvent.change(screen.getByLabelText('Start-time order'), {
      target: { value: 'asc' },
    });
    await waitFor(() => {
      expect(adminEventsApi.listEvents).toHaveBeenLastCalledWith(
        expect.objectContaining({ sort: 'asc', page: 0 }),
      );
    });

    fireEvent.click(screen.getByRole('button', { name: 'Reset' }));
    expect(screen.getByLabelText('Group Name')).toHaveValue('');
  });

  it('loads event details in centered modal with RSVP summary, names, and close controls', async () => {
    vi.mocked(adminEventsApi.listEvents).mockResolvedValueOnce({
      ...PAGE_ZERO,
      totalElements: 1,
      totalPages: 1,
      hasNext: false,
    });
    vi.mocked(adminEventsApi.getEvent).mockResolvedValueOnce(EVENT_DETAIL);

    render(<AdminEventsPage />);
    expect(await screen.findByText('Ooty Meetup')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Actions for Ooty Meetup' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'View details' }));
    const modal = await screen.findByRole('dialog', { name: 'Event Details' });
    expect(modal).toHaveAttribute('aria-modal', 'true');
    expect(await within(modal).findByText('Annual meetup description')).toBeInTheDocument();
    expect(within(modal).getByText('Group Name')).toBeInTheDocument();
    expect(within(modal).getByText('CircleUp Team')).toBeInTheDocument();
    expect(within(modal).getByText('Created By')).toBeInTheDocument();
    expect(within(modal).getByText('Priya Nair')).toBeInTheDocument();
    expect(within(modal).getByText('RSVP Summary')).toBeInTheDocument();
    expect(within(modal).getByText('12')).toBeInTheDocument();
    expect(within(modal).getByText('3')).toBeInTheDocument();
    expect(within(modal).getByText('2')).toBeInTheDocument();
    expect(within(modal).getByText('17')).toBeInTheDocument();
    // Table remains rendered in background
    expect(screen.getByRole('table')).toBeInTheDocument();

    // Clicking inside modal does not close it
    fireEvent.click(modal);
    expect(screen.getByRole('dialog', { name: 'Event Details' })).toBeInTheDocument();

    // Close via Close button
    fireEvent.click(within(modal).getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog', { name: 'Event Details' })).not.toBeInTheDocument();

    // 404 inside modal + close via backdrop
    vi.mocked(adminEventsApi.getEvent).mockRejectedValueOnce(axiosStatus(404));
    fireEvent.click(screen.getByRole('button', { name: 'Actions for Ooty Meetup' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'View details' }));
    expect(await screen.findByText('The requested event was not found.')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('event-details-backdrop'));
    expect(screen.queryByRole('dialog', { name: 'Event Details' })).not.toBeInTheDocument();

    // Reopen and close via Escape
    vi.mocked(adminEventsApi.getEvent).mockResolvedValueOnce(EVENT_DETAIL);
    fireEvent.click(screen.getByRole('button', { name: 'Actions for Ooty Meetup' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'View details' }));
    expect(await screen.findByRole('dialog', { name: 'Event Details' })).toBeInTheDocument();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: 'Event Details' })).not.toBeInTheDocument();
  });

  it('falls back gracefully when group and creator names are unavailable', async () => {
    vi.mocked(adminEventsApi.lookupUserNames).mockResolvedValue({});
    vi.mocked(adminEventsApi.lookupGroupsByName).mockResolvedValue({ ids: [], names: {} });
    vi.mocked(adminEventsApi.listEvents).mockResolvedValueOnce({
      ...PAGE_ZERO,
      totalElements: 1,
      totalPages: 1,
      hasNext: false,
    });
    vi.mocked(adminEventsApi.getEvent).mockResolvedValueOnce(EVENT_DETAIL);

    render(<AdminEventsPage />);
    expect(await screen.findByText('Ooty Meetup')).toBeInTheDocument();
    expect(screen.getByText('Unknown Group')).toBeInTheDocument();
    expect(screen.getByText('Unknown User')).toBeInTheDocument();
    expect(screen.queryByText('grp-1111')).not.toBeInTheDocument();
    expect(screen.queryByText('usr-creator-1')).not.toBeInTheDocument();
  });

  it('handles empty state, 401, and 403 errors cleanly', async () => {
    vi.mocked(adminEventsApi.listEvents).mockResolvedValueOnce({
      items: [],
      page: 0,
      size: 20,
      totalElements: 0,
      totalPages: 0,
      hasNext: false,
      hasPrevious: false,
    });
    const { unmount } = render(<AdminEventsPage />);
    expect(await screen.findByText('No events match the current filters.')).toBeInTheDocument();
    unmount();

    vi.mocked(adminEventsApi.listEvents).mockRejectedValueOnce(axiosStatus(401));
    const u2 = render(<AdminEventsPage />);
    expect(
      await screen.findByText(/Your administrator session has expired/i),
    ).toBeInTheDocument();
    u2.unmount();

    vi.mocked(adminEventsApi.listEvents).mockRejectedValueOnce(axiosStatus(403));
    render(<AdminEventsPage />);
    expect(
      await screen.findByText(/Administrator privileges are required to view platform events/i),
    ).toBeInTheDocument();
  });

  it('protects /events route for unauthenticated users', async () => {
    const redirectSpy = vi
      .spyOn(portalRedirect, 'redirectToMainLogin')
      .mockImplementation(() => undefined);

    render(
      <MemoryRouter initialEntries={['/events']}>
        <AdminAuthProvider>
          <AdminRoutes />
        </AdminAuthProvider>
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(redirectSpy).toHaveBeenCalledWith(portalRedirect.buildCentralLoginUrl('/events'));
    });
    redirectSpy.mockRestore();
  });
});
