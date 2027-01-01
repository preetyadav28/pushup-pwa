/**
 * Short beeps for rep feedback, so you don't have to watch the screen mid-set.
 * Browsers only allow audio after a tap, so call unlockAudio() from a click.
 */
type WindowWithWebkitAudio = Window & { webkitAudioContext?: typeof AudioContext };

let ctx: AudioContext | null = null;

export function unlockAudio(): void {
  try {
    const AC = window.AudioContext ?? (window as WindowWithWebkitAudio).webkitAudioContext;
    if (!AC) return;
    if (!ctx) ctx = new AC();
    if (ctx.state === "suspended") void ctx.resume();
  } catch {
    // Audio isn't essential.
  }
}

function tone(freq: number, startOffset: number, durationMs: number, volume: number) {
  if (!ctx) return;
  const start = ctx.currentTime + startOffset;
  const end = start + durationMs / 1000;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = "sine";
  osc.frequency.value = freq;
  gain.gain.setValueAtTime(volume, start);
  gain.gain.exponentialRampToValueAtTime(0.0001, end);
  osc.connect(gain).connect(ctx.destination);
  osc.start(start);
  osc.stop(end + 0.02);
}

export const sounds = {
  /** A counted rep. */
  rep: () => tone(880, 0, 110, 0.25),
  /** Calibrated, counting starts. */
  ready: () => {
    tone(660, 0, 100, 0.2);
    tone(990, 0.12, 140, 0.2);
  },
  /** Not deep enough / rep not counted. */
  miss: () => tone(220, 0, 180, 0.2),
};
