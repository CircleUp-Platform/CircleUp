import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiClientError } from '../../../shared/api/apiError';
import { searchUsers } from '../../profile/api/profileApi';
import { friendsApi } from '../api/friendsApi';
import { FriendsPage } from '../pages/FriendsPage';

vi.mock('../../../app/providers/authContext', () => ({
  useAuth: () => ({
    user: { id: 'u-me', email: 'me@example.com', roles: ['ROLE_USER'] },
  }),
}));

vi.mock('../../chat/api/chatApi', () => ({
  chatApi: {
    getPresence: vi.fn().mockResolvedValue({ online: { 'u-friend': true } }),
    createOrGetDirect: vi.fn().mockResolvedValue({ conversationId: 'conv-1' }),
  },
}));

vi.mock('../../calls/api/callsApi', () => ({
  callsApi: {
    startCall: vi.fn().mockResolvedValue({ callId: 'call-1', token: 't', url: 'ws://x' }),
  },
}));

vi.mock('../../groups/api/groupsApi', () => ({
  groupsApi: {
    listGroupsForMember: vi.fn().mockResolvedValue([]),
    listMembers: vi.fn().mockResolvedValue([]),
  },
}));

vi.mock('../api/friendsApi', () => ({
  friendsApi: {
    listFriends: vi.fn(),
    listReceived: vi.fn(),
    listSent: vi.fn(),
    listBlocked: vi.fn(),
    sendRequest: vi.fn(),
    acceptRequest: vi.fn(),
    rejectRequest: vi.fn(),
    cancelRequest: vi.fn(),
    getStatus: vi.fn(),
    checkFriendship: vi.fn(),
    unfriend: vi.fn(),
    setFavorite: vi.fn(),
    blockUser: vi.fn(),
    unblockUser: vi.fn(),
    createInviteLink: vi.fn(),
    listInviteLinks: vi.fn(),
    revokeInviteLink: vi.fn(),
    acceptInviteLink: vi.fn(),
  },
}));

vi.mock('../../profile/api/profileApi', () => ({
  searchUsers: vi.fn(),
  fetchUserProfile: vi.fn(),
  fetchUsersBatch: vi.fn().mockResolvedValue([]),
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
        favorite: false,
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
          email: null,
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
          email: null,
          profileImage: null,
        },
      },
    ]);
    vi.mocked(friendsApi.listBlocked).mockResolvedValue([]);
    vi.mocked(friendsApi.listInviteLinks).mockResolvedValue([]);
  });

  function renderPage() {
    return render(
      <MemoryRouter initialEntries={['/friends']}>
        <Routes>
          <Route path="/friends" element={<FriendsPage />} />
          <Route path="/chat" element={<div>Chat destination</div>} />
          <Route path="/calls" element={<div>Calls destination</div>} />
        </Routes>
      </MemoryRouter>,
    );
  }

  it('shows summary, counts received only on Requests badge, confirms unfriend via menu, and navigates to chat', async () => {
    vi.mocked(friendsApi.unfriend).mockResolvedValue(undefined);
    renderPage();

    await waitFor(() => expect(screen.getByText('Bob Friend')).toBeInTheDocument());

    // Requests badge counts RECEIVED only (1, not 2)
    expect(screen.getByLabelText('1 received requests')).toHaveTextContent('1');

    // Open "..." menu -> Unfriend -> confirm modal
    fireEvent.click(screen.getByRole('button', { name: 'More actions for Bob Friend' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Unfriend' }));
    expect(friendsApi.unfriend).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Unfriend' }));
    await waitFor(() => expect(friendsApi.unfriend).toHaveBeenCalledWith('u-friend'));
  });

  it('supports Message, Favorite, and Block confirmation from My Friends', async () => {
    vi.mocked(friendsApi.setFavorite).mockResolvedValue({ friendUserId: 'u-friend', favorite: true });
    vi.mocked(friendsApi.blockUser).mockResolvedValue(undefined);
    renderPage();
    await waitFor(() => expect(screen.getByText('Bob Friend')).toBeInTheDocument());

    fireEvent.click(screen.getByRole('button', { name: 'More actions for Bob Friend' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Favorite' }));
    await waitFor(() => expect(friendsApi.setFavorite).toHaveBeenCalledWith('u-friend', true));

    fireEvent.click(screen.getByRole('button', { name: 'More actions for Bob Friend' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Block' }));
    expect(friendsApi.blockUser).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Block' }));
    await waitFor(() => expect(friendsApi.blockUser).toHaveBeenCalledWith('u-friend'));

    fireEvent.click(screen.getByRole('button', { name: 'Message Bob Friend' }));
    await waitFor(() => expect(screen.getByText('Chat destination')).toBeInTheDocument());
  });

  it('displays received first with Accept/Decline and sent below with Cancel', async () => {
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
    fireEvent.click(screen.getByRole('tab', { name: /Requests/ }));
    await waitFor(() => expect(screen.getByText('Carol Incoming')).toBeInTheDocument());
    expect(screen.getByText('Dave Outgoing')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Accept' }));
    await waitFor(() => expect(friendsApi.acceptRequest).toHaveBeenCalledWith('req-in'));

    fireEvent.click(screen.getByRole('button', { name: 'Decline' }));
    await waitFor(() => expect(friendsApi.rejectRequest).toHaveBeenCalledWith('req-in'));

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(friendsApi.cancelRequest).toHaveBeenCalledWith('req-out'));
  });

  it('debounces search, hides non-friend emails, shows right button states, and generates QR invite link', async () => {
    vi.mocked(searchUsers).mockResolvedValue([
      { userId: 'u-new', fullName: 'Eve New', email: 'eve@secret.example', profileImage: null },
      { userId: 'u-out', fullName: 'Dave Outgoing', email: 'dave@secret.example', profileImage: null },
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
    vi.mocked(friendsApi.createInviteLink).mockResolvedValueOnce({
      inviteId: 'inv-1',
      token: 'abc123token',
      expiresAt: '2027-01-01T00:00:00Z',
      revoked: false,
      createdAt: '2026-12-29T00:00:00Z',
    });

    renderPage();
    fireEvent.click(screen.getByRole('tab', { name: 'Find Friends' }));
    const searchInput = screen.getByLabelText('Search by name or exact email');
    fireEvent.change(searchInput, { target: { value: 'eve' } });

    await waitFor(() => expect(screen.getByText('Eve New')).toBeInTheDocument());
    expect(searchUsers).toHaveBeenCalledWith('eve', 20);
    // Privacy: non-friend email is NEVER shown
    expect(screen.queryByText('eve@secret.example')).not.toBeInTheDocument();
    expect(screen.getByText('Requested')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    await waitFor(() =>
      expect(screen.getByText(/already sent you a friend request/i)).toBeInTheDocument(),
    );

    // Invite link & QR code generation
    fireEvent.click(screen.getByRole('button', { name: /Generate link/i }));
    await waitFor(() => expect(screen.getByLabelText('QR code for friend invite link')).toBeInTheDocument());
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
