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

// ---------------------------------------------------------------------------
// Spoken feedback (the phone's built-in voice), so you can hear the count and
// why a rep didn't count from across the room.

let lastSpoken = "";
let lastSpokenAt = 0;

function speechAvailable(): boolean {
  return typeof window !== "undefined" && "speechSynthesis" in window;
}

/** Call from a tap: some browsers (iOS) only allow speech after a gesture. */
export function unlockSpeech(): void {
  if (!speechAvailable()) return;
  try {
    const u = new SpeechSynthesisUtterance(" ");
    u.volume = 0;
    window.speechSynthesis.speak(u);
  } catch {
    // Not essential.
  }
}

/**
 * Speak a short phrase, interrupting anything still being said. Repeats of
 * the same phrase within `dedupeMs` are skipped. Returns false if the device
 * can't speak.
 */
export function say(text: string, dedupeMs = 4000): boolean {
  if (!speechAvailable()) return false;
  const now = Date.now();
  if (text === lastSpoken && now - lastSpokenAt < dedupeMs) return true;
  lastSpoken = text;
  lastSpokenAt = now;
  try {
    const synth = window.speechSynthesis;
    synth.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.rate = 1.1;
    u.lang = "en-US";
    synth.speak(u);
    return true;
  } catch {
    return false;
  }
}

export function stopSpeech(): void {
  if (speechAvailable()) window.speechSynthesis.cancel();
}
