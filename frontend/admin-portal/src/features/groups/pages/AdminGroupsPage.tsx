import { type FormEvent, useCallback, useEffect, useState } from 'react';
import { normalizeApiError } from '../../../shared/api/apiError';
import { StatusNotice } from '../../../shared/components/StatusNotice';
import { adminGroupsApi } from '../api/adminGroupsApi';
import {
  GROUP_STATUS_OPTIONS,
  type AdminGroupPageResponseDTO,
  type GroupResponseDTO,
  type GroupSortDirection,
  type GroupStatus,
} from '../types/groupTypes';

const PAGE_SIZE = 20;

function formatTimestamp(value: string | null): string {
  if (!value) return '—';
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return value;
  return parsed.toLocaleString();
}

function formatGroupError(error: unknown, fallback: string): string {
  const normalized = normalizeApiError(error);
  if (normalized.status === 401) {
    return 'Your administrator session has expired. Please sign in again.';
  }
  if (normalized.status === 403) {
    return 'Administrator privileges are required to view platform groups.';
  }
  if (normalized.status === 404) {
    return 'The requested group was not found.';
  }
  if (normalized.status === 400) {
    return normalized.message || 'Invalid filter parameter. Please check your filters.';
  }
  return normalized.message || fallback;
}

function statusBadgeClass(status: string): string {
  return status === 'ACTIVE' ? 'cu-badge cu-badge--success' : 'cu-badge cu-badge--muted';
}

