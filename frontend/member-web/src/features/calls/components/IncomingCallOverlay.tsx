import { useEffect, useRef, useState } from 'react';
import type { IncomingCallResponse } from '../types';
import '../styles/calls.css';

export interface CallerDisplayInfo {
  name: string;
  avatarUrl: string | null;
  initials: string;
}

interface IncomingCallOverlayProps {
  call: IncomingCallResponse;
  caller: CallerDisplayInfo;
  groupMemberAvatars?: Array<{ name: string; avatarUrl: string | null; initials: string }>;
  joinedCount?: number;
  waitingCount?: number;
  isBusy: boolean;
  isMuted: boolean;
  compactBanner?: boolean;
  error: string | null;
  onToggleMute: () => void;
  onAccept: (callId: string, options?: { withoutVideo?: boolean }) => void;
  onDecline: (callId: string) => void;
  onQuickMessage: (callId: string, text: string) => void;
}

const QUICK_REPLIES = ["Can't talk now", 'Call you later'];

function getInitials(label: string): string {
  const cleaned = label.trim();
  if (!cleaned) return 'CU';
  const parts = cleaned.split(/\s+/);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return cleaned.slice(0, 2).toUpperCase();
}

export function IncomingCallOverlay({
  call,
  caller,
  groupMemberAvatars = [],
  joinedCount = 1,
  waitingCount = 0,
  isBusy,
  isMuted,
  compactBanner = false,
  error,
  onToggleMute,
  onAccept,
  onDecline,
  onQuickMessage,
}: IncomingCallOverlayProps) {
  const isDirect = !call.groupId;
  const isVideo = call.callType === 'VIDEO';
  const displayTitle = isDirect ? caller.name : call.groupName?.trim() || 'Group Call';
  const subtitle = isDirect
    ? isVideo
      ? 'CircleUp video call'
      : 'CircleUp audio call'
    : `${caller.name} is calling`;

  const [msgOpen, setMsgOpen] = useState(false);
  const [customText, setCustomText] = useState('');
  const [camPreviewOn, setCamPreviewOn] = useState(isVideo);
  const previewVideoRef = useRef<HTMLVideoElement | null>(null);
  const acceptBtnRef = useRef<HTMLButtonElement | null>(null);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const swipeStartYRef = useRef<number | null>(null);

  const handleTouchStart = (e: React.TouchEvent) => {
    swipeStartYRef.current = e.touches[0]?.clientY ?? null;
  };
  const handleTouchEnd = (e: React.TouchEvent, action: () => void) => {
    const startY = swipeStartYRef.current;
    swipeStartYRef.current = null;
    const endY = e.changedTouches[0]?.clientY ?? null;
    if (startY !== null && endY !== null && startY - endY >= 40) {
      action();
    }
  };

  // Enter accepts, Esc declines, trap focus inside popup (no auto-focus box on open)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (msgOpen && e.key === 'Escape') {
        setMsgOpen(false);
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        onDecline(call.callId);
      } else if (e.key === 'Enter' && !msgOpen && document.activeElement?.tagName !== 'INPUT') {
        e.preventDefault();
        onAccept(call.callId);
      } else if (e.key === 'Tab' && dialogRef.current && !compactBanner) {
        const focusable = dialogRef.current.querySelectorAll<HTMLElement>(
          'button:not([disabled]), input:not([disabled])',
        );
        if (focusable.length === 0) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [call.callId, compactBanner, msgOpen, onAccept, onDecline]);

  // Live own camera preview before answering video calls
  useEffect(() => {
    if (!isVideo || !camPreviewOn || compactBanner) return;
    if (!navigator.mediaDevices?.getUserMedia) return;
    let cancelled = false;
    let stream: MediaStream | null = null;
    navigator.mediaDevices
      .getUserMedia({ video: true, audio: false })
      .then((s) => {
        if (cancelled) {
          s.getTracks().forEach((t) => t.stop());
          return;
        }
        stream = s;
        if (previewVideoRef.current) {
          previewVideoRef.current.srcObject = s;
        }
      })
      .catch(() => {
        if (!cancelled) setCamPreviewOn(false);
      });
    return () => {
      cancelled = true;
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [isVideo, camPreviewOn, compactBanner]);

  // Compact top banner when already in another call
  if (compactBanner) {
    return (
      <div
        className="cu-incoming-banner"
        role="alertdialog"
        aria-label={`Incoming ${isVideo ? 'video' : 'audio'} call from ${displayTitle}`}
        data-testid="incoming-call-banner"
      >
        <div className="cu-incoming-banner-left">
          <div className="cu-incoming-banner-avatar">
            {caller.avatarUrl ? (
              <img src={caller.avatarUrl} alt={displayTitle} />
            ) : (
              getInitials(displayTitle)
            )}
          </div>
          <div>
            <strong>{displayTitle}</strong>
            <div className="cu-incoming-banner-sub">{subtitle}</div>
          </div>
        </div>
        <div className="cu-incoming-banner-actions">
          <button
            type="button"
            className="cu-btn cu-btn--secondary cu-btn--sm"
            disabled={isBusy}
            onClick={() => onDecline(call.callId)}
          >
            Decline
          </button>
          <button
            ref={acceptBtnRef}
            type="button"
            className="cu-btn cu-btn--primary cu-btn--sm"
            disabled={isBusy}
            onClick={() => onAccept(call.callId)}
          >
            End and accept
          </button>
        </div>
      </div>
    );
  }

  return (
    <div
      className="cu-incoming-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={`Incoming ${isVideo ? 'video' : 'audio'} call from ${displayTitle}`}
      data-testid="incoming-call-screen"
    >
      {caller.avatarUrl && (
        <div
          className="cu-incoming-bg-photo"
          style={{ backgroundImage: `url(${caller.avatarUrl})` }}
          aria-hidden="true"
        />
      )}
      <div className="cu-incoming-bg-scrim" aria-hidden="true" />

      <div className="cu-incoming-screen" ref={dialogRef}>
        <div className="cu-incoming-top-bar">
          <div className="cu-incoming-brand">
            <span className="cu-incoming-brand-dot" aria-hidden="true" />
            <span>CircleUp</span>
          </div>
          <button
            type="button"
            className="cu-incoming-icon-btn"
            onClick={onToggleMute}
            aria-label={isMuted ? 'Unmute ringtone' : 'Mute ringtone'}
            title={isMuted ? 'Unmute ringtone' : 'Mute ringtone'}
          >
            {isMuted ? (
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
                <line x1="23" y1="9" x2="17" y2="15" />
                <line x1="17" y1="9" x2="23" y2="15" />
              </svg>
            ) : (
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
                <path d="M15.54 8.46a5 5 0 0 1 0 7.07" />
                <path d="M19.07 4.93a10 10 0 0 1 0 14.14" />
              </svg>
            )}
          </button>
        </div>

        <div className="cu-incoming-avatar-wrap cu-incoming-avatar-wrap--lg" aria-hidden="true">
          <span className="cu-incoming-pulse cu-incoming-pulse--outer" />
          <span className="cu-incoming-pulse cu-incoming-pulse--inner" />
          <div className="cu-incoming-avatar cu-incoming-avatar--lg">
            {caller.avatarUrl ? (
              <img src={caller.avatarUrl} alt={displayTitle} className="cu-incoming-avatar-img" />
            ) : (
              getInitials(displayTitle)
            )}
          </div>
        </div>

        <div className="cu-incoming-meta">
          <h2 className="cu-incoming-title">{displayTitle}</h2>
          <p className="cu-incoming-caller">{subtitle}</p>
          {!isDirect && (
            <div className="cu-incoming-group-strip">
              <div className="cu-incoming-mini-avatars">
                {groupMemberAvatars.slice(0, 4).map((m, i) => (
                  <span key={i} className="cu-incoming-mini-avatar" title={m.name}>
                    {m.avatarUrl ? <img src={m.avatarUrl} alt={m.name} /> : m.initials}
                  </span>
                ))}
              </div>
              <span>{joinedCount} joined</span>
            </div>
          )}
          <p className="cu-incoming-status">
            {isBusy ? 'Connecting...' : 'Ringing...'}
          </p>
          {waitingCount > 0 && (
            <p className="cu-incoming-waiting">
              +{waitingCount} more incoming {waitingCount === 1 ? 'call' : 'calls'} waiting
            </p>
          )}
        </div>

        {isVideo && (
          <div className="cu-incoming-preview-box">
            {camPreviewOn ? (
              <video
                ref={previewVideoRef}
                autoPlay
                muted
                playsInline
                className="cu-incoming-preview-video"
              />
            ) : (
              <div className="cu-incoming-preview-off">Camera off</div>
            )}
            <button
              type="button"
              className="cu-incoming-preview-toggle"
              onClick={() => setCamPreviewOn((v) => !v)}
            >
              {camPreviewOn ? 'Camera off' : 'Camera on'}
            </button>
          </div>
        )}

        {error && (
          <p className="cu-incoming-error" role="alert">
            {error}
          </p>
        )}

        {msgOpen && (
          <div className="cu-incoming-quick-reply">
            <div className="cu-incoming-quick-chips">
              {QUICK_REPLIES.map((txt) => (
                <button
                  key={txt}
                  type="button"
                  className="cu-incoming-chip"
                  onClick={() => onQuickMessage(call.callId, txt)}
                >
                  {txt}
                </button>
              ))}
            </div>
            <form
              className="cu-incoming-custom-form"
              onSubmit={(e) => {
                e.preventDefault();
                if (customText.trim()) onQuickMessage(call.callId, customText.trim());
              }}
            >
              <input
                type="text"
                className="cu-input"
                placeholder="Write a message..."
                aria-label="Custom quick reply"
                value={customText}
                onChange={(e) => setCustomText(e.target.value)}
              />
              <button type="submit" className="cu-btn cu-btn--primary cu-btn--sm" disabled={!customText.trim()}>
                Send
              </button>
            </form>
          </div>
        )}

        <div className="cu-incoming-actions cu-incoming-actions--phone">
          <button
            type="button"
            className="cu-incoming-btn cu-incoming-btn--decline"
            disabled={isBusy}
            onClick={() => onDecline(call.callId)}
            onTouchStart={handleTouchStart}
            onTouchEnd={(e) => handleTouchEnd(e, () => onDecline(call.callId))}
            aria-label="Decline"
          >
            <span className="cu-call-circle cu-call-circle--decline">
              <svg width="32" height="32" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                <path d="M12 9c-1.6 0-3.15.25-4.6.72v3.1c0 .39-.23.74-.56.9-.98.49-1.87 1.12-2.66 1.85-.18.18-.43.28-.7.28-.28 0-.53-.11-.71-.29L.29 13.08a.996.996 0 0 1 0-1.41C3.34 8.78 7.46 7 12 7s8.66 1.78 11.71 4.67c.18.18.29.43.29.71s-.11.53-.29.71l-2.48 2.48c-.18.18-.43.29-.71.29-.27 0-.52-.11-.7-.28a11.27 11.27 0 0 0-2.67-1.85.996.996 0 0 1-.56-.9v-3.1C15.15 9.25 13.6 9 12 9z" />
              </svg>
            </span>
            <span>Decline</span>
          </button>

          <button
            type="button"
            className="cu-incoming-btn cu-incoming-btn--msg"
            disabled={isBusy}
            onClick={() => setMsgOpen((v) => !v)}
            aria-label="Message"
          >
            <span className="cu-call-circle cu-call-circle--msg">
              <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                <path d="M20 2H4c-1.1 0-2 .9-2 2v18l4-4h14c1.1 0 2-.9 2-2V4c0-1.1-.9-2-2-2z" />
              </svg>
            </span>
            <span>Message</span>
          </button>

          <button
            ref={acceptBtnRef}
            type="button"
            className="cu-incoming-btn cu-incoming-btn--accept"
            disabled={isBusy}
            onClick={() => onAccept(call.callId, { withoutVideo: isVideo && !camPreviewOn })}
            onTouchStart={handleTouchStart}
            onTouchEnd={(e) =>
              handleTouchEnd(e, () => onAccept(call.callId, { withoutVideo: isVideo && !camPreviewOn }))
            }
            aria-label="Accept"
          >
            <span className="cu-call-circle cu-call-circle--accept">
              <span className="cu-call-circle-ring" aria-hidden="true" />
              {isVideo ? (
                <svg width="32" height="32" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                  <path d="M17 10.5V7c0-.55-.45-1-1-1H4c-.55 0-1 .45-1 1v10c0 .55.45 1 1 1h12c.55 0 1-.45 1-1v-3.5l4 4v-11l-4 4z" />
                </svg>
              ) : (
                <svg width="32" height="32" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                  <path d="M6.62 10.79a15.053 15.053 0 0 0 6.59 6.59l2.2-2.2c.27-.27.67-.36 1.02-.24 1.12.37 2.33.57 3.57.57.55 0 1 .45 1 1V20c0 .55-.45 1-1 1-9.39 0-17-7.61-17-17 0-.55.45-1 1-1h3.5c.55 0 1 .45 1 1 0 1.25.2 2.45.57 3.57.11.35.03.74-.25 1.02l-2.2 2.2z" />
                </svg>
              )}
            </span>
            <span>{isBusy ? 'Joining...' : 'Accept'}</span>
          </button>
        </div>

        {isVideo && (
          <button
            type="button"
            className="cu-incoming-audio-only-link"
            disabled={isBusy}
            onClick={() => onAccept(call.callId, { withoutVideo: true })}
          >
            Accept without video
          </button>
        )}
      </div>
    </div>
  );
}
