import { httpClient } from '../../../shared/api/httpClient';
import type {
  GuardianConsentAuditItem,
  GuardianConsentItem,
  GuardianConsentStatus,
  GuardianConsentSummary,
} from '../types/guardianConsentTypes';

interface UserProfileItem {
  userId: string;
  fullName?: string | null;
  email?: string | null;
}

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

  async lookupUserNames(userIds: string[]): Promise<Record<string, string>> {
    const uniqueIds = Array.from(new Set(userIds.filter((id) => Boolean(id && id.trim()))));
    if (uniqueIds.length === 0) return {};

    try {
      const { data } = await httpClient.post<UserProfileItem[]>('/users/batch', {
        userIds: uniqueIds.slice(0, 100),
      });
      const names: Record<string, string> = {};
      for (const profile of data ?? []) {
        const label = profile.fullName?.trim() || profile.email?.trim();
        if (profile.userId && label) {
          names[profile.userId] = label;
        }
      }
      return names;
    } catch {
      return {};
    }
  },
};
