import { type FormEvent, useCallback, useEffect, useState } from 'react';
import { normalizeApiError } from '../../../shared/api/apiError';
import { StatusNotice } from '../../../shared/components/StatusNotice';
import { adminAuditLogsApi } from '../api/adminAuditLogsApi';
import {
  AUDIT_EVENT_TYPES,
  AUDIT_OUTCOMES,
  type AdminAuditLogPageResponse,
  type AdminAuditLogResponse,
  type AuditOutcome,
} from '../types/auditLogTypes';

const PAGE_SIZE = 20;

function formatTimestamp(value: string): string {
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return value;
  return parsed.toLocaleString();
}

function toIsoBoundary(dateValue: string, endOfDay: boolean): string | undefined {
  const trimmed = dateValue.trim();
  if (!trimmed) return undefined;
  return endOfDay ? `${trimmed}T23:59:59.999Z` : `${trimmed}T00:00:00Z`;
}

function formatAuditError(error: unknown): string {
  const normalized = normalizeApiError(error);
  if (normalized.status === 401) {
    return 'Your administrator session has expired. Please sign in again.';
  }
  if (normalized.status === 403) {
    return 'Administrator privileges are required to view audit logs.';
  }
  if (normalized.status === 400) {
    return normalized.message || 'Invalid filter parameter. Please check your filters.';
  }
  return normalized.message || 'Failed to load audit logs.';
}

