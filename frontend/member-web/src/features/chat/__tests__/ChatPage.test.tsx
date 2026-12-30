import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthProvider } from '../../../app/providers/AuthProvider';
import { ActiveCallProvider } from '../../calls/context/ActiveCallContext';
import { ApiClientError } from '../../../shared/api/apiError';
import { callsApi } from '../../calls/api/callsApi';
import { friendsApi } from '../../friends/api/friendsApi';
import { groupsApi } from '../../groups/api/groupsApi';
import * as memberProfiles from '../../groups/utils/memberProfiles';
import { chatApi } from '../api/chatApi';
import { ChatPage } from '../pages/ChatPage';
import type { ConversationResponse } from '../types/chat';

vi.mock('../api/chatApi', () => ({
  chatApi: {
    listConversations: vi.fn(),
    getMessages: vi.fn(),
    sendMessage: vi.fn(),
    updateReadPosition: vi.fn(),
    searchUsers: vi.fn(),
    createOrGetDirect: vi.fn(),
    createOrGetGroup: vi.fn(),
    sendTyping: vi.fn().mockResolvedValue(undefined),
    heartbeatPresence: vi.fn().mockResolvedValue(undefined),
    getPresence: vi.fn().mockResolvedValue({ online: {} }),
  },
}));

vi.mock('../../groups/api/groupsApi', () => ({
  groupsApi: { listGroupsForMember: vi.fn() },
}));

vi.mock('../../friends/api/friendsApi', () => ({
  friendsApi: { listFriends: vi.fn() },
}));

vi.mock('../../calls/api/callsApi', () => ({
  callsApi: {
    startCall: vi.fn(),
    joinCall: vi.fn(),
    listGroupCalls: vi.fn().mockResolvedValue([]),
    listConversationCalls: vi.fn().mockResolvedValue([]),
  },
}));

vi.mock('../websocket/chatStompClient', () => ({
  createChatStompClient: () => ({
    connect: vi.fn().mockResolvedValue(undefined),
    subscribeConversation: vi.fn(() => () => {}),
    disconnect: vi.fn(),
    isConnected: () => true,
  }),
}));

