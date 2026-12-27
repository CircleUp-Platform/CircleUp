import { type FormEvent, useCallback, useEffect, useState } from 'react';
import { normalizeApiError } from '../../../shared/api/apiError';
import { DatabaseIcon } from '../../../shared/components/AdminIcons';
import { StatusNotice } from '../../../shared/components/StatusNotice';
import { DashboardStatCard } from '../../dashboard/components/DashboardStatCard';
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

function formatTimestamp(value: string | null): string {
  if (!value) return '—';
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return value;
  return parsed.toLocaleString();
}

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
  const [groupIdInput, setGroupIdInput] = useState('');
  const [groupIdFilter, setGroupIdFilter] = useState('');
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

  const fetchMedia = useCallback(async () => {
    return adminMediaApi.listMedia({
      search: searchFilter || undefined,
      groupId: groupIdFilter || undefined,
      uploadedBy: uploadedByFilter || undefined,
      mediaType: mediaTypeFilter || undefined,
      uploadStatus: uploadStatusFilter || undefined,
      from: toIsoBoundary(fromDate, false),
      to: toIsoBoundary(toDate, true),
      sort: sortDirection,
      page,
      size: PAGE_SIZE,
    });
  }, [
    searchFilter,
    groupIdFilter,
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
      const response = await fetchMedia();
      setData(response);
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
      .then((response) => {
        if (!active) return;
        setData(response);
        setError(null);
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
  }, [fetchMedia]);

  async function openMediaDetails(mediaId: string) {
    setSelectedMediaId(mediaId);
    setSelectedMedia(null);
    setDetailError(null);
    setDetailLoading(true);
    try {
      const detail = await adminMediaApi.getMedia(mediaId);
      setSelectedMedia(detail);
    } catch (err) {
      setDetailError(formatMediaError(err, 'Failed to load media details.'));
    } finally {
      setDetailLoading(false);
    }
  }

  function closeDetails() {
    setSelectedMediaId(null);
    setSelectedMedia(null);
    setDetailError(null);
  }

  function handleFilterSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPage(0);
    setSearchFilter(searchInput.trim());
    setGroupIdFilter(groupIdInput.trim());
    setUploadedByFilter(uploadedByInput.trim());
  }

  function handleReset() {
    setSearchInput('');
    setSearchFilter('');
    setGroupIdInput('');
    setGroupIdFilter('');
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
      <section className="cu-overview-hero" aria-labelledby="admin-media-heading">
        <div className="cu-overview-copy">
          <div className="cu-overview-kicker">
            <span className="cu-badge cu-badge--primary">Domain Oversight</span>
          </div>
          <h1 id="admin-media-heading" className="cu-overview-title">
            Media Oversight
          </h1>
          <p className="cu-overview-subtitle">
            Read-only platform-wide media metadata inspection. Private storage keys, download URLs,
            and file streams are never exposed.
          </p>
        </div>
      </section>

      <section aria-label="Media summary metrics">
        <div className="cu-stats-grid">
          <DashboardStatCard
            label="Total Media Items"
            value={summary ? String(summary.totalItems) : summaryLoading ? 'Loading...' : 'Unavailable'}
            statusLabel={summary ? 'Live Data' : summaryLoading ? 'Loading' : 'Unavailable'}
            description={
              summary ? `${summary.imageCount} images • ${summary.videoCount} videos` : 'All tracked items.'
            }
            icon={<DatabaseIcon size={18} />}
            availability={summary ? 'connected' : 'unavailable'}
          />
          <DashboardStatCard
            label="Upload Status"
            value={
              summary
                ? `${summary.readyItems} / ${summary.pendingItems} / ${summary.failedItems}`
                : summaryLoading
                  ? 'Loading...'
                  : 'Unavailable'
            }
            statusLabel={summary ? 'Live Data' : summaryLoading ? 'Loading' : 'Unavailable'}
            description="Ready / Pending / Failed items."
            icon={<DatabaseIcon size={18} />}
            availability={summary ? 'connected' : 'unavailable'}
          />
          <DashboardStatCard
            label="Total Storage"
            value={summary ? formatBytes(summary.totalStorageBytes) : summaryLoading ? 'Loading...' : 'Unavailable'}
            statusLabel={summary ? 'Live Data' : summaryLoading ? 'Loading' : 'Unavailable'}
            description="Aggregate stored file bytes."
            icon={<DatabaseIcon size={18} />}
            availability={summary ? 'connected' : 'unavailable'}
          />
        </div>
      </section>

      {error ? <StatusNotice tone="danger" title="Unable to load media" message={error} /> : null}

      <section className="cu-card" aria-label="Media search and filters">
        <form
          onSubmit={handleFilterSubmit}
          className="cu-filter-grid"
        >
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
              Group ID
            </label>
            <input
              id="media-filter-group"
              type="text"
              className="cu-input"
              placeholder="UUID"
              value={groupIdInput}
              onChange={(event) => setGroupIdInput(event.target.value)}
            />
          </div>

          <div className="cu-field">
            <label htmlFor="media-filter-uploader" className="cu-label">
              Uploaded by
            </label>
            <input
              id="media-filter-uploader"
              type="text"
              className="cu-input"
              placeholder="UUID"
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

      <div className={selectedMediaId ? 'cu-master-detail cu-master-detail--open' : 'cu-master-detail'}>
        <section className="cu-card" aria-labelledby="media-table-heading">
          <div className="cu-panel-header">
            <div>
              <h2 id="media-table-heading" className="cu-panel-title">
                Media Metadata
              </h2>
              <p className="cu-panel-subtitle">
                {data ? `${data.totalElements} item(s) matched` : 'Loading media items...'}
              </p>
            </div>
            <button
              type="button"
              className="cu-btn cu-btn--sm"
              onClick={() => void refreshMedia()}
              disabled={loading}
            >
              Refresh
            </button>
          </div>

          {loading ? (
            <p className="cu-muted">Loading media items...</p>
          ) : items.length === 0 ? (
            <p className="cu-muted">No media items match the current filters.</p>
          ) : (
            <div className="cu-table-wrap">
              <table className="cu-table">
                <thead>
                  <tr style={{ textAlign: 'left', borderBottom: '1px solid var(--border)' }}>
                    <th style={{ padding: '0.6rem 0.5rem' }}>Filename</th>
                    <th style={{ padding: '0.6rem 0.5rem' }}>Type</th>
                    <th style={{ padding: '0.6rem 0.5rem' }}>Status</th>
                    <th style={{ padding: '0.6rem 0.5rem' }}>Size</th>
                    <th style={{ padding: '0.6rem 0.5rem' }}>Group ID</th>
                    <th style={{ padding: '0.6rem 0.5rem' }}>Created</th>
                    <th style={{ padding: '0.6rem 0.5rem', textAlign: 'right' }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((item) => (
                    <tr key={item.id} style={{ borderBottom: '1px solid var(--border)' }}>
                      <td style={{ padding: '0.7rem 0.5rem', fontWeight: 500 }}>
                        {item.originalFilename}
                      </td>
                      <td style={{ padding: '0.7rem 0.5rem' }}>
                        <span className="cu-badge cu-badge--muted">{item.mediaType}</span>
                      </td>
                      <td style={{ padding: '0.7rem 0.5rem' }}>
                        <span className={statusBadgeClass(item.uploadStatus)}>
                          {item.uploadStatus}
                        </span>
                      </td>
                      <td style={{ padding: '0.7rem 0.5rem', fontSize: '0.85rem' }}>
                        {formatBytes(item.fileSizeBytes)}
                      </td>
                      <td style={{ padding: '0.7rem 0.5rem', fontSize: '0.8rem' }}>
                        <code>{item.groupId}</code>
                      </td>
                      <td style={{ padding: '0.7rem 0.5rem', fontSize: '0.85rem' }}>
                        {formatTimestamp(item.createdAt)}
                      </td>
                      <td style={{ padding: '0.7rem 0.5rem', textAlign: 'right' }}>
                        <button
                          type="button"
                          className="cu-btn cu-btn--sm"
                          onClick={() => void openMediaDetails(item.id)}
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

        {selectedMediaId ? (
          <section className="cu-card" aria-labelledby="media-detail-heading">
            <div className="cu-panel-header">
              <div>
                <h2 id="media-detail-heading" className="cu-panel-title">
                  Media Details
                </h2>
                <p className="cu-panel-subtitle">Read-only metadata (no storage keys or downloads).</p>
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
                title="Unable to load media details"
                message={detailError}
              />
            ) : null}

            {detailLoading ? (
              <p className="cu-muted">Loading media details...</p>
            ) : selectedMedia ? (
              <dl
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'auto 1fr',
                  gap: '0.5rem 1rem',
                  margin: 0,
                  fontSize: '0.875rem',
                }}
              >
                <dt className="cu-muted">Media ID</dt>
                <dd style={{ margin: 0, wordBreak: 'break-all' }}>
                  <code>{selectedMedia.id}</code>
                </dd>

                <dt className="cu-muted">Filename</dt>
                <dd style={{ margin: 0, fontWeight: 600 }}>{selectedMedia.originalFilename}</dd>

                <dt className="cu-muted">Caption</dt>
                <dd style={{ margin: 0 }}>{selectedMedia.caption || '—'}</dd>

                <dt className="cu-muted">Type</dt>
                <dd style={{ margin: 0 }}>{selectedMedia.mediaType}</dd>

                <dt className="cu-muted">Content Type</dt>
                <dd style={{ margin: 0 }}>{selectedMedia.contentType}</dd>

                <dt className="cu-muted">Upload Status</dt>
                <dd style={{ margin: 0 }}>
                  <span className={statusBadgeClass(selectedMedia.uploadStatus)}>
                    {selectedMedia.uploadStatus}
                  </span>
                </dd>

                <dt className="cu-muted">File Size</dt>
                <dd style={{ margin: 0 }}>{formatBytes(selectedMedia.fileSizeBytes)}</dd>

                <dt className="cu-muted">Group ID</dt>
                <dd style={{ margin: 0, wordBreak: 'break-all' }}>
                  <code>{selectedMedia.groupId}</code>
                </dd>

                <dt className="cu-muted">Album ID</dt>
                <dd style={{ margin: 0, wordBreak: 'break-all' }}>
                  {selectedMedia.albumId ? <code>{selectedMedia.albumId}</code> : '—'}
                </dd>

                <dt className="cu-muted">Uploaded By</dt>
                <dd style={{ margin: 0, wordBreak: 'break-all' }}>
                  <code>{selectedMedia.uploadedBy}</code>
                </dd>

                <dt className="cu-muted">Created</dt>
                <dd style={{ margin: 0 }}>{formatTimestamp(selectedMedia.createdAt)}</dd>

                <dt className="cu-muted">Updated</dt>
                <dd style={{ margin: 0 }}>{formatTimestamp(selectedMedia.updatedAt)}</dd>
              </dl>
            ) : null}
          </section>
        ) : null}
      </div>
    </div>
  );
}
