import { useCallback, useEffect, useRef, useState } from 'react';
import { ConnectionQuality, ConnectionState, type LocalTrack, type RemoteTrack } from 'livekit-client';
import { useAuth } from '../../../app/providers/authContext';
import { GoogleEmoji } from '../../chat/components/GoogleEmoji';
import { formatCallDuration, useActiveCall, type RemoteMediaState } from '../context/ActiveCallContext';
import { PlanTogetherPanel } from './PlanTogetherPanel';

const QUICK_REACTIONS = ['👍', '❤️', '😂', '👏', '🎉', '😮'];

function initialsFor(label: string): string {
  const clean = label.trim();
  if (!clean) return 'U';
  const parts = clean.split(/\s+/);
  if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  return clean.slice(0, 2).toUpperCase();
}

function isWeakQuality(q: ConnectionQuality): boolean {
  return q === ConnectionQuality.Poor || q === ConnectionQuality.Lost;
}

function VideoElement({
  track,
  muted = false,
  className = '',
  style,
}: {
  track: RemoteTrack | LocalTrack | null;
  muted?: boolean;
  className?: string;
  style?: React.CSSProperties;
}) {
  const ref = useRef<HTMLVideoElement | null>(null);
  useEffect(() => {
    const el = ref.current;
    if (el && track) {
      track.attach(el);
      return () => {
        track.detach(el);
      };
    }
    return undefined;
  }, [track]);
  return <video ref={ref} className={`cu-stage-video ${className}`} style={style} autoPlay playsInline muted={muted} />;
}

function AudioElement({ track }: { track: RemoteTrack | null }) {
  const ref = useRef<HTMLAudioElement | null>(null);
  useEffect(() => {
    const el = ref.current;
    if (el && track) {
      track.attach(el);
      return () => {
        track.detach(el);
      };
    }
    return undefined;
  }, [track]);
  return <audio ref={ref} autoPlay />;
}

function RemoteTile({
  participant,
  pinned,
  handRaised,
  onClick,
  fullScreen = false,
}: {
  participant: RemoteMediaState;
  pinned?: boolean;
  handRaised?: boolean;
  onClick?: () => void;
  fullScreen?: boolean;
}) {
  const hasVideo = Boolean(participant.videoTrack && !participant.isCamMuted);
  const weak = isWeakQuality(participant.connectionQuality);
  return (
    <div
      className={`cu-stage-tile${fullScreen ? ' cu-stage-tile--full' : ''}${participant.isSpeaking ? ' cu-stage-tile--speaking' : ''}${pinned ? ' cu-stage-tile--pinned' : ''}`}
      onClick={onClick}
      role={onClick ? 'button' : undefined}
      tabIndex={onClick ? 0 : undefined}
      data-testid={`remote-tile-${participant.identity}`}
    >
      {hasVideo ? (
        <VideoElement track={participant.videoTrack} />
      ) : (
        <div className="cu-stage-avatar-view">
          <div className="cu-stage-avatar">
            {participant.avatarUrl ? (
              <img src={participant.avatarUrl} alt={participant.name} />
            ) : (
              <span>{initialsFor(participant.name)}</span>
            )}
          </div>
          <span className="cu-stage-avatar-name">{participant.name}</span>
        </div>
      )}
      <AudioElement track={participant.audioTrack} />
      <div className="cu-stage-tile-badges">
        <span className="cu-stage-name-chip">{participant.name}</span>
        {handRaised && <span className="cu-stage-icon-chip" title="Hand raised" aria-label="Hand raised">✋</span>}
        {participant.isMicMuted && (
          <span className="cu-stage-icon-chip cu-stage-icon-chip--muted" title="Muted" aria-label="Muted">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2"><line x1="2" y1="2" x2="22" y2="22" /><path d="M18.89 13.23A7.12 7.12 0 0 0 19 12v-2" /><path d="M5 10v2a7 7 0 0 0 12 5" /></svg>
          </span>
        )}
        {weak && (
          <span className="cu-stage-icon-chip cu-stage-icon-chip--weak" title="Weak network" aria-label="Weak network">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2"><path d="M2 20h.01" /><path d="M7 20v-4" /><path d="M12 20v-8" /><path d="M17 20V8" opacity="0.3" /></svg>
          </span>
        )}
      </div>
    </div>
  );
}

