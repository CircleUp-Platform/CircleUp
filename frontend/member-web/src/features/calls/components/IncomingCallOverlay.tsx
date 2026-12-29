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

  // Focus Accept on mount + Enter accepts, Esc declines, trap focus inside popup
  useEffect(() => {
    acceptBtnRef.current?.focus();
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
            className="cu-incoming-btn cu-incoming-btn--msg"
            disabled={isBusy}
            onClick={() => setMsgOpen((v) => !v)}
            aria-label="Message"
          >
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
            </svg>
            <span>Message</span>
          </button>

          <button
            ref={acceptBtnRef}
            type="button"
            className="cu-incoming-btn cu-incoming-btn--accept"
            disabled={isBusy}
            onClick={() => onAccept(call.callId, { withoutVideo: isVideo && !camPreviewOn })}
            aria-label="Accept"
          >
            <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z" />
            </svg>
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
