import { type FormEvent, useCallback, useEffect, useRef, useState } from 'react';
import { normalizeApiError } from '../../../shared/api/apiError';
import { CalendarIcon, RefreshIcon } from '../../../shared/components/AdminIcons';
import { PageHeader } from '../../../shared/components/PageHeader';
import { RowActionsMenu } from '../../../shared/components/RowActionsMenu';
import { ShortId } from '../../../shared/components/ShortId';
import { StatusNotice } from '../../../shared/components/StatusNotice';
import { EmptyState, ErrorState, TableSkeleton } from '../../../shared/components/TableStates';
import { formatDisplayDate } from '../../../shared/utils/formatters';
import { adminEventsApi } from '../api/adminEventsApi';
import {
  EVENT_STATUS_OPTIONS,
  type AdminEventDetailResponse,
  type AdminEventPageResponse,
  type EventSortDirection,
  type EventStatus,
} from '../types/eventTypes';

const PAGE_SIZE = 20;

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
  const [groupNameInput, setGroupNameInput] = useState('');
  const [groupNameFilter, setGroupNameFilter] = useState('');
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

  const [creatorNames, setCreatorNames] = useState<Record<string, string>>({});
  const [groupNames, setGroupNames] = useState<Record<string, string>>({});

  const closeButtonRef = useRef<HTMLButtonElement | null>(null);

  const resolveCreatorName = useCallback(
    (userId: string) => creatorNames[userId] || 'Unknown User',
    [creatorNames],
  );

  const resolveGroupName = useCallback(
    (groupId: string) => groupNames[groupId] || 'Unknown Group',
    [groupNames],
  );

  const hydrateNames = useCallback(
    async (
      events: { createdByUserId: string; groupId: string }[],
      extraGroupNames: Record<string, string> = {},
    ) => {
      const userIds = events.map((e) => e.createdByUserId);
      const missingGroupIds = events.map((e) => e.groupId).filter((id) => !extraGroupNames[id]);

      const [resolvedUsers, groupLookup] = await Promise.all([
        adminEventsApi.lookupUserNames(userIds),
        missingGroupIds.length > 0
          ? adminEventsApi.lookupGroupsByName()
          : Promise.resolve({ ids: [], names: {} }),
      ]);

      if (Object.keys(resolvedUsers).length > 0) {
        setCreatorNames((prev) => ({ ...prev, ...resolvedUsers }));
      }
      const mergedGroups = { ...groupLookup.names, ...extraGroupNames };
      if (Object.keys(mergedGroups).length > 0) {
        setGroupNames((prev) => ({ ...prev, ...mergedGroups }));
      }
    },
    [],
  );

  const fetchEvents = useCallback(async (): Promise<{
    response: AdminEventPageResponse;
    matchedGroupNames: Record<string, string>;
  }> => {
    const baseParams = {
      search: searchFilter || undefined,
      status: statusFilter || undefined,
      from: toIsoBoundary(fromDate, false),
      to: toIsoBoundary(toDate, true),
      sort: sortDirection,
    };

    const trimmedGroupName = groupNameFilter.trim();
    if (!trimmedGroupName) {
      const response = await adminEventsApi.listEvents({
        ...baseParams,
        page,
        size: PAGE_SIZE,
      });
      return { response, matchedGroupNames: {} };
    }

    const groupLookup = await adminEventsApi.lookupGroupsByName(trimmedGroupName);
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
        matchedGroupNames: {},
      };
    }

    if (groupLookup.ids.length === 1) {
      const response = await adminEventsApi.listEvents({
        ...baseParams,
        groupId: groupLookup.ids[0],
        page,
        size: PAGE_SIZE,
      });
      return { response, matchedGroupNames: groupLookup.names };
    }

    const pages = await Promise.all(
      groupLookup.ids.map((id) =>
        adminEventsApi.listEvents({ ...baseParams, groupId: id, page: 0, size: 100 }),
      ),
    );
    const mergedMap = new Map<string, AdminEventPageResponse['items'][number]>();
    for (const p of pages) {
      for (const item of p.items) mergedMap.set(item.id, item);
    }
    const merged = Array.from(mergedMap.values()).sort((a, b) => {
      const diff = new Date(a.startTime).getTime() - new Date(b.startTime).getTime();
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
      matchedGroupNames: groupLookup.names,
    };
  }, [searchFilter, groupNameFilter, statusFilter, fromDate, toDate, sortDirection, page]);

  async function refreshEvents() {
    setLoading(true);
    setError(null);
    try {
      const { response, matchedGroupNames } = await fetchEvents();
      setData(response);
      void hydrateNames(response.items, matchedGroupNames);
    } catch (err) {
      setError(formatEventError(err, 'Failed to load events.'));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    let active = true;
    fetchEvents()
      .then(({ response, matchedGroupNames }) => {
        if (!active) return;
        setData(response);
        setError(null);
        void hydrateNames(response.items, matchedGroupNames);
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
  }, [fetchEvents, hydrateNames]);

  async function openEventDetails(eventId: string) {
    setSelectedEventId(eventId);
    setSelectedEvent(null);
    setDetailError(null);
    setDetailLoading(true);
    try {
      const detail = await adminEventsApi.getEvent(eventId);
      setSelectedEvent(detail);
      void hydrateNames([detail]);
    } catch (err) {
      setDetailError(formatEventError(err, 'Failed to load event details.'));
    } finally {
      setDetailLoading(false);
    }
  }

  const closeDetails = useCallback(() => {
    setSelectedEventId(null);
    setSelectedEvent(null);
    setDetailError(null);
  }, []);

  useEffect(() => {
    if (!selectedEventId) return;

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    closeButtonRef.current?.focus();

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        event.preventDefault();
        closeDetails();
      }
    }

    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [selectedEventId, closeDetails]);

  function handleSearchSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPage(0);
    setSearchFilter(searchInput.trim());
    setGroupNameFilter(groupNameInput.trim());
  }

  function handleReset() {
    setSearchInput('');
    setSearchFilter('');
    setGroupNameInput('');
    setGroupNameFilter('');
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
        id="admin-events-heading"
        title="Events"
        description="Read-only oversight of scheduled events and aggregate RSVP counts."
        actions={
          <button
            type="button"
            className="cu-btn cu-btn--sm"
            onClick={() => void refreshEvents()}
            disabled={loading}
          >
            <RefreshIcon size={14} />
            <span>Refresh</span>
          </button>
        }
      />

      {error ? (
        <ErrorState
          title="Unable to load events"
          message={error}
          onRetry={() => void refreshEvents()}
        />
      ) : null}

      <section className="cu-card" aria-label="Event search and filters">
        <form onSubmit={handleSearchSubmit} className="cu-filter-grid">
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
              Group Name
            </label>
            <input
              id="events-filter-group"
              type="text"
              className="cu-input"
              placeholder="e.g. CircleUp Team"
              value={groupNameInput}
              onChange={(event) => setGroupNameInput(event.target.value)}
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

      <section className="cu-card" aria-labelledby="events-table-heading">
        <div className="cu-panel-header">
          <div>
            <h2 id="events-table-heading" className="cu-panel-title">
              Platform Events
            </h2>
            <p className="cu-panel-subtitle cu-tabular">
              {data ? `${data.totalElements} event(s) matched` : 'Loading events...'}
            </p>
          </div>
        </div>

        {loading ? (
          <TableSkeleton rows={6} columns={8} />
        ) : items.length === 0 ? (
          <EmptyState
            icon={<CalendarIcon size={20} />}
            title="No events found"
            description="No events match the current filters."
          />
        ) : (
          <div className="cu-table-wrap cu-table-wrap--sticky">
            <table className="cu-table">
              <thead>
                <tr>
                  <th>Title</th>
                  <th>Event ID</th>
                  <th>Group Name</th>
                  <th>Created By</th>
                  <th>Status</th>
                  <th>Start</th>
                  <th>Capacity</th>
                  <th style={{ textAlign: 'right' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {items.map((eventItem) => (
                  <tr key={eventItem.id}>
                    <td style={{ fontWeight: 500 }}>{eventItem.title}</td>
                    <td>
                      <ShortId value={eventItem.id} label="Event ID" />
                    </td>
                    <td>{resolveGroupName(eventItem.groupId)}</td>
                    <td>{resolveCreatorName(eventItem.createdByUserId)}</td>
                    <td>
                      <span className={statusBadgeClass(eventItem.status)}>
                        {eventItem.status}
                      </span>
                    </td>
                    <td style={{ fontSize: '0.84rem', whiteSpace: 'nowrap' }}>
                      {formatDisplayDate(eventItem.startTime)}
                    </td>
                    <td className="cu-tabular">{eventItem.maxAttendees ?? '—'}</td>
                    <td style={{ textAlign: 'right' }}>
                      <RowActionsMenu
                        label={`Actions for ${eventItem.title}`}
                        items={[
                          {
                            label: 'View details',
                            onClick: () => void openEventDetails(eventItem.id),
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

      {selectedEventId ? (
        <div
          className="cu-modal-backdrop"
          data-testid="event-details-backdrop"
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
            aria-labelledby="event-detail-heading"
          >
            <div className="cu-panel-header">
              <div>
                <h2 id="event-detail-heading" className="cu-panel-title">
                  Event Details
                </h2>
                <p className="cu-panel-subtitle">Read-only event metadata and RSVP summary.</p>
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

            {detailError ? (
              <StatusNotice
                tone="danger"
                title="Unable to load event details"
                message={detailError}
              />
            ) : null}

            {detailLoading ? (
              <TableSkeleton rows={5} columns={2} />
            ) : selectedEvent ? (
              <div className="cu-stack">
                <dl className="cu-detail-list">
                  <dt>Title</dt>
                  <dd style={{ fontWeight: 600 }}>{selectedEvent.title}</dd>

                  <dt>Event ID</dt>
                  <dd>
                    <ShortId value={selectedEvent.id} label="Event ID" />
                  </dd>

                  <dt>Description</dt>
                  <dd>{selectedEvent.description || '—'}</dd>

                  <dt>Location</dt>
                  <dd>{selectedEvent.location || '—'}</dd>

                  <dt>Status</dt>
                  <dd>
                    <span className={statusBadgeClass(selectedEvent.status)}>
                      {selectedEvent.status}
                    </span>
                  </dd>

                  <dt>Group Name</dt>
                  <dd style={{ fontWeight: 500 }}>{resolveGroupName(selectedEvent.groupId)}</dd>

                  <dt>Group ID</dt>
                  <dd>
                    <ShortId value={selectedEvent.groupId} label="Group ID" />
                  </dd>

                  <dt>Created By</dt>
                  <dd style={{ fontWeight: 500 }}>
                    {resolveCreatorName(selectedEvent.createdByUserId)}
                  </dd>

                  <dt>Start Time</dt>
                  <dd className="cu-tabular">{formatDisplayDate(selectedEvent.startTime)}</dd>

                  <dt>End Time</dt>
                  <dd className="cu-tabular">{formatDisplayDate(selectedEvent.endTime)}</dd>

                  <dt>RSVP Deadline</dt>
                  <dd className="cu-tabular">{formatDisplayDate(selectedEvent.rsvpDeadline)}</dd>

                  <dt>Max Attendees</dt>
                  <dd className="cu-tabular">{selectedEvent.maxAttendees ?? '—'}</dd>
                </dl>

                <hr className="cu-divider" />

                <div>
                  <h3 className="cu-panel-title" style={{ fontSize: '0.9rem', marginBottom: '0.75rem' }}>
                    RSVP Summary
                  </h3>
                  <div className="cu-drawer-metric-grid" style={{ gridTemplateColumns: 'repeat(4, minmax(0, 1fr))' }}>
                    <div className="cu-drawer-metric-box">
                      <span className="cu-drawer-metric-label">Going</span>
                      <span className="cu-drawer-metric-value">
                        {selectedEvent.rsvpSummary.goingCount}
                      </span>
                    </div>
                    <div className="cu-drawer-metric-box">
                      <span className="cu-drawer-metric-label">Maybe</span>
                      <span className="cu-drawer-metric-value">
                        {selectedEvent.rsvpSummary.maybeCount}
                      </span>
                    </div>
                    <div className="cu-drawer-metric-box">
                      <span className="cu-drawer-metric-label">Not Going</span>
                      <span className="cu-drawer-metric-value">
                        {selectedEvent.rsvpSummary.notGoingCount}
                      </span>
                    </div>
                    <div className="cu-drawer-metric-box">
                      <span className="cu-drawer-metric-label">Total</span>
                      <span className="cu-drawer-metric-value">
                        {selectedEvent.rsvpSummary.totalCount}
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            ) : null}
          </section>
        </div>
      ) : null}
    </div>
  );
}
