/**
 * Lightweight Web Audio ringtone controller.
 * Fails silently when AudioContext is unavailable (e.g., jsdom or autoplay-blocked tabs).
 */
export interface RingtoneController {
  start: () => void;
  stop: () => void;
}

export function createRingtoneController(): RingtoneController {
  let ctx: AudioContext | null = null;
  let timer: ReturnType<typeof setInterval> | null = null;

  function playChime() {
    if (!ctx) return;
    try {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(520, ctx.currentTime);
      gain.gain.setValueAtTime(0.08, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.6);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.6);
    } catch {
      // Ignore autoplay or audio hardware errors
    }
  }

  return {
    start() {
      if (timer !== null) return;
      const AudioCtx =
        typeof window !== 'undefined'
          ? window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
          : undefined;
      if (!AudioCtx) return;
      try {
        ctx = new AudioCtx();
        playChime();
        timer = setInterval(playChime, 2000);
      } catch {
        ctx = null;
      }
    },
    stop() {
      if (timer !== null) {
        clearInterval(timer);
        timer = null;
      }
      if (ctx) {
        void ctx.close().catch(() => undefined);
        ctx = null;
      }
    },
  };
}
