import { useCallback, useEffect, useRef, useState } from 'react';
import { normalizeApiError } from '../../../shared/api/apiError';
import { FlagIcon, RefreshIcon } from '../../../shared/components/AdminIcons';
import { PageHeader } from '../../../shared/components/PageHeader';
import { ShortId } from '../../../shared/components/ShortId';
import { StatusNotice } from '../../../shared/components/StatusNotice';
import { EmptyState, ErrorState, TableSkeleton } from '../../../shared/components/TableStates';
import { formatDisplayDate } from '../../../shared/utils/formatters';
import { adminReportsApi } from '../api/adminReportsApi';
import {
  REPORT_STATUS_LABELS,
  REPORT_STATUS_OPTIONS,
  REPORT_TARGET_OPTIONS,
  type PageResponse,
  type ReportResponse,
  type ReportStatus,
  type ReportTargetType,
} from '../types/reportTypes';

const PAGE_SIZE = 15;

function statusBadgeClass(status: ReportStatus): string {
  switch (status) {
    case 'RESOLVED':
      return 'cu-badge cu-badge--success';
    case 'REJECTED':
      return 'cu-badge cu-badge--danger';
    case 'UNDER_REVIEW':
      return 'cu-badge cu-badge--warning';
    default:
      return 'cu-badge cu-badge--muted';
  }
}

function describeError(error: unknown, fallback: string): string {
  const status = normalizeApiError(error).status;
  if (status === 403) return 'Administrator privileges are required to access moderation reports.';
  if (status === 401) return 'Your session expired. Please sign in again.';
  if (status === 409) return 'This report has already transitioned and cannot accept that action.';
  return fallback;
}

