import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { ActiveCallStage } from './ActiveCallStage';
import { formatCallDuration, useActiveCall } from '../context/ActiveCallContext';

function MicSvg({ muted }: { muted: boolean }) {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {muted ? (
        <>
          <line x1="2" y1="2" x2="22" y2="22" />
          <path d="M18.89 13.23A7.12 7.12 0 0 0 19 12v-2" />
          <path d="M5 10v2a7 7 0 0 0 12 5" />
          <line x1="12" y1="19" x2="12" y2="22" />
        </>
      ) : (
        <>
          <path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z" />
          <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
          <line x1="12" y1="19" x2="12" y2="22" />
        </>
      )}
    </svg>
  );
}

function HangUpSvg() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M12 9c-1.6 0-3.15.25-4.6.72v3.1c0 .39-.23.74-.56.9-.98.49-1.87 1.12-2.66 1.85-.18.18-.43.28-.7.28-.28 0-.53-.11-.71-.29L.29 13.08a.996.996 0 0 1 0-1.41C3.34 8.77 7.46 7 12 7s8.66 1.77 11.71 4.67c.39.39.39 1.02 0 1.41l-2.48 2.48c-.18.18-.43.29-.71.29-.27 0-.52-.11-.7-.28a11.27 11.27 0 0 0-2.67-1.85.996.996 0 0 1-.56-.9v-3.1C15.15 9.25 13.6 9 12 9z" />
    </svg>
  );
}

/**
 * Global call overlay mounted in AppLayout so active calls survive page
 * navigation. Displays:
 * 1) A slim "Return to call" top bar with live timer on every page
 * 2) A draggable floating mini window with mute, hang up, and tap-to-expand
 */
export function FloatingCallShell() {
  const location = useLocation();
  const navigate = useNavigate();
  const {
    activeCall,
    callTitle,
    isMinimized,
    setMinimized,
    elapsedSeconds,
    micEnabled,
    remoteParticipants,
    toggleMic,
    leaveCall,
  } = useActiveCall();

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const dragRef = useRef<{ startX: number; startY: number; origX: number; origY: number; moved: boolean } | null>(null);
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);

  const onCallsRoute = location.pathname === '/calls';
  const showFullScreen = Boolean(activeCall && !isMinimized);
  const showFloating = Boolean(activeCall && isMinimized);
  const primaryRemote = remoteParticipants.find((p) => p.isSpeaking) || remoteParticipants[0] || null;
  const hasRemoteVideo = Boolean(primaryRemote?.videoTrack && !primaryRemote.isCamMuted);

  useEffect(() => {
    const el = videoRef.current;
    const track = primaryRemote?.videoTrack;
    if (showFloating && el && track && hasRemoteVideo) {
      track.attach(el);
      return () => {
        track.detach(el);
      };
    }
    return undefined;
  }, [showFloating, primaryRemote?.videoTrack, hasRemoteVideo]);

  if (!activeCall) {
    return null;
  }

  const resolvedCallTitle = callTitle || primaryRemote?.name || 'Call';

  if (showFullScreen) {
    return (
      <ActiveCallStage
        groupName={resolvedCallTitle}
        onAddPerson={() => {
          setMinimized(true);
          navigate('/friends');
        }}
      />
    );
  }

  const returnToCall = () => {
    setMinimized(false);
    if (!onCallsRoute) {
      navigate('/chat?tab=calls');
    }
  };

  const label = callTitle || primaryRemote?.name || (remoteParticipants.length > 0 ? 'Call' : 'Waiting for others...');

  return (
    <>
      {/* Slim "Return to call" bar visible on every page */}
      <div className="cu-call-return-bar" role="region" aria-label="Active call bar">
        <button type="button" className="cu-call-return-bar__main" onClick={returnToCall}>
          <span className="cu-call-return-bar__pulse" aria-hidden="true" />
          <span>Return to call</span>
          <span className="cu-call-return-bar__timer">{formatCallDuration(elapsedSeconds)}</span>
        </button>
        <div className="cu-call-return-bar__actions">
          <button
            type="button"
            className="cu-call-return-bar__btn"
            aria-label={micEnabled ? 'Mute microphone' : 'Unmute microphone'}
            onClick={() => void toggleMic()}
          >
            <MicSvg muted={!micEnabled} />
          </button>
          <button
            type="button"
            className="cu-call-return-bar__btn cu-call-return-bar__btn--hangup"
            aria-label="Hang up call"
            onClick={() => void leaveCall()}
          >
            <HangUpSvg />
          </button>
        </div>
      </div>

      {/* Draggable floating mini window */}
      <div
        className="cu-call-pip"
        role="button"
        tabIndex={0}
        aria-label="Expand call window"
        style={
          pos
            ? { left: `${pos.x}px`, top: `${pos.y}px`, right: 'auto', bottom: 'auto' }
            : undefined
        }
        onPointerDown={(e) => {
          if ((e.target as HTMLElement).closest('button')) return;
          const rect = e.currentTarget.getBoundingClientRect();
          dragRef.current = {
            startX: e.clientX,
            startY: e.clientY,
            origX: rect.left,
            origY: rect.top,
            moved: false,
          };
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          const d = dragRef.current;
          if (!d) return;
          const dx = e.clientX - d.startX;
          const dy = e.clientY - d.startY;
          if (Math.abs(dx) > 4 || Math.abs(dy) > 4) d.moved = true;
          const maxX = Math.max(8, window.innerWidth - 228);
          const maxY = Math.max(8, window.innerHeight - 156);
          setPos({
            x: Math.min(maxX, Math.max(8, d.origX + dx)),
            y: Math.min(maxY, Math.max(8, d.origY + dy)),
          });
        }}
        onPointerUp={(e) => {
          const d = dragRef.current;
          dragRef.current = null;
          if (!d) return;
          if (!d.moved && !(e.target as HTMLElement).closest('button')) {
            returnToCall();
          }
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            returnToCall();
          }
        }}
      >
        <div className="cu-call-pip__media">
          {hasRemoteVideo ? (
            <video ref={videoRef} autoPlay playsInline muted />
          ) : (
            <div className="cu-call-pip__fallback">
              {primaryRemote?.avatarUrl ? (
                <img src={primaryRemote.avatarUrl} alt={label} />
              ) : (
                <span>{label.slice(0, 2).toUpperCase()}</span>
              )}
            </div>
          )}
          <span className="cu-call-pip__timer">{formatCallDuration(elapsedSeconds)}</span>
        </div>
        <div className="cu-call-pip__bar">
          <span className="cu-call-pip__name">{label}</span>
          <div className="cu-call-pip__controls">
            <button
              type="button"
              className="cu-call-pip__btn"
              aria-label={micEnabled ? 'Mute' : 'Unmute'}
              onClick={(e) => {
                e.stopPropagation();
                void toggleMic();
              }}
            >
              <MicSvg muted={!micEnabled} />
            </button>
            <button
              type="button"
              className="cu-call-pip__btn cu-call-pip__btn--hangup"
              aria-label="Hang up"
              onClick={(e) => {
                e.stopPropagation();
                void leaveCall();
              }}
            >
              <HangUpSvg />
            </button>
          </div>
        </div>
      </div>
    </>
  );
}
