import { type FormEvent, useCallback, useEffect, useState } from 'react';
import { normalizeApiError } from '../../../shared/api/apiError';
import { ClockIcon, PhoneIcon, RefreshIcon } from '../../../shared/components/AdminIcons';
import { Drawer } from '../../../shared/components/Drawer';
import { PageHeader } from '../../../shared/components/PageHeader';
import { RowActionsMenu } from '../../../shared/components/RowActionsMenu';
import { ShortId } from '../../../shared/components/ShortId';
import { StatusNotice } from '../../../shared/components/StatusNotice';
import { EmptyState, ErrorState, TableSkeleton } from '../../../shared/components/TableStates';
import { formatDisplayDate, formatDuration } from '../../../shared/utils/formatters';
import { adminCallsApi } from '../api/adminCallsApi';
import {
  CALL_STATUS_OPTIONS,
  CALL_TYPE_OPTIONS,
  type AdminCallDetailResponse,
  type AdminCallPageResponse,
  type AdminCallSummaryResponse,
  type CallSortDirection,
  type CallStatus,
  type CallType,
} from '../types/callTypes';

const PAGE_SIZE = 20;

function toIsoBoundary(dateValue: string, endOfDay: boolean): string | undefined {
  const trimmed = dateValue.trim();
  if (!trimmed) return undefined;
  return endOfDay ? `${trimmed}T23:59:59.999Z` : `${trimmed}T00:00:00Z`;
}

function formatCallError(error: unknown, fallback: string): string {
  const normalized = normalizeApiError(error);
  if (normalized.status === 401) {
    return 'Your administrator session has expired. Please sign in again.';
  }
  if (normalized.status === 403) {
    return 'Administrator privileges are required to view call metadata.';
  }
  if (normalized.status === 404) {
    return 'The requested call session was not found.';
  }
  if (normalized.status === 400) {
    return normalized.message || 'Invalid filter parameter. Please check your filters.';
  }
  return normalized.message || fallback;
}

function statusBadgeClass(status: string): string {
  return status === 'ACTIVE' ? 'cu-badge cu-badge--success' : 'cu-badge cu-badge--muted';
}

