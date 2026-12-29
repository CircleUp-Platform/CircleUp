import { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { authApi } from '../api/authApi';
import { AuthSplitShell } from '../components/AuthSplitShell';

interface TokenState {
  valid: boolean;
  status: string;
  guardianRelationship: string | null;
  policyVersion: string | null;
  expiresAt: string | null;
  consentNotice: string;
}

export function GuardianConsentConfirmPage() {
  const [searchParams] = useSearchParams();
  const token = (searchParams.get('token') ?? '').trim();

  const [loading, setLoading] = useState(Boolean(token));
  const [info, setInfo] = useState<TokenState | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [resultMessage, setResultMessage] = useState<string | null>(null);
  const [retryableError, setRetryableError] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(
    token ? null : 'This confirmation link is missing a valid token.',
  );

  const loadToken = useCallback(async () => {
    if (!token) {
      return;
    }
    setLoading(true);
    setErrorMessage(null);
    setRetryableError(false);
    try {
      const res = await authApi.inspectGuardianConsentToken(token);
      setInfo(res);
    } catch {
      setRetryableError(true);
      setErrorMessage(
        'The verification service is temporarily busy. Your link has not been consumed — please try again.',
      );
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    if (!token) {
      return;
    }
    let cancelled = false;
    authApi
      .inspectGuardianConsentToken(token)
      .then((res) => {
        if (!cancelled) {
          setInfo(res);
          setRetryableError(false);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setRetryableError(true);
          setErrorMessage(
            'The verification service is temporarily busy. Your link has not been consumed — please try again.',
          );
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [token]);

  async function handleDecision(decision: 'CONFIRM' | 'DECLINE') {
    setSubmitting(true);
    setErrorMessage(null);
    setRetryableError(false);
    try {
      const res = await authApi.respondGuardianConsentToken(token, decision);
      setResultMessage(res.message);
      setInfo((prev) => (prev ? { ...prev, valid: false, status: res.status } : null));
    } catch {
      setErrorMessage('This confirmation link is expired, invalid, or has already been used.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <AuthSplitShell headingId="guardian-confirm-heading">
      <div className="cu-auth-header">
        <h1 id="guardian-confirm-heading" className="cu-auth-title">
          Guardian Consent Confirmation
        </h1>
        <p className="cu-auth-subtitle">
          Confirm or decline email contact for a minor CircleUp account request.
        </p>
      </div>

      {loading && <p>Checking confirmation link...</p>}

      {errorMessage && (
        <div className="cu-notice cu-notice--danger" role="alert">
          <p className="cu-notice-body">{errorMessage}</p>
          {retryableError && (
            <button
              type="button"
              className="cu-btn"
              style={{ marginTop: '0.75rem' }}
              disabled={loading}
              onClick={() => void loadToken()}
            >
              Try Again
            </button>
          )}
        </div>
      )}

      {resultMessage && (
        <div className="cu-notice" role="status">
          <strong>Request Updated</strong>
          <p className="cu-notice-body">{resultMessage}</p>
        </div>
      )}

      {!loading && info && !info.valid && !resultMessage && (
        <div className="cu-notice cu-notice--danger" role="alert">
          <strong>Status: {info.status}</strong>
          <p className="cu-notice-body">{info.consentNotice}</p>
        </div>
      )}

      {!loading && info?.valid && !resultMessage && (
        <div className="cu-notice" role="region" aria-label="Consent notice">
          <p className="cu-notice-body">{info.consentNotice}</p>
          <p className="cu-field-hint">
            Relationship: <strong>{info.guardianRelationship ?? 'GUARDIAN'}</strong> · Policy:{' '}
            <strong>{info.policyVersion ?? 'v1.0-dpdp'}</strong>
            {info.expiresAt && (
              <>
                {' '}
                · Link expires: <strong>{new Date(info.expiresAt).toLocaleString()}</strong>
              </>
            )}
          </p>
          <div style={{ display: 'flex', gap: '0.75rem', marginTop: '1rem', flexWrap: 'wrap' }}>
            <button
              type="button"
              className="cu-btn cu-btn--primary"
              disabled={submitting}
              onClick={() => void handleDecision('CONFIRM')}
            >
              {submitting ? 'Submitting...' : 'Confirm Email Address'}
            </button>
            <button
              type="button"
              className="cu-btn"
              disabled={submitting}
              onClick={() => void handleDecision('DECLINE')}
            >
              Decline Request
            </button>
          </div>
        </div>
      )}

      <div className="cu-auth-footer">
        <Link to="/login">Return to Sign In</Link>
      </div>
    </AuthSplitShell>
  );
}
