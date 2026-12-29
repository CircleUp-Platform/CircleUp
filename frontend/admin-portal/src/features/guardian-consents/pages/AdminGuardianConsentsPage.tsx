import { useCallback, useEffect, useRef, useState } from 'react';
import { RefreshIcon, UserCheckIcon } from '../../../shared/components/AdminIcons';
import { PageHeader } from '../../../shared/components/PageHeader';
import { ShortId } from '../../../shared/components/ShortId';
import { StatusNotice } from '../../../shared/components/StatusNotice';
import { CardSkeleton, EmptyState, ErrorState } from '../../../shared/components/TableStates';
import { formatDisplayDate } from '../../../shared/utils/formatters';
import { guardianConsentsApi } from '../api/guardianConsentsApi';
import type {
  GuardianConsentAuditItem,
  GuardianConsentItem,
  GuardianConsentStatus,
  GuardianConsentSummary,
} from '../types/guardianConsentTypes';

const STATUS_FILTERS: Array<GuardianConsentStatus | 'ALL'> = [
  'ALL',
  'PENDING',
  'VERIFIED',
  'REJECTED',
  'REVOKED',
  'EXPIRED',
];

function formatLabel(value: string | null | undefined, fallback: string): string {
  if (!value || !value.trim()) return fallback;
  return value.replaceAll('_', ' ');
}

function statusBadgeClass(status: GuardianConsentStatus): string {
  switch (status) {
    case 'VERIFIED':
      return 'cu-badge cu-badge--success';
    case 'PENDING':
      return 'cu-badge cu-badge--warning';
    case 'REJECTED':
    case 'REVOKED':
      return 'cu-badge cu-badge--danger';
    default:
      return 'cu-badge cu-badge--muted';
  }
}

function confirmationBadgeClass(status: string | undefined): string {
  const normalized = (status ?? 'PENDING').toUpperCase();
  if (normalized.includes('CONFIRMED') || normalized.includes('VERIFIED')) {
    return 'cu-badge cu-badge--success';
  }
  if (normalized.includes('REJECT') || normalized.includes('FAIL') || normalized.includes('EXPIRED')) {
    return 'cu-badge cu-badge--danger';
  }
  return 'cu-badge cu-badge--warning';
}

function legalBadgeClass(status: string | undefined): string {
  const normalized = (status ?? 'NOT_VERIFIED').toUpperCase();
  if (normalized === 'VERIFIED') return 'cu-badge cu-badge--success';
  if (normalized.includes('REJECT') || normalized.includes('REVOK')) {
    return 'cu-badge cu-badge--danger';
  }
  return 'cu-badge cu-badge--muted';
}

