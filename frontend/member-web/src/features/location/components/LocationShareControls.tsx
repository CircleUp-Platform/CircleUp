import { useState } from 'react';
import type { LocationShareSessionResponse } from '../types/location';

const DURATION_OPTIONS = [
  { label: '15 minutes', value: 15 },
  { label: '30 minutes', value: 30 },
  { label: '1 hour', value: 60 },
  { label: '2 hours', value: 120 },
  { label: '4 hours', value: 240 },
  { label: '8 hours', value: 480 },
] as const;

interface LocationShareControlsProps {
  session: LocationShareSessionResponse | null;
  isSharing: boolean;
  isConnected: boolean;
  isLoading: boolean;
  disabled?: boolean;
  onStartSharing: (durationMinutes: number) => Promise<void>;
  onStopSharing: () => Promise<void>;
  onRefresh: () => Promise<void>;
}

function formatTime(iso: string): string {
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) {
    return 'Unknown';
  }
  return parsed.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export function LocationShareControls({
  session,
  isSharing,
  isConnected,
  isLoading,
  disabled = false,
  onStartSharing,
  onStopSharing,
  onRefresh,
}: LocationShareControlsProps) {
  const [durationMinutes, setDurationMinutes] = useState<number>(60);
  const [isPending, setIsPending] = useState(false);

  const handleStart = async () => {
    if (isPending || disabled) {
      return;
    }
    setIsPending(true);
    try {
      await onStartSharing(durationMinutes);
    } finally {
      setIsPending(false);
    }
  };

  const handleStop = async () => {
    if (isPending || disabled) {
      return;
    }
    setIsPending(true);
    try {
      await onStopSharing();
    } finally {
      setIsPending(false);
    }
  };

  return (
    <section
      aria-label="Location sharing controls"
      style={{
        display: 'flex',
        flexWrap: 'wrap',
        alignItems: 'flex-end',
        justifyContent: 'space-between',
        gap: '1rem',
        padding: '1rem 1.25rem',
        borderRadius: 'var(--cu-radius-md)',
        border: '1px solid var(--cu-color-border)',
        background: 'var(--cu-color-surface)',
        color: 'var(--cu-color-text)',
        boxShadow: 'var(--cu-shadow-xs)',
      }}
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem', alignItems: 'center' }}>
          <span
            role="status"
            style={{
              fontSize: '0.8125rem',
              fontWeight: 600,
              padding: '0.25rem 0.7rem',
              borderRadius: 'var(--cu-radius-full)',
              background: isSharing ? 'var(--cu-color-success-soft)' : 'var(--cu-color-surface-muted)',
              color: 'var(--cu-color-text)',
              border: '1px solid var(--cu-color-border)',
            }}
          >
            {isSharing ? 'Sharing active' : 'Not sharing'}
          </span>
          <span
            role="status"
            style={{
              fontSize: '0.8125rem',
              fontWeight: 600,
              padding: '0.25rem 0.7rem',
              borderRadius: 'var(--cu-radius-full)',
              background: isConnected ? 'var(--cu-color-primary-soft)' : 'var(--cu-color-warning-soft)',
              color: 'var(--cu-color-text)',
              border: '1px solid var(--cu-color-border)',
            }}
          >
            {isConnected ? 'Live connected' : 'Live disconnected'}
          </span>
        </div>
        {isSharing && session && (
          <p
            style={{
              margin: 0,
              fontSize: '0.875rem',
              color: 'var(--cu-color-text-muted)',
            }}
          >
            Session expires at {formatTime(session.expiresAt)}.
          </p>
        )}
      </div>

      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'flex-end', gap: '0.75rem' }}>
        {!isSharing && (
          <div className="cu-field" style={{ minWidth: '10.5rem' }}>
            <label
              htmlFor="location-duration-select"
              className="cu-label"
              style={{ color: 'var(--cu-color-text)', fontWeight: 600 }}
            >
              Duration
            </label>
            <select
              id="location-duration-select"
              className="cu-input"
              style={{
                color: 'var(--cu-color-text)',
                background: 'var(--cu-color-surface)',
                borderColor: 'var(--cu-color-border-strong)',
              }}
              value={durationMinutes}
              onChange={(event) => setDurationMinutes(Number(event.target.value))}
              disabled={disabled || isLoading || isPending}
            >
              {DURATION_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>
        )}

        {isSharing ? (
          <button
            type="button"
            className="cu-btn cu-btn--secondary"
            onClick={() => void handleStop()}
            disabled={disabled || isLoading || isPending}
          >
            {isPending ? 'Stopping...' : 'Stop sharing'}
          </button>
        ) : (
          <button
            type="button"
            className="cu-btn cu-btn--primary"
            onClick={() => void handleStart()}
            disabled={disabled || isLoading || isPending}
          >
            {isPending ? 'Starting...' : 'Start sharing'}
          </button>
        )}

        <button
          type="button"
          className="cu-btn cu-btn--secondary"
          onClick={() => void onRefresh()}
          disabled={disabled || isLoading}
        >
          Refresh
        </button>
      </div>
    </section>
  );
}
