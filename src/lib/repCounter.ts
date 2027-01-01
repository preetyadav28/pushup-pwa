import { OneEuroFilter } from "./oneEuro";

/**
 * Pushup rep counter for a FRONT-facing camera (phone on the floor, facing you).
 *
 * Signal: how high the shoulders are above the hands, measured in shoulder
 * widths:  s = (wristY - shoulderY) / shoulderWidth.
 * - Hands stay planted, so s falls as you lower and rises as you push up.
 * - Dividing by shoulder width cancels the camera distance, so the phone can
 *   sit anywhere from ~0.5–2 m away.
 *
 * Setup is automatic: hold the top position still for ~1 s and that height
 * becomes your personal "arms straight" reference (T).
 *
 * A rep counts when s drops to DOWN (62% of T) and comes back to UP (88% of T).
 * Anatomically a proper rep (upper arm ~horizontal) reaches ~45–50% of T, so
 * 62% is lenient for real reps but rules out half reps. Speed is never
 * penalized; a tiny time floor only rejects physically impossible "reps".
 */

export type Landmark = { x: number; y: number; visibility?: number };

const L_SHOULDER = 11;
const R_SHOULDER = 12;
const L_WRIST = 15;
const R_WRIST = 16;

export type CounterPhase =
  | "searching" // nobody in view yet
  | "positioning" // someone is in view but not in a usable pushup position
  | "calibrating" // holding the top position, measuring the reference height
  | "ready" // calibrated, at or near the top
  | "down"; // past the required depth, waiting for the push back up

export type RepRejectReason = "too-fast" | "hands-moved" | "lost-tracking";

export type CounterEvent =
  | { type: "rep"; count: number; durationMs: number; depthRatio: number }
  | { type: "rejected"; reason: RepRejectReason }
  | { type: "shallow" }
  | { type: "calibrated" };

export type CounterSnapshot = {
  phase: CounterPhase;
  count: number;
  guidance: string;
  /** 0 at the top, 1 at the required depth (can exceed 1). */
  depth: number;
  /** 0..1 while holding still to calibrate. */
  calibrationProgress: number;
};

export const DEFAULT_CONFIG = {
  /** Visibility needed for hands and for calibration. */
  visibilityStrict: 0.5,
  /** Shoulders can be partly hidden behind the head at the bottom of a rep;
   *  MediaPipe still estimates them well, so accept lower visibility then. */
  visibilityShoulderLenient: 0.15,
  downRatio: 0.62,
  upRatio: 0.88,
  /** Dipped below this but never reached DOWN → "go lower" cue. */
  shallowRatio: 0.82,
  /** Time between leaving the top and getting back to it. A real full rep,
   *  even rushed, takes well over this; only glitches are faster. */
  minRepMs: 200,
  calibrationMs: 900,
  /** Allowed wobble while holding still to calibrate: std-dev relative to the
   *  mean, and drift between the two halves of the hold. */
  calibrationNoise: 0.06,
  calibrationDrift: 0.05,
  /** Shoulders must be at least this many shoulder widths above the hands to
   *  count as "arms straight" for calibration. */
  minTopRatio: 0.8,
  /** Hands moving more than this (in shoulder widths) during a rep = not a pushup. */
  maxHandDrift: 0.5,
  /** Losing the body this long mid-rep cancels that rep. */
  lostRepMs: 1000,
  /** A dropout up to this long that starts and ends near the required depth
   *  is treated as having reached the bottom. */
  hiddenBottomMaxMs: 700,
  /** Losing the body this long requires holding the top position again. */
  lostResetMs: 3000,
  /** Shoulder width as a fraction of frame width: framing guidance limits. */
  minShoulderFrac: 0.1,
  maxShoulderFrac: 0.8,
  /** The reference height adapts to your real lockouts, within these bounds
   *  of the calibrated value (the floor stops it ratcheting down). */
  topFloorFrac: 0.92,
  topCeilFrac: 1.2,
};

export type CounterConfig = typeof DEFAULT_CONFIG;

type Measurement = {
  shoulderY: number;
  wristX: number;
  wristY: number;
  /** Shoulder width in px, or null when the shoulders aren't clearly visible. */
  shoulderWidth: number | null;
  handSpread: number;
  frameWidth: number;
};

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

