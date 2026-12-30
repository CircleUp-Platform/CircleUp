import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ContextType } from 'react';
import { AuthContext } from '../../../app/providers/authContext';
import { callsApi } from '../api/callsApi';
import { IncomingCallListener } from '../components/IncomingCallListener';
import { ActiveCallProvider } from '../context/ActiveCallContext';
import type { IncomingCallResponse } from '../types';

const CALLER_ID = '11111111-1111-4111-8111-111111111111';
const INVITEE_ID = '22222222-2222-4222-8222-222222222222';
const CALL_ID = '33333333-3333-4333-8333-333333333333';
const GROUP_ID = '44444444-4444-4444-8444-444444444444';

const futureIso = (offsetSeconds = 45) => new Date(Date.now() + offsetSeconds * 1000).toISOString();

function makeIncoming(overrides: Partial<IncomingCallResponse> = {}): IncomingCallResponse {
  return {
    callId: CALL_ID,
    groupId: GROUP_ID,
    groupName: 'Weekend Trip',
    callerUserId: CALLER_ID,
    callType: 'VIDEO',
    startedAt: new Date().toISOString(),
    ringExpiresAt: futureIso(45),
    ...overrides,
  };
}

function renderWithUser(userId: string) {
  const authValue: NonNullable<ContextType<typeof AuthContext>> = {
    status: 'authenticated',
    isAuthenticated: true,
    user: { id: userId, email: 'test@example.com', roles: ['ROLE_USER'] },
    hasRole: (role) => role === 'ROLE_USER',
    setSession: vi.fn(),
    clearSession: vi.fn(),
    logout: vi.fn().mockResolvedValue(undefined),
  };

  return render(
    <AuthContext.Provider value={authValue}>
      <MemoryRouter>
        <ActiveCallProvider>
          <IncomingCallListener />
        </ActiveCallProvider>
      </MemoryRouter>
    </AuthContext.Provider>,
  );
}

describe('IncomingCallListener', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('recovers active incoming call in full-screen UI and lets invitee accept', async () => {
    vi.spyOn(callsApi, 'getIncomingCalls').mockResolvedValue([makeIncoming()]);
    const acceptSpy = vi.spyOn(callsApi, 'acceptCall').mockResolvedValue({
      call: {
        id: CALL_ID,
        groupId: GROUP_ID,
        createdByUserId: CALLER_ID,
        roomName: 'r',
        callType: 'VIDEO',
        status: 'ACTIVE',
        startedAt: new Date().toISOString(),
        endedAt: null,
        endedByUserId: null,
        participants: [],
      },
      livekitToken: 'tok',
      livekitUrl: 'ws://localhost:7880',
      tokenExpiresAt: futureIso(900),
    });

    renderWithUser(INVITEE_ID);

    expect(await screen.findByTestId('incoming-call-screen')).toBeInTheDocument();
    expect(screen.getByText('Weekend Trip')).toBeInTheDocument();
    expect(screen.getByText(/is calling/i)).toBeInTheDocument();
    expect(screen.getAllByText(/CircleUp/i).length).toBeGreaterThanOrEqual(1);
    fireEvent.click(screen.getByRole('button', { name: 'Accept' }));

    await waitFor(() => {
      expect(acceptSpy).toHaveBeenCalledWith(CALL_ID);
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
  });

  it('lets invitee decline incoming call and closes overlay', async () => {
    vi.spyOn(callsApi, 'getIncomingCalls').mockResolvedValue([makeIncoming()]);
    const declineSpy = vi.spyOn(callsApi, 'declineCall').mockResolvedValue({
      id: 'p1',
      callId: CALL_ID,
      userId: INVITEE_ID,
      status: 'DECLINED',
      joinedAt: null,
      leftAt: null,
    });

    renderWithUser(INVITEE_ID);

    expect(await screen.findByTestId('incoming-call-screen')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Decline' }));

    await waitFor(() => {
      expect(declineSpy).toHaveBeenCalledWith(CALL_ID);
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
  });

  it('handles simultaneous incoming calls with waiting counter and deduplicates same call', async () => {
    vi.spyOn(callsApi, 'getIncomingCalls').mockResolvedValue([
      makeIncoming(),
      makeIncoming({ callId: CALL_ID }),
      makeIncoming({ callId: '55555555-5555-4555-8555-555555555555', groupName: 'Study Group' }),
    ]);

    renderWithUser(INVITEE_ID);

    expect(await screen.findByText('Weekend Trip')).toBeInTheDocument();
    expect(screen.getAllByTestId('incoming-call-screen')).toHaveLength(1);
    expect(screen.getByText(/\+2 more incoming calls waiting|\+1 more incoming call waiting/i)).toBeInTheDocument();
  });

  it('never shows incoming call overlay to the caller themselves', async () => {
    vi.spyOn(callsApi, 'getIncomingCalls').mockResolvedValue([makeIncoming()]);

    renderWithUser(CALLER_ID);

    await waitFor(() => {
      expect(callsApi.getIncomingCalls).toHaveBeenCalled();
    });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('ignores stale already-expired invitations on recovery', async () => {
    vi.spyOn(callsApi, 'getIncomingCalls').mockResolvedValue([
      makeIncoming({ ringExpiresAt: new Date(Date.now() - 5000).toISOString() }),
    ]);

    renderWithUser(INVITEE_ID);

    await waitFor(() => {
      expect(callsApi.getIncomingCalls).toHaveBeenCalled();
    });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('auto-dismisses incoming call overlay when ringExpiresAt elapses offline', async () => {
    vi.spyOn(callsApi, 'getIncomingCalls')
      .mockResolvedValueOnce([makeIncoming({ ringExpiresAt: new Date(Date.now() + 80).toISOString() })])
      .mockRejectedValueOnce(new Error('offline'));

    renderWithUser(INVITEE_ID);

    expect(await screen.findByRole('dialog')).toBeInTheDocument();

    await waitFor(
      () => {
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      },
      { timeout: 1000 },
    );
  });

  it('refreshes state and dismisses stale overlay when accept returns 409', async () => {
    const getSpy = vi
      .spyOn(callsApi, 'getIncomingCalls')
      .mockResolvedValueOnce([makeIncoming()])
      .mockResolvedValueOnce([]);
    vi.spyOn(callsApi, 'acceptCall').mockRejectedValueOnce({ response: { status: 409 } });

    renderWithUser(INVITEE_ID);

    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Accept' }));

    await waitFor(() => {
      expect(getSpy).toHaveBeenCalledTimes(2);
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
  });

  it('keeps overlay visible with retryable error when decline fails', async () => {
    vi.spyOn(callsApi, 'getIncomingCalls').mockResolvedValue([makeIncoming()]);
    vi.spyOn(callsApi, 'declineCall').mockRejectedValueOnce(new Error('network error'));

    renderWithUser(INVITEE_ID);

    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Decline' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(/Unable to decline call/i);
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });
});
