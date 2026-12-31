import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthProvider } from '../../../app/providers/AuthProvider';
import { friendsApi } from '../../friends/api/friendsApi';
import { groupsApi } from '../../groups/api/groupsApi';
import { fetchCurrentUserProfile } from '../../profile/api/profileApi';
import { CreateCircleDialog } from '../CreateCircleDialog';

vi.mock('../../friends/api/friendsApi', () => ({
  friendsApi: { listFriends: vi.fn() },
}));

vi.mock('../../groups/api/groupsApi', () => ({
  groupsApi: { createGroup: vi.fn(), updateGroup: vi.fn() },
}));

vi.mock('../../profile/api/profileApi', () => ({
  fetchCurrentUserProfile: vi.fn(),
  fetchUsersBatch: vi.fn(),
  searchUsers: vi.fn(),
}));

describe('CreateCircleDialog groupType eligibility selector', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(friendsApi.listFriends).mockResolvedValue([]);
    vi.mocked(groupsApi.createGroup).mockResolvedValue({
      groupId: 'g-1',
      name: 'Test Circle',
      description: null,
      createdByUserId: 'u-1',
      createdAt: '2026-12-31T00:00:00Z',
      members: [],
      groupType: 'COMMON',
    });
  });

  it('shows COMMON and MAJOR_ONLY for MAJOR accounts and sends selected groupType', async () => {
    const onCreated = vi.fn();
    render(
      <AuthProvider
        initialSession={{
          accessToken: 'jwt',
          user: { id: 'u-1', email: 'major@circleup.test', roles: ['ROLE_USER'], accountType: 'MAJOR' },
        }}
      >
        <CreateCircleDialog open onClose={vi.fn()} onCreated={onCreated} />
      </AuthProvider>,
    );

    const select = screen.getByLabelText('Group type');
    expect(select).toHaveTextContent('Common (All eligible members)');
    expect(select).toHaveTextContent('Major Only (18+)');
    expect(select).not.toHaveTextContent('Minor Only (Under 18)');

    fireEvent.change(screen.getByLabelText('Circle name'), { target: { value: 'Adults Club' } });
    fireEvent.change(select, { target: { value: 'MAJOR_ONLY' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create circle' }));

    await waitFor(() => {
      expect(groupsApi.createGroup).toHaveBeenCalledWith({
        name: 'Adults Club',
        description: undefined,
        groupType: 'MAJOR_ONLY',
      });
    });
    expect(onCreated).toHaveBeenCalledWith('g-1');
  });

  it('shows COMMON and MINOR_ONLY for MINOR accounts and sends selected groupType', async () => {
    render(
      <AuthProvider
        initialSession={{
          accessToken: 'jwt',
          user: { id: 'u-2', email: 'minor@circleup.test', roles: ['ROLE_USER'], accountType: 'MINOR' },
        }}
      >
        <CreateCircleDialog open onClose={vi.fn()} onCreated={vi.fn()} />
      </AuthProvider>,
    );

    const select = screen.getByLabelText('Group type');
    expect(select).toHaveTextContent('Common (All eligible members)');
    expect(select).toHaveTextContent('Minor Only (Under 18)');
    expect(select).not.toHaveTextContent('Major Only (18+)');

    fireEvent.change(screen.getByLabelText('Circle name'), { target: { value: 'Study Crew' } });
    fireEvent.change(select, { target: { value: 'MINOR_ONLY' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create circle' }));

    await waitFor(() => {
      expect(groupsApi.createGroup).toHaveBeenCalledWith({
        name: 'Study Crew',
        description: undefined,
        groupType: 'MINOR_ONLY',
      });
    });
  });

  it('falls back to /users/me when auth session user lacks accountType', async () => {
    vi.mocked(fetchCurrentUserProfile).mockResolvedValue({
      userId: 'u-3',
      fullName: 'Member Three',
      email: 'three@circleup.test',
      bio: null,
      profileImage: null,
      accountType: 'MAJOR',
    });

    render(
      <AuthProvider
        initialSession={{
          accessToken: 'jwt',
          user: { id: 'u-3', email: 'three@circleup.test', roles: ['ROLE_USER'] },
        }}
      >
        <CreateCircleDialog open onClose={vi.fn()} onCreated={vi.fn()} />
      </AuthProvider>,
    );

    const select = screen.getByLabelText('Group type');
    await waitFor(() => {
      expect(select).toHaveTextContent('Major Only (18+)');
    });
    expect(select).not.toHaveTextContent('Minor Only (Under 18)');
  });
});
