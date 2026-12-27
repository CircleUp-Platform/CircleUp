import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { guardianConsentsApi } from '../api/guardianConsentsApi';
import { AdminGuardianConsentsPage } from '../pages/AdminGuardianConsentsPage';

vi.mock('../api/guardianConsentsApi', () => ({
  guardianConsentsApi: {
    list: vi.fn(),
    summary: vi.fn(),
    history: vi.fn(),
    verify: vi.fn(),
    reject: vi.fn(),
    revoke: vi.fn(),
  },
}));

describe('AdminGuardianConsentsPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(guardianConsentsApi.summary).mockResolvedValue({
      pending: 1,
      verified: 0,
      rejected: 0,
      revoked: 0,
      expired: 0,
      policyVersion: 'v1.0-dpdp',
    });
    vi.mocked(guardianConsentsApi.list).mockResolvedValue([
      {
        id: 'c-1',
        minorUserId: 'm-1',
        guardianContactMasked: 'p***@example.com',
        guardianRelationship: 'PARENT',
        status: 'PENDING',
        verificationMethod: 'PENDING_EXTERNAL_VERIFICATION',
        verificationEvidenceRef: null,
        policyVersion: 'v1.0-dpdp',
        consentedAt: null,
        revokedAt: null,
        expiresAt: null,
        createdAt: '2026-12-27T12:00:00Z',
        updatedAt: '2026-12-27T12:00:00Z',
      },
    ]);
  });

  it('displays masked guardian contact and requires evidence before verifying', async () => {
    vi.mocked(guardianConsentsApi.verify).mockResolvedValue({
      id: 'c-1',
      minorUserId: 'm-1',
      guardianContactMasked: 'p***@example.com',
      guardianRelationship: 'PARENT',
      status: 'VERIFIED',
      verificationMethod: 'SIGNED_EVIDENCE_REF',
      verificationEvidenceRef: 'DIGILOCKER-123',
      policyVersion: 'v1.0-dpdp',
      consentedAt: '2026-12-27T12:05:00Z',
      revokedAt: null,
      expiresAt: null,
      createdAt: '2026-12-27T12:00:00Z',
      updatedAt: '2026-12-27T12:05:00Z',
    });

    render(<AdminGuardianConsentsPage />);

    expect(await screen.findByText('p***@example.com')).toBeInTheDocument();
    expect(screen.getByText('Policy: v1.0-dpdp')).toBeInTheDocument();

    const verifyButton = screen.getByRole('button', { name: 'Verify' });
    expect(verifyButton).toBeDisabled();

    fireEvent.change(screen.getByPlaceholderText('Evidence ref (min 6)'), {
      target: { value: 'DIGILOCKER-123' },
    });
    expect(verifyButton).toBeEnabled();

    fireEvent.click(verifyButton);
    await waitFor(() => {
      expect(guardianConsentsApi.verify).toHaveBeenCalledWith('c-1', 'DIGILOCKER-123');
    });
  });
});
