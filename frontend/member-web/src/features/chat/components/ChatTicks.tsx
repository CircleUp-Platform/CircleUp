export type TickState = 'sending' | 'sent' | 'delivered' | 'read' | 'failed';

export function ChatTicks({ state }: { state: TickState }) {
  if (state === 'sending') {
    return (
      <span className="cu-tick cu-tick--muted" aria-label="Sending" title="Sending">
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <circle cx="12" cy="12" r="9" />
          <polyline points="12 7 12 12 15 14" />
        </svg>
      </span>
    );
  }
  if (state === 'failed') {
    return (
      <span className="cu-tick cu-tick--failed" aria-label="Failed" title="Failed to send">
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <circle cx="12" cy="12" r="9" />
          <line x1="12" y1="8" x2="12" y2="12" />
          <line x1="12" y1="16" x2="12.01" y2="16" />
        </svg>
      </span>
    );
  }
  if (state === 'sent') {
    return (
      <span className="cu-tick cu-tick--muted" aria-label="Sent" title="Sent">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <polyline points="20 6 9 17 4 12" />
        </svg>
      </span>
    );
  }
  return (
    <span
      className={`cu-tick ${state === 'read' ? 'cu-tick--read' : 'cu-tick--muted'}`}
      aria-label={state === 'read' ? 'Read' : 'Delivered'}
      title={state === 'read' ? 'Read' : 'Delivered'}
    >
      <svg width="16" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <polyline points="17 6 7 16 2 11" />
        <polyline points="22 6 12 16 10 14" />
      </svg>
    </span>
  );
}
