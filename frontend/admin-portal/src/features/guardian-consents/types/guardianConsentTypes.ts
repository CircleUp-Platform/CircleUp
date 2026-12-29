export type GuardianConsentStatus = 'PENDING' | 'VERIFIED' | 'REJECTED' | 'REVOKED' | 'EXPIRED';
export type GuardianRelationship = 'PARENT' | 'LEGAL_GUARDIAN';

export interface GuardianConsentItem {
  id: string;
  minorUserId: string;
  guardianContactMasked: string;
  guardianRelationship: GuardianRelationship;
  status: GuardianConsentStatus;
  contactConfirmationStatus?: string;
  contactConfirmedAt?: string | null;
  legalVerificationStatus?: string;
  emailSendCount?: number;
  lastEmailSentAt?: string | null;
  verificationMethod: string;
  verificationEvidenceRef: string | null;
  policyVersion: string;
  consentedAt: string | null;
  revokedAt: string | null;
  expiresAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface GuardianConsentSummary {
  pending: number;
  verified: number;
  rejected: number;
  revoked: number;
  expired: number;
  policyVersion: string;
}

export interface GuardianConsentAuditItem {
  id: string;
  consentId: string;
  minorUserId: string;
  action: 'REQUESTED' | 'VERIFIED' | 'REJECTED' | 'REVOKED' | 'EXPIRED';
  previousStatus: GuardianConsentStatus | null;
  newStatus: GuardianConsentStatus;
  actorUserId: string | null;
  policyVersion: string;
  note: string | null;
  createdAt: string;
}
