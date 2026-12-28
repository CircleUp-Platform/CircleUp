import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthProvider } from '../../../app/providers/AuthProvider';
import { callsApi } from '../../calls/api/callsApi';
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
  },
}));

vi.mock('../../groups/api/groupsApi', () => ({
  groupsApi: { listGroupsForMember: vi.fn() },
}));

vi.mock('../../calls/api/callsApi', () => ({
  callsApi: { startCall: vi.fn() },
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

  function renderChat() {
    return render(
      <AuthProvider
        initialSession={{
          accessToken: 'test-jwt',
          user: { id: 'user-1', email: 'alice@example.com', roles: ['ROLE_USER'] },
        }}
      >
        <ChatPage />
      </AuthProvider>,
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
    await waitFor(() => expect(screen.getByText('Hey there!')).toBeInTheDocument());

    fireEvent.change(screen.getByLabelText('Message'), { target: { value: 'Hi Bob!' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));

    await waitFor(() => expect(chatApi.sendMessage).toHaveBeenCalledWith('conv-1', 'Hi Bob!'));
    expect(screen.getByText('Hi Bob!')).toBeInTheDocument();
  });

  it('shows honest notice when attempting direct 1-to-1 call without groupId', async () => {
    renderChat();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Start voice call' })).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: 'Start voice call' }));
    await waitFor(() =>
      expect(screen.getByText(/Direct 1-to-1 calls are not yet supported/)).toBeInTheDocument(),
    );
    expect(callsApi.startCall).not.toHaveBeenCalled();
  });
});
