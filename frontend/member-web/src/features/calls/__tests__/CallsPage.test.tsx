import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ContextType } from 'react';
import { AuthContext } from '../../../app/providers/authContext';
import { groupsApi } from '../../groups/api/groupsApi';
import { callsApi } from '../api/callsApi';
import type { AcceptedCallNavigationState } from '../components/IncomingCallListener';
import { CallsPage } from '../pages/CallsPage';
import { ActiveCallProvider } from '../context/ActiveCallContext';

const mockConnect = vi.fn().mockResolvedValue(undefined);
const mockDisconnect = vi.fn().mockResolvedValue(undefined);
const mockOn = vi.fn();
const mockRemoveAllListeners = vi.fn();

vi.mock('livekit-client', () => {
  class MockRoom {
    remoteParticipants = new Map();
    localParticipant = {
      trackPublications: new Map(),
      getTrackPublication: () => undefined,
      setMicrophoneEnabled: vi.fn().mockResolvedValue(undefined),
      setCameraEnabled: vi.fn().mockResolvedValue(undefined),
    };
    connect = mockConnect;
    disconnect = mockDisconnect;
    on = mockOn;
    removeAllListeners = mockRemoveAllListeners;
  }
  return {
    ConnectionQuality: {
      Excellent: 'excellent',
      Good: 'good',
      Poor: 'poor',
      Lost: 'lost',
      Unknown: 'unknown',
    },
    ConnectionState: {
      Connected: 'connected',
      Connecting: 'connecting',
      Disconnected: 'disconnected',
      Reconnecting: 'reconnecting',
    },
    Room: MockRoom,
    RoomEvent: {
      ConnectionStateChanged: 'connectionStateChanged',
      ConnectionQualityChanged: 'connectionQualityChanged',
      ParticipantConnected: 'participantConnected',
      ParticipantDisconnected: 'participantDisconnected',
      ParticipantNameChanged: 'participantNameChanged',
      ParticipantMetadataChanged: 'participantMetadataChanged',
      TrackSubscribed: 'trackSubscribed',
      TrackUnsubscribed: 'trackUnsubscribed',
      TrackMuted: 'trackMuted',
      TrackUnmuted: 'trackUnmuted',
      LocalTrackPublished: 'localTrackPublished',
      LocalTrackUnpublished: 'localTrackUnpublished',
      ActiveSpeakersChanged: 'activeSpeakersChanged',
      DataReceived: 'dataReceived',
      Disconnected: 'disconnected',
    },
    Track: {
      Kind: { Video: 'video', Audio: 'audio' },
      Source: { Camera: 'camera', Microphone: 'microphone', ScreenShare: 'screen_share' },
    },
  };
});

const USER_ID = '22222222-2222-4222-8222-222222222222';
const CALLER_ID = '11111111-1111-4111-8111-111111111111';
const GROUP_ID = '44444444-4444-4444-8444-444444444444';
const CALL_ID = '33333333-3333-4333-8333-333333333333';

function renderCallsPage(initialState?: AcceptedCallNavigationState) {
  const authValue: NonNullable<ContextType<typeof AuthContext>> = {
    status: 'authenticated',
    isAuthenticated: true,
    user: { id: USER_ID, email: 'member@example.com', roles: ['ROLE_USER'] },
    hasRole: (role) => role === 'ROLE_USER',
    setSession: vi.fn(),
    clearSession: vi.fn(),
    logout: vi.fn().mockResolvedValue(undefined),
  };

  return render(
    <AuthContext.Provider value={authValue}>
      <MemoryRouter initialEntries={[{ pathname: '/calls', state: initialState ?? null }]}>
        <ActiveCallProvider>
          <CallsPage />
        </ActiveCallProvider>
      </MemoryRouter>
    </AuthContext.Provider>,
  );
}

