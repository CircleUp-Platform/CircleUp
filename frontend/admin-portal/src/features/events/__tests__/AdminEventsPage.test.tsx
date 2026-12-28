import { fireEvent, render, screen, waitFor } from '@testing-library/react';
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

  it('supports title search, groupId, status, date range, and sort filters', async () => {
    vi.mocked(adminEventsApi.listEvents).mockResolvedValue({
      ...PAGE_ZERO,
      totalElements: 1,
      totalPages: 1,
      hasNext: false,
    });

    render(<AdminEventsPage />);
    expect(await screen.findByText('Ooty Meetup')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Search by title'), {
      target: { value: '  Meetup  ' },
    });
    fireEvent.change(screen.getByLabelText('Group ID'), {
      target: { value: '  grp-1111  ' },
    });
    fireEvent.change(screen.getByLabelText('From date'), {
      target: { value: '2026-12-01' },
    });
    fireEvent.change(screen.getByLabelText('To date'), {
      target: { value: '2026-12-31' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }));

    await waitFor(() => {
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
  });

  it('loads event details with aggregate RSVP summary and handles 404 errors', async () => {
    vi.mocked(adminEventsApi.listEvents).mockResolvedValueOnce({
      ...PAGE_ZERO,
      totalElements: 1,
      totalPages: 1,
      hasNext: false,
    });
    vi.mocked(adminEventsApi.getEvent).mockResolvedValueOnce(EVENT_DETAIL);

    render(<AdminEventsPage />);
    expect(await screen.findByText('Ooty Meetup')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'View details' }));
    expect(await screen.findByText('Annual meetup description')).toBeInTheDocument();
    expect(screen.getByText('RSVP Summary')).toBeInTheDocument();
    expect(screen.getByText('12')).toBeInTheDocument();
    expect(screen.getByText('3')).toBeInTheDocument();
    expect(screen.getByText('2')).toBeInTheDocument();
    expect(screen.getByText('17')).toBeInTheDocument();

    vi.mocked(adminEventsApi.getEvent).mockRejectedValueOnce(axiosStatus(404));
    fireEvent.click(screen.getByRole('button', { name: 'View details' }));
    expect(await screen.findByText('The requested event was not found.')).toBeInTheDocument();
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
