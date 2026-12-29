import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { AxiosError, AxiosHeaders } from 'axios';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { adminUsersApi } from '../api/adminUsersApi';
import { AdminUsersPage } from '../pages/AdminUsersPage';
import type { AdminUserPageResponse, AdminUserResponse } from '../types/userTypes';

vi.mock('../api/adminUsersApi', () => ({
  adminUsersApi: {
    listUsers: vi.fn(),
    getUser: vi.fn(),
    updateStatus: vi.fn(),
    updateRole: vi.fn(),
  },
}));

const USER_ONE: AdminUserResponse = {
  id: '11111111-1111-1111-1111-111111111111',
  email: 'alice@circleup.test',
  role: 'ROLE_USER',
  enabled: true,
  emailVerified: true,
  createdAt: '2026-12-20T10:00:00Z',
  updatedAt: '2026-12-21T10:00:00Z',
};

const USER_ADMIN: AdminUserResponse = {
  id: '22222222-2222-2222-2222-222222222222',
  email: 'admin@circleup.test',
  role: 'ROLE_ADMIN',
  enabled: true,
  emailVerified: true,
  createdAt: '2026-12-19T10:00:00Z',
  updatedAt: '2026-12-19T10:00:00Z',
};

const PAGE_ZERO: AdminUserPageResponse = {
  items: [USER_ONE, USER_ADMIN],
  page: 0,
  size: 20,
  totalElements: 22,
  totalPages: 2,
  hasNext: true,
  hasPrevious: false,
};