describe('CallsPage full-screen calling UX', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(groupsApi, 'listGroupsForMember').mockResolvedValue([
      {
        groupId: GROUP_ID,
        name: 'Weekend Trip',
        description: '',
        status: 'ACTIVE',
        createdByUserId: CALLER_ID,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
    ]);
    vi.spyOn(callsApi, 'listGroupCalls').mockResolvedValue([]);
  });

  it('auto-joins LiveKit from accepted incoming call without second Join Call click', async () => {
    const acceptedState: AcceptedCallNavigationState = {
      acceptedGroupName: 'Weekend Trip',
      acceptedNonce: Date.now(),
      acceptedCall: {
        call: {
          id: CALL_ID,
          groupId: GROUP_ID,
          createdByUserId: CALLER_ID,
          roomName: 'circleup-room-1',
          callType: 'VIDEO',
          status: 'ACTIVE',
          startedAt: new Date().toISOString(),
          endedAt: null,
          endedByUserId: null,
          participants: [],
        },
        livekitToken: 'lk-accepted-token',
        livekitUrl: 'ws://localhost:7880',
        tokenExpiresAt: new Date(Date.now() + 900_000).toISOString(),
      },
    };

    renderCallsPage(acceptedState);

    await waitFor(() => {
      expect(mockConnect).toHaveBeenCalledWith('ws://localhost:7880', 'lk-accepted-token');
    });

    const stage = await screen.findByTestId('active-call-panel');
    expect(stage).toHaveClass('cu-stage');
    expect(stage).toHaveTextContent('Weekend Trip');
    expect(screen.getByRole('button', { name: 'Hang up' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Minimize call' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Plan together' })).toBeInTheDocument();
  });

  it('handles LiveKit connection failure gracefully without leaving stuck call screen', async () => {
    mockConnect.mockRejectedValueOnce(new Error('WebRTC unreachable'));
    const acceptedState: AcceptedCallNavigationState = {
      acceptedGroupName: 'Weekend Trip',
      acceptedNonce: Date.now() + 1,
      acceptedCall: {
        call: {
          id: CALL_ID,
          groupId: GROUP_ID,
          createdByUserId: CALLER_ID,
          roomName: 'circleup-room-1',
          callType: 'AUDIO',
          status: 'ACTIVE',
          startedAt: new Date().toISOString(),
          endedAt: null,
          endedByUserId: null,
          participants: [],
        },
        livekitToken: 'lk-fail-token',
        livekitUrl: 'ws://localhost:7880',
        tokenExpiresAt: new Date(Date.now() + 900_000).toISOString(),
      },
    };

    renderCallsPage(acceptedState);

    expect(await screen.findByText(/Call error/i)).toBeInTheDocument();
    expect(screen.queryByTestId('active-call-panel')).not.toBeInTheDocument();
  });

  it('renders normal Calls launcher and history when no call is active', async () => {
    renderCallsPage();

    expect(await screen.findByRole('heading', { name: 'Calls' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Start Audio Call' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Start Video Call' })).toBeInTheDocument();
    expect(screen.queryByTestId('active-call-panel')).not.toBeInTheDocument();
    expect(fireEvent).toBeDefined();
  });

  it('exits full-screen active call UI and refreshes history when CALL_ENDED SSE arrives', async () => {
    const listSpy = vi.spyOn(callsApi, 'listGroupCalls').mockResolvedValue([]);
    const acceptedState: AcceptedCallNavigationState = {
      acceptedGroupName: 'Weekend Trip',
      acceptedNonce: Date.now() + 2,
      acceptedCall: {
        call: {
          id: CALL_ID,
          groupId: GROUP_ID,
          createdByUserId: USER_ID,
          roomName: 'circleup-room-1',
          callType: 'VIDEO',
          status: 'ACTIVE',
          startedAt: new Date().toISOString(),
          endedAt: null,
          endedByUserId: null,
          participants: [],
        },
        livekitToken: 'lk-caller-token',
        livekitUrl: 'ws://localhost:7880',
        tokenExpiresAt: new Date(Date.now() + 900_000).toISOString(),
      },
    };

    renderCallsPage(acceptedState);
    expect(await screen.findByTestId('active-call-panel')).toBeInTheDocument();

    window.dispatchEvent(
      new CustomEvent('circleup:call-event', {
        detail: {
          eventName: 'CALL_ENDED',
          payload: {
            callId: CALL_ID,
            groupId: GROUP_ID,
            reason: 'ALL_INVITEES_TERMINAL',
          },
        },
      }),
    );

    await waitFor(() => {
      expect(screen.queryByTestId('active-call-panel')).not.toBeInTheDocument();
    });
    expect(mockDisconnect).toHaveBeenCalled();
    expect(await screen.findByText(/Call ended\./i)).toBeInTheDocument();
    expect(listSpy).toHaveBeenCalled();
  });

  it('hides Join Call button in history when current user declined the call', async () => {
    vi.spyOn(callsApi, 'listGroupCalls').mockResolvedValue([
      {
        id: CALL_ID,
        groupId: GROUP_ID,
        createdByUserId: CALLER_ID,
        roomName: 'circleup-room-declined',
        callType: 'VIDEO',
        status: 'ACTIVE',
        startedAt: new Date().toISOString(),
        endedAt: null,
        endedByUserId: null,
        participants: [
          {
            id: 'p-1',
            callId: CALL_ID,
            userId: USER_ID,
            status: 'DECLINED',
            joinedAt: null,
            leftAt: null,
          },
        ],
      },
    ]);

    renderCallsPage();

    expect(await screen.findByText(/^Video Call$/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Join Call' })).not.toBeInTheDocument();
  });

  it('ignores CALL_ENDED for a different callId and keeps current call active', async () => {
    const acceptedState: AcceptedCallNavigationState = {
      acceptedGroupName: 'Weekend Trip',
      acceptedNonce: Date.now() + 3,
      acceptedCall: {
        call: {
          id: CALL_ID,
          groupId: GROUP_ID,
          createdByUserId: USER_ID,
          roomName: 'circleup-room-active',
          callType: 'AUDIO',
          status: 'ACTIVE',
          startedAt: new Date().toISOString(),
          endedAt: null,
          endedByUserId: null,
          participants: [],
        },
        livekitToken: 'lk-active-token',
        livekitUrl: 'ws://localhost:7880',
        tokenExpiresAt: new Date(Date.now() + 900_000).toISOString(),
      },
    };

    renderCallsPage(acceptedState);
    expect(await screen.findByTestId('active-call-panel')).toBeInTheDocument();

    window.dispatchEvent(
      new CustomEvent('circleup:call-event', {
        detail: {
          eventName: 'CALL_ENDED',
          payload: { callId: '99999999-9999-4999-8999-999999999999', groupId: GROUP_ID },
        },
      }),
    );

    expect(screen.getByTestId('active-call-panel')).toBeInTheDocument();
  });

  it('self-heals and exits active UI on LiveKit Disconnected when server reports call ENDED', async () => {
    const handlers = new Map<string, (...args: unknown[]) => void>();
    mockOn.mockImplementation((event: string, fn: (...args: unknown[]) => void) => {
      handlers.set(event, fn);
    });
    const getCallSpy = vi.spyOn(callsApi, 'getCall').mockResolvedValueOnce({
      id: CALL_ID,
      groupId: GROUP_ID,
      createdByUserId: USER_ID,
      roomName: 'circleup-room-ended',
      callType: 'VIDEO',
      status: 'ENDED',
      startedAt: new Date().toISOString(),
      endedAt: new Date().toISOString(),
      endedByUserId: USER_ID,
      participants: [],
    });

    const acceptedState: AcceptedCallNavigationState = {
      acceptedGroupName: 'Weekend Trip',
      acceptedNonce: Date.now() + 4,
      acceptedCall: {
        call: {
          id: CALL_ID,
          groupId: GROUP_ID,
          createdByUserId: USER_ID,
          roomName: 'circleup-room-ended',
          callType: 'VIDEO',
          status: 'ACTIVE',
          startedAt: new Date().toISOString(),
          endedAt: null,
          endedByUserId: null,
          participants: [],
        },
        livekitToken: 'lk-end-token',
        livekitUrl: 'ws://localhost:7880',
        tokenExpiresAt: new Date(Date.now() + 900_000).toISOString(),
      },
    };

    renderCallsPage(acceptedState);
    expect(await screen.findByTestId('active-call-panel')).toBeInTheDocument();

    // Simulate LiveKit room deleted by server while SSE was missed
    handlers.get('disconnected')?.();

    await waitFor(() => {
      expect(getCallSpy).toHaveBeenCalledWith(CALL_ID);
      expect(screen.queryByTestId('active-call-panel')).not.toBeInTheDocument();
    });

    // Late ConnectionStateChanged callback from stale room cannot restore active UI
    handlers.get('connectionStateChanged')?.('connected');
    expect(screen.queryByTestId('active-call-panel')).not.toBeInTheDocument();
  });
});
