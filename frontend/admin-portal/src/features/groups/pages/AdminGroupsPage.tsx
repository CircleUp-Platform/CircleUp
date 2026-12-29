import { type FormEvent, useCallback, useEffect, useRef, useState } from 'react';
import { normalizeApiError } from '../../../shared/api/apiError';
import { LayersIcon, RefreshIcon } from '../../../shared/components/AdminIcons';
import { PageHeader } from '../../../shared/components/PageHeader';
import { RowActionsMenu } from '../../../shared/components/RowActionsMenu';
import { ShortId } from '../../../shared/components/ShortId';
import { StatusNotice } from '../../../shared/components/StatusNotice';
import { EmptyState, ErrorState, TableSkeleton } from '../../../shared/components/TableStates';
import { formatDisplayDate } from '../../../shared/utils/formatters';
import { adminGroupsApi } from '../api/adminGroupsApi';
import {
  GROUP_STATUS_OPTIONS,
  type AdminGroupPageResponseDTO,
  type GroupResponseDTO,
  type GroupSortDirection,
  type GroupStatus,
} from '../types/groupTypes';

const PAGE_SIZE = 20;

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
  const [creatorNames, setCreatorNames] = useState<Record<string, string>>({});

  const closeButtonRef = useRef<HTMLButtonElement | null>(null);

  const resolveCreatorName = useCallback(
    (userId: string) => creatorNames[userId] || 'Unknown User',
    [creatorNames],
  );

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
      const ids = response.items.map((item) => item.createdByUserId);
      const resolved = await adminGroupsApi.lookupUserNames(ids);
      setCreatorNames((prev) => ({ ...prev, ...resolved }));
    } catch (err) {
      setError(formatGroupError(err, 'Failed to load groups.'));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    let active = true;
    fetchGroups()
      .then(async (response) => {
        if (!active) return;
        setData(response);
        setError(null);
        const ids = response.items.map((item) => item.createdByUserId);
        const resolved = await adminGroupsApi.lookupUserNames(ids);
        if (!active) return;
        setCreatorNames((prev) => ({ ...prev, ...resolved }));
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
      const idsToLookup = [
        detail.createdByUserId,
        ...detail.members.map((member) => member.userId),
      ].filter((id) => Boolean(id) && !creatorNames[id]);
      if (idsToLookup.length > 0) {
        const resolved = await adminGroupsApi.lookupUserNames(idsToLookup);
        if (Object.keys(resolved).length > 0) {
          setCreatorNames((prev) => ({ ...prev, ...resolved }));
        }
      }
    } catch (err) {
      setDetailError(formatGroupError(err, 'Failed to load group details.'));
    } finally {
      setDetailLoading(false);
    }
  }

  const closeDetails = useCallback(() => {
    setSelectedGroupId(null);
    setSelectedGroup(null);
    setDetailError(null);
  }, []);

  useEffect(() => {
    if (!selectedGroupId) return;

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
  }, [selectedGroupId, closeDetails]);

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
      <PageHeader
        id="admin-groups-heading"
        title="Groups"
        description="Read-only oversight of groups, lifecycle status, and member rosters."
        actions={
          <button
            type="button"
            className="cu-btn cu-btn--sm"
            onClick={() => void refreshGroups()}
            disabled={loading}
          >
            <RefreshIcon size={14} />
            <span>Refresh</span>
          </button>
        }
      />

      {error ? (
        <ErrorState
          title="Unable to load groups"
          message={error}
          onRetry={() => void refreshGroups()}
        />
      ) : null}

      <section className="cu-card" aria-label="Group search and filters">
        <form onSubmit={handleSearchSubmit} className="cu-filter-grid">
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

          <div className="cu-filter-actions">
            <button type="submit" className="cu-btn cu-btn--primary">
              Search
            </button>
            <button type="button" className="cu-btn cu-btn--ghost" onClick={handleReset}>
              Reset
            </button>
          </div>
        </form>
      </section>

      <section className="cu-card" aria-labelledby="groups-table-heading">
        <div className="cu-panel-header">
          <div>
            <h2 id="groups-table-heading" className="cu-panel-title">
              Platform Groups
            </h2>
            <p className="cu-panel-subtitle cu-tabular">
              {data ? `${data.totalElements} group(s) matched` : 'Loading groups...'}
            </p>
          </div>
        </div>

        {loading ? (
          <TableSkeleton rows={6} columns={7} />
        ) : items.length === 0 ? (
          <EmptyState
            icon={<LayersIcon size={20} />}
            title="No groups found"
            description="No groups match the current filters."
          />
        ) : (
          <div className="cu-table-wrap cu-table-wrap--sticky">
            <table className="cu-table">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Group ID</th>
                  <th>Created By</th>
                  <th>Status</th>
                  <th>Members</th>
                  <th>Created</th>
                  <th style={{ textAlign: 'right' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {items.map((group) => (
                  <tr key={group.groupId}>
                    <td style={{ fontWeight: 500 }}>{group.name}</td>
                    <td>
                      <ShortId value={group.groupId} label="Group ID" />
                    </td>
                    <td>{resolveCreatorName(group.createdByUserId)}</td>
                    <td>
                      <span className={statusBadgeClass(group.status)}>{group.status}</span>
                    </td>
                    <td className="cu-tabular">{group.memberCount}</td>
                    <td style={{ fontSize: '0.84rem', whiteSpace: 'nowrap' }}>
                      {formatDisplayDate(group.createdAt)}
                    </td>
                    <td style={{ textAlign: 'right' }}>
                      <RowActionsMenu
                        label={`Actions for ${group.name}`}
                        items={[
                          {
                            label: 'View details',
                            onClick: () => void openGroupDetails(group.groupId),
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

      {selectedGroupId ? (
        <div
          className="cu-modal-backdrop"
          data-testid="group-details-backdrop"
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
            aria-labelledby="group-detail-heading"
          >
            <div className="cu-panel-header">
              <div>
                <h2 id="group-detail-heading" className="cu-panel-title">
                  Group Details
                </h2>
                <p className="cu-panel-subtitle">Read-only group metadata and membership.</p>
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
                title="Unable to load group details"
                message={detailError}
              />
            ) : null}

            {detailLoading ? (
              <TableSkeleton rows={5} columns={2} />
            ) : selectedGroup ? (
              <div className="cu-stack">
                <dl className="cu-detail-list">
                  <dt>Name</dt>
                  <dd style={{ fontWeight: 600 }}>{selectedGroup.name}</dd>

                  <dt>Group ID</dt>
                  <dd>
                    <ShortId value={selectedGroup.groupId} label="Group ID" />
                  </dd>

                  <dt>Description</dt>
                  <dd>{selectedGroup.description || '—'}</dd>

                  <dt>Status</dt>
                  <dd>
                    <span className={statusBadgeClass(selectedGroup.status)}>
                      {selectedGroup.status}
                    </span>
                  </dd>

                  <dt>Created By</dt>
                  <dd style={{ fontWeight: 500 }}>
                    {resolveCreatorName(selectedGroup.createdByUserId)}
                  </dd>

                  <dt>Created</dt>
                  <dd className="cu-tabular">{formatDisplayDate(selectedGroup.createdAt)}</dd>

                  <dt>Updated</dt>
                  <dd className="cu-tabular">{formatDisplayDate(selectedGroup.updatedAt)}</dd>

                  {selectedGroup.archivedAt ? (
                    <>
                      <dt>Archived</dt>
                      <dd className="cu-tabular">{formatDisplayDate(selectedGroup.archivedAt)}</dd>
                    </>
                  ) : null}
                </dl>

                <hr className="cu-divider" />

                <div>
                  <h3 className="cu-panel-title" style={{ fontSize: '0.9rem', marginBottom: '0.5rem' }}>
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
                              {resolveCreatorName(member.userId)}
                            </div>
                            <p className="cu-service-detail cu-tabular">
                              Joined {formatDisplayDate(member.memberSince)}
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
        </div>
      ) : null}
    </div>
  );
}