export function AdminGuardianConsentsPage() {
  const [items, setItems] = useState<GuardianConsentItem[]>([]);
  const [summary, setSummary] = useState<GuardianConsentSummary | null>(null);
  const [statusFilter, setStatusFilter] = useState<GuardianConsentStatus | 'ALL'>('ALL');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [evidenceById, setEvidenceById] = useState<Record<string, string>>({});
  const [minorNames, setMinorNames] = useState<Record<string, string>>({});
  const [selectedHistory, setSelectedHistory] = useState<{
    consentId: string;
    rows: GuardianConsentAuditItem[];
  } | null>(null);

  const historyCloseRef = useRef<HTMLButtonElement | null>(null);
  const lastHistoryTriggerRef = useRef<HTMLButtonElement | null>(null);

  const hydrateMinorNames = useCallback(async (records: GuardianConsentItem[]) => {
    const ids = records.map((r) => r.minorUserId);
    const resolved = await guardianConsentsApi.lookupUserNames(ids);
    if (Object.keys(resolved).length > 0) {
      setMinorNames((prev) => ({ ...prev, ...resolved }));
    }
  }, []);

  const refreshData = useCallback(
    async (filter: GuardianConsentStatus | 'ALL') => {
      setLoading(true);
      setError(null);
      try {
        const [listData, summaryData] = await Promise.all([
          guardianConsentsApi.list(filter === 'ALL' ? undefined : filter),
          guardianConsentsApi.summary(),
        ]);
        setItems(listData);
        setSummary(summaryData);
        void hydrateMinorNames(listData);
      } catch {
        setError('Unable to load guardian consent records.');
      } finally {
        setLoading(false);
      }
    },
    [hydrateMinorNames],
  );

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        setLoading(true);
        setError(null);
        const [listData, summaryData] = await Promise.all([
          guardianConsentsApi.list(statusFilter === 'ALL' ? undefined : statusFilter),
          guardianConsentsApi.summary(),
        ]);
        if (!cancelled) {
          setItems(listData);
          setSummary(summaryData);
          void hydrateMinorNames(listData);
        }
      } catch {
        if (!cancelled) {
          setError('Unable to load guardian consent records.');
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [statusFilter, hydrateMinorNames]);

  const closeHistory = useCallback(() => {
    setSelectedHistory(null);
    lastHistoryTriggerRef.current?.focus();
  }, []);

  useEffect(() => {
    if (!selectedHistory) return;

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    historyCloseRef.current?.focus();

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        event.preventDefault();
        closeHistory();
      }
    }

    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [selectedHistory, closeHistory]);

  async function handleVerify(consent: GuardianConsentItem) {
    const ref = (evidenceById[consent.id] ?? '').trim();
    if (ref.length < 6) {
      setError('Verification evidence reference (min 6 characters) is required before marking consent VERIFIED.');
      return;
    }
    try {
      setError(null);
      await guardianConsentsApi.verify(consent.id, ref);
      setNotice('Guardian consent verified with evidence reference and minor account activated.');
      await refreshData(statusFilter);
    } catch {
      setError('Failed to verify guardian consent. Ensure evidence is valid and status is PENDING.');
    }
  }

  async function handleReject(consent: GuardianConsentItem) {
    try {
      setError(null);
      await guardianConsentsApi.reject(consent.id, 'Rejected by administrator.');
      setNotice('Guardian consent rejected. Minor account remains restricted.');
      await refreshData(statusFilter);
    } catch {
      setError('Failed to reject guardian consent.');
    }
  }

  async function handleRevoke(consent: GuardianConsentItem) {
    try {
      setError(null);
      await guardianConsentsApi.revoke(consent.id, 'Revoked by administrator.');
      setNotice('Guardian consent revoked. Minor account disabled and sessions invalidated.');
      await refreshData(statusFilter);
    } catch {
      setError('Failed to revoke guardian consent.');
    }
  }

  async function handleViewHistory(consentId: string, trigger?: HTMLButtonElement | null) {
    if (trigger) {
      lastHistoryTriggerRef.current = trigger;
    }
    try {
      setError(null);
      const rows = await guardianConsentsApi.history(consentId);
      setSelectedHistory({ consentId, rows });
    } catch {
      setError('Unable to load consent audit history.');
    }
  }

  return (
    <div className="cu-stack">
      <PageHeader
        id="guardian-consents-heading"
        title="Guardian Consents"
        description="Review minor-account consent status, evidence references, and audit history."
        meta={summary ? <span className="cu-badge cu-badge--muted">Policy: {summary.policyVersion}</span> : null}
        actions={
          <button
            type="button"
            className="cu-btn cu-btn--sm"
            onClick={() => void refreshData(statusFilter)}
            disabled={loading}
          >
            <RefreshIcon size={14} />
            <span>Refresh</span>
          </button>
        }
      />

      {loading && !summary ? (
        <CardSkeleton count={5} />
      ) : summary ? (
        <section className="cu-consent-summary" aria-label="Guardian consent summary counts">
          <div className="cu-card cu-consent-stat">
            <span className="cu-consent-stat-label">Pending</span>
            <span className="cu-consent-stat-value cu-tabular">{summary.pending}</span>
          </div>
          <div className="cu-card cu-consent-stat">
            <span className="cu-consent-stat-label">Verified</span>
            <span className="cu-consent-stat-value cu-tabular">{summary.verified}</span>
          </div>
          <div className="cu-card cu-consent-stat">
            <span className="cu-consent-stat-label">Rejected</span>
            <span className="cu-consent-stat-value cu-tabular">{summary.rejected}</span>
          </div>
          <div className="cu-card cu-consent-stat">
            <span className="cu-consent-stat-label">Revoked</span>
            <span className="cu-consent-stat-value cu-tabular">{summary.revoked}</span>
          </div>
          <div className="cu-card cu-consent-stat">
            <span className="cu-consent-stat-label">Expired</span>
            <span className="cu-consent-stat-value cu-tabular">{summary.expired}</span>
          </div>
        </section>
      ) : null}

      {error ? (
        <ErrorState
          title="Action could not be completed"
          message={error}
          onRetry={() => void refreshData(statusFilter)}
        />
      ) : null}
      {notice ? <StatusNotice tone="neutral" title="Consent updated" message={notice} /> : null}

      <div
        className="cu-card"
        role="group"
        aria-label="Filter guardian consents by status"
        style={{ padding: '0.85rem 1rem', display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}
      >
        {STATUS_FILTERS.map((status) => (
          <button
            key={status}
            type="button"
            className={statusFilter === status ? 'cu-btn cu-btn--primary cu-btn--sm' : 'cu-btn cu-btn--sm'}
            onClick={() => setStatusFilter(status)}
          >
            {status}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="cu-card">
          <p className="cu-muted" style={{ margin: 0 }}>
            Loading guardian consent records...
          </p>
        </div>
      ) : items.length === 0 ? (
        <div className="cu-card">
          <EmptyState
            icon={<UserCheckIcon size={20} />}
            title="No guardian consent records"
            description="No guardian consent records found for the selected status."
          />
        </div>
      ) : (
        <div className="cu-consent-list" aria-label="Guardian consent records">
          {items.map((item) => {
            const minorDisplayName = minorNames[item.minorUserId];
            const evidenceValue = evidenceById[item.id] ?? '';
            const canVerify = evidenceValue.trim().length >= 6;

            return (
              <article key={item.id} className="cu-card cu-consent-card">
                <div className="cu-consent-header">
                  <div className="cu-consent-identity">
                    <div className="cu-consent-minor-row">
                      {minorDisplayName ? (
                        <span className="cu-consent-minor-name">{minorDisplayName}</span>
                      ) : (
                        <ShortId value={item.minorUserId} label="minor user ID" />
                      )}
                    </div>
                    <p className="cu-consent-guardian">
                      Guardian: <strong>{item.guardianContactMasked}</strong> ·{' '}
                      {formatLabel(item.guardianRelationship, 'Unknown')}
                    </p>
                  </div>

                  <div className="cu-consent-badges">
                    <span className={statusBadgeClass(item.status)}>{item.status}</span>
                  </div>
                </div>

                <dl className="cu-consent-meta-grid">
                  <div className="cu-consent-meta-item">
                    <dt className="cu-consent-meta-label">Contact Confirmation</dt>
                    <dd className="cu-consent-meta-value">
                      <span className={confirmationBadgeClass(item.contactConfirmationStatus)}>
                        {formatLabel(item.contactConfirmationStatus, 'PENDING')}
                      </span>
                    </dd>
                  </div>

                  <div className="cu-consent-meta-item">
                    <dt className="cu-consent-meta-label">Legal Verification</dt>
                    <dd className="cu-consent-meta-value">
                      <span className={legalBadgeClass(item.legalVerificationStatus)}>
                        {formatLabel(item.legalVerificationStatus, 'NOT VERIFIED')}
                      </span>
                    </dd>
                  </div>

                  <div className="cu-consent-meta-item">
                    <dt className="cu-consent-meta-label">Verification Method</dt>
                    <dd className="cu-consent-meta-value">
                      {formatLabel(item.verificationMethod, 'Pending')}
                    </dd>
                  </div>

                  <div className="cu-consent-meta-item">
                    <dt className="cu-consent-meta-label">Policy Version</dt>
                    <dd className="cu-consent-meta-value">
                      <span className="cu-badge cu-badge--muted">{item.policyVersion}</span>
                    </dd>
                  </div>
                </dl>

                <div className="cu-consent-actions-bar">
                  {item.status === 'PENDING' ? (
                    <div className="cu-consent-evidence-group">
                      <input
                        type="text"
                        className="cu-input cu-consent-evidence-input"
                        placeholder="Evidence ref (min 6)"
                        aria-label={`Evidence reference for ${minorDisplayName ?? item.minorUserId.slice(0, 8)}`}
                        value={evidenceValue}
                        onChange={(e) =>
                          setEvidenceById((prev) => ({ ...prev, [item.id]: e.target.value }))
                        }
                      />
                      <button
                        type="button"
                        className="cu-btn cu-btn--primary cu-btn--sm"
                        disabled={!canVerify}
                        onClick={() => void handleVerify(item)}
                      >
                        Verify
                      </button>
                    </div>
                  ) : (
                    <div />
                  )}

                  <div className="cu-consent-action-buttons">
                    {item.status === 'PENDING' ? (
                      <button
                        type="button"
                        className="cu-btn cu-btn--sm"
                        onClick={() => void handleReject(item)}
                      >
                        Reject
                      </button>
                    ) : null}
                    {item.status === 'PENDING' || item.status === 'VERIFIED' ? (
                      <button
                        type="button"
                        className="cu-btn cu-btn--danger cu-btn--sm"
                        onClick={() => void handleRevoke(item)}
                      >
                        Revoke
                      </button>
                    ) : null}
                    <button
                      type="button"
                      className="cu-btn cu-btn--ghost cu-btn--sm"
                      onClick={(event) => void handleViewHistory(item.id, event.currentTarget)}
                    >
                      History
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {selectedHistory ? (
        <div
          className="cu-modal-backdrop"
          data-testid="consent-history-backdrop"
          onClick={(event) => {
            if (event.target === event.currentTarget) {
              closeHistory();
            }
          }}
        >
          <section
            className="cu-card cu-modal-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="consent-history-heading"
          >
            <div className="cu-panel-header">
              <div>
                <h2 id="consent-history-heading" className="cu-panel-title">
                  Audit History
                </h2>
                <p className="cu-panel-subtitle">
                  <ShortId value={selectedHistory.consentId} label="Consent ID" />
                </p>
              </div>
              <button
                ref={historyCloseRef}
                type="button"
                className="cu-btn cu-btn--ghost cu-btn--sm"
                onClick={closeHistory}
              >
                Close
              </button>
            </div>

            {selectedHistory.rows.length === 0 ? (
              <p className="cu-muted" style={{ margin: 0 }}>
                No audit records found.
              </p>
            ) : (
              <ul className="cu-stack" style={{ listStyle: 'none', padding: 0, margin: 0, gap: 'var(--cu-space-3)' }}>
                {selectedHistory.rows.map((row) => (
                  <li
                    key={row.id}
                    style={{
                      border: '1px solid var(--cu-color-border)',
                      borderRadius: 'var(--cu-radius-md)',
                      padding: '0.75rem 1rem',
                      fontSize: '0.875rem',
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: '0.5rem', flexWrap: 'wrap' }}>
                      <strong>{row.action}</strong>
                      <span className="cu-badge cu-badge--muted">{row.policyVersion}</span>
                    </div>
                    <p className="cu-muted cu-tabular" style={{ margin: '0.25rem 0 0', fontSize: '0.825rem' }}>
                      {row.previousStatus ?? '—'} → {row.newStatus} · {formatDisplayDate(row.createdAt)}
                    </p>
                    {row.note ? <p style={{ margin: '0.35rem 0 0' }}>{row.note}</p> : null}
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      ) : null}
    </div>
  );
}