export class RepCounter {
  private readonly cfg: CounterConfig;
  /** Smoothed signal, for calibration and the on-screen depth meter. */
  private readonly sFilter = new OneEuroFilter(3.0, 1.5, 1.0);
  /** Last two raw readings; their mean drives the rep state machine so quick
   *  reps aren't flattened by smoothing. The wide gap between the DOWN and UP
   *  lines absorbs the remaining jitter. */
  private rawHistory: number[] = [];
  private lastFrameAt: number | null = null;

  private phase: CounterPhase = "searching";
  private count = 0;
  private guidance = "Step into view of the camera";
  private depth = 0;
  private calibrationProgress = 0;

  /** Smoothed shoulder width (px), updated only from clear frames. */
  private unit: number | null = null;

  // Calibration
  private top: number | null = null;
  private calibratedTop: number | null = null;
  private calStart: number | null = null;
  private calSamples: number[] = [];
  private calTimes: number[] = [];

  // Rep tracking
  private armed = false; // must be seen at the top before a rep can start
  private topTime = 0;
  private dipMin = Infinity;
  private cyclePeak = 0;
  private recentPeaks: number[] = [];
  private repStart = 0;
  private bottom = Infinity;
  private handAnchor: { x: number; y: number } | null = null;
  private handsMoved = false;

  // Tracking loss
  private lostSince: number | null = null;
  private lastSeen: number | null = null;
  private lastS: number | null = null;
  /** Set on the first frame back after a short dropout. */
  private pendingGap: { gap: number; sBefore: number } | null = null;

  constructor(config: Partial<CounterConfig> = {}) {
    this.cfg = { ...DEFAULT_CONFIG, ...config };
  }

  get snapshot(): CounterSnapshot {
    return {
      phase: this.phase,
      count: this.count,
      guidance: this.guidance,
      depth: this.depth,
      calibrationProgress: this.calibrationProgress,
    };
  }

  /** Clear the count and require calibrating again. */
  reset(): void {
    this.count = 0;
    this.resetCalibration();
    this.phase = "searching";
    this.guidance = "Step into view of the camera";
  }

  /**
   * Feed one frame of pose landmarks (normalized 0..1, as MediaPipe returns
   * them) plus the video size in px and a timestamp in ms. Returns anything
   * that happened on this frame.
   */
  update(
    landmarks: Landmark[] | undefined,
    width: number,
    height: number,
    timeMs: number,
  ): CounterEvent[] {
    const events: CounterEvent[] = [];
    const m = this.measure(landmarks, width, height);

    if (!m) {
      this.handleLost(timeMs, events);
      return events;
    }

    // Back in view after a gap.
    if (this.lostSince !== null) {
      const gap = timeMs - this.lostSince;
      this.lostSince = null;
      if (gap > this.cfg.lostResetMs) this.resetCalibration();
      else if (this.lastS !== null) this.pendingGap = { gap, sBefore: this.lastS };
    }
    if (this.lastSeen !== null && timeMs - this.lastSeen > 250) {
      this.sFilter.reset();
      this.rawHistory = [];
    }
    this.lastSeen = timeMs;

    // Keep a smoothed shoulder width from clear frames only.
    if (m.shoulderWidth !== null) {
      this.unit = this.unit === null ? m.shoulderWidth : this.unit + 0.2 * (m.shoulderWidth - this.unit);
    }
    if (this.unit === null) {
      this.phase = "positioning";
      this.guidance = "Make sure both shoulders are in view";
      return events;
    }

    const rawS = (m.wristY - m.shoulderY) / this.unit;
    const s = this.sFilter.filter(rawS, timeMs);
    // Unsmoothed value: the gap-edge check needs it, since the filter lags a
    // fast descent.
    this.lastS = rawS;
    // At low frame rates each frame is already far apart in time, so averaging
    // would hide the bottom of a quick rep: use the raw reading there.
    const frameGap = this.lastFrameAt === null ? 0 : timeMs - this.lastFrameAt;
    this.lastFrameAt = timeMs;
    this.rawHistory.push(rawS);
    if (this.rawHistory.length > (frameGap > 55 ? 1 : 2)) this.rawHistory.shift();
    if (this.rawHistory.length > 2) this.rawHistory.shift();
    const sCtl = this.rawHistory.reduce((a, b) => a + b, 0) / this.rawHistory.length;

    if (this.top === null) {
      this.pendingGap = null;
      this.calibrate(m, s, timeMs, events);
      return events;
    }

    this.track(m, sCtl, s, timeMs, events);
    this.pendingGap = null;
    return events;
  }

  // ---------------------------------------------------------------------------

