import type { GroupSummary } from '../types';

export const DEFAULT_GROUPS_CACHE_TTL_MS = 30_000;

interface CacheEntry {
  data: GroupSummary[];
  expiresAt: number;
}

const entries = new Map<string, CacheEntry>();
const inFlight = new Map<string, Promise<GroupSummary[]>>();

// Monotonic generation bumped on every clear/invalidation so an old user's
// in-flight request can never populate the cache after logout, user switch,
// or a mutation invalidation.
let cacheGeneration = 0;

function buildKey(memberUserId: string, includeArchived: boolean): string {
  return `${memberUserId.trim()}::${includeArchived ? 'all' : 'active'}`;
}

/**
 * Clears all cached and in-flight group-list entries across all users.
 * Called on logout, unauthorized session reset, and user switches.
 */
export function clearGroupsCache(): void {
  cacheGeneration += 1;
  entries.clear();
  inFlight.clear();
}

/**
 * Invalidates cached group lists after a successful group/membership mutation.
 * When `memberUserId` is provided, clears both active and archived entries for
 * that user; otherwise clears all entries so cross-user mutations (e.g. removing
 * another member or accepting an invite) cannot serve stale lists.
 */
export function invalidateGroupsCache(memberUserId?: string): void {
  cacheGeneration += 1;
  if (!memberUserId) {
    entries.clear();
    inFlight.clear();
    return;
  }
  const activeKey = buildKey(memberUserId, false);
  const allKey = buildKey(memberUserId, true);
  entries.delete(activeKey);
  entries.delete(allKey);
  inFlight.delete(activeKey);
  inFlight.delete(allKey);
}

/**
 * Reads a user- and filter-scoped group list from the short-TTL cache,
 * deduplicating simultaneous in-flight network requests. Failed requests are
 * never cached.
 */
export function getCachedGroups(
  memberUserId: string,
  includeArchived: boolean,
  fetcher: () => Promise<GroupSummary[]>,
  options: { ttlMs?: number; now?: () => number } = {},
): Promise<GroupSummary[]> {
  const ttlMs = options.ttlMs ?? DEFAULT_GROUPS_CACHE_TTL_MS;
  const now = options.now ?? Date.now;
  const trimmedId = memberUserId.trim();

  // Do not cache empty/anonymous keys.
  if (!trimmedId || ttlMs <= 0) {
    return fetcher();
  }

  const key = buildKey(trimmedId, includeArchived);
  const cached = entries.get(key);
  if (cached && cached.expiresAt > now()) {
    return Promise.resolve(cached.data);
  }
  if (cached) {
    entries.delete(key);
  }

  const pending = inFlight.get(key);
  if (pending) {
    return pending;
  }

  const requestGen = cacheGeneration;
  const promise = fetcher()
    .then((data) => {
      // Only cache if no clear/invalidation/user-switch happened while in flight.
      if (cacheGeneration === requestGen) {
        entries.set(key, {
          data,
          expiresAt: now() + ttlMs,
        });
      }
      return data;
    })
    .finally(() => {
      // Remove only our own promise (never clobber a newer request for the same key).
      if (inFlight.get(key) === promise) {
        inFlight.delete(key);
      }
    });

  inFlight.set(key, promise);
  return promise;
}