export function AdminAuditLogsPage() {
  const [eventTypeFilter, setEventTypeFilter] = useState('');
  const [outcomeFilter, setOutcomeFilter] = useState<AuditOutcome | ''>('');
  const [actorIdInput, setActorIdInput] = useState('');
  const [actorIdFilter, setActorIdFilter] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [sortDirection, setSortDirection] = useState<'desc' | 'asc'>('desc');
  const [page, setPage] = useState(0);

  const [data, setData] = useState<AdminAuditLogPageResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedEntry, setSelectedEntry] = useState<AdminAuditLogResponse | null>(null);

  const fetchLogs = useCallback(async () => {
    return adminAuditLogsApi.listAuditLogs({
      eventType: eventTypeFilter || undefined,
      outcome: outcomeFilter || undefined,
      actorId: actorIdFilter || undefined,
      from: toIsoBoundary(fromDate, false),
      to: toIsoBoundary(toDate, true),
      sort: sortDirection,
      page,
      size: PAGE_SIZE,
    });
  }, [eventTypeFilter, outcomeFilter, actorIdFilter, fromDate, toDate, sortDirection, page]);

  async function refreshLogs() {
    setLoading(true);
    setError(null);
    try {
      const response = await fetchLogs();
      setData(response);
    } catch (err) {
      setError(formatAuditError(err));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    let active = true;
    fetchLogs()
      .then((response) => {
        if (!active) return;
        setData(response);
        setError(null);
      })
      .catch((err) => {
        if (!active) return;
        setError(formatAuditError(err));
      })
      .finally(() => {
        if (!active) return;
        setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [fetchLogs]);

  function handleFilterSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPage(0);
    setActorIdFilter(actorIdInput.trim());
  }

  function handleReset() {
    setEventTypeFilter('');
    setOutcomeFilter('');
    setActorIdInput('');
    setActorIdFilter('');
    setFromDate('');
    setToDate('');
    setSortDirection('desc');
    setPage(0);
    setSelectedEntry(null);
  }

  const items = data?.items ?? [];
  const totalPages = Math.max(data?.totalPages ?? 1, 1);

  return (
    <div className="cu-stack">
      <section className="cu-overview-hero" aria-labelledby="admin-audit-logs-heading">
        <div className="cu-overview-copy">
          <div className="cu-overview-kicker">
            <span className="cu-badge cu-badge--primary">Security &amp; Compliance</span>
          </div>
          <h1 id="admin-audit-logs-heading" className="cu-overview-title">
            Audit Logs
          </h1>
          <p className="cu-overview-subtitle">
            Read-only record of authentication and administrative security events stored by Auth
            Service. Sensitive credentials and tokens are excluded.
          </p>
        </div>
      </section>

      {error ? <StatusNotice tone="danger" title="Unable to load audit logs" message={error} /> : null}

      <section className="cu-card" aria-label="Audit log filters">
        <form
          onSubmit={handleFilterSubmit}
          className="cu-filter-grid"
        >
          <div className="cu-field">
            <label htmlFor="audit-filter-event" className="cu-label">
              Event type
            </label>
            <select
              id="audit-filter-event"
              className="cu-input"
              value={eventTypeFilter}
              onChange={(event) => {
                setEventTypeFilter(event.target.value);
                setPage(0);
              }}
            >
              <option value="">All events</option>
              {AUDIT_EVENT_TYPES.map((type) => (
                <option key={type} value={type}>
                  {type}
                </option>
              ))}
            </select>
          </div>

          <div className="cu-field">
            <label htmlFor="audit-filter-outcome" className="cu-label">
              Outcome
            </label>
            <select
              id="audit-filter-outcome"
              className="cu-input"
              value={outcomeFilter}
              onChange={(event) => {
                setOutcomeFilter(event.target.value as AuditOutcome | '');
                setPage(0);
              }}
            >
              <option value="">All outcomes</option>
              {AUDIT_OUTCOMES.map((outcome) => (
                <option key={outcome} value={outcome}>
                  {outcome}
                </option>
              ))}
            </select>
          </div>

          <div className="cu-field">
            <label htmlFor="audit-filter-actor" className="cu-label">
              Actor UUID
            </label>
            <input
              id="audit-filter-actor"
              type="text"
              className="cu-input"
              placeholder="UUID"
              value={actorIdInput}
              onChange={(event) => setActorIdInput(event.target.value)}
            />
          </div>

          <div className="cu-field">
            <label htmlFor="audit-filter-from" className="cu-label">
              From date
            </label>
            <input
              id="audit-filter-from"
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
            <label htmlFor="audit-filter-to" className="cu-label">
              To date
            </label>
            <input
              id="audit-filter-to"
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
            <label htmlFor="audit-filter-sort" className="cu-label">
              Order
            </label>
            <select
              id="audit-filter-sort"
              className="cu-input"
              value={sortDirection}
              onChange={(event) => {
                setSortDirection(event.target.value as 'desc' | 'asc');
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

      <div className={selectedEntry ? 'cu-master-detail cu-master-detail--open' : 'cu-master-detail'}>
        <section className="cu-card" aria-labelledby="audit-table-heading">
          <div className="cu-panel-header">
            <div>
              <h2 id="audit-table-heading" className="cu-panel-title">
                Security Events
              </h2>
              <p className="cu-panel-subtitle">
                {data ? `${data.totalElements} event(s) matched` : 'Loading events...'}
              </p>
            </div>
            <button
              type="button"
              className="cu-btn cu-btn--sm"
              onClick={() => void refreshLogs()}
              disabled={loading}
            >
              Refresh
            </button>
          </div>

          {loading ? (
            <p className="cu-muted">Loading audit logs...</p>
          ) : items.length === 0 ? (
            <p className="cu-muted">No audit log events match the current filters.</p>
          ) : (
            <div className="cu-table-wrap">
              <table className="cu-table">
                <thead>
                  <tr style={{ textAlign: 'left', borderBottom: '1px solid var(--border)' }}>
                    <th style={{ padding: '0.6rem 0.5rem' }}>Timestamp</th>
                    <th style={{ padding: '0.6rem 0.5rem' }}>Event</th>
                    <th style={{ padding: '0.6rem 0.5rem' }}>Outcome</th>
                    <th style={{ padding: '0.6rem 0.5rem' }}>Actor</th>
                    <th style={{ padding: '0.6rem 0.5rem', textAlign: 'right' }}>Details</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((entry) => (
                    <tr key={entry.id} style={{ borderBottom: '1px solid var(--border)' }}>
                      <td style={{ padding: '0.7rem 0.5rem', fontSize: '0.85rem' }}>
                        {formatTimestamp(entry.eventTimestamp)}
                      </td>
                      <td style={{ padding: '0.7rem 0.5rem', fontWeight: 500 }}>
                        <code>{entry.eventType}</code>
                      </td>
                      <td style={{ padding: '0.7rem 0.5rem' }}>
                        <span
                          className={
                            entry.outcome === 'SUCCESS'
                              ? 'cu-badge cu-badge--success'
                              : 'cu-badge cu-badge--danger'
                          }
                        >
                          {entry.outcome}
                        </span>
                      </td>
                      <td style={{ padding: '0.7rem 0.5rem', fontSize: '0.825rem' }}>
                        {entry.userId ? <code>{entry.userId}</code> : <span className="cu-muted">—</span>}
                      </td>
                      <td style={{ padding: '0.7rem 0.5rem', textAlign: 'right' }}>
                        <button
                          type="button"
                          className="cu-btn cu-btn--sm"
                          onClick={() => setSelectedEntry(entry)}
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

        {selectedEntry ? (
          <section className="cu-card" aria-labelledby="audit-detail-heading">
            <div className="cu-panel-header">
              <div>
                <h2 id="audit-detail-heading" className="cu-panel-title">
                  Event Details
                </h2>
                <p className="cu-panel-subtitle">Immutable audit record metadata.</p>
              </div>
              <button
                type="button"
                className="cu-btn cu-btn--ghost cu-btn--sm"
                onClick={() => setSelectedEntry(null)}
              >
                Close
              </button>
            </div>

            <dl
              style={{
                display: 'grid',
                gridTemplateColumns: 'auto 1fr',
                gap: '0.5rem 1rem',
                margin: 0,
                fontSize: '0.875rem',
              }}
            >
              <dt className="cu-muted">Event ID</dt>
              <dd style={{ margin: 0, wordBreak: 'break-all' }}>
                <code>{selectedEntry.id}</code>
              </dd>

              <dt className="cu-muted">Event Type</dt>
              <dd style={{ margin: 0 }}>
                <code>{selectedEntry.eventType}</code>
              </dd>

              <dt className="cu-muted">Outcome</dt>
              <dd style={{ margin: 0 }}>
                <span
                  className={
                    selectedEntry.outcome === 'SUCCESS'
                      ? 'cu-badge cu-badge--success'
                      : 'cu-badge cu-badge--danger'
                  }
                >
                  {selectedEntry.outcome}
                </span>
              </dd>

              <dt className="cu-muted">Timestamp</dt>
              <dd style={{ margin: 0 }}>{formatTimestamp(selectedEntry.eventTimestamp)}</dd>

              <dt className="cu-muted">Actor UUID</dt>
              <dd style={{ margin: 0, wordBreak: 'break-all' }}>
                {selectedEntry.userId ? <code>{selectedEntry.userId}</code> : 'System / Unknown'}
              </dd>

              <dt className="cu-muted">Correlation ID</dt>
              <dd style={{ margin: 0, wordBreak: 'break-all' }}>
                {selectedEntry.correlationId ?? '—'}
              </dd>

              <dt className="cu-muted">Source IP</dt>
              <dd style={{ margin: 0 }}>{selectedEntry.sourceIp ?? '—'}</dd>

              <dt className="cu-muted">User Agent</dt>
              <dd style={{ margin: 0, wordBreak: 'break-word' }}>
                {selectedEntry.userAgent ?? '—'}
              </dd>

              <dt className="cu-muted">Metadata</dt>
              <dd style={{ margin: 0, wordBreak: 'break-word' }}>
                {selectedEntry.metadata ? <code>{selectedEntry.metadata}</code> : '—'}
              </dd>
            </dl>
          </section>
        ) : null}
      </div>
    </div>
  );
}
