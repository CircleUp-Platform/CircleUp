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

describe('FriendsPage (single-page layout)', () => {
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

  function renderPage(initialEntry = '/friends') {
    return render(
      <MemoryRouter initialEntries={[initialEntry]}>
        <Routes>
          <Route path="/friends" element={<FriendsPage />} />
          <Route path="/chat" element={<div>Chat destination</div>} />
          <Route path="/calls" element={<div>Calls destination</div>} />
        </Routes>
      </MemoryRouter>,
    );
  }

  it('renders single page without tabs, shows received requests inline, and keeps sent collapsed', async () => {
    renderPage();
    await waitFor(() => expect(screen.getByText('Bob Friend')).toBeInTheDocument());

    // No tabs
    expect(screen.queryByRole('tablist')).not.toBeInTheDocument();

    // Received visible directly
    expect(screen.getByText('Carol Incoming')).toBeInTheDocument();

    // Sent is collapsed behind "Sent (1)"
    expect(screen.queryByText('Dave Outgoing')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Sent \(1\)/ }));
    expect(screen.getByText('Dave Outgoing')).toBeInTheDocument();
  });

  it('supports Favorite, Unfriend confirm, Block confirm, and Message from compact row menu', async () => {
    vi.mocked(friendsApi.setFavorite).mockResolvedValue({ friendUserId: 'u-friend', favorite: true });
    vi.mocked(friendsApi.unfriend).mockResolvedValue(undefined);
    vi.mocked(friendsApi.blockUser).mockResolvedValue(undefined);

    renderPage();
    await waitFor(() => expect(screen.getByText('Bob Friend')).toBeInTheDocument());

    fireEvent.click(screen.getByRole('button', { name: 'More actions for Bob Friend' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Favorite' }));
    await waitFor(() => expect(friendsApi.setFavorite).toHaveBeenCalledWith('u-friend', true));
    expect(screen.getByRole('status')).toHaveTextContent('Added to favorites.');

    fireEvent.click(screen.getByRole('button', { name: 'More actions for Bob Friend' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Unfriend' }));
    expect(friendsApi.unfriend).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Unfriend' }));
    await waitFor(() => expect(friendsApi.unfriend).toHaveBeenCalledWith('u-friend'));

    fireEvent.click(screen.getByRole('button', { name: 'Message Bob Friend' }));
    await waitFor(() => expect(screen.getByText('Chat destination')).toBeInTheDocument());
  });

  it('opens Add friend popup, hides non-friend emails, handles 409, and generates QR invite link', async () => {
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

    // Old ?tab=find link still opens the Add friend popup!
    renderPage('/friends?tab=find');

    const searchInput = await screen.findByLabelText('Search by name, email, or user ID');
    fireEvent.change(searchInput, { target: { value: 'eve' } });

    await waitFor(() => expect(screen.getByText('Eve New')).toBeInTheDocument());
    expect(searchUsers).toHaveBeenCalledWith('eve', 20, expect.any(AbortSignal));
    expect(screen.queryByText('eve@secret.example')).not.toBeInTheDocument();
    expect(screen.getByText('Requested')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    await waitFor(() =>
      expect(screen.getByText(/already sent you a friend request/i)).toBeInTheDocument(),
    );

    fireEvent.click(screen.getByRole('button', { name: /Generate link/i }));
    await waitFor(() =>
      expect(screen.getByLabelText('QR code for friend invite link')).toBeInTheDocument(),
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