const PAGE_ONE: AdminUserPageResponse = {
  items: [
    {
      ...USER_ONE,
      id: '33333333-3333-3333-3333-333333333333',
      email: 'page2@circleup.test',
    },
  ],
  page: 1,
  size: 20,
  totalElements: 22,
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

describe('AdminUsersPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('loads users list and supports pagination', async () => {
    vi.mocked(adminUsersApi.listUsers)
      .mockResolvedValueOnce(PAGE_ZERO)
      .mockResolvedValueOnce(PAGE_ONE);

    render(<AdminUsersPage />);

    expect(await screen.findByText('alice@circleup.test')).toBeInTheDocument();
    expect(screen.getByText('admin@circleup.test')).toBeInTheDocument();
    expect(screen.getByText('Page 1 of 2')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Next' }));

    expect(await screen.findByText('page2@circleup.test')).toBeInTheDocument();
    expect(adminUsersApi.listUsers).toHaveBeenLastCalledWith(
      expect.objectContaining({ page: 1, size: 20, sort: 'desc' }),
    );
  });

  it('applies email search, role, status, and sort filters', async () => {
    vi.mocked(adminUsersApi.listUsers).mockResolvedValue({
      ...PAGE_ZERO,
      items: [USER_ONE],
      totalElements: 1,
      totalPages: 1,
      hasNext: false,
    });

    render(<AdminUsersPage />);
    expect(await screen.findByText('alice@circleup.test')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Search by email'), {
      target: { value: '  alice@circleup.test  ' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Search' }));

    await waitFor(() => {
      expect(adminUsersApi.listUsers).toHaveBeenLastCalledWith(
        expect.objectContaining({ email: 'alice@circleup.test', page: 0 }),
      );
    });

    fireEvent.change(screen.getByLabelText('Role'), {
      target: { value: 'ROLE_ADMIN' },
    });
    await waitFor(() => {
      expect(adminUsersApi.listUsers).toHaveBeenLastCalledWith(
        expect.objectContaining({ role: 'ROLE_ADMIN', page: 0 }),
      );
    });

    fireEvent.change(screen.getByLabelText('Account status'), {
      target: { value: 'false' },
    });
    await waitFor(() => {
      expect(adminUsersApi.listUsers).toHaveBeenLastCalledWith(
        expect.objectContaining({ enabled: false, page: 0 }),
      );
    });

    fireEvent.change(screen.getByLabelText('Created order'), {
      target: { value: 'asc' },
    });
    await waitFor(() => {
      expect(adminUsersApi.listUsers).toHaveBeenLastCalledWith(
        expect.objectContaining({ sort: 'asc', page: 0 }),
      );
    });
  });

  it('opens user details and disables user only after confirmation', async () => {
    const disabledUser: AdminUserResponse = { ...USER_ONE, enabled: false };
    vi.mocked(adminUsersApi.listUsers).mockResolvedValueOnce({
      ...PAGE_ZERO,
      items: [USER_ONE],
      totalElements: 1,
      totalPages: 1,
      hasNext: false,
    });
    vi.mocked(adminUsersApi.getUser).mockResolvedValueOnce(USER_ONE);
    vi.mocked(adminUsersApi.updateStatus).mockResolvedValueOnce(disabledUser);

    render(<AdminUsersPage />);
    expect(await screen.findByText('alice@circleup.test')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Actions for alice@circleup.test' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'View details' }));
    expect(await screen.findByText('11111111…1111')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Disable user' }));
    const dialog = screen.getByRole('alertdialog');
    expect(within(dialog).getByText(/Disable account alice@circleup.test/i)).toBeInTheDocument();
    expect(adminUsersApi.updateStatus).not.toHaveBeenCalled();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Confirm' }));

    expect(
      await screen.findByText('User alice@circleup.test has been disabled.'),
    ).toBeInTheDocument();
    expect(adminUsersApi.updateStatus).toHaveBeenCalledWith(USER_ONE.id, false);
  });

  it('changes user role after explicit confirmation', async () => {
    const promoted: AdminUserResponse = { ...USER_ONE, role: 'ROLE_ADMIN' };
    vi.mocked(adminUsersApi.listUsers).mockResolvedValueOnce({
      ...PAGE_ZERO,
      items: [USER_ONE],
      totalElements: 1,
      totalPages: 1,
      hasNext: false,
    });
    vi.mocked(adminUsersApi.getUser).mockResolvedValueOnce(USER_ONE);
    vi.mocked(adminUsersApi.updateRole).mockResolvedValueOnce(promoted);

    render(<AdminUsersPage />);
    expect(await screen.findByText('alice@circleup.test')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Actions for alice@circleup.test' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'View details' }));
    expect(await screen.findByLabelText('Platform Role')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Platform Role'), {
      target: { value: 'ROLE_ADMIN' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Change role' }));

    const dialog = screen.getByRole('alertdialog');
    expect(
      within(dialog).getByText(/from User to Admin/i),
    ).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Confirm' }));

    expect(
      await screen.findByText('Role for alice@circleup.test updated to Admin.'),
    ).toBeInTheDocument();
    expect(adminUsersApi.updateRole).toHaveBeenCalledWith(USER_ONE.id, 'ROLE_ADMIN');
  });

  it('shows conflict error from backend safety rule on 409', async () => {
    vi.mocked(adminUsersApi.listUsers).mockResolvedValueOnce({
      ...PAGE_ZERO,
      items: [USER_ADMIN],
      totalElements: 1,
      totalPages: 1,
      hasNext: false,
    });
    vi.mocked(adminUsersApi.getUser).mockResolvedValueOnce(USER_ADMIN);
    vi.mocked(adminUsersApi.updateStatus).mockRejectedValueOnce(
      axiosStatus(409, 'You cannot disable your own administrator account.'),
    );

    render(<AdminUsersPage />);
    expect(await screen.findByText('admin@circleup.test')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Actions for admin@circleup.test' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'View details' }));
    expect(await screen.findByRole('button', { name: 'Disable user' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Disable user' }));
    fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Confirm' }));

    expect(
      await screen.findByText('You cannot disable your own administrator account.'),
    ).toBeInTheDocument();
  });

  it('shows forbidden message on 403', async () => {
    vi.mocked(adminUsersApi.listUsers).mockRejectedValueOnce(axiosStatus(403));

    render(<AdminUsersPage />);
    expect(
      await screen.findByText(/Administrator privileges are required to manage users/i),
    ).toBeInTheDocument();
  });

  it('opens user details in a centered accessible modal and closes via button, backdrop, and Escape', async () => {
    vi.mocked(adminUsersApi.listUsers).mockResolvedValueOnce({
      ...PAGE_ZERO,
      items: [USER_ONE],
      totalElements: 1,
      totalPages: 1,
      hasNext: false,
    });
    vi.mocked(adminUsersApi.getUser).mockResolvedValue(USER_ONE);

    render(<AdminUsersPage />);
    expect(await screen.findByText('alice@circleup.test')).toBeInTheDocument();

    // Open modal
    fireEvent.click(screen.getByRole('button', { name: 'Actions for alice@circleup.test' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'View details' }));
    const modal = await screen.findByRole('dialog', { name: 'User Details' });
    expect(modal).toHaveAttribute('aria-modal', 'true');
    expect(within(modal).getByText('11111111…1111')).toBeInTheDocument();
    // Table remains rendered in background
    expect(screen.getByRole('table')).toBeInTheDocument();

    // Clicking inside modal does not close it
    fireEvent.click(modal);
    expect(screen.getByRole('dialog', { name: 'User Details' })).toBeInTheDocument();

    // Clicking Close button closes it
    fireEvent.click(within(modal).getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog', { name: 'User Details' })).not.toBeInTheDocument();

    // Reopen and close via backdrop click
    fireEvent.click(screen.getByRole('button', { name: 'Actions for alice@circleup.test' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'View details' }));
    expect(await screen.findByRole('dialog', { name: 'User Details' })).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('user-details-backdrop'));
    expect(screen.queryByRole('dialog', { name: 'User Details' })).not.toBeInTheDocument();

    // Reopen and close via Escape key
    fireEvent.click(screen.getByRole('button', { name: 'Actions for alice@circleup.test' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'View details' }));
    expect(await screen.findByRole('dialog', { name: 'User Details' })).toBeInTheDocument();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: 'User Details' })).not.toBeInTheDocument();
  });
});
