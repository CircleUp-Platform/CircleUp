import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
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
    lookupUserNames: vi.fn(),
  },
}));

describe('AdminGuardianConsentsPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(guardianConsentsApi.lookupUserNames).mockResolvedValue({});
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
        minorUserId: 'm-12345678-aaaa-bbbb-cccc',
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
      minorUserId: 'm-12345678-aaaa-bbbb-cccc',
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
    expect(screen.getByRole('button', { name: /Copy minor user ID/i })).toBeInTheDocument();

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

  it('renders resolved minor user name and opens centered Audit History modal', async () => {
    vi.mocked(guardianConsentsApi.lookupUserNames).mockResolvedValue({
      'm-12345678-aaaa-bbbb-cccc': 'Aarav Patel',
    });
    vi.mocked(guardianConsentsApi.history).mockResolvedValue([
      {
        id: 'h-1',
        consentId: 'c-1',
        minorUserId: 'm-12345678-aaaa-bbbb-cccc',
        action: 'REQUESTED',
        previousStatus: null,
        newStatus: 'PENDING',
        actorUserId: 'admin-1',
        policyVersion: 'v1.0-dpdp',
        note: 'Initial registration consent request.',
        createdAt: '2026-12-27T12:00:00Z',
      },
    ]);

    render(<AdminGuardianConsentsPage />);
    expect(await screen.findByText('Aarav Patel')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'History' }));
    const modal = await screen.findByRole('dialog', { name: 'Audit History' });
    expect(modal).toHaveAttribute('aria-modal', 'true');
    expect(within(modal).getByText('REQUESTED')).toBeInTheDocument();
    expect(within(modal).getByText('Initial registration consent request.')).toBeInTheDocument();
    await waitFor(() => expect(within(modal).getByRole('button', { name: 'Close' })).toHaveFocus());

    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'Audit History' })).not.toBeInTheDocument(),
    );
  });
});
