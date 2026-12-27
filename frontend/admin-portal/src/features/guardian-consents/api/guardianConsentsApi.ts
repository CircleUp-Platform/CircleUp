import { httpClient } from '../../../shared/api/httpClient';
import type {
  GuardianConsentAuditItem,
  GuardianConsentItem,
  GuardianConsentStatus,
  GuardianConsentSummary,
} from '../types/guardianConsentTypes';

export const guardianConsentsApi = {
  async list(status?: GuardianConsentStatus): Promise<GuardianConsentItem[]> {
    const { data } = await httpClient.get<GuardianConsentItem[]>('/admin/guardian-consents', {
      params: status ? { status } : undefined,
    });
    return data;
  },

  async summary(): Promise<GuardianConsentSummary> {
    const { data } = await httpClient.get<GuardianConsentSummary>('/admin/guardian-consents/summary');
    return data;
  },

  async history(consentId: string): Promise<GuardianConsentAuditItem[]> {
    const { data } = await httpClient.get<GuardianConsentAuditItem[]>(
      `/admin/guardian-consents/${consentId}/history`,
    );
    return data;
  },

  async verify(consentId: string, verificationEvidenceRef: string, note?: string): Promise<GuardianConsentItem> {
    const { data } = await httpClient.post<GuardianConsentItem>(
      `/admin/guardian-consents/${consentId}/verify`,
      { verificationEvidenceRef, note },
    );
    return data;
  },

  async reject(consentId: string, note?: string): Promise<GuardianConsentItem> {
    const { data } = await httpClient.post<GuardianConsentItem>(
      `/admin/guardian-consents/${consentId}/reject`,
      { note },
    );
    return data;
  },

  async revoke(consentId: string, note?: string): Promise<GuardianConsentItem> {
    const { data } = await httpClient.post<GuardianConsentItem>(
      `/admin/guardian-consents/${consentId}/revoke`,
      { note },
    );
    return data;
  },
};
