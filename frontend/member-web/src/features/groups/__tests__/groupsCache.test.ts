import { beforeEach, describe, expect, it, vi } from 'vitest';
import { httpClient } from '../../../shared/api/httpClient';
import { invitationsApi } from '../../invitations/api/invitationsApi';
import type { GroupSummary } from '../types';
import { groupsApi } from '../api/groupsApi';
import {
  clearGroupsCache,
  getCachedGroups,
  invalidateGroupsCache,
} from '../api/groupsCache';

function sampleGroup(id: string, name: string): GroupSummary {
  return {
    groupId: id,
    name,
    description: null,
    createdByUserId: 'user-1',
    createdAt: '2026-12-29T00:00:00Z',
  };
}

describe('groupsCache', () => {
  beforeEach(() => {
    clearGroupsCache();
    vi.restoreAllMocks();
  });

  it('deduplicates concurrent callers for the same user and filter into one request', async () => {
    let resolveFetch!: (value: GroupSummary[]) => void;
    const fetcher = vi.fn(
      () =>
        new Promise<GroupSummary[]>((resolve) => {
          resolveFetch = resolve;
        }),
    );

    const p1 = getCachedGroups('user-1', false, fetcher);
    const p2 = getCachedGroups('user-1', false, fetcher);
    expect(fetcher).toHaveBeenCalledTimes(1);

    resolveFetch([sampleGroup('g-1', 'Friends')]);
    const [r1, r2] = await Promise.all([p1, p2]);
    expect(r1).toEqual(r2);

    // Subsequent call within TTL hits cache
    const r3 = await getCachedGroups('user-1', false, fetcher);
    expect(r3).toHaveLength(1);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it('never shares cached results across different users', async () => {
    const fetcherA = vi.fn(async () => [sampleGroup('g-a', 'Alice Group')]);
    const fetcherB = vi.fn(async () => [sampleGroup('g-b', 'Bob Group')]);

    const resA = await getCachedGroups('user-a', false, fetcherA);
    const resB = await getCachedGroups('user-b', false, fetcherB);

    expect(resA[0].groupId).toBe('g-a');
    expect(resB[0].groupId).toBe('g-b');
    expect(fetcherA).toHaveBeenCalledTimes(1);
    expect(fetcherB).toHaveBeenCalledTimes(1);
  });

  it('uses separate cache entries for includeArchived=true and false', async () => {
    const activeFetcher = vi.fn(async () => [sampleGroup('g-1', 'Active')]);
    const allFetcher = vi.fn(async () => [sampleGroup('g-1', 'Active'), sampleGroup('g-2', 'Archived')]);

    const active = await getCachedGroups('user-1', false, activeFetcher);
    const all = await getCachedGroups('user-1', true, allFetcher);

    expect(active).toHaveLength(1);
    expect(all).toHaveLength(2);
    expect(activeFetcher).toHaveBeenCalledTimes(1);
    expect(allFetcher).toHaveBeenCalledTimes(1);
  });

  it('triggers a fresh request after TTL expiration', async () => {
    let clock = 1_000;
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce([sampleGroup('g-1', 'First')])
      .mockResolvedValueOnce([sampleGroup('g-1', 'Updated')]);

    const first = await getCachedGroups('user-1', false, fetcher, {
      ttlMs: 30_000,
      now: () => clock,
    });
    expect(first[0].name).toBe('First');

    clock += 30_001;
    const second = await getCachedGroups('user-1', false, fetcher, {
      ttlMs: 30_000,
      now: () => clock,
    });
    expect(second[0].name).toBe('Updated');
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it('does not cache failed requests', async () => {
    const fetcher = vi
      .fn()
      .mockRejectedValueOnce(new Error('Temporary outage'))
      .mockResolvedValueOnce([sampleGroup('g-1', 'Recovered')]);

    await expect(getCachedGroups('user-1', false, fetcher)).rejects.toThrow('Temporary outage');
    const recovered = await getCachedGroups('user-1', false, fetcher);
    expect(recovered[0].name).toBe('Recovered');
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it('clears cached data on logout / clearGroupsCache', async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce([sampleGroup('g-1', 'Session 1')])
      .mockResolvedValueOnce([sampleGroup('g-2', 'Session 2')]);

    const r1 = await getCachedGroups('user-1', false, fetcher);
    expect(r1[0].groupId).toBe('g-1');

    clearGroupsCache();
    const r2 = await getCachedGroups('user-1', false, fetcher);
    expect(r2[0].groupId).toBe('g-2');
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it('prevents a pending request from an old user from populating the cache after clearGroupsCache', async () => {
    let resolveOld!: (value: GroupSummary[]) => void;
    const oldFetcher = vi.fn(
      () =>
        new Promise<GroupSummary[]>((resolve) => {
          resolveOld = resolve;
        }),
    );

    const oldPromise = getCachedGroups('user-1', false, oldFetcher);
    // Simulate logout or user switch while old request is still in flight
    clearGroupsCache();

    resolveOld([sampleGroup('g-stale', 'Stale Old Data')]);
    await oldPromise;

    const freshFetcher = vi.fn(async () => [sampleGroup('g-fresh', 'Fresh Data')]);
    const afterSwitch = await getCachedGroups('user-1', false, freshFetcher);
    expect(afterSwitch[0].groupId).toBe('g-fresh');
    expect(freshFetcher).toHaveBeenCalledTimes(1);
  });

  it('invalidates cached groups after successful group and invitation mutations', async () => {
    const getSpy = vi.spyOn(httpClient, 'get').mockResolvedValue({
      data: [sampleGroup('g-1', 'Initial')],
    });
    vi.spyOn(httpClient, 'post').mockResolvedValue({ data: {} });
    vi.spyOn(httpClient, 'put').mockResolvedValue({ data: {} });
    vi.spyOn(httpClient, 'patch').mockResolvedValue({ data: {} });
    vi.spyOn(httpClient, 'delete').mockResolvedValue({ data: undefined });

    await groupsApi.listGroupsForMember('user-1');
    expect(getSpy).toHaveBeenCalledTimes(1);

    await groupsApi.createGroup({ name: 'New Group' });
    await groupsApi.listGroupsForMember('user-1');
    expect(getSpy).toHaveBeenCalledTimes(2);

    await groupsApi.archiveGroup('g-1');
    await groupsApi.listGroupsForMember('user-1');
    expect(getSpy).toHaveBeenCalledTimes(3);

    await groupsApi.removeMember('g-1', 'user-2');
    await groupsApi.listGroupsForMember('user-1');
    expect(getSpy).toHaveBeenCalledTimes(4);

    await groupsApi.leaveGroup('g-1');
    await groupsApi.listGroupsForMember('user-1');
    expect(getSpy).toHaveBeenCalledTimes(5);

    await invitationsApi.acceptInvitation('inv-1', { actingUserId: 'user-1' });
    await groupsApi.listGroupsForMember('user-1');
    expect(getSpy).toHaveBeenCalledTimes(6);

    invalidateGroupsCache('user-1');
    await groupsApi.listGroupsForMember('user-1');
    expect(getSpy).toHaveBeenCalledTimes(7);
  });
});
