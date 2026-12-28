import { useState, type FormEvent } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../../../app/providers/authContext';
import { StatusNotice } from '../../../shared/components/StatusNotice';
import { authApi } from '../api/authApi';
import { AuthSplitShell } from '../components/AuthSplitShell';
import { PasswordInput } from '../components/PasswordInput';
import {
  ADMIN_PORTAL_URL,
  MEMBER_HOME_PATH,
  isAdminRole,
  redirectToAdminPortal,
} from '../utils/roleRouting';
import {
  MAX_PASSWORD_BYTES,
  MIN_PASSWORD_LENGTH,
  calculateAgeYears,
  getUtf8ByteLength,
  presentAuthError,
  resolveSafeRedirectPath,
  validateRegisterForm,
  type PresentedAuthError,
  type RegisterFormErrors,
} from '../utils/validation';

function getPasswordStrength(password: string): { score: number; label: string; cls: string } {
  if (!password) {
    return { score: 0, label: '', cls: '' };
  }
  let score = 0;
  if (password.length >= MIN_PASSWORD_LENGTH) score += 1;
  if (/[A-Z]/.test(password) && /[a-z]/.test(password)) score += 1;
  if (/\d/.test(password)) score += 1;
  if (/[^A-Za-z0-9]/.test(password)) score += 1;
  if (score <= 1) return { score: 1, label: 'Weak', cls: 'cu-strength-bar--weak' };
  if (score <= 2) return { score: 2, label: 'Fair', cls: 'cu-strength-bar--fair' };
  return { score: score >= 4 ? 3 : 2, label: score >= 4 ? 'Strong' : 'Good', cls: 'cu-strength-bar--strong' };
}