  private measure(
    landmarks: Landmark[] | undefined,
    width: number,
    height: number,
  ): Measurement | null {
    if (!landmarks) return null;
    const ls = landmarks[L_SHOULDER];
    const rs = landmarks[R_SHOULDER];
    const lw = landmarks[L_WRIST];
    const rw = landmarks[R_WRIST];
    if (!ls || !rs || !lw || !rw) return null;

    const vis = (p: Landmark) => p.visibility ?? 1;
    const strict = this.cfg.visibilityStrict;
    if (vis(lw) < strict || vis(rw) < strict) return null;

    const shouldersClear = vis(ls) >= strict && vis(rs) >= strict;
    const shoulderMin = this.top === null ? strict : this.cfg.visibilityShoulderLenient;
    if (vis(ls) < shoulderMin || vis(rs) < shoulderMin) return null;

    const px = (p: Landmark) => ({ x: p.x * width, y: p.y * height });
    const pls = px(ls);
    const prs = px(rs);
    const plw = px(lw);
    const prw = px(rw);

    return {
      shoulderY: (pls.y + prs.y) / 2,
      wristX: (plw.x + prw.x) / 2,
      wristY: (plw.y + prw.y) / 2,
      shoulderWidth: shouldersClear ? Math.hypot(pls.x - prs.x, pls.y - prs.y) : null,
      handSpread: Math.hypot(plw.x - prw.x, plw.y - prw.y),
      frameWidth: width,
    };
  }

  /** Returns a guidance message if the framing/position isn't usable, else null. */
  private positionProblem(m: Measurement, s: number): string | null {
    const unit = this.unit ?? 1;
    const frac = unit / m.frameWidth;
    if (frac < this.cfg.minShoulderFrac) return "Move the phone a little closer";
    if (frac > this.cfg.maxShoulderFrac) return "Move the phone a little further away";
    if (s < 0.3) return "Get into pushup position: hands on the floor, below your shoulders";
    const spread = m.handSpread / unit;
    if (spread < 0.6 || spread > 3.5) return "Place your hands about shoulder-width apart";
    return null;
  }

  private calibrate(m: Measurement, s: number, t: number, events: CounterEvent[]) {
    const problem = this.positionProblem(m, s);
    if (problem || s < this.cfg.minTopRatio) {
      this.phase = "positioning";
      this.guidance = problem ?? "Straighten your arms and hold the top position";
      this.calStart = null;
      this.calSamples = [];
      this.calTimes = [];
      this.calibrationProgress = 0;
      this.depth = 0;
      return;
    }

    // Sliding window: keep the most recent run of steady samples. Dropping the
    // oldest samples (rather than restarting) means arriving at the top slowly
    // doesn't keep resetting the hold.
    this.calSamples.push(s);
    this.calTimes.push(t);
    const isSteady = () => {
      const xs = this.calSamples;
      if (xs.length < 4) return true;
      const avg = (a: number[]) => a.reduce((p, q) => p + q, 0) / a.length;
      const mean = avg(xs);
      const std = Math.sqrt(avg(xs.map((x) => (x - mean) ** 2)));
      const half = Math.floor(xs.length / 2);
      const drift = Math.abs(avg(xs.slice(0, half)) - avg(xs.slice(half)));
      return std / mean <= this.cfg.calibrationNoise && drift / mean <= this.cfg.calibrationDrift;
    };
    while (this.calSamples.length > 1 && !isSteady()) {
      this.calSamples.shift();
      this.calTimes.shift();
    }
    this.calStart = this.calTimes[0];

    this.phase = "calibrating";
    this.guidance = "Hold still at the top…";
    this.calibrationProgress = Math.min(1, (t - this.calStart) / this.cfg.calibrationMs);
    this.depth = 0;

    if (t - this.calStart >= this.cfg.calibrationMs) {
      this.top = median(this.calSamples);
      this.calTimes = [];
      this.calibratedTop = this.top;
      this.recentPeaks = [];
      this.calStart = null;
      this.calSamples = [];
      this.calibrationProgress = 1;
      this.armAtTop(m, s, t);
      this.phase = "ready";
      this.guidance = "Go! Lower until the bar fills, then push up";
      events.push({ type: "calibrated" });
    }
  }

  private armAtTop(m: Measurement, s: number, t: number) {
    this.armed = true;
    this.topTime = t;
    this.dipMin = s;
    this.cyclePeak = s;
    this.handAnchor = { x: m.wristX, y: m.wristY };
  }

