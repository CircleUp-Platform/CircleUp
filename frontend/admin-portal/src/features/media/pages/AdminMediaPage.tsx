import { type FormEvent, useCallback, useEffect, useRef, useState } from 'react';
import { normalizeApiError } from '../../../shared/api/apiError';
import { DatabaseIcon, ImageIcon, RefreshIcon } from '../../../shared/components/AdminIcons';
import { PageHeader } from '../../../shared/components/PageHeader';
import { RowActionsMenu } from '../../../shared/components/RowActionsMenu';
import { ShortId } from '../../../shared/components/ShortId';
import { StatusNotice } from '../../../shared/components/StatusNotice';
import { EmptyState, ErrorState, TableSkeleton } from '../../../shared/components/TableStates';
import { formatDisplayDate } from '../../../shared/utils/formatters';
import { adminMediaApi } from '../api/adminMediaApi';
import {
  MEDIA_TYPE_OPTIONS,
  UPLOAD_STATUS_OPTIONS,
  type AdminMediaItemResponse,
  type AdminMediaPageResponse,
  type AdminMediaSummaryResponse,
  type MediaSortDirection,
  type MediaType,
  type UploadStatus,
} from '../types/mediaTypes';

const PAGE_SIZE = 20;

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  const mb = kb / 1024;
  if (mb < 1024) return `${mb.toFixed(1)} MB`;
  return `${(mb / 1024).toFixed(2)} GB`;
}

function toIsoBoundary(dateValue: string, endOfDay: boolean): string | undefined {
  const trimmed = dateValue.trim();
  if (!trimmed) return undefined;
  return endOfDay ? `${trimmed}T23:59:59.999Z` : `${trimmed}T00:00:00Z`;
}

function formatMediaError(error: unknown, fallback: string): string {
  const normalized = normalizeApiError(error);
  if (normalized.status === 401) {
    return 'Your administrator session has expired. Please sign in again.';
  }
  if (normalized.status === 403) {
    return 'Administrator privileges are required to view platform media metadata.';
  }
  if (normalized.status === 404) {
    return 'The requested media item was not found.';
  }
  if (normalized.status === 400) {
    return normalized.message || 'Invalid filter parameter. Please check your filters.';
  }
  return normalized.message || fallback;
}

function statusBadgeClass(status: string): string {
  if (status === 'READY') return 'cu-badge cu-badge--success';
  if (status === 'FAILED') return 'cu-badge cu-badge--danger';
  return 'cu-badge cu-badge--warning';
}