describe('ChatPage', () => {
  const directConv: ConversationResponse = {
    conversationId: 'conv-1',
    type: 'DIRECT',
    groupId: null,
    createdBy: 'user-1',
    createdAt: '2026-12-28T15:00:00Z',
    updatedAt: '2026-12-28T15:01:00Z',
    participants: [
      { userId: 'user-1', joinedAt: '2026-12-28T15:00:00Z', lastReadMessageId: null, lastReadAt: null },
      { userId: 'user-2', joinedAt: '2026-12-28T15:00:00Z', lastReadMessageId: null, lastReadAt: null },
    ],
    lastMessage: null,
  };

  beforeEach(() => {
    vi.restoreAllMocks();
    vi.mocked(groupsApi.listGroupsForMember).mockResolvedValue([]);
    vi.mocked(friendsApi.listFriends).mockResolvedValue([
      {
        userId: 'user-2',
        fullName: 'Bob',
        email: 'bob@example.com',
        profileImage: null,
        friendsSince: '2026-12-28T15:00:00Z',
      },
    ]);
    vi.mocked(chatApi.listConversations).mockResolvedValue([directConv]);
    vi.mocked(chatApi.getMessages).mockResolvedValue({
      items: [
        {
          messageId: 'msg-1',
          conversationId: 'conv-1',
          senderId: 'user-2',
          content: 'Hey there!',
          messageType: 'TEXT',
          createdAt: '2026-12-28T15:01:00Z',
          editedAt: null,
          deletedAt: null,
        },
      ],
      page: 0,
      size: 30,
      totalElements: 1,
      totalPages: 1,
      hasNext: false,
    });
    vi.mocked(chatApi.updateReadPosition).mockResolvedValue({
      userId: 'user-1',
      joinedAt: '2026-12-28T15:00:00Z',
      lastReadMessageId: 'msg-1',
      lastReadAt: '2026-12-28T15:02:00Z',
    });
    vi.spyOn(memberProfiles, 'useMemberProfiles').mockReturnValue({
      profiles: {
        'user-1': { userId: 'user-1', fullName: 'Alice', email: 'alice@example.com' },
        'user-2': { userId: 'user-2', fullName: 'Bob', email: 'bob@example.com' },
      },
      loading: false,
    });
  });

  function renderChat(initialEntry = '/chat') {
    return render(
      <MemoryRouter initialEntries={[initialEntry]}>
        <AuthProvider
          initialSession={{
            accessToken: 'test-jwt',
            user: { id: 'user-1', email: 'alice@example.com', roles: ['ROLE_USER'] },
          }}
        >
          <ActiveCallProvider>
            <ChatPage />
          </ActiveCallProvider>
        </AuthProvider>
      </MemoryRouter>,
    );
  }

  it('loads conversation messages and sends a new message', async () => {
    vi.mocked(chatApi.sendMessage).mockResolvedValue({
      messageId: 'msg-2',
      conversationId: 'conv-1',
      senderId: 'user-1',
      content: 'Hi Bob!',
      messageType: 'TEXT',
      createdAt: '2026-12-28T15:02:00Z',
      editedAt: null,
      deletedAt: null,
    });

    renderChat();
    await waitFor(() => expect(screen.getByText('Select a conversation')).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: /Bob/i }));
    await waitFor(() => expect(screen.getByText('Hey there!')).toBeInTheDocument());

    fireEvent.change(screen.getByLabelText('Message'), { target: { value: 'Hi Bob!' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));

    await waitFor(() => expect(chatApi.sendMessage).toHaveBeenCalledWith('conv-1', 'Hi Bob!', null));
    expect(screen.getAllByText('Hi Bob!').length).toBeGreaterThanOrEqual(2);
  });

  it('starts a direct 1-to-1 call and shows busy notice when recipient has no token', async () => {
    vi.mocked(callsApi.startCall).mockResolvedValue({
      call: {
        id: 'call-dm-1',
        groupId: null,
        recipientUserId: 'user-2',
        conversationId: 'conv-1',
        createdByUserId: 'user-1',
        roomName: 'circleup-dm-call-dm-1',
        callType: 'AUDIO',
        status: 'ENDED',
        startedAt: '2026-12-28T15:05:00Z',
        endedAt: '2026-12-28T15:05:00Z',
        endedByUserId: 'user-1',
        participants: [],
      },
      livekitToken: null,
      livekitUrl: null,
      tokenExpiresAt: null,
    });
    renderChat();
    await waitFor(() => expect(screen.getByRole('button', { name: /Bob/i })).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: /Bob/i }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Start voice call' })).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: 'Start voice call' }));
    await waitFor(() =>
      expect(callsApi.startCall).toHaveBeenCalledWith({
        recipientUserId: 'user-2',
        conversationId: 'conv-1',
        callType: 'AUDIO',
      }),
    );
    expect(screen.getByText(/User is currently busy on another call/)).toBeInTheDocument();
  });

  it('shows Add friend first for non-friends in search and handles 403 rejection', async () => {
    vi.mocked(chatApi.searchUsers).mockResolvedValue([
      { userId: 'user-2', fullName: 'Bob', email: 'bob@example.com', avatarUrl: null },
      { userId: 'user-3', fullName: 'Carol', email: 'carol@example.com', avatarUrl: null },
    ]);
    vi.mocked(chatApi.createOrGetDirect).mockRejectedValue(
      new ApiClientError({ status: 403, code: 'FORBIDDEN', message: 'Friends only.' }),
    );

    renderChat();
    await waitFor(() => expect(screen.getByRole('button', { name: 'New chat' })).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: 'New chat' }));
    await waitFor(() => expect(screen.getByLabelText('Search users')).toBeInTheDocument());
    fireEvent.change(screen.getByLabelText('Search users'), { target: { value: 'bo' } });
    fireEvent.click(screen.getByRole('button', { name: 'Find' }));

    await waitFor(() => expect(screen.getByText(/Add friend first/)).toBeInTheDocument());
    expect(screen.getByText(/Friend — Start chat/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Message' }));
    await waitFor(() =>
      expect(screen.getByText(/Direct messaging is only allowed between accepted friends/)).toBeInTheDocument(),
    );
  });
});