export function RegisterPage() {
  const { isAuthenticated, user, setSession } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const redirectTarget = resolveSafeRedirectPath(location.state, MEMBER_HOME_PATH);

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [dateOfBirth, setDateOfBirth] = useState('');
  const [guardianEmail, setGuardianEmail] = useState('');
  const [guardianRelationship, setGuardianRelationship] = useState<'PARENT' | 'LEGAL_GUARDIAN'>('PARENT');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [pendingConsentMessage, setPendingConsentMessage] = useState<string | null>(null);
  const [resendMessage, setResendMessage] = useState<string | null>(null);
  const [resending, setResending] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<RegisterFormErrors>({});
  const [apiError, setApiError] = useState<PresentedAuthError | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  if (isAuthenticated) {
    if (isAdminRole(user?.roles)) {
      redirectToAdminPortal(ADMIN_PORTAL_URL);
      return (
        <main className="cu-auth-page">
          <StatusNotice
            title="Redirecting to Admin Portal"
            message="Administrator accounts use the CircleUp Admin Portal."
          />
        </main>
      );
    }
    return <Navigate to={redirectTarget} replace />;
  }

  const passwordBytes = getUtf8ByteLength(password);
  const passwordTooLong = passwordBytes > MAX_PASSWORD_BYTES;
  const strength = getPasswordStrength(password);
  const computedAge = dateOfBirth ? calculateAgeYears(dateOfBirth) : null;
  const isMinor = computedAge !== null && computedAge >= 0 && computedAge < 18;

  if (pendingConsentMessage) {
    return (
      <AuthSplitShell headingId="consent-pending-heading">
        <div className="cu-auth-header">
          <h1 id="consent-pending-heading" className="cu-auth-title">
            Guardian consent required
          </h1>
          <p className="cu-auth-subtitle">Your account is safely held pending verification.</p>
        </div>
        <div className="cu-notice" role="status">
          <strong>Status: Pending Guardian Consent</strong>
          <p className="cu-notice-body">{pendingConsentMessage}</p>
          <p className="cu-field-hint">
            A confirmation link has been sent to the guardian email when SMTP delivery is configured.
            Email confirmation proves inbox access only; accounts for users under 18 remain restricted
            until legal guardian verification is completed.
          </p>
          {resendMessage && <p className="cu-field-hint">{resendMessage}</p>}
          <button
            type="button"
            className="cu-btn"
            style={{ marginTop: '0.75rem' }}
            disabled={resending}
            onClick={() => {
              setResending(true);
              setResendMessage(null);
              void authApi
                .resendGuardianConsent(email.trim(), guardianEmail.trim())
                .then((res) => setResendMessage(res.message))
                .catch(() => setResendMessage('Unable to resend right now. Please try again later.'))
                .finally(() => setResending(false));
            }}
          >
            {resending ? 'Sending...' : 'Resend confirmation email'}
          </button>
        </div>
        <div className="cu-auth-footer">
          <Link to="/login">Return to Sign In</Link>
        </div>
      </AuthSplitShell>
    );
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setApiError(null);

    const validationErrors = validateRegisterForm(
      email,
      password,
      confirmPassword,
      fullName,
      dateOfBirth,
      guardianEmail,
      guardianRelationship,
    );
    setFieldErrors(validationErrors);
    if (Object.keys(validationErrors).length > 0) {
      return;
    }

    setIsSubmitting(true);
    try {
      const response = await authApi.register({
        fullName: fullName.trim(),
        email: email.trim(),
        password,
        ...(dateOfBirth ? { dateOfBirth } : {}),
        ...(isMinor ? { guardianEmail: guardianEmail.trim(), guardianRelationship } : {}),
      });
      if (response.guardianConsentStatus === 'PENDING' || !response.accessToken) {
        setPendingConsentMessage(
          response.message ??
            'Account created in restricted mode. Verifiable guardian consent is required before activation.',
        );
        return;
      }
      setSession({
        accessToken: response.accessToken,
        user: response.user,
      });
      navigate(redirectTarget, { replace: true });
    } catch (error) {
      const presented = presentAuthError(error, 'register');
      setApiError(presented);
      if (Object.keys(presented.fieldErrors).length > 0) {
        setFieldErrors((prev) => ({
          ...prev,
          fullName: presented.fieldErrors.fullName ?? prev.fullName,
          email: presented.fieldErrors.email ?? prev.email,
          password: presented.fieldErrors.password ?? prev.password,
          dateOfBirth: presented.fieldErrors.dateOfBirth ?? prev.dateOfBirth,
          guardianEmail: presented.fieldErrors.guardianEmail ?? prev.guardianEmail,
        }));
      }
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <AuthSplitShell headingId="register-heading">
      <div className="cu-auth-header">
        <h1 id="register-heading" className="cu-auth-title">
          Create your account
        </h1>
        <p className="cu-auth-subtitle">Get started in under a minute.</p>
      </div>

      {apiError && (
        <div className="cu-notice cu-notice--danger" role="alert">
          <strong>{apiError.title}</strong>
          <p className="cu-notice-body">{apiError.message}</p>
          {apiError.correlationId && (
            <p className="cu-error-meta">Reference ID: {apiError.correlationId}</p>
          )}
        </div>
      )}

      <form className="cu-form" onSubmit={handleSubmit} noValidate>
        <div className="cu-field">
          <label className="cu-label" htmlFor="register-full-name">
            Full name
          </label>
          <input
            id="register-full-name"
            name="fullName"
            type="text"
            autoComplete="name"
            maxLength={120}
            className={fieldErrors.fullName ? 'cu-input cu-input--error' : 'cu-input'}
            placeholder="Your full name"
            value={fullName}
            disabled={isSubmitting}
            aria-invalid={Boolean(fieldErrors.fullName) || undefined}
            aria-describedby={fieldErrors.fullName ? 'register-full-name-error' : undefined}
            onChange={(event) => {
              setFullName(event.target.value);
              if (fieldErrors.fullName) {
                setFieldErrors((prev) => ({ ...prev, fullName: undefined }));
              }
            }}
          />
          {fieldErrors.fullName && (
            <span id="register-full-name-error" className="cu-field-error" role="alert">
              {fieldErrors.fullName}
            </span>
          )}
        </div>

        <div className="cu-field">
          <label className="cu-label" htmlFor="register-email">
            Email address
          </label>
          <input
            id="register-email"
            name="email"
            type="email"
            autoComplete="email"
            className={fieldErrors.email ? 'cu-input cu-input--error' : 'cu-input'}
            placeholder="you@example.com"
            value={email}
            disabled={isSubmitting}
            aria-invalid={Boolean(fieldErrors.email) || undefined}
            aria-describedby={fieldErrors.email ? 'register-email-error' : undefined}
            onChange={(event) => {
              setEmail(event.target.value);
              if (fieldErrors.email) {
                setFieldErrors((prev) => ({ ...prev, email: undefined }));
              }
            }}
          />
          {fieldErrors.email && (
            <span id="register-email-error" className="cu-field-error" role="alert">
              {fieldErrors.email}
            </span>
          )}
        </div>

        <div className="cu-field">
          <label className="cu-label" htmlFor="register-dob">
            Date of birth
          </label>
          <input
            id="register-dob"
            name="dateOfBirth"
            type="date"
            className={fieldErrors.dateOfBirth ? 'cu-input cu-input--error' : 'cu-input'}
            value={dateOfBirth}
            disabled={isSubmitting}
            aria-invalid={Boolean(fieldErrors.dateOfBirth) || undefined}
            aria-describedby={fieldErrors.dateOfBirth ? 'register-dob-error' : 'register-dob-hint'}
            onChange={(event) => {
              setDateOfBirth(event.target.value);
              if (fieldErrors.dateOfBirth) {
                setFieldErrors((prev) => ({ ...prev, dateOfBirth: undefined }));
              }
            }}
          />
          <span id="register-dob-hint" className="cu-field-hint">
            Used only for age eligibility checks. Never shown to other members.
          </span>
          {fieldErrors.dateOfBirth && (
            <span id="register-dob-error" className="cu-field-error" role="alert">
              {fieldErrors.dateOfBirth}
            </span>
          )}
        </div>

        {isMinor && (
          <div className="cu-notice" role="status">
            <strong>Guardian consent required (Under 18)</strong>
            <p className="cu-notice-body">
              Accounts for users under 18 require verifiable parent or legal guardian consent before activation.
              Submitting this form places your account in PENDING status until verification completes.
            </p>
            <div className="cu-field">
              <label className="cu-label" htmlFor="register-guardian-email">
                Parent / guardian email
              </label>
              <input
                id="register-guardian-email"
                name="guardianEmail"
                type="email"
                className={fieldErrors.guardianEmail ? 'cu-input cu-input--error' : 'cu-input'}
                placeholder="guardian@example.com"
                value={guardianEmail}
                disabled={isSubmitting}
                onChange={(event) => {
                  setGuardianEmail(event.target.value);
                  if (fieldErrors.guardianEmail) {
                    setFieldErrors((prev) => ({ ...prev, guardianEmail: undefined }));
                  }
                }}
              />
              {fieldErrors.guardianEmail && (
                <span className="cu-field-error" role="alert">
                  {fieldErrors.guardianEmail}
                </span>
              )}
            </div>
            <div className="cu-field">
              <label className="cu-label" htmlFor="register-guardian-relationship">
                Relationship
              </label>
              <select
                id="register-guardian-relationship"
                name="guardianRelationship"
                className="cu-input"
                value={guardianRelationship}
                disabled={isSubmitting}
                onChange={(event) =>
                  setGuardianRelationship(event.target.value as 'PARENT' | 'LEGAL_GUARDIAN')
                }
              >
                <option value="PARENT">Parent</option>
                <option value="LEGAL_GUARDIAN">Legal Guardian</option>
              </select>
            </div>
          </div>
        )}

        <div className="cu-field">
          <label className="cu-label" htmlFor="register-password">
            Password
          </label>
          <PasswordInput
            id="register-password"
            name="password"
            autoComplete="new-password"
            placeholder={`At least ${MIN_PASSWORD_LENGTH} characters`}
            value={password}
            disabled={isSubmitting}
            hasError={Boolean(fieldErrors.password) || passwordTooLong}
            aria-describedby={
              fieldErrors.password
                ? 'register-password-hint register-password-error'
                : 'register-password-hint'
            }
            onChange={(event) => {
              setPassword(event.target.value);
              if (fieldErrors.password) {
                setFieldErrors((prev) => ({ ...prev, password: undefined }));
              }
            }}
          />
          {password.length > 0 ? (
            <div id="register-password-hint" className="cu-strength-meter">
              <div className="cu-strength-bars" aria-hidden="true">
                {[1, 2, 3].map((step) => (
                  <span
                    key={step}
                    className={`cu-strength-bar${step <= strength.score ? ` ${strength.cls}` : ''}`}
                  />
                ))}
              </div>
              <span>{passwordTooLong ? 'Too long' : strength.label}</span>
            </div>
          ) : (
            <span id="register-password-hint" className="cu-field-hint">
              {MIN_PASSWORD_LENGTH}–{MAX_PASSWORD_BYTES} characters
            </span>
          )}
          {fieldErrors.password && (
            <span id="register-password-error" className="cu-field-error" role="alert">
              {fieldErrors.password}
            </span>
          )}
        </div>

        <div className="cu-field">
          <label className="cu-label" htmlFor="register-confirm-password">
            Confirm password
          </label>
          <PasswordInput
            id="register-confirm-password"
            name="confirmPassword"
            autoComplete="new-password"
            placeholder="Re-enter your password"
            value={confirmPassword}
            disabled={isSubmitting}
            hasError={Boolean(fieldErrors.confirmPassword)}
            aria-describedby={
              fieldErrors.confirmPassword ? 'register-confirm-password-error' : undefined
            }
            onChange={(event) => {
              setConfirmPassword(event.target.value);
              if (fieldErrors.confirmPassword) {
                setFieldErrors((prev) => ({ ...prev, confirmPassword: undefined }));
              }
            }}
          />
          {fieldErrors.confirmPassword && (
            <span id="register-confirm-password-error" className="cu-field-error" role="alert">
              {fieldErrors.confirmPassword}
            </span>
          )}
        </div>

        <button
          type="submit"
          className="cu-btn cu-btn--primary cu-btn--lg cu-btn--block"
          disabled={isSubmitting}
        >
          {isSubmitting ? 'Creating account...' : 'Create Account'}
        </button>
      </form>

      <div className="cu-auth-footer">
        <span>Already have an account?</span>{' '}
        <Link to="/login" state={location.state}>
          Sign In
        </Link>
      </div>
    </AuthSplitShell>
  );
}
