import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { authApi } from '../api/authApi';
import { GuardianConsentConfirmPage } from '../pages/GuardianConsentConfirmPage';

vi.mock('../api/authApi', () => ({
  authApi: {
    inspectGuardianConsentToken: vi.fn(),
    respondGuardianConsentToken: vi.fn(),
  },
}));

describe('GuardianConsentConfirmPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('displays notice and confirms email without claiming legal verification', async () => {
    vi.mocked(authApi.inspectGuardianConsentToken).mockResolvedValue({
      valid: true,
      status: 'PENDING',
      guardianRelationship: 'PARENT',
      policyVersion: 'v1.0-dpdp',
      expiresAt: '2026-12-28T12:00:00Z',
      consentNotice: 'Email confirmation alone does NOT activate the account.',
    });
    vi.mocked(authApi.respondGuardianConsentToken).mockResolvedValue({
      status: 'PENDING',
      contactConfirmationStatus: 'CONFIRMED',
      legalVerificationStatus: 'PENDING_PROVIDER',
      message: 'Email address confirmed. The minor account remains restricted until legal guardian verification is completed.',
    });

    render(
      <MemoryRouter initialEntries={['/guardian-consent/confirm?token=abc123']}>
        <GuardianConsentConfirmPage />
      </MemoryRouter>,
    );

    expect(await screen.findByText(/does NOT activate/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Confirm Email Address' }));

    await waitFor(() => {
      expect(authApi.respondGuardianConsentToken).toHaveBeenCalledWith('abc123', 'CONFIRM');
    });
    expect(await screen.findByText(/remains restricted until legal guardian verification/i)).toBeInTheDocument();
  });

  it('shows retry button when auth service is temporarily unavailable without claiming link is invalid', async () => {
    vi.mocked(authApi.inspectGuardianConsentToken)
      .mockRejectedValueOnce(new Error('timeout'))
      .mockResolvedValueOnce({
        valid: true,
        status: 'PENDING',
        guardianRelationship: 'PARENT',
        policyVersion: 'v1.0-dpdp',
        expiresAt: '2026-12-28T12:00:00Z',
        consentNotice: 'Email confirmation alone does NOT activate the account.',
      });

    render(
      <MemoryRouter initialEntries={['/guardian-consent/confirm?token=abc123']}>
        <GuardianConsentConfirmPage />
      </MemoryRouter>,
    );

    expect(await screen.findByText(/link has not been consumed/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Try Again' }));
    expect(await screen.findByText(/does NOT activate/i)).toBeInTheDocument();
  });
});
