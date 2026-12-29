import { type FormEvent, useCallback, useEffect, useRef, useState } from 'react';
import { normalizeApiError } from '../../../shared/api/apiError';
import { ActivityIcon, RefreshIcon } from '../../../shared/components/AdminIcons';
import { PageHeader } from '../../../shared/components/PageHeader';
import { RowActionsMenu } from '../../../shared/components/RowActionsMenu';
import { ShortId } from '../../../shared/components/ShortId';
import { EmptyState, ErrorState, TableSkeleton } from '../../../shared/components/TableStates';
import { formatDisplayDate } from '../../../shared/utils/formatters';
import { adminAuditLogsApi } from '../api/adminAuditLogsApi';
import {
  AUDIT_EVENT_TYPES,
  AUDIT_OUTCOMES,
  type AdminAuditLogPageResponse,
  type AdminAuditLogResponse,
  type AuditOutcome,
} from '../types/auditLogTypes';

const PAGE_SIZE = 20;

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
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);

  const closeDetails = useCallback(() => {
    setSelectedEntry(null);
  }, []);

  useEffect(() => {
    if (!selectedEntry) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    closeButtonRef.current?.focus();

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        closeDetails();
      }
    }

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [selectedEntry, closeDetails]);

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
      <PageHeader
        id="admin-audit-logs-heading"
        title="Audit Logs"
        description="Read-only record of authentication and administrative security events."
        actions={
          <button
            type="button"
            className="cu-btn cu-btn--sm"
            onClick={() => void refreshLogs()}
            disabled={loading}
          >
            <RefreshIcon size={14} />
            <span>Refresh</span>
          </button>
        }
      />

      {error ? (
        <ErrorState
          title="Unable to load audit logs"
          message={error}
          onRetry={() => void refreshLogs()}
        />
      ) : null}

      <section className="cu-card" aria-label="Audit log filters">
        <form onSubmit={handleFilterSubmit} className="cu-filter-grid">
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
              Actor ID
            </label>
            <input
              id="audit-filter-actor"
              type="text"
              className="cu-input"
              placeholder="Enter Actor ID"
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

      <section className="cu-card" aria-labelledby="audit-table-heading">
        <div className="cu-panel-header">
          <div>
            <h2 id="audit-table-heading" className="cu-panel-title">
              Security Events
            </h2>
            <p className="cu-panel-subtitle cu-tabular">
              {data ? `${data.totalElements} event(s) matched` : 'Loading events...'}
            </p>
          </div>
        </div>

        {loading ? (
          <TableSkeleton rows={6} columns={5} />
        ) : items.length === 0 ? (
          <EmptyState
            icon={<ActivityIcon size={20} />}
            title="No audit log events"
            description="No audit log events match the current filters."
          />
        ) : (
          <div className="cu-table-wrap cu-table-wrap--sticky">
            <table className="cu-table">
              <thead>
                <tr>
                  <th>Timestamp</th>
                  <th>Event</th>
                  <th>Outcome</th>
                  <th>Actor ID</th>
                  <th style={{ textAlign: 'right' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {items.map((entry) => (
                  <tr key={entry.id}>
                    <td style={{ fontSize: '0.84rem', whiteSpace: 'nowrap' }}>
                      {formatDisplayDate(entry.eventTimestamp)}
                    </td>
                    <td style={{ fontWeight: 500 }}>
                      <code>{entry.eventType}</code>
                    </td>
                    <td>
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
                    <td>
                      <ShortId value={entry.userId} label="Actor ID" />
                    </td>
                    <td style={{ textAlign: 'right' }}>
                      <RowActionsMenu
                        label={`Actions for event ${entry.id}`}
                        items={[
                          {
                            label: 'View details',
                            onClick: () => setSelectedEntry(entry),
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

      {selectedEntry ? (
        <div
          className="cu-modal-backdrop"
          data-testid="audit-details-backdrop"
          onClick={(event) => {
            if (event.target === event.currentTarget) {
              closeDetails();
            }
          }}
        >
          <section
            className="cu-card cu-modal-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="audit-detail-heading"
          >
            <div className="cu-panel-header">
              <div>
                <h2 id="audit-detail-heading" className="cu-panel-title">
                  Event Details
                </h2>
                <p className="cu-panel-subtitle">Immutable audit record metadata.</p>
              </div>
              <button
                ref={closeButtonRef}
                type="button"
                className="cu-btn cu-btn--ghost cu-btn--sm"
                onClick={closeDetails}
              >
                Close
              </button>
            </div>

            <dl className="cu-detail-list">
              <dt>Event ID</dt>
              <dd>
                <ShortId value={selectedEntry.id} label="Event ID" />
              </dd>

              <dt>Event Type</dt>
              <dd>
                <code>{selectedEntry.eventType}</code>
              </dd>

              <dt>Outcome</dt>
              <dd>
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

              <dt>Timestamp</dt>
              <dd className="cu-tabular">{formatDisplayDate(selectedEntry.eventTimestamp)}</dd>

              <dt>Actor ID</dt>
              <dd>
                {selectedEntry.userId ? (
                  <ShortId value={selectedEntry.userId} label="Actor ID" />
                ) : (
                  'System / Unknown'
                )}
              </dd>

              <dt>Correlation ID</dt>
              <dd style={{ wordBreak: 'break-all' }}>{selectedEntry.correlationId ?? '—'}</dd>

              <dt>Source IP</dt>
              <dd>{selectedEntry.sourceIp ?? '—'}</dd>

              <dt>User Agent</dt>
              <dd style={{ wordBreak: 'break-word' }}>{selectedEntry.userAgent ?? '—'}</dd>

              <dt>Metadata</dt>
              <dd style={{ wordBreak: 'break-word' }}>
                {selectedEntry.metadata ? <code>{selectedEntry.metadata}</code> : '—'}
              </dd>
            </dl>
          </section>
        </div>
      ) : null}
    </div>
  );
}