export function ActiveCallStage({
  groupName,
  onAddPerson,
}: {
  groupName?: string | null;
  onAddPerson?: () => void;
}) {
  const { user } = useAuth();
  const {
    activeCall,
    connState,
    setMinimized,
    micEnabled,
    camEnabled,
    screenShareEnabled,
    blurEnabled,
    lowLightEnabled,
    handRaised,
    raisedHands,
    pinnedIdentity,
    setPinnedIdentity,
    localVideoTrack,
    localScreenTrack,
    localQuality,
    remoteParticipants,
    elapsedSeconds,
    reactions,
    toggleMic,
    toggleCam,
    flipCamera,
    toggleScreenShare,
    toggleBlur,
    toggleLowLight,
    toggleRaiseHand,
    sendReaction,
    leaveCall,
    endCallForEveryone,
  } = useActiveCall();

  const [controlsVisible, setControlsVisible] = useState(true);
  const [swapped, setSwapped] = useState(false);
  const [showReactions, setShowReactions] = useState(false);
  const [showMore, setShowMore] = useState(false);
  const [showPlan, setShowPlan] = useState(false);
  const [pipPos, setPipPos] = useState<{ x: number; y: number } | null>(null);
  const dragRef = useRef<{ startX: number; startY: number; origX: number; origY: number; moved: boolean } | null>(null);
  const hideTimerRef = useRef<number | null>(null);

  const revealControls = useCallback(() => {
    setControlsVisible(true);
    if (hideTimerRef.current !== null) window.clearTimeout(hideTimerRef.current);
    hideTimerRef.current = window.setTimeout(() => {
      if (!showReactions && !showMore && !showPlan) {
        setControlsVisible(false);
      }
    }, 4000);
  }, [showMore, showPlan, showReactions]);

  useEffect(() => {
    if (hideTimerRef.current !== null) window.clearTimeout(hideTimerRef.current);
    hideTimerRef.current = window.setTimeout(() => {
      if (!showReactions && !showMore && !showPlan) {
        setControlsVisible(false);
      }
    }, 4000);
    return () => {
      if (hideTimerRef.current !== null) window.clearTimeout(hideTimerRef.current);
    };
  }, [showMore, showPlan, showReactions]);

  // Browser Back shrinks the call to floating mini window instead of disconnecting
  useEffect(() => {
    if (!activeCall) return undefined;
    window.history.pushState({ cuCallFull: true }, '');
    const onPopState = () => {
      setMinimized(true);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [activeCall, setMinimized]);

  if (!activeCall) return null;

  const isStarter = activeCall.createdByUserId === user?.id;
  const isTwoPerson = remoteParticipants.length <= 1;
  const remoteScreen = remoteParticipants.find((p) => p.screenTrack);
  const activeScreen = remoteScreen?.screenTrack || localScreenTrack;
  const localFilter = [
    blurEnabled ? 'blur(0px)' : '',
    lowLightEnabled ? 'brightness(1.32) contrast(1.08)' : '',
  ]
    .filter(Boolean)
    .join(' ') || undefined;
  const myName = 'You';
  const myId = user?.id ?? '';

  const localTileEl = (
    <div
      className={`cu-stage-tile${isTwoPerson && !swapped ? ' cu-stage-self-pip' : ''}${blurEnabled ? ' cu-stage-tile--blur' : ''}`}
      style={
        isTwoPerson && !swapped && pipPos
          ? { left: `${pipPos.x}px`, top: `${pipPos.y}px`, right: 'auto', bottom: 'auto' }
          : undefined
      }
      onPointerDown={(e) => {
        if (!isTwoPerson || swapped) return;
        const rect = e.currentTarget.getBoundingClientRect();
        dragRef.current = { startX: e.clientX, startY: e.clientY, origX: rect.left, origY: rect.top, moved: false };
        e.currentTarget.setPointerCapture(e.pointerId);
      }}
      onPointerMove={(e) => {
        const d = dragRef.current;
        if (!d) return;
        const dx = e.clientX - d.startX;
        const dy = e.clientY - d.startY;
        if (Math.abs(dx) > 4 || Math.abs(dy) > 4) d.moved = true;
        setPipPos({
          x: Math.max(12, Math.min(window.innerWidth - 150, d.origX + dx)),
          y: Math.max(12, Math.min(window.innerHeight - 200, d.origY + dy)),
        });
      }}
      onPointerUp={() => {
        const d = dragRef.current;
        dragRef.current = null;
        if (d && !d.moved && isTwoPerson) setSwapped((v) => !v);
      }}
      onClick={() => {
        if (isTwoPerson && swapped) setSwapped(false);
      }}
    >
      {camEnabled && localVideoTrack ? (
        <VideoElement track={localVideoTrack} muted className="cu-stage-video--mirror" style={{ filter: localFilter }} />
      ) : (
        <div className="cu-stage-avatar-view">
          <div className="cu-stage-avatar cu-stage-avatar--sm">
            <span>{initialsFor(user?.email || 'You')}</span>
          </div>
          <span className="cu-stage-avatar-name">{myName}</span>
        </div>
      )}
      {blurEnabled && camEnabled && <span className="cu-stage-blur-pill">Blur</span>}
      <div className="cu-stage-tile-badges">
        <span className="cu-stage-name-chip">{myName}</span>
        {handRaised && <span className="cu-stage-icon-chip">✋</span>}
        {!micEnabled && <span className="cu-stage-icon-chip cu-stage-icon-chip--muted" aria-label="Muted">Muted</span>}
        {isWeakQuality(localQuality) && <span className="cu-stage-icon-chip cu-stage-icon-chip--weak" aria-label="Weak network">!</span>}
      </div>
    </div>
  );

  const pinnedRemote = pinnedIdentity ? remoteParticipants.find((p) => p.identity === pinnedIdentity) : null;
  const gridCount = remoteParticipants.length + 1;
  const gridCols = gridCount <= 2 ? 2 : gridCount <= 4 ? 2 : gridCount <= 6 ? 3 : 4;

  return (
    <div
      className="cu-stage"
      data-testid="active-call-panel"
      onMouseMove={revealControls}
      onTouchStart={revealControls}
    >
      {/* Top status bar (auto-hides with controls) */}
      <header className={`cu-stage__top${controlsVisible ? '' : ' cu-stage__chrome--hidden'}`}>
        <div className="cu-stage__meta">
          <button
            type="button"
            className="cu-stage__round-sm"
            aria-label="Minimize call"
            title="Minimize call"
            onClick={() => setMinimized(true)}
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2"><polyline points="4 14 10 14 10 20" /><polyline points="20 10 14 10 14 4" /><line x1="14" y1="10" x2="21" y2="3" /><line x1="3" y1="21" x2="10" y2="14" /></svg>
          </button>
          <div>
            <strong className="cu-stage__title">
              {groupName || (remoteParticipants[0]?.name ?? 'CircleUp call')}
            </strong>
            <span className="cu-stage__sub">
              {connState === ConnectionState.Connected ? formatCallDuration(elapsedSeconds) : 'Connecting...'}
              {' · '}
              {remoteParticipants.length + 1} in call
            </span>
          </div>
        </div>
        <button
          type="button"
          className="cu-stage__plan-btn"
          onClick={() => setShowPlan((v) => !v)}
        >
          Plan together
        </button>
      </header>

      {/* Main media stage */}
      <div className="cu-stage__canvas">
        {activeScreen ? (
          <div className="cu-stage__screenshare-layout">
            <div className="cu-stage__screen-main">
              <VideoElement track={activeScreen} muted={Boolean(!remoteScreen)} className="cu-stage-video--contain" />
              <span className="cu-stage__screen-label">
                {remoteScreen ? `${remoteScreen.name} is sharing` : 'You are sharing your screen'}
              </span>
            </div>
            <div className="cu-stage__filmstrip">
              {localTileEl}
              {remoteParticipants.map((p) => (
                <RemoteTile key={p.identity} participant={p} handRaised={raisedHands.has(p.identity)} />
              ))}
            </div>
          </div>
        ) : pinnedRemote ? (
          <div className="cu-stage__screenshare-layout">
            <div className="cu-stage__screen-main">
              <RemoteTile
                participant={pinnedRemote}
                pinned
                fullScreen
                handRaised={raisedHands.has(pinnedRemote.identity)}
                onClick={() => setPinnedIdentity(null)}
              />
            </div>
            <div className="cu-stage__filmstrip">
              {localTileEl}
              {remoteParticipants
                .filter((p) => p.identity !== pinnedRemote.identity)
                .map((p) => (
                  <RemoteTile
                    key={p.identity}
                    participant={p}
                    handRaised={raisedHands.has(p.identity)}
                    onClick={() => setPinnedIdentity(p.identity)}
                  />
                ))}
            </div>
          </div>
        ) : isTwoPerson ? (
          <div className="cu-stage__two-person">
            {remoteParticipants.length === 1 ? (
              swapped ? (
                <>
                  {localTileEl}
                  <div className="cu-stage-self-pip" onClick={() => setSwapped(false)}>
                    <RemoteTile participant={remoteParticipants[0]} handRaised={raisedHands.has(remoteParticipants[0].identity)} />
                  </div>
                </>
              ) : (
                <>
                  <RemoteTile participant={remoteParticipants[0]} fullScreen handRaised={raisedHands.has(remoteParticipants[0].identity)} />
                  {localTileEl}
                </>
              )
            ) : (
              <>
                {localTileEl}
                <div className="cu-stage__waiting">Waiting for others to join...</div>
              </>
            )}
          </div>
        ) : (
          <div
            className="cu-stage__grid"
            style={{ gridTemplateColumns: `repeat(${gridCols}, minmax(0, 1fr))` }}
          >
            {localTileEl}
            {remoteParticipants.map((p) => (
              <RemoteTile
                key={p.identity}
                participant={p}
                handRaised={raisedHands.has(p.identity)}
                onClick={() => setPinnedIdentity(p.identity)}
              />
            ))}
          </div>
        )}

        {/* Floating emoji reactions */}
        <div className="cu-stage__reactions" aria-hidden="true">
          {reactions.map((r) => (
            <div key={r.id} className="cu-stage__reaction-float" style={{ left: `${r.leftPercent}%` }}>
              <span className="cu-stage__reaction-emoji">
                <GoogleEmoji emoji={r.emoji} size={36} />
              </span>
              <span className="cu-stage__reaction-sender">{r.senderName}</span>
            </div>
          ))}
        </div>

        {/* Plan together side panel / mobile bottom sheet */}
        {showPlan && (
          <PlanTogetherPanel
            groupId={activeCall.groupId}
            currentUserId={myId}
            participants={remoteParticipants}
            onClose={() => setShowPlan(false)}
          />
        )}
      </div>

      {/* Reactions popup */}
      {showReactions && (
        <div className="cu-stage__popover cu-stage__popover--reactions">
          {QUICK_REACTIONS.map((emoji) => (
            <button
              key={emoji}
              type="button"
              title={`React ${emoji}`}
              aria-label={`React ${emoji}`}
              onClick={() => {
                void sendReaction(emoji);
                setShowReactions(false);
              }}
            >
              <GoogleEmoji emoji={emoji} size={28} />
            </button>
          ))}
        </div>
      )}

      {/* More popup (blur, low-light, raise hand, end for everyone) */}
      {showMore && (
        <div className="cu-stage__popover cu-stage__popover--more">
          <button type="button" onClick={() => { void toggleRaiseHand(); setShowMore(false); }}>
            {handRaised ? 'Lower hand' : 'Raise hand'} ✋
          </button>
          <button type="button" onClick={() => { toggleBlur(); setShowMore(false); }}>
            {blurEnabled ? 'Turn off background blur' : 'Background blur'}
          </button>
          <button type="button" onClick={() => { toggleLowLight(); setShowMore(false); }}>
            {lowLightEnabled ? 'Normal brightness' : 'Low-light boost'}
          </button>
          {isStarter && (
            <button
              type="button"
              className="cu-stage__popover-danger"
              onClick={() => { setShowMore(false); void endCallForEveryone(); }}
            >
              End for everyone
            </button>
          )}
        </div>
      )}

      {/* Floating round icon controls */}
      <footer className={`cu-stage__controls${controlsVisible ? '' : ' cu-stage__chrome--hidden'}`}>
        <button
          type="button"
          className={`cu-ctrl-btn${!micEnabled ? ' cu-ctrl-btn--off' : ''}`}
          aria-label={micEnabled ? 'Mute' : 'Unmute'}
          title={micEnabled ? 'Mute' : 'Unmute'}
          onClick={() => void toggleMic()}
        >
          {micEnabled ? (
            <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
              <path d="M12 14a3 3 0 0 0 3-3V5a3 3 0 0 0-6 0v6a3 3 0 0 0 3 3zm5-3a1 1 0 1 0-2 0 3 3 0 0 1-6 0 1 1 0 1 0-2 0 5 5 0 0 0 4 4.9V19H9a1 1 0 1 0 0 2h6a1 1 0 1 0 0-2h-2v-3.1A5 5 0 0 0 17 11z" />
            </svg>
          ) : (
            <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
              <path d="M19 11a1 1 0 1 0-2 0 5 5 0 0 1-.82 2.75l1.46 1.46A6.95 6.95 0 0 0 19 11zm-4 .16L9.06 5.22a3 3 0 0 1 5.94.78v5.16zM4.27 3 3 4.27l6 6V11a3 3 0 0 0 4.65 2.51l1.52 1.52A5 5 0 0 1 7 11a1 1 0 1 0-2 0 7 7 0 0 0 6 6.92V20H9a1 1 0 1 0 0 2h6a1 1 0 1 0 0-2h-2v-2.08a6.94 6.94 0 0 0 2.66-.93l4.07 4.07L21 19.73 4.27 3z" />
            </svg>
          )}
        </button>

        <button
          type="button"
          className={`cu-ctrl-btn${!camEnabled ? ' cu-ctrl-btn--off' : ''}`}
          aria-label={camEnabled ? 'Turn camera off' : 'Turn camera on'}
          title={camEnabled ? 'Turn camera off' : 'Turn camera on'}
          onClick={() => void toggleCam()}
        >
          {camEnabled ? (
            <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
              <path d="M17 10.5V7a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-3.5l4 4v-11l-4 4z" />
            </svg>
          ) : (
            <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
              <path d="M21 6.5l-4 4V7a2 2 0 0 0-2-2H9.82L21 16.18V6.5zM3.27 2 2 3.27 4.73 6H4a1 1 0 0 0-1 1v10a2 2 0 0 0 2 2h10c.21 0 .39-.08.55-.18L19.73 23 21 21.73 3.27 2z" />
            </svg>
          )}
        </button>

        <button
          type="button"
          className="cu-ctrl-btn"
          aria-label="Flip camera"
          title="Flip camera"
          disabled={!camEnabled}
          onClick={() => void flipCamera()}
        >
          <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" /><path d="M3 3v5h5" /><path d="M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16" /><path d="M16 16h5v5" /></svg>
        </button>

        <button
          type="button"
          className={`cu-ctrl-btn${screenShareEnabled ? ' cu-ctrl-btn--active' : ''}`}
          aria-label={screenShareEnabled ? 'Stop sharing' : 'Share screen'}
          title={screenShareEnabled ? 'Stop sharing' : 'Share screen'}
          onClick={() => void toggleScreenShare()}
        >
          <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="2" y="3" width="20" height="14" rx="2" /><line x1="8" y1="21" x2="16" y2="21" /><line x1="12" y1="17" x2="12" y2="21" /><path d="M12 13V8m0 0-2.5 2.5M12 8l2.5 2.5" /></svg>
        </button>

        <button
          type="button"
          className={`cu-ctrl-btn${showReactions ? ' cu-ctrl-btn--active' : ''}`}
          aria-label="Reactions"
          title="Reactions"
          onClick={() => { setShowReactions((v) => !v); setShowMore(false); }}
        >
          <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="10" /><path d="M8 14s1.5 2 4 2 4-2 4-2" /><line x1="9" y1="9" x2="9.01" y2="9" /><line x1="15" y1="9" x2="15.01" y2="9" /></svg>
        </button>

        {onAddPerson && (
          <button
            type="button"
            className="cu-ctrl-btn"
            aria-label="Add person"
            title="Add person"
            onClick={onAddPerson}
          >
            <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M16 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" /><circle cx="8.5" cy="7" r="4" /><line x1="20" y1="8" x2="20" y2="14" /><line x1="23" y1="11" x2="17" y2="11" /></svg>
          </button>
        )}

        <button
          type="button"
          className={`cu-ctrl-btn${showMore ? ' cu-ctrl-btn--active' : ''}`}
          aria-label="More options"
          title="More options"
          onClick={() => { setShowMore((v) => !v); setShowReactions(false); }}
        >
          <svg width="21" height="21" viewBox="0 0 24 24" fill="currentColor"><circle cx="5" cy="12" r="1.8" /><circle cx="12" cy="12" r="1.8" /><circle cx="19" cy="12" r="1.8" /></svg>
        </button>

        {/* Single red solid hang up button */}
        <button
          type="button"
          className="cu-ctrl-btn cu-ctrl-btn--hangup"
          aria-label="Hang up"
          title="Hang up"
          onClick={() => void leaveCall()}
        >
          <svg width="26" height="26" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
            <path d="M12 9c-1.6 0-3.15.25-4.6.72v3.1c0 .39-.23.74-.56.9-.98.49-1.87 1.12-2.66 1.85-.18.18-.43.28-.7.28-.28 0-.53-.11-.71-.29L.29 13.08a.996.996 0 0 1 0-1.41C3.34 8.77 7.46 7 12 7s8.66 1.77 11.71 4.67c.39.39.39 1.02 0 1.41l-2.48 2.48c-.18.18-.43.29-.71.29-.27 0-.52-.11-.7-.28a11.27 11.27 0 0 0-2.67-1.85.996.996 0 0 1-.56-.9v-3.1C15.15 9.25 13.6 9 12 9z" />
          </svg>
        </button>
      </footer>
    </div>
  );
}