export function AdminCallsPage() {
  const [groupNameInput, setGroupNameInput] = useState('');
  const [groupNameFilter, setGroupNameFilter] = useState('');
  const [callTypeFilter, setCallTypeFilter] = useState<CallType | ''>('');
  const [statusFilter, setStatusFilter] = useState<CallStatus | ''>('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [sortDirection, setSortDirection] = useState<CallSortDirection>('desc');
  const [page, setPage] = useState(0);

  const [data, setData] = useState<AdminCallPageResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [summary, setSummary] = useState<AdminCallSummaryResponse | null>(null);
  const [summaryLoading, setSummaryLoading] = useState(true);

  const [selectedCallId, setSelectedCallId] = useState<string | null>(null);
  const [selectedCall, setSelectedCall] = useState<AdminCallDetailResponse | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);

  const [groupNames, setGroupNames] = useState<Record<string, string>>({});
  const [userNames, setUserNames] = useState<Record<string, string>>({});

  const resolveGroupName = useCallback(
    (groupId: string) => groupNames[groupId] || 'Group unavailable',
    [groupNames],
  );

  const resolveUserName = useCallback(
    (userId: string) => userNames[userId] || 'Unknown user',
    [userNames],
  );

  const hydrateNames = useCallback(
    async (
      calls: { groupId: string; createdByUserId: string; endedByUserId: string | null }[],
      extraGroups: Record<string, string> = {},
    ) => {
      const userIds = calls.flatMap((c) =>
        c.endedByUserId ? [c.createdByUserId, c.endedByUserId] : [c.createdByUserId],
      );
      const missingGroupIds = calls.map((c) => c.groupId).filter((id) => !extraGroups[id]);

      const [resolvedUsers, groupLookup] = await Promise.all([
        adminCallsApi.lookupUserNames(userIds),
        missingGroupIds.length > 0
          ? adminCallsApi.lookupGroupsByName()
          : Promise.resolve({ ids: [], names: {} }),
      ]);

      if (Object.keys(resolvedUsers).length > 0) {
        setUserNames((prev) => ({ ...prev, ...resolvedUsers }));
      }
      const mergedGroups = { ...groupLookup.names, ...extraGroups };
      if (Object.keys(mergedGroups).length > 0) {
        setGroupNames((prev) => ({ ...prev, ...mergedGroups }));
      }
    },
    [],
  );

  const fetchCalls = useCallback(async (): Promise<{
    response: AdminCallPageResponse;
    extraGroups: Record<string, string>;
  }> => {
    const baseParams = {
      callType: callTypeFilter || undefined,
      status: statusFilter || undefined,
      from: toIsoBoundary(fromDate, false),
      to: toIsoBoundary(toDate, true),
      sort: sortDirection,
    };

    const trimmedGroup = groupNameFilter.trim();
    if (!trimmedGroup) {
      const response = await adminCallsApi.listCalls({ ...baseParams, page, size: PAGE_SIZE });
      return { response, extraGroups: {} };
    }

    const groupLookup = await adminCallsApi.lookupGroupsByName(trimmedGroup);
    if (groupLookup.ids.length === 0) {
      return {
        response: {
          items: [],
          page: 0,
          size: PAGE_SIZE,
          totalElements: 0,
          totalPages: 0,
          hasNext: false,
          hasPrevious: false,
        },
        extraGroups: {},
      };
    }

    if (groupLookup.ids.length === 1) {
      const response = await adminCallsApi.listCalls({
        ...baseParams,
        groupId: groupLookup.ids[0],
        page,
        size: PAGE_SIZE,
      });
      return { response, extraGroups: groupLookup.names };
    }

    const pages = await Promise.all(
      groupLookup.ids.map((id) =>
        adminCallsApi.listCalls({ ...baseParams, groupId: id, page: 0, size: 100 }),
      ),
    );
    const mergedMap = new Map<string, AdminCallPageResponse['items'][number]>();
    for (const p of pages) {
      for (const item of p.items) mergedMap.set(item.id, item);
    }
    const merged = Array.from(mergedMap.values()).sort((a, b) => {
      const diff = new Date(a.startedAt).getTime() - new Date(b.startedAt).getTime();
      return sortDirection === 'asc' ? diff : -diff;
    });
    const totalElements = merged.length;
    const totalPages = Math.ceil(totalElements / PAGE_SIZE);
    const start = page * PAGE_SIZE;
    return {
      response: {
        items: merged.slice(start, start + PAGE_SIZE),
        page,
        size: PAGE_SIZE,
        totalElements,
        totalPages,
        hasNext: start + PAGE_SIZE < totalElements,
        hasPrevious: page > 0,
      },
      extraGroups: groupLookup.names,
    };
  }, [groupNameFilter, callTypeFilter, statusFilter, fromDate, toDate, sortDirection, page]);

  async function refreshCalls() {
    setLoading(true);
    setError(null);
    try {
      const { response, extraGroups } = await fetchCalls();
      setData(response);
      void hydrateNames(response.items, extraGroups);
    } catch (err) {
      setError(formatCallError(err, 'Failed to load calls.'));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    let active = true;
    adminCallsApi
      .getSummary()
      .then((res) => {
        if (!active) return;
        setSummary(res);
      })
      .catch(() => {
        if (!active) return;
        setSummary(null);
      })
      .finally(() => {
        if (!active) return;
        setSummaryLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    fetchCalls()
      .then(({ response, extraGroups }) => {
        if (!active) return;
        setData(response);
        setError(null);
        void hydrateNames(response.items, extraGroups);
      })
      .catch((err) => {
        if (!active) return;
        setError(formatCallError(err, 'Failed to load calls.'));
      })
      .finally(() => {
        if (!active) return;
        setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [fetchCalls, hydrateNames]);

  async function openCallDetails(callId: string) {
    setSelectedCallId(callId);
    setSelectedCall(null);
    setDetailError(null);
    setDetailLoading(true);
    try {
      const detail = await adminCallsApi.getCall(callId);
      setSelectedCall(detail);
      void hydrateNames([detail]);
    } catch (err) {
      setDetailError(formatCallError(err, 'Failed to load call details.'));
    } finally {
      setDetailLoading(false);
    }
  }

  const closeDetails = useCallback(() => {
    setSelectedCallId(null);
    setSelectedCall(null);
    setDetailError(null);
  }, []);

  function handleFilterSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPage(0);
    setGroupNameFilter(groupNameInput.trim());
  }

  function handleReset() {
    setGroupNameInput('');
    setGroupNameFilter('');
    setCallTypeFilter('');
    setStatusFilter('');
    setFromDate('');
    setToDate('');
    setSortDirection('desc');
    setPage(0);
    closeDetails();
  }

  const items = data?.items ?? [];
  const totalPages = Math.max(data?.totalPages ?? 1, 1);

  return (
    <div className="cu-stack">
      <PageHeader
        id="admin-calls-heading"
        title="Calls"
        description="Read-only call session metadata and aggregate participant counts."
        actions={
          <button
            type="button"
            className="cu-btn cu-btn--sm"
            onClick={() => void refreshCalls()}
            disabled={loading}
          >
            <RefreshIcon size={14} />
            <span>Refresh</span>
          </button>
        }
      />

      <div className="cu-stats-grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))' }}>
        <div className="cu-stat-card">
          <div className="cu-stat-top">
            <span className="cu-stat-label">Total Calls</span>
            <span className="cu-stat-icon" aria-hidden="true">
              <PhoneIcon size={17} />
            </span>
          </div>
          <div className={summary ? 'cu-stat-value' : 'cu-stat-value cu-stat-value--unavailable'}>
            {summary ? summary.totalCalls : summaryLoading ? '—' : 'Unavailable'}
          </div>
          <p className="cu-stat-desc cu-tabular">
            {summary ? `${summary.audioCalls} audio · ${summary.videoCalls} video` : 'All call sessions'}
          </p>
        </div>

        <div className="cu-stat-card">
          <div className="cu-stat-top">
            <span className="cu-stat-label">Active Calls</span>
            <span className="cu-stat-icon" aria-hidden="true">
              <ClockIcon size={17} />
            </span>
          </div>
          <div className={summary ? 'cu-stat-value' : 'cu-stat-value cu-stat-value--unavailable'}>
            {summary ? summary.activeCalls : summaryLoading ? '—' : 'Unavailable'}
          </div>
          <p className="cu-stat-desc cu-tabular">
            {summary ? `${summary.endedCalls} ended` : 'Currently active sessions'}
          </p>
        </div>
      </div>

      {error ? (
        <ErrorState
          title="Unable to load calls"
          message={error}
          onRetry={() => void refreshCalls()}
        />
      ) : null}

      <section className="cu-card" aria-label="Call search and filters">
        <form onSubmit={handleFilterSubmit} className="cu-filter-grid">
          <div className="cu-field">
            <label htmlFor="calls-filter-group" className="cu-label">
              Group Name
            </label>
            <input
              id="calls-filter-group"
              type="text"
              className="cu-input"
              placeholder="e.g. CircleUp Team"
              value={groupNameInput}
              onChange={(event) => setGroupNameInput(event.target.value)}
            />
          </div>

          <div className="cu-field">
            <label htmlFor="calls-filter-type" className="cu-label">
              Call type
            </label>
            <select
              id="calls-filter-type"
              className="cu-input"
              value={callTypeFilter}
              onChange={(event) => {
                setCallTypeFilter(event.target.value as CallType | '');
                setPage(0);
              }}
            >
              <option value="">All types</option>
              {CALL_TYPE_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>

          <div className="cu-field">
            <label htmlFor="calls-filter-status" className="cu-label">
              Status
            </label>
            <select
              id="calls-filter-status"
              className="cu-input"
              value={statusFilter}
              onChange={(event) => {
                setStatusFilter(event.target.value as CallStatus | '');
                setPage(0);
              }}
            >
              <option value="">All statuses</option>
              {CALL_STATUS_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>

          <div className="cu-field">
            <label htmlFor="calls-filter-from" className="cu-label">
              From date
            </label>
            <input
              id="calls-filter-from"
              type="date"
              className="cu-input"
              value={fromDate}
              onChange={(event) => {
                setFromDate(event.target.value);
                setPage(0);
              }}
            />
          </div>

          <div className="cu-field">
            <label htmlFor="calls-filter-to" className="cu-label">
              To date
            </label>
            <input
              id="calls-filter-to"
              type="date"
              className="cu-input"
              value={toDate}
              onChange={(event) => {
                setToDate(event.target.value);
                setPage(0);
              }}
            />
          </div>

          <div className="cu-field">
            <label htmlFor="calls-sort-direction" className="cu-label">
              Started order
            </label>
            <select
              id="calls-sort-direction"
              className="cu-input"
              value={sortDirection}
              onChange={(event) => {
                setSortDirection(event.target.value as CallSortDirection);
                setPage(0);
              }}
            >
              <option value="desc">Newest first</option>
              <option value="asc">Oldest first</option>
            </select>
          </div>

          <div className="cu-filter-actions">
            <button type="submit" className="cu-btn cu-btn--primary">
              Apply
            </button>
            <button type="button" className="cu-btn cu-btn--ghost" onClick={handleReset}>
              Reset
            </button>
          </div>
        </form>
      </section>

      <section className="cu-card" aria-labelledby="calls-table-heading">
        <div className="cu-panel-header">
          <div>
            <h2 id="calls-table-heading" className="cu-panel-title">
              Call Sessions
            </h2>
            <p className="cu-panel-subtitle cu-tabular">
              {data ? `${data.totalElements} call(s) matched` : 'Loading call sessions...'}
            </p>
          </div>
        </div>

        {loading ? (
          <TableSkeleton rows={6} columns={7} />
        ) : items.length === 0 ? (
          <EmptyState
            icon={<PhoneIcon size={20} />}
            title="No call sessions found"
            description="No call sessions match the current filters."
          />
        ) : (
          <div className="cu-table-wrap cu-table-wrap--sticky">
            <table className="cu-table">
              <thead>
                <tr>
                  <th>Call ID</th>
                  <th>Group Name</th>
                  <th>Type</th>
                  <th>Status</th>
                  <th>Started</th>
                  <th>Duration</th>
                  <th style={{ textAlign: 'right' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {items.map((call) => (
                  <tr key={call.id}>
                    <td>
                      <ShortId value={call.id} label="Call ID" />
                    </td>
                    <td style={{ fontWeight: 500 }}>{resolveGroupName(call.groupId)}</td>
                    <td>
                      <span className="cu-badge cu-badge--muted">{call.callType}</span>
                    </td>
                    <td>
                      <span className={statusBadgeClass(call.status)}>{call.status}</span>
                    </td>
                    <td style={{ whiteSpace: 'nowrap', fontSize: '0.84rem' }}>
                      {formatDisplayDate(call.startedAt)}
                    </td>
                    <td style={{ whiteSpace: 'nowrap', fontSize: '0.84rem' }}>
                      {formatDuration(call.startedAt, call.endedAt)}
                    </td>
                    <td style={{ textAlign: 'right' }}>
                      <RowActionsMenu
                        label={`Actions for call ${call.id}`}
                        items={[
                          {
                            label: 'View details',
                            onClick: () => void openCallDetails(call.id),
                          },
                        ]}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {data && data.totalElements > 0 ? (
          <div className="cu-pagination">
            <span className="cu-muted cu-tabular" style={{ fontSize: '0.84rem' }}>
              Page {data.page + 1} of {totalPages}
            </span>
            <div className="cu-filter-actions">
              <button
                type="button"
                className="cu-btn cu-btn--sm"
                disabled={!data.hasPrevious || loading}
                onClick={() => setPage((prev) => Math.max(prev - 1, 0))}
              >
                Previous
              </button>
              <button
                type="button"
                className="cu-btn cu-btn--sm"
                disabled={!data.hasNext || loading}
                onClick={() => setPage((prev) => prev + 1)}
              >
                Next
              </button>
            </div>
          </div>
        ) : null}
      </section>

      <Drawer
        open={Boolean(selectedCallId)}
        onClose={closeDetails}
        titleId="call-detail-heading"
        title="Call Details"
        subtitle="Read-only metadata and aggregate participant counts."
        testId="call-details-backdrop"
      >
        {detailError ? (
          <StatusNotice
            tone="danger"
            title="Unable to load call details"
            message={detailError}
          />
        ) : null}

        {detailLoading ? (
          <TableSkeleton rows={5} columns={2} />
        ) : selectedCall ? (
          <>
            <dl className="cu-detail-list">
              <dt>Call ID</dt>
              <dd>
                <ShortId value={selectedCall.id} label="Call ID" />
              </dd>

              <dt>Group Name</dt>
              <dd style={{ fontWeight: 500 }}>{resolveGroupName(selectedCall.groupId)}</dd>

              <dt>Type</dt>
              <dd>{selectedCall.callType}</dd>

              <dt>Status</dt>
              <dd>
                <span className={statusBadgeClass(selectedCall.status)}>{selectedCall.status}</span>
              </dd>

              <dt>Duration</dt>
              <dd className="cu-tabular">
                {formatDuration(selectedCall.startedAt, selectedCall.endedAt)}
              </dd>

              <dt>Started By</dt>
              <dd style={{ fontWeight: 500 }}>{resolveUserName(selectedCall.createdByUserId)}</dd>

              <dt>Started At</dt>
              <dd className="cu-tabular">{formatDisplayDate(selectedCall.startedAt)}</dd>

              <dt>Ended At</dt>
              <dd className="cu-tabular">{formatDisplayDate(selectedCall.endedAt)}</dd>

              <dt>Ended By</dt>
              <dd style={{ fontWeight: 500 }}>
                {selectedCall.endedByUserId ? resolveUserName(selectedCall.endedByUserId) : '—'}
              </dd>
            </dl>

            <hr className="cu-divider" />

            <div>
              <h3 className="cu-panel-title" style={{ fontSize: '0.9rem', marginBottom: '0.75rem' }}>
                Participant Summary
              </h3>
              <div className="cu-drawer-metric-grid">
                <div className="cu-drawer-metric-box">
                  <span className="cu-drawer-metric-label">Joined</span>
                  <span className="cu-drawer-metric-value">
                    {selectedCall.participantSummary.joinedCount}
                  </span>
                </div>
                <div className="cu-drawer-metric-box">
                  <span className="cu-drawer-metric-label">Left</span>
                  <span className="cu-drawer-metric-value">
                    {selectedCall.participantSummary.leftCount}
                  </span>
                </div>
                <div className="cu-drawer-metric-box">
                  <span className="cu-drawer-metric-label">Total</span>
                  <span className="cu-drawer-metric-value">
                    {selectedCall.participantSummary.totalCount}
                  </span>
                </div>
              </div>
            </div>
          </>
        ) : null}
      </Drawer>
    </div>
  );
}
