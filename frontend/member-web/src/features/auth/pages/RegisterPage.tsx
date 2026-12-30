import { useEffect, useState, type FormEvent } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../../../app/providers/authContext';
import { StatusNotice } from '../../../shared/components/StatusNotice';
import type { AccountType } from '../../../shared/types/auth';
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
  validateOtp,
  validateRegisterForm,
  type PresentedAuthError,
  type RegisterFormErrors,
} from '../utils/validation';

const RESEND_COOLDOWN_SECONDS = 60;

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

function extractOtpError(error: unknown, fallback: string): string {
  if (error && typeof error === 'object' && 'message' in error) {
    const msg = (error as { message?: unknown }).message;
    if (typeof msg === 'string' && msg.trim().length > 0) {
      return msg;
    }
  }
  return fallback;
}

export function RegisterPage() {
  const { isAuthenticated, user, setSession } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const redirectTarget = resolveSafeRedirectPath(location.state, MEMBER_HOME_PATH);

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [dateOfBirth, setDateOfBirth] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [fieldErrors, setFieldErrors] = useState<RegisterFormErrors>({});
  const [apiError, setApiError] = useState<PresentedAuthError | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // OTP verification step state (entered after POST /api/auth/register returns 202 without token)
  const [otpPending, setOtpPending] = useState(false);
  const [registeredEmail, setRegisteredEmail] = useState('');
  const [registeredAccountType, setRegisteredAccountType] = useState<AccountType | null>(null);
  const [registrationNotice, setRegistrationNotice] = useState<string | null>(null);
  const [otpCode, setOtpCode] = useState('');
  const [otpError, setOtpError] = useState<string | null>(null);
  const [verifyingOtp, setVerifyingOtp] = useState(false);
  const [otpVerified, setOtpVerified] = useState(false);
  const [resendMessage, setResendMessage] = useState<string | null>(null);
  const [resending, setResending] = useState(false);
  const [resendCooldown, setResendCooldown] = useState(0);

  useEffect(() => {
    if (resendCooldown <= 0) {
      return;
    }
    const timer = window.setTimeout(() => {
      setResendCooldown((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [resendCooldown]);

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
  const previewAccountType: AccountType | null =
    computedAge !== null && computedAge >= 0 && computedAge <= 150
      ? computedAge < 18
        ? 'MINOR'
        : 'MAJOR'
      : null;

  async function handleVerifyOtp(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setOtpError(null);
    setResendMessage(null);

    const validationError = validateOtp(otpCode);
    if (validationError) {
      setOtpError(validationError);
      return;
    }

    setVerifyingOtp(true);
    try {
      await authApi.verifyOtp(registeredEmail, otpCode.trim());
      setOtpVerified(true);
    } catch (error) {
      setOtpError(
        extractOtpError(error, 'Invalid or expired verification code. Please try again.'),
      );
    } finally {
      setVerifyingOtp(false);
    }
  }

  async function handleResendOtp() {
    if (resending || resendCooldown > 0) {
      return;
    }
    setResending(true);
    setOtpError(null);
    setResendMessage(null);
    try {
      const response = await authApi.resendOtp(registeredEmail);
      setResendMessage(
        response.message || 'If the account is pending verification, a new code has been sent.',
      );
      setResendCooldown(RESEND_COOLDOWN_SECONDS);
    } catch (error) {
      setOtpError(
        extractOtpError(error, 'Unable to resend the verification code right now. Please try again.'),
      );
    } finally {
      setResending(false);
    }
  }

  if (otpVerified) {
    return (
      <AuthSplitShell headingId="otp-verified-heading">
        <div className="cu-auth-header">
          <h1 id="otp-verified-heading" className="cu-auth-title">
            Email verified
          </h1>
          <p className="cu-auth-subtitle">Your CircleUp account is ready to use.</p>
        </div>
        <div className="cu-notice cu-notice--success" role="status">
          <strong>Verification complete</strong>
          <p className="cu-notice-body">
            Your email address <strong>{registeredEmail}</strong> has been verified.
            {registeredAccountType ? (
              <>
                {' '}
                Account type: <strong>{registeredAccountType === 'MINOR' ? 'Minor' : 'Major'}</strong>.
              </>
            ) : null}{' '}
            Sign in with your email and password to continue.
          </p>
        </div>
        <Link
          to="/login"
          state={location.state}
          className="cu-btn cu-btn--primary cu-btn--lg cu-btn--block"
          style={{ marginTop: '1rem', textAlign: 'center' }}
        >
          Sign In
        </Link>
      </AuthSplitShell>
    );
  }

  if (otpPending) {
    return (
      <AuthSplitShell headingId="otp-verify-heading">
        <div className="cu-auth-header">
          <h1 id="otp-verify-heading" className="cu-auth-title">
            Verify your email
          </h1>
          <p className="cu-auth-subtitle">
            Enter the 6-digit verification code sent to <strong>{registeredEmail}</strong>.
          </p>
        </div>

        <div className="cu-notice" role="status">
          <strong>Account created — verification pending</strong>
          <p className="cu-notice-body">
            {registrationNotice ??
              'A 6-digit code has been sent to your email. The code expires in 10 minutes.'}
          </p>
          {registeredAccountType ? (
            <p className="cu-field-hint" style={{ marginTop: '0.35rem' }}>
              Account classification:{' '}
              <span className="cu-badge">
                {registeredAccountType === 'MINOR' ? 'Minor (Under 18)' : 'Major (18+)'}
              </span>
            </p>
          ) : null}
        </div>

        {otpError && (
          <div className="cu-notice cu-notice--danger" role="alert">
            <strong>Verification error</strong>
            <p className="cu-notice-body">{otpError}</p>
          </div>
        )}

        {resendMessage && (
          <div className="cu-notice cu-notice--success" role="status">
            <p className="cu-notice-body">{resendMessage}</p>
          </div>
        )}

        <form className="cu-form" onSubmit={(event) => void handleVerifyOtp(event)} noValidate>
          <div className="cu-field">
            <label className="cu-label" htmlFor="register-otp-code">
              6-digit verification code
            </label>
            <input
              id="register-otp-code"
              name="otp"
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              className={otpError ? 'cu-input cu-input--error' : 'cu-input'}
              placeholder="123456"
              value={otpCode}
              disabled={verifyingOtp}
              autoFocus
              onChange={(event) => {
                const digitsOnly = event.target.value.replace(/\D/g, '').slice(0, 6);
                setOtpCode(digitsOnly);
                if (otpError) {
                  setOtpError(null);
                }
              }}
            />
            <span className="cu-field-hint">
              Enter the 6-digit code from your inbox. You can request a new code after 60 seconds.
            </span>
          </div>

          <button
            type="submit"
            className="cu-btn cu-btn--primary cu-btn--lg cu-btn--block"
            disabled={verifyingOtp}
          >
            {verifyingOtp ? 'Verifying...' : 'Verify Email'}
          </button>

          <button
            type="button"
            className="cu-btn cu-btn--ghost cu-btn--block"
            disabled={resending || resendCooldown > 0}
            onClick={() => void handleResendOtp()}
          >
            {resending
              ? 'Sending code...'
              : resendCooldown > 0
                ? `Resend code in ${resendCooldown}s`
                : 'Resend verification code'}
          </button>
        </form>

        <div className="cu-auth-footer">
          <Link to="/login" state={location.state}>
            Return to Sign In
          </Link>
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
    );
    setFieldErrors(validationErrors);
    if (Object.keys(validationErrors).length > 0) {
      return;
    }

    setIsSubmitting(true);
    try {
      const trimmedEmail = email.trim();
      const response = await authApi.register({
        fullName: fullName.trim(),
        email: trimmedEmail,
        password,
        dateOfBirth: dateOfBirth.trim(),
      });
      if (!response.accessToken) {
        setRegisteredEmail(response.user?.email || trimmedEmail);
        setRegisteredAccountType(response.user?.accountType ?? previewAccountType);
        setRegistrationNotice(
          response.message ??
            'Enter the 6-digit verification code sent to your email to activate your account.',
        );
        setOtpPending(true);
        setResendCooldown(RESEND_COOLDOWN_SECONDS);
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
            required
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
            Required to determine account type (Minor under 18, Major 18+). Never shown to other members.
          </span>
          {previewAccountType ? (
            <span className="cu-field-hint" role="status">
              Account type preview:{' '}
              <strong>{previewAccountType === 'MINOR' ? 'Minor (Under 18)' : 'Major (18+)'}</strong>
            </span>
          ) : null}
          {fieldErrors.dateOfBirth && (
            <span id="register-dob-error" className="cu-field-error" role="alert">
              {fieldErrors.dateOfBirth}
            </span>
          )}
        </div>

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
