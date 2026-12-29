import type { IncomingCallResponse } from '../types';
import '../styles/calls.css';

interface IncomingCallOverlayProps {
  call: IncomingCallResponse;
  waitingCount?: number;
  isBusy: boolean;
  error: string | null;
  onAccept: (callId: string) => void;
  onDecline: (callId: string) => void;
}

function getInitials(label: string): string {
  const cleaned = label.trim();
  if (!cleaned) return 'GC';
  const parts = cleaned.split(/\s+/);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return cleaned.slice(0, 2).toUpperCase();
}

export function IncomingCallOverlay({
  call,
  waitingCount = 0,
  isBusy,
  error,
  onAccept,
  onDecline,
}: IncomingCallOverlayProps) {
  const isDirect = !call.groupId;
  const groupLabel = call.groupName?.trim() || (isDirect ? 'Direct Call' : 'Group Call');
  const callKind = call.callType === 'VIDEO' ? 'Video Call' : 'Audio Call';
  const callerTag = `Member · ${call.callerUserId.slice(0, 8)}`;

  return (
    <div
      className="cu-incoming-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={`Incoming ${callKind.toLowerCase()} from ${groupLabel}`}
      data-testid="incoming-call-screen"
    >
      <div className="cu-incoming-screen">
        <div className="cu-incoming-brand">
          <span className="cu-incoming-brand-dot" aria-hidden="true" />
          <span>CircleUp</span>
        </div>

        <div className="cu-incoming-avatar-wrap" aria-hidden="true">
          <span className="cu-incoming-pulse cu-incoming-pulse--outer" />
          <span className="cu-incoming-pulse cu-incoming-pulse--inner" />
          <div className="cu-incoming-avatar">{getInitials(groupLabel)}</div>
        </div>

        <div className="cu-incoming-meta">
          <span className="cu-calls-pill cu-calls-pill--amber">{callKind}</span>
          <h2 className="cu-incoming-title">{groupLabel}</h2>
          <p className="cu-incoming-caller">Started by {callerTag}</p>
          <p className="cu-incoming-status">
            {isBusy ? 'Connecting...' : 'Incoming call · Ringing...'}
          </p>
          {waitingCount > 0 && (
            <p className="cu-incoming-waiting">
              +{waitingCount} more incoming {waitingCount === 1 ? 'call' : 'calls'} waiting
            </p>
          )}
        </div>

        {error && (
          <p className="cu-incoming-error" role="alert">
            {error}
          </p>
        )}

        <div className="cu-incoming-actions">
          <button
            type="button"
            className="cu-incoming-btn cu-incoming-btn--decline"
            disabled={isBusy}
            onClick={() => onDecline(call.callId)}
            aria-label="Decline"
          >
            <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M10.68 13.31a16 16 0 0 0 3.41 2.6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7 2 2 0 0 1 1.72 2v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.42 19.42 0 0 1-3.33-2.67m-2.67-3.34a19.79 19.79 0 0 1-3.07-8.63A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91" />
              <line x1="22" y1="2" x2="2" y2="22" />
            </svg>
            <span>Decline</span>
          </button>

          <button
            type="button"
            className="cu-incoming-btn cu-incoming-btn--accept"
            disabled={isBusy}
            onClick={() => onAccept(call.callId)}
            aria-label="Accept"
          >
            <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z" />
            </svg>
            <span>{isBusy ? 'Joining...' : 'Accept'}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