  private track(
    m: Measurement,
    s: number,
    smooth: number,
    t: number,
    events: CounterEvent[],
  ) {
    const T = this.top as number;
    const downT = T * this.cfg.downRatio;
    const upT = T * this.cfg.upRatio;
    this.depth = Math.max(0, (T - smooth) / (T - downT));

    if (this.phase === "down") {
      this.bottom = Math.min(this.bottom, s);
      if (this.handAnchor && this.unit) {
        const drift =
          Math.hypot(m.wristX - this.handAnchor.x, m.wristY - this.handAnchor.y) / this.unit;
        if (drift > this.cfg.maxHandDrift) this.handsMoved = true;
      }

      if (s >= upT) {
        const durationMs = t - this.repStart;
        if (this.handsMoved) {
          events.push({ type: "rejected", reason: "hands-moved" });
          this.guidance = "Keep your hands planted on the floor";
        } else if (durationMs < this.cfg.minRepMs) {
          events.push({ type: "rejected", reason: "too-fast" });
        } else {
          this.count += 1;
          events.push({
            type: "rep",
            count: this.count,
            durationMs,
            depthRatio: this.bottom / T,
          });
          this.guidance = "Nice! Keep going";
        }
        this.phase = "ready";
        this.armAtTop(m, s, t);
      } else {
        this.guidance = "Push up!";
      }
      return;
    }

    // phase "ready" (or coming back from positioning/searching)
    this.phase = "ready";

    if (!this.armed) {
      this.guidance = "Push back up to the top to continue";
      if (s >= upT) this.armAtTop(m, s, t);
      return;
    }

    // A short dropout that hid the bottom of the rep (e.g. the head blocking
    // the camera): if we lost the body and got it back both times already close
    // to the required depth, the bottom was almost certainly reached.
    const g = this.pendingGap;
    const nearDepth = T * (this.cfg.downRatio + 0.08);
    const hiddenBottom =
      g !== null &&
      g.gap <= this.cfg.hiddenBottomMaxMs &&
      g.sBefore <= nearDepth &&
      (this.lastS ?? s) <= nearDepth;

    if (s <= downT || hiddenBottom) {
      // Past the required depth: this is a rep in progress.
      this.recordPeak(this.cyclePeak);
      this.phase = "down";
      this.repStart = this.topTime;
      this.bottom = Math.min(s, g?.sBefore ?? s);
      this.handsMoved = false;
      this.guidance = "Push up!";
    } else if (s >= upT) {
      if (this.dipMin <= T * this.cfg.shallowRatio) {
        events.push({ type: "shallow" });
        this.guidance = "Go lower — the bar needs to fill";
      }
      this.dipMin = s;
      this.topTime = t;
      this.cyclePeak = Math.max(this.cyclePeak, s);
      this.handAnchor = { x: m.wristX, y: m.wristY };
    } else {
      this.dipMin = Math.min(this.dipMin, s);
    }
  }

  /** Adapt the reference height to real lockouts, within bounds. */
  private recordPeak(peak: number) {
    if (this.calibratedTop === null || !Number.isFinite(peak) || peak <= 0) return;
    this.recentPeaks.push(peak);
    if (this.recentPeaks.length > 3) this.recentPeaks.shift();
    const adapted = median([this.calibratedTop, ...this.recentPeaks]);
    this.top = Math.min(
      this.calibratedTop * this.cfg.topCeilFrac,
      Math.max(this.calibratedTop * this.cfg.topFloorFrac, adapted),
    );
  }

  private handleLost(t: number, events: CounterEvent[]) {
    if (this.lostSince === null) this.lostSince = t;
    const gap = t - this.lostSince;

    if (this.phase === "down" && gap > this.cfg.lostRepMs) {
      events.push({ type: "rejected", reason: "lost-tracking" });
      this.phase = "ready";
      this.armed = false; // must return to the top before the next rep
    }
    if (gap > this.cfg.lostResetMs && this.top !== null) this.resetCalibration();

    if (this.top === null) {
      this.phase = "searching";
      this.guidance = "Make sure your head, shoulders and hands are in view";
      this.calibrationProgress = 0;
    } else if (this.phase !== "down") {
      this.guidance = "Lost you — keep your shoulders and hands in view";
    }
  }

  private resetCalibration() {
    this.top = null;
    this.calibratedTop = null;
    this.calStart = null;
    this.calSamples = [];
    this.calTimes = [];
    this.calibrationProgress = 0;
    this.recentPeaks = [];
    this.armed = false;
    this.depth = 0;
    this.sFilter.reset();
    if (this.phase === "down" || this.phase === "ready") this.phase = "positioning";
  }
}
