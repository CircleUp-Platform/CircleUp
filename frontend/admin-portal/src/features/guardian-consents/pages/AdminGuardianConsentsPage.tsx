import { useCallback, useEffect, useState } from 'react';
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

export function AdminGuardianConsentsPage() {
  const [items, setItems] = useState<GuardianConsentItem[]>([]);
  const [summary, setSummary] = useState<GuardianConsentSummary | null>(null);
  const [statusFilter, setStatusFilter] = useState<GuardianConsentStatus | 'ALL'>('ALL');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [evidenceById, setEvidenceById] = useState<Record<string, string>>({});
  const [selectedHistory, setSelectedHistory] = useState<{
    consentId: string;
    rows: GuardianConsentAuditItem[];
  } | null>(null);

  const refreshData = useCallback(async (filter: GuardianConsentStatus | 'ALL') => {
    const [listData, summaryData] = await Promise.all([
      guardianConsentsApi.list(filter === 'ALL' ? undefined : filter),
      guardianConsentsApi.summary(),
    ]);
    setItems(listData);
    setSummary(summaryData);
  }, []);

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
  }, [statusFilter]);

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

  async function handleViewHistory(consentId: string) {
    try {
      setError(null);
      const rows = await guardianConsentsApi.history(consentId);
      setSelectedHistory({ consentId, rows });
    } catch {
      setError('Unable to load consent audit history.');
    }
  }

  return (
    <section className="cu-page">
      <header className="cu-page-header">
        <div>
          <h1 className="cu-page-title">Guardian Consents</h1>
          <p className="cu-page-subtitle">
            Review minor-account consent status, policy version, and audit trail. Verification requires an evidence reference.
          </p>
        </div>
        {summary && (
          <span className="cu-badge">Policy: {summary.policyVersion}</span>
        )}
      </header>

      {summary && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, minmax(0, 1fr))', gap: '0.75rem', marginBottom: '1rem' }}>
          <div className="cu-card"><strong>Pending</strong><div>{summary.pending}</div></div>
          <div className="cu-card"><strong>Verified</strong><div>{summary.verified}</div></div>
          <div className="cu-card"><strong>Rejected</strong><div>{summary.rejected}</div></div>
          <div className="cu-card"><strong>Revoked</strong><div>{summary.revoked}</div></div>
          <div className="cu-card"><strong>Expired</strong><div>{summary.expired}</div></div>
        </div>
      )}

      {error && <div className="cu-notice cu-notice--danger" role="alert">{error}</div>}
      {notice && <div className="cu-notice" role="status">{notice}</div>}

      <div style={{ display: 'flex', gap: '0.5rem', marginBottom: '1rem', flexWrap: 'wrap' }}>
        {STATUS_FILTERS.map((status) => (
          <button
            key={status}
            type="button"
            className={statusFilter === status ? 'cu-btn cu-btn--primary' : 'cu-btn'}
            onClick={() => setStatusFilter(status)}
          >
            {status}
          </button>
        ))}
      </div>

      {loading ? (
        <p>Loading guardian consent records...</p>
      ) : items.length === 0 ? (
        <div className="cu-card">No guardian consent records found for the selected status.</div>
      ) : (
        <div className="cu-card" style={{ overflowX: 'auto' }}>
          <table className="cu-table">
            <thead>
              <tr>
                <th>Minor User ID</th>
                <th>Guardian (Masked)</th>
                <th>Relationship</th>
                <th>Status</th>
                <th>Contact Confirmation</th>
                <th>Legal Verification</th>
                <th>Method</th>
                <th>Policy</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {items.map((item) => (
                <tr key={item.id}>
                  <td><code>{item.minorUserId}</code></td>
                  <td>{item.guardianContactMasked}</td>
                  <td>{item.guardianRelationship}</td>
                  <td><strong>{item.status}</strong></td>
                  <td>{item.contactConfirmationStatus ?? 'PENDING'}</td>
                  <td>{item.legalVerificationStatus ?? 'NOT_VERIFIED'}</td>
                  <td>{item.verificationMethod}</td>
                  <td>{item.policyVersion}</td>
                  <td>
                    <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', alignItems: 'center' }}>
                      {item.status === 'PENDING' && (
                        <>
                          <input
                            type="text"
                            className="cu-input"
                            style={{ width: '180px' }}
                            placeholder="Evidence ref (min 6)"
                            value={evidenceById[item.id] ?? ''}
                            onChange={(e) =>
                              setEvidenceById((prev) => ({ ...prev, [item.id]: e.target.value }))
                            }
                          />
                          <button
                            type="button"
                            className="cu-btn cu-btn--primary"
                            disabled={(evidenceById[item.id] ?? '').trim().length < 6}
                            onClick={() => void handleVerify(item)}
                          >
                            Verify
                          </button>
                          <button
                            type="button"
                            className="cu-btn"
                            onClick={() => void handleReject(item)}
                          >
                            Reject
                          </button>
                        </>
                      )}
                      {(item.status === 'PENDING' || item.status === 'VERIFIED') && (
                        <button
                          type="button"
                          className="cu-btn"
                          onClick={() => void handleRevoke(item)}
                        >
                          Revoke
                        </button>
                      )}
                      <button
                        type="button"
                        className="cu-btn"
                        onClick={() => void handleViewHistory(item.id)}
                      >
                        History
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {selectedHistory && (
        <div className="cu-card" style={{ marginTop: '1rem' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <h2>Audit History ({selectedHistory.consentId})</h2>
            <button type="button" className="cu-btn" onClick={() => setSelectedHistory(null)}>
              Close
            </button>
          </div>
          {selectedHistory.rows.length === 0 ? (
            <p>No audit records found.</p>
          ) : (
            <table className="cu-table">
              <thead>
                <tr>
                  <th>Action</th>
                  <th>Transition</th>
                  <th>Policy</th>
                  <th>Note</th>
                  <th>Timestamp</th>
                </tr>
              </thead>
              <tbody>
                {selectedHistory.rows.map((row) => (
                  <tr key={row.id}>
                    <td>{row.action}</td>
                    <td>{row.previousStatus ?? '—'} → {row.newStatus}</td>
                    <td>{row.policyVersion}</td>
                    <td>{row.note ?? '—'}</td>
                    <td>{new Date(row.createdAt).toLocaleString()}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}
    </section>
  );
}
