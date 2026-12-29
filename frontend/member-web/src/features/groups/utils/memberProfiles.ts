import { useEffect, useState } from 'react';
import { fetchUsersBatch } from '../../profile/api/profileApi';
import type { UserProfile } from '../../profile/types';

export interface MemberProfileInfo {
  userId: string;
  fullName: string;
  email: string;
  profileImage?: string | null;
}

const profileCache = new Map<string, MemberProfileInfo | null>();
const negativeCacheExpiresAt = new Map<string, number>();
const MISSING_PROFILE_TTL_MS = 10_000;
const ERROR_RETRY_TTL_MS = 5_000;
const inFlightBatchIds = new Set<string>();
let inFlightBatchPromise: Promise<void> | null = null;

function hasFreshCacheEntry(id: string): boolean {
  if (!profileCache.has(id)) {
    return false;
  }
  if (profileCache.get(id) !== null) {
    return true;
  }
  const expiresAt = negativeCacheExpiresAt.get(id) ?? 0;
  if (Date.now() < expiresAt) {
    return true;
  }
  profileCache.delete(id);
  negativeCacheExpiresAt.delete(id);
  return false;
}

/** Clears cached member profiles (used by unit tests). */
export function clearMemberProfileCache(): void {
  profileCache.clear();
  negativeCacheExpiresAt.clear();
  inFlightBatchIds.clear();
  inFlightBatchPromise = null;
}

/**
 * Formats a member's display name, disambiguating duplicate names with email:
 * `Nirmal` when unique, `Nirmal (nirmal@gmail.com)` when duplicated.
 */
export function formatMemberDisplayName(
  userId: string,
  profiles: Record<string, MemberProfileInfo | UserProfile | null | undefined>,
): string {
  const profile = profiles[userId];
  const name = profile?.fullName?.trim() ?? '';
  const email = profile?.email?.trim() ?? '';
  if (!name) {
    return email || formatMemberFallback(userId);
  }
  const lower = name.toLowerCase();
  const duplicateCount = Object.values(profiles).filter(
    (entry) => entry?.fullName?.trim().toLowerCase() === lower,
  ).length;
  if (duplicateCount > 1 && email) {
    return `${name} (${email})`;
  }
  return name;
}

/**
 * Formats a neutral, human-friendly fallback when a member's profile cannot be
 * loaded (e.g. `d7298c36-1300-477b-a264-8150dcaa7c28` -> `Member d7298c36`).
 */
export function formatMemberFallback(userId: string): string {
  const trimmed = userId.trim();
  const isUuidLike =
    trimmed.length > 12 &&
    /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-/.test(trimmed);
  const shortId = isUuidLike ? trimmed.slice(0, 8) : trimmed;
  return `Member ${shortId}`;
}

/**
 * Extracts 1–2 uppercase initials from a display name or email.
 * Returns null when no usable text is available.
 */
export function getMemberInitials(
  fullName?: string | null,
  email?: string | null,
): string | null {
  const name = fullName?.trim() ?? '';
  if (name.length > 0) {
    const parts = name.split(/\s+/).filter(Boolean);
    if (parts.length >= 2) {
      return `${parts[0].charAt(0)}${parts[parts.length - 1].charAt(0)}`.toUpperCase();
    }
    return parts[0].charAt(0).toUpperCase();
  }
  const mail = email?.trim() ?? '';
  if (mail.length > 0) {
    return mail.charAt(0).toUpperCase();
  }
  return null;
}

async function resolveProfilesBatch(userIds: string[]): Promise<void> {
  const unresolved = userIds.filter(
    (id) => !hasFreshCacheEntry(id) && !inFlightBatchIds.has(id),
  );
  if (unresolved.length === 0) {
    if (inFlightBatchPromise) {
      await inFlightBatchPromise;
    }
    return;
  }

  for (const id of unresolved) {
    inFlightBatchIds.add(id);
  }

  const batchPromise = fetchUsersBatch(unresolved)
    .then((results) => {
      const foundIds = new Set<string>();
      for (const user of results) {
        if (user && user.userId) {
          profileCache.set(user.userId, user);
          negativeCacheExpiresAt.delete(user.userId);
          foundIds.add(user.userId);
        }
      }
      const missingUntil = Date.now() + MISSING_PROFILE_TTL_MS;
      for (const id of unresolved) {
        if (!foundIds.has(id)) {
          profileCache.set(id, null);
          negativeCacheExpiresAt.set(id, missingUntil);
        }
      }
    })
    .catch(() => {
      const retryAfter = Date.now() + ERROR_RETRY_TTL_MS;
      for (const id of unresolved) {
        if (!profileCache.get(id)) {
          profileCache.set(id, null);
          negativeCacheExpiresAt.set(id, retryAfter);
        }
      }
    })
    .finally(() => {
      for (const id of unresolved) {
        inFlightBatchIds.delete(id);
      }
      if (inFlightBatchPromise === batchPromise) {
        inFlightBatchPromise = null;
      }
    });

  inFlightBatchPromise = batchPromise;
  await batchPromise;
}

/**
 * Resolves unique member UUIDs to User Service profiles via batched POST /api/users/batch
 * with in-memory caching and deduplication (zero N+1 requests).
 * Negative/error entries expire quickly so newly created profiles or recovered outages resolve automatically.
 */
export function useMemberProfiles(userIds: string[]): {
  profiles: Record<string, MemberProfileInfo | null>;
  loading: boolean;
} {
  const uniqueIds = Array.from(new Set(userIds.filter((id) => id.trim().length > 0)));
  const key = uniqueIds.join('|');
  const [, setVersion] = useState(0);

  const missingIds = uniqueIds.filter((id) => !hasFreshCacheEntry(id));
  const loading = missingIds.length > 0;

  useEffect(() => {
    const ids = key.length > 0 ? key.split('|') : [];
    const unresolved = ids.filter((id) => !hasFreshCacheEntry(id));
    if (unresolved.length === 0) {
      return;
    }

    let cancelled = false;
    void resolveProfilesBatch(unresolved).then(() => {
      if (!cancelled) {
        setVersion((v) => v + 1);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [key]);

  const profiles: Record<string, MemberProfileInfo | null> = {};
  for (const id of uniqueIds) {
    profiles[id] = profileCache.get(id) ?? null;
  }

  return { profiles, loading };
}