export function AdminMediaPage() {
  const [searchInput, setSearchInput] = useState('');
  const [searchFilter, setSearchFilter] = useState('');
  const [groupNameInput, setGroupNameInput] = useState('');
  const [groupNameFilter, setGroupNameFilter] = useState('');
  const [uploadedByInput, setUploadedByInput] = useState('');
  const [uploadedByFilter, setUploadedByFilter] = useState('');
  const [mediaTypeFilter, setMediaTypeFilter] = useState<MediaType | ''>('');
  const [uploadStatusFilter, setUploadStatusFilter] = useState<UploadStatus | ''>('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [sortDirection, setSortDirection] = useState<MediaSortDirection>('desc');
  const [page, setPage] = useState(0);

  const [data, setData] = useState<AdminMediaPageResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [summary, setSummary] = useState<AdminMediaSummaryResponse | null>(null);
  const [summaryLoading, setSummaryLoading] = useState(true);

  const [selectedMediaId, setSelectedMediaId] = useState<string | null>(null);
  const [selectedMedia, setSelectedMedia] = useState<AdminMediaItemResponse | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);

  const [groupNames, setGroupNames] = useState<Record<string, string>>({});
  const [uploaderNames, setUploaderNames] = useState<Record<string, string>>({});

  const closeButtonRef = useRef<HTMLButtonElement | null>(null);

  const resolveGroupName = useCallback(
    (groupId: string) => groupNames[groupId] || 'Group unavailable',
    [groupNames],
  );

  const resolveUploaderName = useCallback(
    (userId: string) => uploaderNames[userId] || 'Unknown user',
    [uploaderNames],
  );

  const hydrateNames = useCallback(
    async (
      items: { groupId: string; uploadedBy: string }[],
      extraGroups: Record<string, string> = {},
      extraUsers: Record<string, string> = {},
    ) => {
      const missingUserIds = items.map((i) => i.uploadedBy).filter((id) => !extraUsers[id]);
      const missingGroupIds = items.map((i) => i.groupId).filter((id) => !extraGroups[id]);

      const [userRes, groupRes] = await Promise.all([
        missingUserIds.length > 0 ? adminMediaApi.lookupUserNames(missingUserIds) : Promise.resolve({}),
        missingGroupIds.length > 0 ? adminMediaApi.lookupGroupsByName() : Promise.resolve({ ids: [], names: {} }),
      ]);

      const mergedUsers = { ...userRes, ...extraUsers };
      if (Object.keys(mergedUsers).length > 0) {
        setUploaderNames((prev) => ({ ...prev, ...mergedUsers }));
      }
      const mergedGroups = { ...groupRes.names, ...extraGroups };
      if (Object.keys(mergedGroups).length > 0) {
        setGroupNames((prev) => ({ ...prev, ...mergedGroups }));
      }
    },
    [],
  );

  const fetchMedia = useCallback(async (): Promise<{
    response: AdminMediaPageResponse;
    extraGroups: Record<string, string>;
    extraUsers: Record<string, string>;
  }> => {
    const baseParams = {
      search: searchFilter || undefined,
      mediaType: mediaTypeFilter || undefined,
      uploadStatus: uploadStatusFilter || undefined,
      from: toIsoBoundary(fromDate, false),
      to: toIsoBoundary(toDate, true),
      sort: sortDirection,
    };

    const trimmedGroup = groupNameFilter.trim();
    const trimmedUser = uploadedByFilter.trim();

    const [groupLookup, userLookup] = await Promise.all([
      trimmedGroup ? adminMediaApi.lookupGroupsByName(trimmedGroup) : Promise.resolve(null),
      trimmedUser ? adminMediaApi.searchUsersByNameOrEmail(trimmedUser) : Promise.resolve(null),
    ]);

    if ((groupLookup && groupLookup.ids.length === 0) || (userLookup && userLookup.ids.length === 0)) {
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
        extraGroups: groupLookup?.names ?? {},
        extraUsers: userLookup?.names ?? {},
      };
    }

    const groupIds = groupLookup ? groupLookup.ids : [undefined];
    const userIds = userLookup ? userLookup.ids : [undefined];

    if (groupIds.length === 1 && userIds.length === 1) {
      const response = await adminMediaApi.listMedia({
        ...baseParams,
        groupId: groupIds[0],
        uploadedBy: userIds[0],
        page,
        size: PAGE_SIZE,
      });
      return {
        response,
        extraGroups: groupLookup?.names ?? {},
        extraUsers: userLookup?.names ?? {},
      };
    }

    const combinations: Array<{ groupId?: string; uploadedBy?: string }> = [];
    for (const gId of groupIds) {
      for (const uId of userIds) {
        combinations.push({ groupId: gId, uploadedBy: uId });
      }
    }
    const pages = await Promise.all(
      combinations.slice(0, 25).map((combo) =>
        adminMediaApi.listMedia({ ...baseParams, ...combo, page: 0, size: 100 }),
      ),
    );
    const mergedMap = new Map<string, AdminMediaPageResponse['items'][number]>();
    for (const p of pages) {
      for (const item of p.items) mergedMap.set(item.id, item);
    }
    const merged = Array.from(mergedMap.values()).sort((a, b) => {
      const diff = new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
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
      extraGroups: groupLookup?.names ?? {},
      extraUsers: userLookup?.names ?? {},
    };
  }, [
    searchFilter,
    groupNameFilter,
    uploadedByFilter,
    mediaTypeFilter,
    uploadStatusFilter,
    fromDate,
    toDate,
    sortDirection,
    page,
  ]);

  async function refreshMedia() {
    setLoading(true);
    setError(null);
    try {
      const { response, extraGroups, extraUsers } = await fetchMedia();
      setData(response);
      void hydrateNames(response.items, extraGroups, extraUsers);
    } catch (err) {
      setError(formatMediaError(err, 'Failed to load media metadata.'));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    let active = true;
    adminMediaApi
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
    fetchMedia()
      .then(({ response, extraGroups, extraUsers }) => {
        if (!active) return;
        setData(response);
        setError(null);
        void hydrateNames(response.items, extraGroups, extraUsers);
      })
      .catch((err) => {
        if (!active) return;
        setError(formatMediaError(err, 'Failed to load media metadata.'));
      })
      .finally(() => {
        if (!active) return;
        setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [fetchMedia, hydrateNames]);

  async function openMediaDetails(mediaId: string) {
    setSelectedMediaId(mediaId);
    setSelectedMedia(null);
    setDetailError(null);
    setDetailLoading(true);
    try {
      const detail = await adminMediaApi.getMedia(mediaId);
      setSelectedMedia(detail);
      void hydrateNames([detail]);
    } catch (err) {
      setDetailError(formatMediaError(err, 'Failed to load media details.'));
    } finally {
      setDetailLoading(false);
    }
  }

  const closeDetails = useCallback(() => {
    setSelectedMediaId(null);
    setSelectedMedia(null);
    setDetailError(null);
  }, []);

  useEffect(() => {
    if (!selectedMediaId) return;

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
  }, [selectedMediaId, closeDetails]);

  function handleFilterSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPage(0);
    setSearchFilter(searchInput.trim());
    setGroupNameFilter(groupNameInput.trim());
    setUploadedByFilter(uploadedByInput.trim());
  }

  function handleReset() {
    setSearchInput('');
    setSearchFilter('');
    setGroupNameInput('');
    setGroupNameFilter('');
    setUploadedByInput('');
    setUploadedByFilter('');
    setMediaTypeFilter('');
    setUploadStatusFilter('');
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
        id="admin-media-heading"
        title="Media"
        description="Read-only media metadata and aggregate storage usage."
        actions={
          <button
            type="button"
            className="cu-btn cu-btn--sm"
            onClick={() => void refreshMedia()}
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
            <span className="cu-stat-label">Total Media Items</span>
            <span className="cu-stat-icon" aria-hidden="true">
              <ImageIcon size={17} />
            </span>
          </div>
          <div className={summary ? 'cu-stat-value' : 'cu-stat-value cu-stat-value--unavailable'}>
            {summary ? summary.totalItems : summaryLoading ? '—' : 'Unavailable'}
          </div>
          <p className="cu-stat-desc cu-tabular">
            {summary ? `${summary.imageCount} images · ${summary.videoCount} videos` : 'All tracked items'}
          </p>
        </div>

        <div className="cu-stat-card">
          <div className="cu-stat-top">
            <span className="cu-stat-label">Upload Status</span>
            <span className="cu-stat-icon" aria-hidden="true">
              <ImageIcon size={17} />
            </span>
          </div>
          <div className={summary ? 'cu-stat-value' : 'cu-stat-value cu-stat-value--unavailable'}>
            {summary
              ? `${summary.readyItems} / ${summary.pendingItems} / ${summary.failedItems}`
              : summaryLoading
                ? '—'
                : 'Unavailable'}
          </div>
          <p className="cu-stat-desc">Ready / Pending / Failed</p>
        </div>

        <div className="cu-stat-card">
          <div className="cu-stat-top">
            <span className="cu-stat-label">Total Storage</span>
            <span className="cu-stat-icon" aria-hidden="true">
              <DatabaseIcon size={17} />
            </span>
          </div>
          <div className={summary ? 'cu-stat-value' : 'cu-stat-value cu-stat-value--unavailable'}>
            {summary ? formatBytes(summary.totalStorageBytes) : summaryLoading ? '—' : 'Unavailable'}
          </div>
          <p className="cu-stat-desc">Aggregate stored file bytes</p>
        </div>
      </div>

      {error ? (
        <ErrorState
          title="Unable to load media"
          message={error}
          onRetry={() => void refreshMedia()}
        />
      ) : null}

      <section className="cu-card" aria-label="Media search and filters">
        <form onSubmit={handleFilterSubmit} className="cu-filter-grid">
          <div className="cu-field">
            <label htmlFor="media-search" className="cu-label">
              Filename / caption
            </label>
            <input
              id="media-search"
              type="text"
              className="cu-input"
              placeholder="e.g. sunset"
              value={searchInput}
              onChange={(event) => setSearchInput(event.target.value)}
            />
          </div>

          <div className="cu-field">
            <label htmlFor="media-filter-group" className="cu-label">
              Group Name
            </label>
            <input
              id="media-filter-group"
              type="text"
              className="cu-input"
              placeholder="e.g. CircleUp Team"
              value={groupNameInput}
              onChange={(event) => setGroupNameInput(event.target.value)}
            />
          </div>

          <div className="cu-field">
            <label htmlFor="media-filter-uploader" className="cu-label">
              Uploaded by (name or email)
            </label>
            <input
              id="media-filter-uploader"
              type="text"
              className="cu-input"
              placeholder="e.g. alice@example.com"
              value={uploadedByInput}
              onChange={(event) => setUploadedByInput(event.target.value)}
            />
          </div>

          <div className="cu-field">
            <label htmlFor="media-filter-type" className="cu-label">
              Media type
            </label>
            <select
              id="media-filter-type"
              className="cu-input"
              value={mediaTypeFilter}
              onChange={(event) => {
                setMediaTypeFilter(event.target.value as MediaType | '');
                setPage(0);
              }}
            >
              <option value="">All types</option>
              {MEDIA_TYPE_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>

          <div className="cu-field">
            <label htmlFor="media-filter-status" className="cu-label">
              Upload status
            </label>
            <select
              id="media-filter-status"
              className="cu-input"
              value={uploadStatusFilter}
              onChange={(event) => {
                setUploadStatusFilter(event.target.value as UploadStatus | '');
                setPage(0);
              }}
            >
              <option value="">All statuses</option>
              {UPLOAD_STATUS_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>

          <div className="cu-field">
            <label htmlFor="media-filter-from" className="cu-label">
              From date
            </label>
            <input
              id="media-filter-from"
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
            <label htmlFor="media-filter-to" className="cu-label">
              To date
            </label>
            <input
              id="media-filter-to"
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
            <label htmlFor="media-sort-direction" className="cu-label">
              Created order
            </label>
            <select
              id="media-sort-direction"
              className="cu-input"
              value={sortDirection}
              onChange={(event) => {
                setSortDirection(event.target.value as MediaSortDirection);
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

      <section className="cu-card" aria-labelledby="media-table-heading">
        <div className="cu-panel-header">
          <div>
            <h2 id="media-table-heading" className="cu-panel-title">
              Media Metadata
            </h2>
            <p className="cu-panel-subtitle cu-tabular">
              {data ? `${data.totalElements} item(s) matched` : 'Loading media items...'}
            </p>
          </div>
        </div>

        {loading ? (
          <TableSkeleton rows={6} columns={8} />
        ) : items.length === 0 ? (
          <EmptyState
            icon={<ImageIcon size={20} />}
            title="No media items found"
            description="No media items match the current filters."
          />
        ) : (
          <div className="cu-table-wrap cu-table-wrap--sticky">
            <table className="cu-table">
              <thead>
                <tr>
                  <th>Filename</th>
                  <th>Type</th>
                  <th>Status</th>
                  <th>Size</th>
                  <th>Group Name</th>
                  <th>Uploaded By</th>
                  <th>Created</th>
                  <th style={{ textAlign: 'right' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {items.map((item) => (
                  <tr key={item.id}>
                    <td style={{ fontWeight: 500 }}>{item.originalFilename}</td>
                    <td>
                      <span className="cu-badge cu-badge--muted">{item.mediaType}</span>
                    </td>
                    <td>
                      <span className={statusBadgeClass(item.uploadStatus)}>
                        {item.uploadStatus}
                      </span>
                    </td>
                    <td className="cu-tabular" style={{ whiteSpace: 'nowrap' }}>
                      {formatBytes(item.fileSizeBytes)}
                    </td>
                    <td>{resolveGroupName(item.groupId)}</td>
                    <td>{resolveUploaderName(item.uploadedBy)}</td>
                    <td style={{ fontSize: '0.84rem', whiteSpace: 'nowrap' }}>
                      {formatDisplayDate(item.createdAt)}
                    </td>
                    <td style={{ textAlign: 'right' }}>
                      <RowActionsMenu
                        label={`Actions for ${item.originalFilename}`}
                        items={[
                          {
                            label: 'View details',
                            onClick: () => void openMediaDetails(item.id),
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

      {selectedMediaId ? (
        <div
          className="cu-modal-backdrop"
          data-testid="media-details-backdrop"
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
            aria-labelledby="media-detail-heading"
          >
            <div className="cu-panel-header">
              <div>
                <h2 id="media-detail-heading" className="cu-panel-title">
                  Media Details
                </h2>
                <p className="cu-panel-subtitle">Read-only metadata (no storage keys or downloads).</p>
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
                title="Unable to load media details"
                message={detailError}
              />
            ) : null}

            {detailLoading ? (
              <TableSkeleton rows={5} columns={2} />
            ) : selectedMedia ? (
              <dl className="cu-detail-list">
                <dt>Media ID</dt>
                <dd>
                  <ShortId value={selectedMedia.id} label="Media ID" />
                </dd>

                <dt>Filename</dt>
                <dd style={{ fontWeight: 600 }}>{selectedMedia.originalFilename}</dd>

                <dt>Caption</dt>
                <dd>{selectedMedia.caption || '—'}</dd>

                <dt>Type</dt>
                <dd>{selectedMedia.mediaType}</dd>

                <dt>Content Type</dt>
                <dd>{selectedMedia.contentType}</dd>

                <dt>Upload Status</dt>
                <dd>
                  <span className={statusBadgeClass(selectedMedia.uploadStatus)}>
                    {selectedMedia.uploadStatus}
                  </span>
                </dd>

                <dt>File Size</dt>
                <dd className="cu-tabular">{formatBytes(selectedMedia.fileSizeBytes)}</dd>

                <dt>Group Name</dt>
                <dd style={{ fontWeight: 500 }}>{resolveGroupName(selectedMedia.groupId)}</dd>

                <dt>Group ID</dt>
                <dd>
                  <ShortId value={selectedMedia.groupId} label="Group ID" />
                </dd>

                <dt>Album ID</dt>
                <dd>
                  {selectedMedia.albumId ? (
                    <ShortId value={selectedMedia.albumId} label="Album ID" />
                  ) : (
                    '—'
                  )}
                </dd>

                <dt>Uploaded By</dt>
                <dd style={{ fontWeight: 500 }}>
                  {resolveUploaderName(selectedMedia.uploadedBy)}
                </dd>

                <dt>Created</dt>
                <dd className="cu-tabular">{formatDisplayDate(selectedMedia.createdAt)}</dd>

                <dt>Updated</dt>
                <dd className="cu-tabular">{formatDisplayDate(selectedMedia.updatedAt)}</dd>
              </dl>
            ) : null}
          </section>
        </div>
      ) : null}
    </div>
  );
}