export function AdminGroupsPage() {
  const [searchInput, setSearchInput] = useState('');
  const [searchFilter, setSearchFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState<GroupStatus | ''>('');
  const [sortDirection, setSortDirection] = useState<GroupSortDirection>('desc');
  const [page, setPage] = useState(0);

  const [data, setData] = useState<AdminGroupPageResponseDTO | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [selectedGroupId, setSelectedGroupId] = useState<string | null>(null);
  const [selectedGroup, setSelectedGroup] = useState<GroupResponseDTO | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);

  const fetchGroups = useCallback(async () => {
    return adminGroupsApi.listGroups({
      search: searchFilter || undefined,
      status: statusFilter || undefined,
      sort: sortDirection,
      page,
      size: PAGE_SIZE,
    });
  }, [searchFilter, statusFilter, sortDirection, page]);

  async function refreshGroups() {
    setLoading(true);
    setError(null);
    try {
      const response = await fetchGroups();
      setData(response);
    } catch (err) {
      setError(formatGroupError(err, 'Failed to load groups.'));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    let active = true;
    fetchGroups()
      .then((response) => {
        if (!active) return;
        setData(response);
        setError(null);
      })
      .catch((err) => {
        if (!active) return;
        setError(formatGroupError(err, 'Failed to load groups.'));
      })
      .finally(() => {
        if (!active) return;
        setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [fetchGroups]);

  async function openGroupDetails(groupId: string) {
    setSelectedGroupId(groupId);
    setSelectedGroup(null);
    setDetailError(null);
    setDetailLoading(true);
    try {
      const detail = await adminGroupsApi.getGroup(groupId);
      setSelectedGroup(detail);
    } catch (err) {
      setDetailError(formatGroupError(err, 'Failed to load group details.'));
    } finally {
      setDetailLoading(false);
    }
  }

  function closeDetails() {
    setSelectedGroupId(null);
    setSelectedGroup(null);
    setDetailError(null);
  }

  function handleSearchSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPage(0);
    setSearchFilter(searchInput.trim());
  }

  function handleReset() {
    setSearchInput('');
    setSearchFilter('');
    setStatusFilter('');
    setSortDirection('desc');
    setPage(0);
  }

  const items = data?.items ?? [];
  const totalPages = Math.max(data?.totalPages ?? 1, 1);

  return (
    <div className="cu-stack">
      <section className="cu-overview-hero" aria-labelledby="admin-groups-heading">
        <div className="cu-overview-copy">
          <div className="cu-overview-kicker">
            <span className="cu-badge cu-badge--primary">Domain Oversight</span>
          </div>
          <h1 id="admin-groups-heading" className="cu-overview-title">
            Group Management
          </h1>
          <p className="cu-overview-subtitle">
            Read-only platform-wide oversight of CircleUp groups, status, and membership across all
            accounts.
          </p>
        </div>
      </section>

      {error ? <StatusNotice tone="danger" title="Unable to load groups" message={error} /> : null}

      <section className="cu-card" aria-label="Group search and filters">
        <form
          onSubmit={handleSearchSubmit}
          className="cu-filter-grid"
        >
          <div className="cu-field">
            <label htmlFor="groups-search-name" className="cu-label">
              Search by group name
            </label>
            <input
              id="groups-search-name"
              type="text"
              className="cu-input"
              placeholder="e.g. Ooty Trip"
              value={searchInput}
              onChange={(event) => setSearchInput(event.target.value)}
            />
          </div>

          <div className="cu-field">
            <label htmlFor="groups-filter-status" className="cu-label">
              Status
            </label>
            <select
              id="groups-filter-status"
              className="cu-input"
              value={statusFilter}
              onChange={(event) => {
                setStatusFilter(event.target.value as GroupStatus | '');
                setPage(0);
              }}
            >
              <option value="">All statuses</option>
              {GROUP_STATUS_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>

          <div className="cu-field">
            <label htmlFor="groups-sort-direction" className="cu-label">
              Created order
            </label>
            <select
              id="groups-sort-direction"
              className="cu-input"
              value={sortDirection}
              onChange={(event) => {
                setSortDirection(event.target.value as GroupSortDirection);
                setPage(0);
              }}
            >
              <option value="desc">Newest first</option>
              <option value="asc">Oldest first</option>
            </select>
          </div>

          <button type="submit" className="cu-btn cu-btn--primary">
            Search
          </button>
          <button type="button" className="cu-btn cu-btn--ghost" onClick={handleReset}>
            Reset
          </button>
        </form>
      </section>

      <div className={selectedGroupId ? 'cu-master-detail cu-master-detail--open' : 'cu-master-detail'}>
        <section className="cu-card" aria-labelledby="groups-table-heading">
          <div className="cu-panel-header">
            <div>
              <h2 id="groups-table-heading" className="cu-panel-title">
                Platform Groups
              </h2>
              <p className="cu-panel-subtitle">
                {data ? `${data.totalElements} group(s) matched` : 'Loading groups...'}
              </p>
            </div>
            <button
              type="button"
              className="cu-btn cu-btn--sm"
              onClick={() => void refreshGroups()}
              disabled={loading}
            >
              Refresh
            </button>
          </div>

          {loading ? (
            <p className="cu-muted">Loading groups...</p>
          ) : items.length === 0 ? (
            <p className="cu-muted">No groups match the current filters.</p>
          ) : (
            <div className="cu-table-wrap">
              <table className="cu-table">
                <thead>
                  <tr style={{ textAlign: 'left', borderBottom: '1px solid var(--border)' }}>
                    <th style={{ padding: '0.6rem 0.5rem' }}>Name</th>
                    <th style={{ padding: '0.6rem 0.5rem' }}>Group ID</th>
                    <th style={{ padding: '0.6rem 0.5rem' }}>Creator ID</th>
                    <th style={{ padding: '0.6rem 0.5rem' }}>Status</th>
                    <th style={{ padding: '0.6rem 0.5rem' }}>Members</th>
                    <th style={{ padding: '0.6rem 0.5rem' }}>Created</th>
                    <th style={{ padding: '0.6rem 0.5rem', textAlign: 'right' }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((group) => (
                    <tr key={group.groupId} style={{ borderBottom: '1px solid var(--border)' }}>
                      <td style={{ padding: '0.7rem 0.5rem', fontWeight: 500 }}>{group.name}</td>
                      <td style={{ padding: '0.7rem 0.5rem', fontSize: '0.8rem' }}>
                        <code>{group.groupId}</code>
                      </td>
                      <td style={{ padding: '0.7rem 0.5rem', fontSize: '0.8rem' }}>
                        <code>{group.createdByUserId}</code>
                      </td>
                      <td style={{ padding: '0.7rem 0.5rem' }}>
                        <span className={statusBadgeClass(group.status)}>{group.status}</span>
                      </td>
                      <td style={{ padding: '0.7rem 0.5rem' }}>{group.memberCount}</td>
                      <td style={{ padding: '0.7rem 0.5rem', fontSize: '0.85rem' }}>
                        {formatTimestamp(group.createdAt)}
                      </td>
                      <td style={{ padding: '0.7rem 0.5rem', textAlign: 'right' }}>
                        <button
                          type="button"
                          className="cu-btn cu-btn--sm"
                          onClick={() => void openGroupDetails(group.groupId)}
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
              <div style={{ display: 'flex', gap: '0.5rem' }}>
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

        {selectedGroupId ? (
          <section className="cu-card" aria-labelledby="group-detail-heading">
            <div className="cu-panel-header">
              <div>
                <h2 id="group-detail-heading" className="cu-panel-title">
                  Group Details
                </h2>
                <p className="cu-panel-subtitle">Read-only group metadata and membership.</p>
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
              <StatusNotice tone="danger" title="Unable to load group details" message={detailError} />
            ) : null}

            {detailLoading ? (
              <p className="cu-muted">Loading group details...</p>
            ) : selectedGroup ? (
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
                  <dt className="cu-muted">Name</dt>
                  <dd style={{ margin: 0, fontWeight: 600 }}>{selectedGroup.name}</dd>

                  <dt className="cu-muted">Group ID</dt>
                  <dd style={{ margin: 0, wordBreak: 'break-all' }}>
                    <code>{selectedGroup.groupId}</code>
                  </dd>

                  <dt className="cu-muted">Description</dt>
                  <dd style={{ margin: 0 }}>{selectedGroup.description || '—'}</dd>

                  <dt className="cu-muted">Status</dt>
                  <dd style={{ margin: 0 }}>
                    <span className={statusBadgeClass(selectedGroup.status)}>
                      {selectedGroup.status}
                    </span>
                  </dd>

                  <dt className="cu-muted">Creator ID</dt>
                  <dd style={{ margin: 0, wordBreak: 'break-all' }}>
                    <code>{selectedGroup.createdByUserId}</code>
                  </dd>

                  <dt className="cu-muted">Created</dt>
                  <dd style={{ margin: 0 }}>{formatTimestamp(selectedGroup.createdAt)}</dd>

                  <dt className="cu-muted">Updated</dt>
                  <dd style={{ margin: 0 }}>{formatTimestamp(selectedGroup.updatedAt)}</dd>

                  {selectedGroup.archivedAt ? (
                    <>
                      <dt className="cu-muted">Archived</dt>
                      <dd style={{ margin: 0 }}>{formatTimestamp(selectedGroup.archivedAt)}</dd>
                    </>
                  ) : null}
                </dl>

                <hr style={{ border: 0, borderTop: '1px solid var(--border)', margin: '0.25rem 0' }} />

                <div>
                  <h3 className="cu-panel-title" style={{ fontSize: '0.95rem', marginBottom: '0.5rem' }}>
                    Members ({selectedGroup.members.length})
                  </h3>
                  {selectedGroup.members.length === 0 ? (
                    <p className="cu-muted">No members recorded for this group.</p>
                  ) : (
                    <ul className="cu-service-list" aria-label="Group members">
                      {selectedGroup.members.map((member) => (
                        <li key={member.userId} className="cu-service-row">
                          <div className="cu-service-meta">
                            <div className="cu-service-name">
                              <code>{member.userId}</code>
                            </div>
                            <p className="cu-service-detail">
                              Joined {formatTimestamp(member.memberSince)}
                            </p>
                          </div>
                          <span
                            className={
                              member.role === 'OWNER'
                                ? 'cu-badge cu-badge--primary'
                                : 'cu-badge cu-badge--muted'
                            }
                          >
                            {member.role}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            ) : null}
          </section>
        ) : null}
      </div>
    </div>
  );
}