export function AdminReportsPage() {
  const [statusFilter, setStatusFilter] = useState<'' | ReportStatus>('');
  const [targetFilter, setTargetFilter] = useState<'' | ReportTargetType>('');
  const [page, setPage] = useState(0);

  const [queue, setQueue] = useState<PageResponse<ReportResponse> | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selected, setSelected] = useState<ReportResponse | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);
  const [actionFeedback, setActionFeedback] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const [pendingDecision, setPendingDecision] = useState<'RESOLVED' | 'REJECTED' | null>(null);
  const [resolutionNote, setResolutionNote] = useState('');

  const [userNames, setUserNames] = useState<Record<string, string>>({});
  const [groupNames, setGroupNames] = useState<Record<string, string>>({});

  const closeButtonRef = useRef<HTMLButtonElement | null>(null);
  const lastTriggerRef = useRef<HTMLButtonElement | null>(null);

  const resolveUserName = useCallback(
    (userId: string) => userNames[userId] || 'Unknown User',
    [userNames],
  );

  const resolveTargetName = useCallback(
    (report: Pick<ReportResponse, 'targetType' | 'targetId'>) => {
      if (report.targetType === 'GROUP') {
        return groupNames[report.targetId] || 'Unknown Group';
      }
      if (report.targetType === 'USER') {
        return userNames[report.targetId] || 'Unknown User';
      }
      return 'Unknown Target';
    },
    [groupNames, userNames],
  );

  const hydrateNames = useCallback(async (reports: ReportResponse[]) => {
    const userIds: string[] = [];
    let needsGroups = false;
    for (const r of reports) {
      if (r.reporterUserId) userIds.push(r.reporterUserId);
      if (r.targetType === 'USER' && r.targetId) userIds.push(r.targetId);
      if (r.targetType === 'GROUP') needsGroups = true;
      for (const act of r.moderationActions ?? []) {
        if (act.actorUserId) userIds.push(act.actorUserId);
      }
    }

    const [resolvedUsers, resolvedGroups] = await Promise.all([
      userIds.length > 0 ? adminReportsApi.lookupUserNames(userIds) : Promise.resolve({}),
      needsGroups ? adminReportsApi.lookupGroupNames() : Promise.resolve({}),
    ]);

    if (Object.keys(resolvedUsers).length > 0) {
      setUserNames((prev) => ({ ...prev, ...resolvedUsers }));
    }
    if (Object.keys(resolvedGroups).length > 0) {
      setGroupNames((prev) => ({ ...prev, ...resolvedGroups }));
    }
  }, []);

  const fetchQueue = useCallback(async () => {
    return adminReportsApi.listQueue({
      status: statusFilter || undefined,
      targetType: targetFilter || undefined,
      page,
      size: PAGE_SIZE,
    });
  }, [statusFilter, targetFilter, page]);

  const loadQueue = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await fetchQueue();
      setQueue(data);
      void hydrateNames(data.content);
    } catch (err) {
      setError(describeError(err, 'Unable to load the moderation queue.'));
    } finally {
      setLoading(false);
    }
  }, [fetchQueue, hydrateNames]);

  useEffect(() => {
    let active = true;
    fetchQueue()
      .then((data) => {
        if (active) {
          setQueue(data);
          setError(null);
          void hydrateNames(data.content);
        }
      })
      .catch((err) => {
        if (active) {
          setError(describeError(err, 'Unable to load the moderation queue.'));
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [fetchQueue, hydrateNames]);

  async function openDetails(reportId: string, trigger?: HTMLButtonElement | null) {
    if (trigger) {
      lastTriggerRef.current = trigger;
    }
    setSelectedId(reportId);
    setDetailLoading(true);
    setActionError(null);
    setActionFeedback(null);
    setPendingDecision(null);
    setResolutionNote('');
    try {
      const detail = await adminReportsApi.getReport(reportId);
      setSelected(detail);
      void hydrateNames([detail]);
    } catch (err) {
      setActionError(describeError(err, 'Unable to load report details.'));
    } finally {
      setDetailLoading(false);
    }
  }

  const closeDetails = useCallback(() => {
    if (actionBusy) return;
    setSelectedId(null);
    setSelected(null);
    setActionError(null);
    setActionFeedback(null);
    setPendingDecision(null);
    setResolutionNote('');
    lastTriggerRef.current?.focus();
  }, [actionBusy]);

  useEffect(() => {
    if (!selectedId) return;

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    closeButtonRef.current?.focus();

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape' && !actionBusy) {
        event.preventDefault();
        closeDetails();
      }
    }

    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [selectedId, actionBusy, closeDetails]);

  async function handleStartReview() {
    if (!selected || actionBusy) return;
    setActionBusy(true);
    setActionError(null);
    setActionFeedback(null);
    try {
      const updated = await adminReportsApi.startReview(selected.id);
      setSelected(updated);
      setActionFeedback('Report moved to Under Review.');
      await loadQueue();
    } catch (err) {
      setActionError(describeError(err, 'Could not start review.'));
    } finally {
      setActionBusy(false);
    }
  }

  async function handleConfirmDecision() {
    if (!selected || !pendingDecision || actionBusy) return;
    const note = resolutionNote.trim();
    if (!note) {
      setActionError('A resolution note is required to complete this decision.');
      return;
    }
    setActionBusy(true);
    setActionError(null);
    setActionFeedback(null);
    try {
      const updated = await adminReportsApi.decideReport(selected.id, {
        decision: pendingDecision,
        resolutionNote: note,
      });
      setSelected(updated);
      void hydrateNames([updated]);
      setPendingDecision(null);
      setResolutionNote('');
      setActionFeedback(`Report marked as ${REPORT_STATUS_LABELS[updated.status]}.`);
      await loadQueue();
    } catch (err) {
      setActionError(describeError(err, 'Could not save moderation decision.'));
    } finally {
      setActionBusy(false);
    }
  }

  const isTerminal = selected?.status === 'RESOLVED' || selected?.status === 'REJECTED';

  return (
    <section className="cu-stack" aria-labelledby="admin-reports-heading">
      <PageHeader
        id="admin-reports-heading"
        title="Moderation Reports"
        description="Review member reports, record moderation decisions, and inspect audit history."
        actions={
          <button
            type="button"
            className="cu-btn cu-btn--sm"
            onClick={() => void loadQueue()}
            disabled={loading}
          >
            <RefreshIcon size={14} />
            <span>Refresh</span>
          </button>
        }
      />

      <section className="cu-card" aria-label="Report filters" style={{ padding: '16px 20px' }}>
        <div className="cu-toolbar">
          <div className="cu-field" style={{ minWidth: '180px' }}>
            <label htmlFor="filter-status" className="cu-label">
              Status
            </label>
            <select
              id="filter-status"
              className="cu-input"
              value={statusFilter}
              onChange={(e) => {
                setPage(0);
                setStatusFilter(e.target.value as '' | ReportStatus);
              }}
            >
              {REPORT_STATUS_OPTIONS.map((opt) => (
                <option key={opt.value || 'ALL'} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <div className="cu-field" style={{ minWidth: '180px' }}>
            <label htmlFor="filter-target" className="cu-label">
              Target type
            </label>
            <select
              id="filter-target"
              className="cu-input"
              value={targetFilter}
              onChange={(e) => {
                setPage(0);
                setTargetFilter(e.target.value as '' | ReportTargetType);
              }}
            >
              {REPORT_TARGET_OPTIONS.map((opt) => (
                <option key={opt.value || 'ALL'} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          {(statusFilter || targetFilter) ? (
            <button
              type="button"
              className="cu-btn cu-btn--ghost"
              onClick={() => {
                setPage(0);
                setStatusFilter('');
                setTargetFilter('');
              }}
            >
              Reset
            </button>
          ) : null}
        </div>
      </section>

      {loading ? (
        <div className="cu-card">
          <TableSkeleton rows={5} columns={4} />
        </div>
      ) : null}

      {!loading && error ? (
        <ErrorState
          title="Moderation queue unavailable"
          message={error}
          onRetry={() => void loadQueue()}
        />
      ) : null}

      {!loading && !error && queue && queue.content.length === 0 ? (
        <div className="cu-card">
          <EmptyState
            icon={<FlagIcon size={20} />}
            title="No reports match your filters"
            description="Adjust filters or refresh to check for newly submitted reports."
          />
        </div>
      ) : null}

      {!loading && !error && queue && queue.content.length > 0 ? (
        <div className="cu-master-detail" data-testid="reports-master-detail">
          <div className="cu-card" style={{ padding: '20px' }}>
            <div className="cu-stack" style={{ gap: 'var(--cu-space-3)' }}>
              {queue.content.map((report) => (
                <article
                  key={report.id}
                  style={{
                    border:
                      selectedId === report.id
                        ? '1.5px solid var(--cu-color-primary)'
                        : '1px solid var(--cu-color-border)',
                    background:
                      selectedId === report.id ? 'var(--cu-color-surface-hover)' : undefined,
                    borderRadius: 'var(--cu-radius-md)',
                    padding: '14px 16px',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: '12px',
                    flexWrap: 'wrap',
                  }}
                >
                  <div>
                    <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
                      <strong>
                        {report.targetType} · {report.reason.replaceAll('_', ' ')}
                      </strong>
                      <span className={statusBadgeClass(report.status)}>
                        {REPORT_STATUS_LABELS[report.status]}
                      </span>
                    </div>
                    <p
                      className="cu-muted cu-tabular"
                      style={{
                        margin: '6px 0 0',
                        fontSize: '0.84rem',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '6px',
                        flexWrap: 'wrap',
                      }}
                    >
                      <ShortId value={report.id} label="Report ID" />
                      <span>· Reporter: {resolveUserName(report.reporterUserId)}</span>
                      <span>· Target: {resolveTargetName(report)}</span>
                      <span>· {formatDisplayDate(report.createdAt)}</span>
                    </p>
                  </div>
                  <button
                    type="button"
                    className="cu-btn cu-btn--sm"
                    onClick={(event) => void openDetails(report.id, event.currentTarget)}
                  >
                    View details
                  </button>
                </article>
              ))}
            </div>

            {queue.totalPages > 1 ? (
              <div className="cu-pagination">
                <button
                  type="button"
                  className="cu-btn cu-btn--sm"
                  disabled={queue.first || loading}
                  onClick={() => setPage((p) => Math.max(0, p - 1))}
                >
                  Previous
                </button>
                <span className="cu-muted cu-tabular" style={{ fontSize: '0.84rem' }}>
                  Page {queue.page + 1} of {queue.totalPages} ({queue.totalElements} total)
                </span>
                <button
                  type="button"
                  className="cu-btn cu-btn--sm"
                  disabled={queue.last || loading}
                  onClick={() => setPage((p) => p + 1)}
                >
                  Next
                </button>
              </div>
            ) : null}
          </div>

          {selectedId ? (
            <div
              className="cu-modal-backdrop"
              data-testid="report-details-backdrop"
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
                aria-labelledby="report-detail-heading"
                style={{ padding: '24px' }}
              >
                <div className="cu-panel-header">
                  <div>
                    <h2 id="report-detail-heading" className="cu-panel-title">
                      {selected ? `Report ${selected.id.slice(0, 8)}` : 'Report Details'}
                    </h2>
                    {selected ? (
                      <div style={{ marginTop: '4px' }}>
                        <ShortId value={selected.id} label="Report ID" />
                      </div>
                    ) : null}
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    {selected ? (
                      <span className={statusBadgeClass(selected.status)}>
                        {REPORT_STATUS_LABELS[selected.status]}
                      </span>
                    ) : null}
                    <button
                      ref={closeButtonRef}
                      type="button"
                      className="cu-btn cu-btn--ghost cu-btn--sm"
                      onClick={closeDetails}
                      disabled={actionBusy}
                    >
                      Close
                    </button>
                  </div>
                </div>

                {detailLoading ? <TableSkeleton rows={4} columns={2} /> : null}

                {!detailLoading && !selected && actionError ? (
                  <StatusNotice tone="danger" title="Action failed" message={actionError} />
                ) : null}

                {!detailLoading && selected ? (
                  <>
                    <p className="cu-muted" style={{ fontSize: '0.88rem', marginTop: 0 }}>
                      Reporter: <strong>{resolveUserName(selected.reporterUserId)}</strong> · Target:{' '}
                      <strong>{resolveTargetName(selected)}</strong> ({selected.targetType})
                    </p>
                    {selected.description ? <p style={{ marginTop: '8px' }}>{selected.description}</p> : null}
                    {selected.resolutionNote ? (
                      <p className="cu-muted" style={{ marginTop: '8px' }}>
                        Resolution note: {selected.resolutionNote}
                      </p>
                    ) : null}

                    {actionError ? (
                      <div style={{ marginTop: '12px' }}>
                        <StatusNotice tone="danger" title="Action failed" message={actionError} />
                      </div>
                    ) : null}
                    {actionFeedback ? (
                      <div style={{ marginTop: '12px' }}>
                        <StatusNotice tone="neutral" title="Updated" message={actionFeedback} />
                      </div>
                    ) : null}

                    {!isTerminal ? (
                      <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginTop: '16px' }}>
                        {selected.status === 'PENDING' ? (
                          <button
                            type="button"
                            className="cu-btn cu-btn--sm"
                            disabled={actionBusy}
                            onClick={() => void handleStartReview()}
                          >
                            {actionBusy ? 'Working...' : 'Start Review'}
                          </button>
                        ) : null}
                        <button
                          type="button"
                          className="cu-btn cu-btn--primary cu-btn--sm"
                          disabled={actionBusy}
                          onClick={() => {
                            setActionError(null);
                            setPendingDecision('RESOLVED');
                          }}
                        >
                          Resolve
                        </button>
                        <button
                          type="button"
                          className="cu-btn cu-btn--sm"
                          disabled={actionBusy}
                          onClick={() => {
                            setActionError(null);
                            setPendingDecision('REJECTED');
                          }}
                        >
                          Reject
                        </button>
                      </div>
                    ) : null}

                    {pendingDecision ? (
                      <div
                        role="dialog"
                        aria-label={`Confirm ${pendingDecision}`}
                        style={{
                          marginTop: '16px',
                          padding: '16px',
                          border: '1px solid var(--cu-color-border)',
                          borderRadius: 'var(--cu-radius-md)',
                        }}
                      >
                        <p style={{ marginTop: 0 }}>
                          <strong>Confirm decision: {REPORT_STATUS_LABELS[pendingDecision]}</strong>
                        </p>
                        <label htmlFor="resolution-note" className="cu-label">
                          Resolution note (required)
                        </label>
                        <textarea
                          id="resolution-note"
                          className="cu-input"
                          style={{ minHeight: '84px', resize: 'vertical', marginTop: '6px' }}
                          maxLength={1000}
                          value={resolutionNote}
                          onChange={(e) => setResolutionNote(e.target.value)}
                          placeholder="Explain the moderation decision for the audit log."
                        />
                        <div style={{ display: 'flex', gap: '8px', marginTop: '12px' }}>
                          <button
                            type="button"
                            className="cu-btn cu-btn--primary cu-btn--sm"
                            disabled={actionBusy}
                            onClick={() => void handleConfirmDecision()}
                          >
                            {actionBusy ? 'Saving...' : 'Confirm Decision'}
                          </button>
                          <button
                            type="button"
                            className="cu-btn cu-btn--ghost cu-btn--sm"
                            disabled={actionBusy}
                            onClick={() => {
                              setPendingDecision(null);
                              setResolutionNote('');
                            }}
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    ) : null}

                    <div style={{ marginTop: '20px' }}>
                      <h3 style={{ margin: '0 0 8px', fontSize: '0.92rem' }}>Audit History</h3>
                      {!selected.moderationActions || selected.moderationActions.length === 0 ? (
                        <p className="cu-muted" style={{ fontSize: '0.88rem' }}>
                          No moderation actions recorded yet.
                        </p>
                      ) : (
                        <ul className="cu-stack" style={{ listStyle: 'none', padding: 0, margin: 0, gap: '8px' }}>
                          {selected.moderationActions.map((act) => (
                            <li
                              key={act.id}
                              style={{
                                border: '1px solid var(--cu-color-border)',
                                borderRadius: 'var(--cu-radius-sm)',
                                padding: '10px 12px',
                                fontSize: '0.86rem',
                              }}
                            >
                              <strong>{act.actionType}</strong> ({act.fromStatus ?? 'NONE'} → {act.toStatus})
                              <div className="cu-muted cu-tabular">
                                Actor: {resolveUserName(act.actorUserId)} · {formatDisplayDate(act.createdAt)}
                              </div>
                              {act.note ? <div style={{ marginTop: '4px' }}>{act.note}</div> : null}
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  </>
                ) : null}
              </section>
            </div>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
