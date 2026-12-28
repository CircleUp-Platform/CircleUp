import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { AxiosError, AxiosHeaders } from 'axios';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AdminAuthProvider } from '../../../app/providers/AdminAuthProvider';
import { AdminRoutes } from '../../../app/routes';
import * as portalRedirect from '../../auth/utils/portalRedirect';
import { adminGroupsApi } from '../api/adminGroupsApi';
import { AdminGroupsPage } from '../pages/AdminGroupsPage';
import type {
  AdminGroupItemDTO,
  AdminGroupPageResponseDTO,
  GroupResponseDTO,
} from '../types/groupTypes';

vi.mock('../api/adminGroupsApi', () => ({
  adminGroupsApi: {
    listGroups: vi.fn(),
    getGroup: vi.fn(),
    getSummary: vi.fn(),
  },
}));

const GROUP_ONE: AdminGroupItemDTO = {
  groupId: 'grp-1111',
  name: 'Ooty Trip',
  description: 'Weekend trip to Ooty',
  createdByUserId: 'usr-owner-1',
  status: 'ACTIVE',
  memberCount: 2,
  createdAt: '2026-12-20T10:00:00Z',
  updatedAt: '2026-12-21T10:00:00Z',
  archivedAt: null,
};

const GROUP_DETAIL: GroupResponseDTO = {
  groupId: 'grp-1111',
  name: 'Ooty Trip',
  description: 'Weekend trip to Ooty',
  createdByUserId: 'usr-owner-1',
  createdAt: '2026-12-20T10:00:00Z',
  updatedAt: '2026-12-21T10:00:00Z',
  archivedAt: null,
  status: 'ACTIVE',
  members: [
    {
      userId: 'usr-owner-1',
      role: 'OWNER',
      memberSince: '2026-12-20T10:00:00Z',
    },
    {
      userId: 'usr-member-2',
      role: 'MEMBER',
      memberSince: '2026-12-20T11:00:00Z',
    },
  ],
};

const PAGE_ZERO: AdminGroupPageResponseDTO = {
  items: [GROUP_ONE],
  page: 0,
  size: 20,
  totalElements: 21,
  totalPages: 2,
  hasNext: true,
  hasPrevious: false,
};

const PAGE_ONE: AdminGroupPageResponseDTO = {
  items: [
    {
      ...GROUP_ONE,
      groupId: 'grp-2222',
      name: 'Archived Reunion',
      status: 'ARCHIVED',
      archivedAt: '2026-12-22T10:00:00Z',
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

describe('AdminGroupsPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('loads paginated groups list and supports pagination', async () => {
    vi.mocked(adminGroupsApi.listGroups)
      .mockResolvedValueOnce(PAGE_ZERO)
      .mockResolvedValueOnce(PAGE_ONE);

    render(<AdminGroupsPage />);

    expect(await screen.findByText('Ooty Trip')).toBeInTheDocument();
    expect(screen.getByText('grp-1111')).toBeInTheDocument();
    expect(screen.getByText('Page 1 of 2')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(await screen.findByText('Archived Reunion')).toBeInTheDocument();
    expect(adminGroupsApi.listGroups).toHaveBeenLastCalledWith(
      expect.objectContaining({ page: 1, size: 20, sort: 'desc' }),
    );
  });

  it('supports search, status filter, and sort order', async () => {
    vi.mocked(adminGroupsApi.listGroups).mockResolvedValue({
      ...PAGE_ZERO,
      totalElements: 1,
      totalPages: 1,
      hasNext: false,
    });

    render(<AdminGroupsPage />);
    expect(await screen.findByText('Ooty Trip')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Search by group name'), {
      target: { value: '  Ooty  ' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Search' }));

    await waitFor(() => {
      expect(adminGroupsApi.listGroups).toHaveBeenLastCalledWith(
        expect.objectContaining({ search: 'Ooty', page: 0 }),
      );
    });

    fireEvent.change(screen.getByLabelText('Status'), {
      target: { value: 'ARCHIVED' },
    });
    await waitFor(() => {
      expect(adminGroupsApi.listGroups).toHaveBeenLastCalledWith(
        expect.objectContaining({ status: 'ARCHIVED', page: 0 }),
      );
    });

    fireEvent.change(screen.getByLabelText('Created order'), {
      target: { value: 'asc' },
    });
    await waitFor(() => {
      expect(adminGroupsApi.listGroups).toHaveBeenLastCalledWith(
        expect.objectContaining({ sort: 'asc', page: 0 }),
      );
    });
  });

  it('loads group details and members list, and handles 404 detail errors', async () => {
    vi.mocked(adminGroupsApi.listGroups).mockResolvedValueOnce({
      ...PAGE_ZERO,
      totalElements: 1,
      totalPages: 1,
      hasNext: false,
    });
    vi.mocked(adminGroupsApi.getGroup).mockResolvedValueOnce(GROUP_DETAIL);

    render(<AdminGroupsPage />);
    expect(await screen.findByText('Ooty Trip')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'View details' }));
    expect(await screen.findByText('Weekend trip to Ooty')).toBeInTheDocument();
    expect(screen.getByText('Members (2)')).toBeInTheDocument();
    expect(screen.getByText('OWNER')).toBeInTheDocument();
    expect(screen.getByText('MEMBER')).toBeInTheDocument();
    expect(screen.getByText('usr-member-2')).toBeInTheDocument();

    vi.mocked(adminGroupsApi.getGroup).mockRejectedValueOnce(axiosStatus(404));
    fireEvent.click(screen.getByRole('button', { name: 'View details' }));
    expect(await screen.findByText('The requested group was not found.')).toBeInTheDocument();
  });

  it('handles empty state, 401, and 403 errors cleanly', async () => {
    vi.mocked(adminGroupsApi.listGroups).mockResolvedValueOnce({
      items: [],
      page: 0,
      size: 20,
      totalElements: 0,
      totalPages: 0,
      hasNext: false,
      hasPrevious: false,
    });
    const { unmount } = render(<AdminGroupsPage />);
    expect(await screen.findByText('No groups match the current filters.')).toBeInTheDocument();
    unmount();

    vi.mocked(adminGroupsApi.listGroups).mockRejectedValueOnce(axiosStatus(401));
    const u2 = render(<AdminGroupsPage />);
    expect(
      await screen.findByText(/Your administrator session has expired/i),
    ).toBeInTheDocument();
    u2.unmount();

    vi.mocked(adminGroupsApi.listGroups).mockRejectedValueOnce(axiosStatus(403));
    render(<AdminGroupsPage />);
    expect(
      await screen.findByText(/Administrator privileges are required to view platform groups/i),
    ).toBeInTheDocument();
  });

  it('protects /groups route for unauthenticated users', async () => {
    const redirectSpy = vi
      .spyOn(portalRedirect, 'redirectToMainLogin')
      .mockImplementation(() => undefined);

    render(
      <MemoryRouter initialEntries={['/groups']}>
        <AdminAuthProvider>
          <AdminRoutes />
        </AdminAuthProvider>
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(redirectSpy).toHaveBeenCalledWith(portalRedirect.buildCentralLoginUrl('/groups'));
    });
    redirectSpy.mockRestore();
  });
});
