import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthProvider } from '../../../app/providers/AuthProvider';
import { groupsApi } from '../../groups/api/groupsApi';
import type { GroupSummary } from '../../groups/types';
import * as memberProfiles from '../../groups/utils/memberProfiles';
import * as locationHook from '../hooks/useLocationSharing';
import type { UseLocationSharingResult } from '../hooks/useLocationSharing';
import { LocationPage } from '../pages/LocationPage';

vi.mock('../../groups/api/groupsApi', () => ({
  groupsApi: {
    listGroupsForMember: vi.fn(),
  },
}));

vi.mock('../hooks/useLocationSharing', () => ({
  useLocationSharing: vi.fn(),
}));

describe('LocationPage', () => {
  const groups: GroupSummary[] = [
    {
      groupId: 'group-1',
      name: 'Weekend Trip',
      description: null,
      createdByUserId: 'user-1',
      createdAt: '2026-12-27T09:00:00Z',
    },
    {
      groupId: 'group-2',
      name: 'Study Group',
      description: null,
      createdByUserId: 'user-1',
      createdAt: '2026-12-27T09:00:00Z',
    },
  ];

  const baseHookState: UseLocationSharingResult = {
    session: null,
    liveLocations: [],
    isLoading: false,
    isSharing: false,
    isConnected: true,
    error: null,
    startSharing: vi.fn().mockResolvedValue(undefined),
    stopSharing: vi.fn().mockResolvedValue(undefined),
    refreshLocations: vi.fn().mockResolvedValue(undefined),
  };

  function renderPage() {
    return render(
      <AuthProvider
        initialSession={{
          accessToken: 'test-token',
          user: { id: 'user-1', email: 'me@example.com', roles: ['ROLE_USER'] },
        }}
      >
        <LocationPage />
      </AuthProvider>,
    );
  }

  beforeEach(() => {
    vi.restoreAllMocks();
    vi.mocked(groupsApi.listGroupsForMember).mockResolvedValue(groups);
    vi.mocked(locationHook.useLocationSharing).mockReturnValue({
      ...baseHookState,
      startSharing: vi.fn().mockResolvedValue(undefined),
      stopSharing: vi.fn().mockResolvedValue(undefined),
      refreshLocations: vi.fn().mockResolvedValue(undefined),
    });
    vi.spyOn(memberProfiles, 'useMemberProfiles').mockReturnValue({
      profiles: {
        'user-1': { userId: 'user-1', fullName: 'Alex Mercer', email: 'me@example.com' },
      },
      loading: false,
    });
  });

  it('renders loading state while groups are being fetched', () => {
    vi.mocked(groupsApi.listGroupsForMember).mockReturnValue(new Promise(() => {}));
    renderPage();
    expect(screen.getByText('Loading groups')).toBeInTheDocument();
  });

  it('renders empty state when no active location shares exist', async () => {
    renderPage();
    await waitFor(() => {
      expect(screen.getByText('No active location shares')).toBeInTheDocument();
    });
    expect(screen.getByText('Not sharing')).toBeInTheDocument();
    expect(screen.getByText('Live connected')).toBeInTheDocument();
  });

  it('allows selecting a group and starting sharing with chosen duration', async () => {
    const startSpy = vi.fn().mockResolvedValue(undefined);
    vi.mocked(locationHook.useLocationSharing).mockReturnValue({
      ...baseHookState,
      startSharing: startSpy,
    });

    renderPage();
    await waitFor(() => {
      expect(screen.getByLabelText('Group')).toBeInTheDocument();
    });

    fireEvent.change(screen.getByLabelText('Group'), { target: { value: 'group-2' } });
    expect(vi.mocked(locationHook.useLocationSharing)).toHaveBeenLastCalledWith({
      groupId: 'group-2',
    });

    fireEvent.change(screen.getByLabelText('Duration'), { target: { value: '30' } });
    fireEvent.click(screen.getByRole('button', { name: 'Start sharing' }));
    await waitFor(() => {
      expect(startSpy).toHaveBeenCalledWith(30);
    });
  });

  it('renders active sharing status, live member without raw coordinates, and stops sharing', async () => {
    const stopSpy = vi.fn().mockResolvedValue(undefined);
    vi.mocked(locationHook.useLocationSharing).mockReturnValue({
      ...baseHookState,
      isSharing: true,
      session: {
        sessionId: 'sess-1',
        groupId: 'group-1',
        userId: 'user-1',
        status: 'ACTIVE',
        startedAt: '2026-12-27T10:00:00Z',
        expiresAt: '2026-12-27T11:00:00Z',
        stoppedAt: null,
      },
      liveLocations: [
        {
          groupId: 'group-1',
          userId: 'user-1',
          latitude: 12.971612,
          longitude: 77.594634,
          accuracyMeters: 12.4,
          updatedAt: '2026-12-27T10:05:00Z',
          expiresAt: '2026-12-27T11:00:00Z',
        },
      ],
      stopSharing: stopSpy,
    });

    renderPage();
    await waitFor(() => {
      expect(screen.getByText('Sharing active')).toBeInTheDocument();
    });
    expect(screen.getByText('Alex Mercer')).toBeInTheDocument();
    expect(screen.getByText('You')).toBeInTheDocument();
    expect(screen.queryByText(/12\.971612/)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Stop sharing' }));
    await waitFor(() => {
      expect(stopSpy).toHaveBeenCalledTimes(1);
    });
  });

  it('displays error notices cleanly', async () => {
    vi.mocked(locationHook.useLocationSharing).mockReturnValue({
      ...baseHookState,
      error: 'Location permission was denied. Enable location access to share your position.',
    });

    renderPage();
    await waitFor(() => {
      expect(screen.getByText('Location sharing notice')).toBeInTheDocument();
    });
    expect(
      screen.getByText('Location permission was denied. Enable location access to share your position.'),
    ).toBeInTheDocument();
  });
});
