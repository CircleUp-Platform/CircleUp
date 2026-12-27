import { type FormEvent, useCallback, useEffect, useState } from 'react';
import { normalizeApiError } from '../../../shared/api/apiError';
import { ServerIcon } from '../../../shared/components/AdminIcons';
import { StatusNotice } from '../../../shared/components/StatusNotice';
import { DashboardStatCard } from '../../dashboard/components/DashboardStatCard';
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

function formatTimestamp(value: string | null): string {
  if (!value) return '—';
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return value;
  return parsed.toLocaleString();
}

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
  const [groupIdInput, setGroupIdInput] = useState('');
  const [groupIdFilter, setGroupIdFilter] = useState('');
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

  const fetchCalls = useCallback(async () => {
    return adminCallsApi.listCalls({
      groupId: groupIdFilter || undefined,
      callType: callTypeFilter || undefined,
      status: statusFilter || undefined,
      from: toIsoBoundary(fromDate, false),
      to: toIsoBoundary(toDate, true),
      sort: sortDirection,
      page,
      size: PAGE_SIZE,
    });
  }, [groupIdFilter, callTypeFilter, statusFilter, fromDate, toDate, sortDirection, page]);

  async function refreshCalls() {
    setLoading(true);
    setError(null);
    try {
      const response = await fetchCalls();
      setData(response);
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
      .then((response) => {
        if (!active) return;
        setData(response);
        setError(null);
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
  }, [fetchCalls]);

  async function openCallDetails(callId: string) {
    setSelectedCallId(callId);
    setSelectedCall(null);
    setDetailError(null);
    setDetailLoading(true);
    try {
      const detail = await adminCallsApi.getCall(callId);
      setSelectedCall(detail);
    } catch (err) {
      setDetailError(formatCallError(err, 'Failed to load call details.'));
    } finally {
      setDetailLoading(false);
    }
  }

  function closeDetails() {
    setSelectedCallId(null);
    setSelectedCall(null);
    setDetailError(null);
  }

  function handleFilterSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPage(0);
    setGroupIdFilter(groupIdInput.trim());
  }

  function handleReset() {
    setGroupIdInput('');
    setGroupIdFilter('');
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
      <section className="cu-overview-hero" aria-labelledby="admin-calls-heading">
        <div className="cu-overview-copy">
          <div className="cu-overview-kicker">
            <span className="cu-badge cu-badge--primary">Domain Oversight</span>
          </div>
          <h1 id="admin-calls-heading" className="cu-overview-title">
            Call Oversight
          </h1>
          <p className="cu-overview-subtitle">
            Read-only call session metadata and aggregate participant counts. Room identifiers,
            LiveKit tokens, media streams, and participant lists are never exposed.
          </p>
        </div>
      </section>

      <section aria-label="Call summary metrics">
        <div className="cu-stats-grid">
          <DashboardStatCard
            label="Total Calls"
            value={summary ? String(summary.totalCalls) : summaryLoading ? 'Loading...' : 'Unavailable'}
            statusLabel={summary ? 'Live Data' : summaryLoading ? 'Loading' : 'Unavailable'}
            description={
              summary ? `${summary.audioCalls} audio • ${summary.videoCalls} video` : 'All call sessions.'
            }
            icon={<ServerIcon size={18} />}
            availability={summary ? 'connected' : 'unavailable'}
          />
          <DashboardStatCard
            label="Active Calls"
            value={summary ? String(summary.activeCalls) : summaryLoading ? 'Loading...' : 'Unavailable'}
            statusLabel={summary ? 'Live Data' : summaryLoading ? 'Loading' : 'Unavailable'}
            description={
              summary ? `${summary.endedCalls} ended` : 'Currently active call sessions.'
            }
            icon={<ServerIcon size={18} />}
            availability={summary ? 'connected' : 'unavailable'}
          />
        </div>
      </section>

      {error ? <StatusNotice tone="danger" title="Unable to load calls" message={error} /> : null}

      <section className="cu-card" aria-label="Call search and filters">
        <form
          onSubmit={handleFilterSubmit}
          className="cu-filter-grid"
        >
          <div className="cu-field">
            <label htmlFor="calls-filter-group" className="cu-label">
              Group ID
            </label>
            <input
              id="calls-filter-group"
              type="text"
              className="cu-input"
              placeholder="UUID"
              value={groupIdInput}
              onChange={(event) => setGroupIdInput(event.target.value)}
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

      <div className={selectedCallId ? 'cu-master-detail cu-master-detail--open' : 'cu-master-detail'}>
        <section className="cu-card" aria-labelledby="calls-table-heading">
          <div className="cu-panel-header">
            <div>
              <h2 id="calls-table-heading" className="cu-panel-title">
                Call Sessions
              </h2>
              <p className="cu-panel-subtitle">
                {data ? `${data.totalElements} call(s) matched` : 'Loading call sessions...'}
              </p>
            </div>
            <button
              type="button"
              className="cu-btn cu-btn--sm"
              onClick={() => void refreshCalls()}
              disabled={loading}
            >
              Refresh
            </button>
          </div>

          {loading ? (
            <p className="cu-muted">Loading call sessions...</p>
          ) : items.length === 0 ? (
            <p className="cu-muted">No call sessions match the current filters.</p>
          ) : (
            <div className="cu-table-wrap">
              <table className="cu-table">
                <thead>
                  <tr style={{ textAlign: 'left', borderBottom: '1px solid var(--border)' }}>
                    <th style={{ padding: '0.6rem 0.5rem' }}>Call ID</th>
                    <th style={{ padding: '0.6rem 0.5rem' }}>Group ID</th>
                    <th style={{ padding: '0.6rem 0.5rem' }}>Type</th>
                    <th style={{ padding: '0.6rem 0.5rem' }}>Status</th>
                    <th style={{ padding: '0.6rem 0.5rem' }}>Started</th>
                    <th style={{ padding: '0.6rem 0.5rem' }}>Ended</th>
                    <th style={{ padding: '0.6rem 0.5rem', textAlign: 'right' }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((call) => (
                    <tr key={call.id} style={{ borderBottom: '1px solid var(--border)' }}>
                      <td style={{ padding: '0.7rem 0.5rem', fontSize: '0.8rem' }}>
                        <code>{call.id}</code>
                      </td>
                      <td style={{ padding: '0.7rem 0.5rem', fontSize: '0.8rem' }}>
                        <code>{call.groupId}</code>
                      </td>
                      <td style={{ padding: '0.7rem 0.5rem' }}>
                        <span className="cu-badge cu-badge--muted">{call.callType}</span>
                      </td>
                      <td style={{ padding: '0.7rem 0.5rem' }}>
                        <span className={statusBadgeClass(call.status)}>{call.status}</span>
                      </td>
                      <td style={{ padding: '0.7rem 0.5rem', fontSize: '0.85rem' }}>
                        {formatTimestamp(call.startedAt)}
                      </td>
                      <td style={{ padding: '0.7rem 0.5rem', fontSize: '0.85rem' }}>
                        {formatTimestamp(call.endedAt)}
                      </td>
                      <td style={{ padding: '0.7rem 0.5rem', textAlign: 'right' }}>
                        <button
                          type="button"
                          className="cu-btn cu-btn--sm"
                          onClick={() => void openCallDetails(call.id)}
                        >
                          View details
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {data && data.totalElements > 0 ? (
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                marginTop: '1rem',
                gap: '0.75rem',
              }}
            >
              <span className="cu-muted" style={{ fontSize: '0.875rem' }}>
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

        {selectedCallId ? (
          <section className="cu-card" aria-labelledby="call-detail-heading">
            <div className="cu-panel-header">
              <div>
                <h2 id="call-detail-heading" className="cu-panel-title">
                  Call Details
                </h2>
                <p className="cu-panel-subtitle">
                  Read-only metadata and aggregate participant counts.
                </p>
              </div>
              <button
                type="button"
                className="cu-btn cu-btn--ghost cu-btn--sm"
                onClick={closeDetails}
              >
                Close
              </button>
            </div>

            {detailError ? (
              <StatusNotice
                tone="danger"
                title="Unable to load call details"
                message={detailError}
              />
            ) : null}

            {detailLoading ? (
              <p className="cu-muted">Loading call details...</p>
            ) : selectedCall ? (
              <div className="cu-stack">
                <dl
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'auto 1fr',
                    gap: '0.5rem 1rem',
                    margin: 0,
                    fontSize: '0.875rem',
                  }}
                >
                  <dt className="cu-muted">Call ID</dt>
                  <dd style={{ margin: 0, wordBreak: 'break-all' }}>
                    <code>{selectedCall.id}</code>
                  </dd>

                  <dt className="cu-muted">Group ID</dt>
                  <dd style={{ margin: 0, wordBreak: 'break-all' }}>
                    <code>{selectedCall.groupId}</code>
                  </dd>

                  <dt className="cu-muted">Type</dt>
                  <dd style={{ margin: 0 }}>{selectedCall.callType}</dd>

                  <dt className="cu-muted">Status</dt>
                  <dd style={{ margin: 0 }}>
                    <span className={statusBadgeClass(selectedCall.status)}>
                      {selectedCall.status}
                    </span>
                  </dd>

                  <dt className="cu-muted">Started By</dt>
                  <dd style={{ margin: 0, wordBreak: 'break-all' }}>
                    <code>{selectedCall.createdByUserId}</code>
                  </dd>

                  <dt className="cu-muted">Started At</dt>
                  <dd style={{ margin: 0 }}>{formatTimestamp(selectedCall.startedAt)}</dd>

                  <dt className="cu-muted">Ended At</dt>
                  <dd style={{ margin: 0 }}>{formatTimestamp(selectedCall.endedAt)}</dd>

                  <dt className="cu-muted">Ended By</dt>
                  <dd style={{ margin: 0, wordBreak: 'break-all' }}>
                    {selectedCall.endedByUserId ? <code>{selectedCall.endedByUserId}</code> : '—'}
                  </dd>
                </dl>

                <hr
                  style={{ border: 0, borderTop: '1px solid var(--border)', margin: '0.25rem 0' }}
                />

                <div>
                  <h3
                    className="cu-panel-title"
                    style={{ fontSize: '0.95rem', marginBottom: '0.5rem' }}
                  >
                    Participant Summary
                  </h3>
                  <dl
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
                      gap: '0.5rem 1rem',
                      margin: 0,
                      fontSize: '0.875rem',
                    }}
                  >
                    <div>
                      <dt className="cu-muted">Joined</dt>
                      <dd style={{ margin: 0, fontWeight: 600 }}>
                        {selectedCall.participantSummary.joinedCount}
                      </dd>
                    </div>
                    <div>
                      <dt className="cu-muted">Left</dt>
                      <dd style={{ margin: 0, fontWeight: 600 }}>
                        {selectedCall.participantSummary.leftCount}
                      </dd>
                    </div>
                    <div>
                      <dt className="cu-muted">Total</dt>
                      <dd style={{ margin: 0, fontWeight: 600 }}>
                        {selectedCall.participantSummary.totalCount}
                      </dd>
                    </div>
                  </dl>
                </div>
              </div>
            ) : null}
          </section>
        ) : null}
      </div>
    </div>
  );
}
