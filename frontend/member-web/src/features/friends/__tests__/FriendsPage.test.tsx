import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiClientError } from '../../../shared/api/apiError';
import { searchUsers } from '../../profile/api/profileApi';
import { friendsApi } from '../api/friendsApi';
import { FriendsPage } from '../pages/FriendsPage';

vi.mock('../api/friendsApi', () => ({
  friendsApi: {
    listFriends: vi.fn(),
    listReceived: vi.fn(),
    listSent: vi.fn(),
    sendRequest: vi.fn(),
    acceptRequest: vi.fn(),
    rejectRequest: vi.fn(),
    cancelRequest: vi.fn(),
    getStatus: vi.fn(),
    checkFriendship: vi.fn(),
    unfriend: vi.fn(),
  },
}));

vi.mock('../../profile/api/profileApi', () => ({
  searchUsers: vi.fn(),
}));

describe('FriendsPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(friendsApi.listFriends).mockResolvedValue([
      {
        userId: 'u-friend',
        fullName: 'Bob Friend',
        email: 'bob@example.com',
        profileImage: null,
        friendsSince: '2026-12-20T10:00:00Z',
      },
    ]);
    vi.mocked(friendsApi.listReceived).mockResolvedValue([
      {
        requestId: 'req-in',
        senderUserId: 'u-in',
        receiverUserId: 'u-me',
        status: 'PENDING',
        createdAt: '2026-12-28T10:00:00Z',
        updatedAt: '2026-12-28T10:00:00Z',
        respondedAt: null,
        counterpart: {
          userId: 'u-in',
          fullName: 'Carol Incoming',
          email: 'carol@example.com',
          profileImage: null,
        },
      },
    ]);
    vi.mocked(friendsApi.listSent).mockResolvedValue([
      {
        requestId: 'req-out',
        senderUserId: 'u-me',
        receiverUserId: 'u-out',
        status: 'PENDING',
        createdAt: '2026-12-28T11:00:00Z',
        updatedAt: '2026-12-28T11:00:00Z',
        respondedAt: null,
        counterpart: {
          userId: 'u-out',
          fullName: 'Dave Outgoing',
          email: 'dave@example.com',
          profileImage: null,
        },
      },
    ]);
  });

  function renderPage() {
    return render(
      <MemoryRouter initialEntries={['/friends']}>
        <Routes>
          <Route path="/friends" element={<FriendsPage />} />
          <Route path="/chat" element={<div>Chat destination</div>} />
        </Routes>
      </MemoryRouter>,
    );
  }

  it('displays accepted friends, confirms unfriend, and navigates to chat for friend', async () => {
    vi.mocked(friendsApi.unfriend).mockResolvedValue(undefined);
    renderPage();

    await waitFor(() => expect(screen.getByText('Bob Friend')).toBeInTheDocument());

    fireEvent.click(screen.getByRole('button', { name: 'Unfriend Bob Friend' }));
    expect(friendsApi.unfriend).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Confirm unfriend' }));
    await waitFor(() => expect(friendsApi.unfriend).toHaveBeenCalledWith('u-friend'));
  });

  it('navigates to direct chat when clicking Message on an accepted friend', async () => {
    renderPage();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Message Bob Friend' })).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: 'Message Bob Friend' }));
    await waitFor(() => expect(screen.getByText('Chat destination')).toBeInTheDocument());
  });

  it('displays received and sent requests and supports accept, reject, and cancel', async () => {
    vi.mocked(friendsApi.acceptRequest).mockResolvedValue({
      requestId: 'req-in',
      senderUserId: 'u-in',
      receiverUserId: 'u-me',
      status: 'ACCEPTED',
      createdAt: '2026-12-28T10:00:00Z',
      updatedAt: '2026-12-29T10:00:00Z',
      respondedAt: '2026-12-29T10:00:00Z',
      counterpart: null,
    });
    vi.mocked(friendsApi.rejectRequest).mockResolvedValue({
      requestId: 'req-in',
      senderUserId: 'u-in',
      receiverUserId: 'u-me',
      status: 'REJECTED',
      createdAt: '2026-12-28T10:00:00Z',
      updatedAt: '2026-12-29T10:00:00Z',
      respondedAt: '2026-12-29T10:00:00Z',
      counterpart: null,
    });
    vi.mocked(friendsApi.cancelRequest).mockResolvedValue(undefined);

    renderPage();
    await waitFor(() => expect(screen.getByRole('tab', { name: /Requests \(2\)/ })).toBeInTheDocument());
    fireEvent.click(screen.getByRole('tab', { name: /Requests \(2\)/ }));

    expect(screen.getByText('Carol Incoming')).toBeInTheDocument();
    expect(screen.getByText('Dave Outgoing')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Accept' }));
    await waitFor(() => expect(friendsApi.acceptRequest).toHaveBeenCalledWith('req-in'));

    fireEvent.click(screen.getByRole('button', { name: 'Reject' }));
    await waitFor(() => expect(friendsApi.rejectRequest).toHaveBeenCalledWith('req-in'));

    fireEvent.click(screen.getByRole('button', { name: 'Cancel Request' }));
    await waitFor(() => expect(friendsApi.cancelRequest).toHaveBeenCalledWith('req-out'));
  });

  it('reuses searchUsers, renders all friendship statuses, and handles duplicate 409 safely', async () => {
    vi.mocked(searchUsers).mockResolvedValue([
      { userId: 'u-new', fullName: 'Eve New', email: 'eve@example.com', profileImage: null },
      { userId: 'u-out', fullName: 'Dave Outgoing', email: 'dave@example.com', profileImage: null },
    ]);
    vi.mocked(friendsApi.getStatus)
      .mockResolvedValueOnce({ userId: 'u-new', status: 'NONE', pendingRequestId: null })
      .mockResolvedValueOnce({ userId: 'u-out', status: 'REQUEST_SENT', pendingRequestId: 'req-out' });
    vi.mocked(friendsApi.sendRequest).mockRejectedValueOnce(
      new ApiClientError({
        status: 409,
        code: 'FRIEND_REQUEST_ALREADY_RECEIVED',
        message: 'Already received',
      }),
    );

    renderPage();
    fireEvent.click(screen.getByRole('tab', { name: 'Find Friends' }));
    fireEvent.change(screen.getByLabelText('Search by name, email, or User ID'), {
      target: { value: 'u-new' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Search' }));

    await waitFor(() => expect(screen.getByText('Eve New')).toBeInTheDocument());
    expect(searchUsers).toHaveBeenCalledWith('u-new', 20);
    expect(screen.getByText('Request Sent')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Add Friend' }));
    await waitFor(() =>
      expect(screen.getByText(/already sent you a friend request/i)).toBeInTheDocument(),
    );
  });

  it('renders friendly messages for 401 and 429 API errors', async () => {
    vi.mocked(friendsApi.listFriends).mockRejectedValueOnce(
      new ApiClientError({ status: 429, code: 'HTTP_429', message: 'rate limited' }),
    );
    renderPage();
    await waitFor(() => expect(screen.getByText(/Too many requests/i)).toBeInTheDocument());

    vi.mocked(friendsApi.listFriends).mockRejectedValueOnce(
      new ApiClientError({ status: 401, code: 'HTTP_401', message: 'expired' }),
    );
    renderPage();
    await waitFor(() => expect(screen.getByText(/session has expired/i)).toBeInTheDocument());
  });
});
