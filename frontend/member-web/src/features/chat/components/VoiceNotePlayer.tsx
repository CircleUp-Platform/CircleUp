import { useEffect, useRef, useState } from 'react';

const SPEEDS = [1, 1.5, 2] as const;
const WAVE_BARS = [35, 65, 45, 90, 60, 80, 40, 75, 95, 55, 70, 50, 85, 45, 60, 40, 75, 55, 65, 35];

function fmtDur(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '0:00';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function VoiceNotePlayer({ src, onDuration }: { src: string; onDuration?: (label: string) => void }) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [speedIdx, setSpeedIdx] = useState(0);
  const speed = SPEEDS[speedIdx];

  useEffect(() => {
    const el = audioRef.current;
    if (el) el.playbackRate = speed;
  }, [speed]);

  const togglePlay = () => {
    const el = audioRef.current;
    if (!el) return;
    if (playing) {
      el.pause();
      setPlaying(false);
    } else {
      void el.play().then(() => setPlaying(true)).catch(() => setPlaying(false));
    }
  };

  const pct = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;

  return (
    <div className="cu-voice-player">
      <audio
        ref={audioRef}
        src={src}
        preload="metadata"
        onLoadedMetadata={(e) => {
          const d = e.currentTarget.duration;
          if (Number.isFinite(d) && d > 0) {
            setDuration(d);
            onDuration?.(fmtDur(d));
          }
        }}
        onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
        onEnded={() => {
          setPlaying(false);
          setCurrentTime(0);
        }}
      />
      <button
        type="button"
        className="cu-voice-play"
        onClick={togglePlay}
        aria-label={playing ? 'Pause voice note' : 'Play voice note'}
      >
        {playing ? '❚❚' : '▶'}
      </button>
      <div
        className="cu-voice-wave"
        role="progressbar"
        aria-valuenow={Math.round(pct)}
        aria-valuemin={0}
        aria-valuemax={100}
        onClick={(e) => {
          const el = audioRef.current;
          if (!el || duration <= 0) return;
          const rect = e.currentTarget.getBoundingClientRect();
          const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
          el.currentTime = ratio * duration;
          setCurrentTime(el.currentTime);
        }}
      >
        {WAVE_BARS.map((h, i) => {
          const filled = ((i + 1) / WAVE_BARS.length) * 100 <= pct;
          return (
            <span
              key={i}
              className={`cu-voice-bar${filled ? ' cu-voice-bar--active' : ''}`}
              style={{ height: `${h}%` }}
            />
          );
        })}
      </div>
      <span className="cu-voice-dur">{fmtDur(playing ? currentTime : duration)}</span>
      <button
        type="button"
        className="cu-voice-speed"
        onClick={() => setSpeedIdx((i) => (i + 1) % SPEEDS.length)}
        aria-label={`Playback speed ${speed}x`}
      >
        {speed}x
      </button>
    </div>
  );
}
