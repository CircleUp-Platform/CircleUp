import { type FormEvent, useCallback, useEffect, useState } from 'react';
import { normalizeApiError } from '../../../shared/api/apiError';
import { StatusNotice } from '../../../shared/components/StatusNotice';
import { adminEventsApi } from '../api/adminEventsApi';
import {
  EVENT_STATUS_OPTIONS,
  type AdminEventDetailResponse,
  type AdminEventPageResponse,
  type EventSortDirection,
  type EventStatus,
} from '../types/eventTypes';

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

function formatEventError(error: unknown, fallback: string): string {
  const normalized = normalizeApiError(error);
  if (normalized.status === 401) {
    return 'Your administrator session has expired. Please sign in again.';
  }
  if (normalized.status === 403) {
    return 'Administrator privileges are required to view platform events.';
  }
  if (normalized.status === 404) {
    return 'The requested event was not found.';
  }
  if (normalized.status === 400) {
    return normalized.message || 'Invalid filter parameter. Please check your filters.';
  }
  return normalized.message || fallback;
}

function statusBadgeClass(status: string): string {
  return status === 'SCHEDULED' ? 'cu-badge cu-badge--success' : 'cu-badge cu-badge--danger';
}

export function AdminEventsPage() {
  const [searchInput, setSearchInput] = useState('');
  const [searchFilter, setSearchFilter] = useState('');
  const [groupIdInput, setGroupIdInput] = useState('');
  const [groupIdFilter, setGroupIdFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState<EventStatus | ''>('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [sortDirection, setSortDirection] = useState<EventSortDirection>('desc');
  const [page, setPage] = useState(0);

  const [data, setData] = useState<AdminEventPageResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [selectedEventId, setSelectedEventId] = useState<string | null>(null);
  const [selectedEvent, setSelectedEvent] = useState<AdminEventDetailResponse | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);

  const fetchEvents = useCallback(async () => {
    return adminEventsApi.listEvents({
      search: searchFilter || undefined,
      groupId: groupIdFilter || undefined,
      status: statusFilter || undefined,
      from: toIsoBoundary(fromDate, false),
      to: toIsoBoundary(toDate, true),
      sort: sortDirection,
      page,
      size: PAGE_SIZE,
    });
  }, [searchFilter, groupIdFilter, statusFilter, fromDate, toDate, sortDirection, page]);

  async function refreshEvents() {
    setLoading(true);
    setError(null);
    try {
      const response = await fetchEvents();
      setData(response);
    } catch (err) {
      setError(formatEventError(err, 'Failed to load events.'));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    let active = true;
    fetchEvents()
      .then((response) => {
        if (!active) return;
        setData(response);
        setError(null);
      })
      .catch((err) => {
        if (!active) return;
        setError(formatEventError(err, 'Failed to load events.'));
      })
      .finally(() => {
        if (!active) return;
        setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [fetchEvents]);

  async function openEventDetails(eventId: string) {
    setSelectedEventId(eventId);
    setSelectedEvent(null);
    setDetailError(null);
    setDetailLoading(true);
    try {
      const detail = await adminEventsApi.getEvent(eventId);
      setSelectedEvent(detail);
    } catch (err) {
      setDetailError(formatEventError(err, 'Failed to load event details.'));
    } finally {
      setDetailLoading(false);
    }
  }

  function closeDetails() {
    setSelectedEventId(null);
    setSelectedEvent(null);
    setDetailError(null);
  }

  function handleSearchSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPage(0);
    setSearchFilter(searchInput.trim());
    setGroupIdFilter(groupIdInput.trim());
  }

  function handleReset() {
    setSearchInput('');
    setSearchFilter('');
    setGroupIdInput('');
    setGroupIdFilter('');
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
      <section className="cu-overview-hero" aria-labelledby="admin-events-heading">
        <div className="cu-overview-copy">
          <div className="cu-overview-kicker">
            <span className="cu-badge cu-badge--primary">Domain Oversight</span>
          </div>
          <h1 id="admin-events-heading" className="cu-overview-title">
            Event Management
          </h1>
          <p className="cu-overview-subtitle">
            Read-only platform-wide oversight of CircleUp events and aggregate RSVP participation.
          </p>
        </div>
      </section>

      {error ? <StatusNotice tone="danger" title="Unable to load events" message={error} /> : null}

      <section className="cu-card" aria-label="Event search and filters">
        <form
          onSubmit={handleSearchSubmit}
          className="cu-filter-grid"
        >
          <div className="cu-field">
            <label htmlFor="events-search-title" className="cu-label">
              Search by title
            </label>
            <input
              id="events-search-title"
              type="text"
              className="cu-input"
              placeholder="e.g. Meetup"
              value={searchInput}
              onChange={(event) => setSearchInput(event.target.value)}
            />
          </div>

          <div className="cu-field">
            <label htmlFor="events-filter-group" className="cu-label">
              Group ID
            </label>
            <input
              id="events-filter-group"
              type="text"
              className="cu-input"
              placeholder="UUID"
              value={groupIdInput}
              onChange={(event) => setGroupIdInput(event.target.value)}
            />
          </div>

          <div className="cu-field">
            <label htmlFor="events-filter-status" className="cu-label">
              Status
            </label>
            <select
              id="events-filter-status"
              className="cu-input"
              value={statusFilter}
              onChange={(event) => {
                setStatusFilter(event.target.value as EventStatus | '');
                setPage(0);
              }}
            >
              <option value="">All statuses</option>
              {EVENT_STATUS_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>

          <div className="cu-field">
            <label htmlFor="events-filter-from" className="cu-label">
              From date
            </label>
            <input
              id="events-filter-from"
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
            <label htmlFor="events-filter-to" className="cu-label">
              To date
            </label>
            <input
              id="events-filter-to"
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
            <label htmlFor="events-sort-direction" className="cu-label">
              Start-time order
            </label>
            <select
              id="events-sort-direction"
              className="cu-input"
              value={sortDirection}
              onChange={(event) => {
                setSortDirection(event.target.value as EventSortDirection);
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

      <div className={selectedEventId ? 'cu-master-detail cu-master-detail--open' : 'cu-master-detail'}>
        <section className="cu-card" aria-labelledby="events-table-heading">
          <div className="cu-panel-header">
            <div>
              <h2 id="events-table-heading" className="cu-panel-title">
                Platform Events
              </h2>
              <p className="cu-panel-subtitle">
                {data ? `${data.totalElements} event(s) matched` : 'Loading events...'}
              </p>
            </div>
            <button
              type="button"
              className="cu-btn cu-btn--sm"
              onClick={() => void refreshEvents()}
              disabled={loading}
            >
              Refresh
            </button>
          </div>

          {loading ? (
            <p className="cu-muted">Loading events...</p>
          ) : items.length === 0 ? (
            <p className="cu-muted">No events match the current filters.</p>
          ) : (
            <div className="cu-table-wrap">
              <table className="cu-table">
                <thead>
                  <tr style={{ textAlign: 'left', borderBottom: '1px solid var(--border)' }}>
                    <th style={{ padding: '0.6rem 0.5rem' }}>Title</th>
                    <th style={{ padding: '0.6rem 0.5rem' }}>Event ID</th>
                    <th style={{ padding: '0.6rem 0.5rem' }}>Group ID</th>
                    <th style={{ padding: '0.6rem 0.5rem' }}>Creator ID</th>
                    <th style={{ padding: '0.6rem 0.5rem' }}>Status</th>
                    <th style={{ padding: '0.6rem 0.5rem' }}>Start</th>
                    <th style={{ padding: '0.6rem 0.5rem' }}>Capacity</th>
                    <th style={{ padding: '0.6rem 0.5rem', textAlign: 'right' }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((eventItem) => (
                    <tr key={eventItem.id} style={{ borderBottom: '1px solid var(--border)' }}>
                      <td style={{ padding: '0.7rem 0.5rem', fontWeight: 500 }}>
                        {eventItem.title}
                      </td>
                      <td style={{ padding: '0.7rem 0.5rem', fontSize: '0.8rem' }}>
                        <code>{eventItem.id}</code>
                      </td>
                      <td style={{ padding: '0.7rem 0.5rem', fontSize: '0.8rem' }}>
                        <code>{eventItem.groupId}</code>
                      </td>
                      <td style={{ padding: '0.7rem 0.5rem', fontSize: '0.8rem' }}>
                        <code>{eventItem.createdByUserId}</code>
                      </td>
                      <td style={{ padding: '0.7rem 0.5rem' }}>
                        <span className={statusBadgeClass(eventItem.status)}>
                          {eventItem.status}
                        </span>
                      </td>
                      <td style={{ padding: '0.7rem 0.5rem', fontSize: '0.85rem' }}>
                        {formatTimestamp(eventItem.startTime)}
                      </td>
                      <td style={{ padding: '0.7rem 0.5rem' }}>
                        {eventItem.maxAttendees ?? '—'}
                      </td>
                      <td style={{ padding: '0.7rem 0.5rem', textAlign: 'right' }}>
                        <button
                          type="button"
                          className="cu-btn cu-btn--sm"
                          onClick={() => void openEventDetails(eventItem.id)}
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

        {selectedEventId ? (
          <section className="cu-card" aria-labelledby="event-detail-heading">
            <div className="cu-panel-header">
              <div>
                <h2 id="event-detail-heading" className="cu-panel-title">
                  Event Details
                </h2>
                <p className="cu-panel-subtitle">Read-only event metadata and RSVP summary.</p>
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
                title="Unable to load event details"
                message={detailError}
              />
            ) : null}

            {detailLoading ? (
              <p className="cu-muted">Loading event details...</p>
            ) : selectedEvent ? (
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
                  <dt className="cu-muted">Title</dt>
                  <dd style={{ margin: 0, fontWeight: 600 }}>{selectedEvent.title}</dd>

                  <dt className="cu-muted">Event ID</dt>
                  <dd style={{ margin: 0, wordBreak: 'break-all' }}>
                    <code>{selectedEvent.id}</code>
                  </dd>

                  <dt className="cu-muted">Description</dt>
                  <dd style={{ margin: 0 }}>{selectedEvent.description || '—'}</dd>

                  <dt className="cu-muted">Location</dt>
                  <dd style={{ margin: 0 }}>{selectedEvent.location || '—'}</dd>

                  <dt className="cu-muted">Status</dt>
                  <dd style={{ margin: 0 }}>
                    <span className={statusBadgeClass(selectedEvent.status)}>
                      {selectedEvent.status}
                    </span>
                  </dd>

                  <dt className="cu-muted">Group ID</dt>
                  <dd style={{ margin: 0, wordBreak: 'break-all' }}>
                    <code>{selectedEvent.groupId}</code>
                  </dd>

                  <dt className="cu-muted">Creator ID</dt>
                  <dd style={{ margin: 0, wordBreak: 'break-all' }}>
                    <code>{selectedEvent.createdByUserId}</code>
                  </dd>

                  <dt className="cu-muted">Start Time</dt>
                  <dd style={{ margin: 0 }}>{formatTimestamp(selectedEvent.startTime)}</dd>

                  <dt className="cu-muted">End Time</dt>
                  <dd style={{ margin: 0 }}>{formatTimestamp(selectedEvent.endTime)}</dd>

                  <dt className="cu-muted">RSVP Deadline</dt>
                  <dd style={{ margin: 0 }}>{formatTimestamp(selectedEvent.rsvpDeadline)}</dd>

                  <dt className="cu-muted">Max Attendees</dt>
                  <dd style={{ margin: 0 }}>{selectedEvent.maxAttendees ?? '—'}</dd>
                </dl>

                <hr
                  style={{ border: 0, borderTop: '1px solid var(--border)', margin: '0.25rem 0' }}
                />

                <div>
                  <h3
                    className="cu-panel-title"
                    style={{ fontSize: '0.95rem', marginBottom: '0.5rem' }}
                  >
                    RSVP Summary
                  </h3>
                  <dl
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
                      gap: '0.5rem 1rem',
                      margin: 0,
                      fontSize: '0.875rem',
                    }}
                  >
                    <div>
                      <dt className="cu-muted">Going</dt>
                      <dd style={{ margin: 0, fontWeight: 600 }}>
                        {selectedEvent.rsvpSummary.goingCount}
                      </dd>
                    </div>
                    <div>
                      <dt className="cu-muted">Maybe</dt>
                      <dd style={{ margin: 0, fontWeight: 600 }}>
                        {selectedEvent.rsvpSummary.maybeCount}
                      </dd>
                    </div>
                    <div>
                      <dt className="cu-muted">Not Going</dt>
                      <dd style={{ margin: 0, fontWeight: 600 }}>
                        {selectedEvent.rsvpSummary.notGoingCount}
                      </dd>
                    </div>
                    <div>
                      <dt className="cu-muted">Total</dt>
                      <dd style={{ margin: 0, fontWeight: 600 }}>
                        {selectedEvent.rsvpSummary.totalCount}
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
