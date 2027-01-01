import { OneEuroFilter } from "./oneEuro";

/**
 * Strict pushup counter for a SIDE-ON camera (phone sideways on the floor,
 * ~1.5–2 m to your side). Only full pushups with proper form count:
 *
 *  - Depth: elbows bend to ≤ 95° and straighten back past 155°, with the
 *    shoulders genuinely dropping (not just bent arms).
 *  - Full pushup, not knees: legs straight, knees off the floor, and the body
 *    pivots at the toes (the knees move with you). In a knee pushup the knees
 *    stay pinned to the floor.
 *  - Straight body: hips stay on the shoulder–ankle line (no sag, no pike).
 *  - Hands stay planted; the body must be horizontal (no wall pushups).
 *  - Speed is never penalized (only a 0.2 s glitch floor).
 *
 * Setup is automatic: hold the top position with good form for ~1 s.
 */

export type Landmark = { x: number; y: number; visibility?: number };

const SIDES = {
  left: { shoulder: 11, elbow: 13, wrist: 15, hip: 23, knee: 25, ankle: 27, heel: 29, toe: 31 },
  right: { shoulder: 12, elbow: 14, wrist: 16, hip: 24, knee: 26, ankle: 28, heel: 30, toe: 32 },
} as const;
type SideName = keyof typeof SIDES;

export type CounterPhase = "searching" | "positioning" | "calibrating" | "ready" | "down";
export type FormIssue = "knees" | "hips-sagging" | "hips-piking" | null;

export type RepRejectReason =
  | "too-fast"
  | "hands-moved"
  | "lost-tracking"
  | "knees"
  | "hips-sagging"
  | "hips-piking";

export type CounterEvent =
  | { type: "rep"; count: number; durationMs: number; bottomElbow: number }
  | { type: "rejected"; reason: RepRejectReason }
  | { type: "shallow"; lowestElbow: number }
  | { type: "no-lockout"; highestElbow: number }
  | { type: "calibrated" };

/** One attempted rep, for the end-of-set breakdown. */
export type Attempt = {
  result: "counted" | RepRejectReason | "shallow" | "no-lockout";
  lowestElbow: number;
  highestElbow?: number;
  durationMs?: number;
};

export type CounterSnapshot = {
  phase: CounterPhase;
  count: number;
  guidance: string;
  /** 0 at the top, 1 at the required depth (can exceed 1). */
  depth: number;
  /** 0..1 while holding still to calibrate. */
  calibrationProgress: number;
  /** Live form problem, for on-screen feedback (only once in position). */
  formIssue: FormIssue;
  /** Latest raw measurements, for the on-screen readout. */
  debug: CounterDebug | null;
};

export type CounterDebug = {
  side: "left" | "right";
  elbow: number;
  kneeAngle: number;
  kneeHeight: number;
  hipOffset: number;
  kneeOffset: number;
  bodyToFloor: number;
  tilt: number;
  portraitFrame: boolean;
};

export const DEFAULT_CONFIG = {
  visibilityMin: 0.5,
  /** Once calibrated, hips/knees may flicker lower; accept this. */
  visibilityLenient: 0.3,
  footVisibilityMin: 0.3,

  /** Elbow angle the rep must reach. ~90° real bend, plus ~10° allowance for
   *  where the pose model places the shoulder/elbow/wrist points. */
  downAngle: 100,
  /** Lockout target: within lockoutMargin of YOUR calibrated straight-arm
   *  angle, but never stricter than upAngle. (Arms that read 150° when fully
   *  straight would otherwise never "lock out".) */
  upAngle: 155,
  lockoutMargin: 12,
  /** Coming up at least this far from the bottom and then going back down
   *  without locking out → "straighten your arms" cue. */
  noLockoutRise: 25,
  noLockoutFall: 20,
  /** Bent past this but never reached downAngle → "go lower". */
  shallowAngle: 125,
  /** Shoulders must drop at least this fraction of their top height. */
  minShoulderDrop: 0.15,
  minRepMs: 200,

  calibrationMs: 800,
  calibrationAngleStd: 8,
  calibrationHeightNoise: 0.05,
  minTopElbow: 145,

  /** Body (shoulder→ankle) must be within this many degrees of horizontal in
   *  a landscape frame (blocks standing / wall pushups). */
  maxBodyTilt: 40,
  /** Body line must be within this many degrees of the floor line (hands →
   *  toes). Works whichever way the camera image is rotated. */
  maxBodyToFloorAngle: 35,
  /** Median knee angle during a rep must be at least this (straight legs). */
  minKneeAngle: 150,
  /** Knee height above the floor at the top, in body lengths. */
  minKneeHeight: 0.07,
  /** Knee movement per unit of shoulder movement over a rep. Measured in
   *  simulation: full pushups 0.15–0.38 (pivot at the toes), knee pushups
   *  0.00–0.04 (knees pinned to the floor). */
  minKneePivot: 0.08,
  /** Knee offset below the shoulder–ankle line, in body lengths. Full pushup:
   *  ~0 (straight line). Knee pushup: the knee sits well below the line. */
  maxKneeBelowLine: 0.05,
  /** The smoothed elbow must confirm the depth within this many degrees, so
   *  a single noisy frame during a half rep can't count. */
  depthConfirmMargin: 8,
  depthConfirmMs: 150,
  /** Hip offset from the shoulder–ankle line, in body lengths. */
  maxSag: 0.08,
  maxPike: 0.1,

  /** Hands moving more than this (body lengths) during a rep = not a pushup. */
  maxHandDrift: 0.15,
  lostRepMs: 1000,
  lostResetMs: 3000,
  /** Body length ÷ frame width: framing limit. */
  minBodyFrac: 0.3,
};

export type CounterConfig = typeof DEFAULT_CONFIG;

type Pt = { x: number; y: number };
const sub = (a: Pt, b: Pt): Pt => ({ x: a.x - b.x, y: a.y - b.y });
const dot = (a: Pt, b: Pt) => a.x * b.x + a.y * b.y;
const norm = (a: Pt) => Math.hypot(a.x, a.y);

function angleAt(a: Pt, b: Pt, c: Pt): number {
  const v1 = sub(a, b);
  const v2 = sub(c, b);
  const d = norm(v1) * norm(v2) || 1;
  return (Math.acos(Math.max(-1, Math.min(1, dot(v1, v2) / d))) * 180) / Math.PI;
}

function median(values: number[]): number {
  if (values.length === 0) return NaN;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

const avg = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
const std = (xs: number[]) => {
  const m = avg(xs);
  return Math.sqrt(avg(xs.map((x) => (x - m) ** 2)));
};

type Pose = {
  wrist: Pt;
  elbowAngle: number;
  kneeAngle: number;
  /** Heights above the floor line, in body lengths. */
  shoulderH: number;
  kneeH: number;
  /** Signed hip offset from the shoulder–ankle line: + pike, − sag. */
  hipDev: number;
  /** Signed knee offset from the shoulder–ankle line (− = below). */
  kneeDev: number;
  /** Body length as a fraction of the frame width. */
  bodyFrac: number;
  tilt: number;
  /** Angle between the body line and the floor line (hands → toes). */
  bodyToFloor: number;
  portraitFrame: boolean;
  side: SideName;
  /** Key points too close to the frame edge. */
  atEdge: boolean;
};

type Smoothed = {
  elbow: number;
  elbowConfirm: number;
  shoulderH: number;
  kneeH: number;
  hipDev: number;
  kneeDev: number;
  kneeAngle: number;
};

type Measured =
  | { kind: "none" }
  | { kind: "partial"; guidance: string }
  | { kind: "ok"; pose: Pose };

const SEARCH_MSG = "Step into view: the camera needs to see you side-on, head to feet";

export class RepCounter {
  private readonly cfg: CounterConfig;

  private readonly elbowF = new OneEuroFilter(2.5, 0.05, 1);
  /** Raw elbow angles from the last ~200 ms. Their median confirms the depth:
   *  it ignores a single noisy frame (which could otherwise dip a half rep
   *  below 95°) but passes a real bottom. Sized by time so low frame rates
   *  still catch quick reps. */
  private elbowWindow: Array<{ t: number; a: number }> = [];
  private readonly shoulderHF = new OneEuroFilter(2, 0.5, 1);
  private readonly kneeHF = new OneEuroFilter(2, 0.5, 1);
  private readonly hipDevF = new OneEuroFilter(2, 0.5, 1);
  private readonly kneeAngleF = new OneEuroFilter(2, 0.05, 1);
  private readonly kneeDevF = new OneEuroFilter(2, 0.5, 1);
  private rawElbow: number[] = [];
  private lastFrameAt: number | null = null;

  private sideScore: Record<SideName, number> = { left: 0, right: 0 };
  private bodyLen: number | null = null;

  private phase: CounterPhase = "searching";
  private count = 0;
  private guidance = SEARCH_MSG;
  private depth = 0;
  private calibrationProgress = 0;
  private formIssue: FormIssue = null;
  private debug: CounterDebug | null = null;

  // Calibration
  private calibrated = false;
  private topElbow = 170;
  private calElbow: number[] = [];
  private calShoulder: number[] = [];
  private calTimes: number[] = [];

  // Rep tracking
  private armed = false;
  private topTime = 0;
  private dipMin = Infinity;
  private repStart = 0;
  private bottomElbow = Infinity;
  private topShoulderH = 0;
  private topKneeH = 0;
  private minShoulderH = Infinity;
  private minKneeH = Infinity;
  private kneeAngles: number[] = [];
  private hipDevs: number[] = [];
  /** Smoothed (shoulder height, knee height) pairs across the rep, for the pivot fit. */
  private heightPairs: Array<[number, number]> = [];
  private kneeDevs: number[] = [];
  /** Knee heights while holding the top, for a steady reference. */
  private topKneeSamples: number[] = [];
  private handAnchor: Pt | null = null;
  private handsMoved = false;
  /** Highest elbow angle since the bottom (for the no-lockout cue). */
  private risePeak: number | null = null;
  private attemptLog: Attempt[] = [];

  /** Physical phone orientation from the motion sensor, or null if unknown. */
  private deviceOrientation: "portrait" | "landscape" | null = null;
  /** Frames since setup, and how many of those lost the body. */
  private statFrames = 0;
  private statLost = 0;

  // Tracking loss
  private lostSince: number | null = null;
  private lastSeen: number | null = null;

  constructor(config: Partial<CounterConfig> = {}) {
    this.cfg = { ...DEFAULT_CONFIG, ...config };
  }

  /**
   * Tell the counter which way the phone is physically held (from the motion
   * sensor). With the screen rotation locked, a sideways phone delivers a
   * rotated image where a floor pushup looks upright; knowing the phone is
   * physically upright lets us reject real wall pushups in that case.
   */
  setDeviceOrientation(o: "portrait" | "landscape" | null): void {
    this.deviceOrientation = o;
  }

  /** Tracking quality since setup, for verification. */
  get trackingStats(): { frames: number; lost: number } {
    return { frames: this.statFrames, lost: this.statLost };
  }

  /** Your calibrated straight-arm elbow reading, or null before setup. */
  get straightArmAngle(): number | null {
    return this.calibrated ? Math.round(this.topElbow) : null;
  }

  /** Every attempted rep this set, oldest first. */
  get attempts(): Attempt[] {
    return [...this.attemptLog];
  }

  /** Lockout angle for this person. */
  private get upEff(): number {
    return Math.min(this.cfg.upAngle, this.topElbow - this.cfg.lockoutMargin);
  }

  private logAttempt(a: Attempt) {
    this.attemptLog.push({
      ...a,
      lowestElbow: Math.round(a.lowestElbow),
      highestElbow: a.highestElbow === undefined ? undefined : Math.round(a.highestElbow),
    });
    // Must cover a whole set: the server checks attempts.counted == reps (≤ 1000).
    if (this.attemptLog.length > 5000) this.attemptLog.shift();
  }

  get snapshot(): CounterSnapshot {
    return {
      phase: this.phase,
      count: this.count,
      guidance: this.guidance,
      depth: this.depth,
      calibrationProgress: this.calibrationProgress,
      formIssue: this.formIssue,
      debug: this.debug,
    };
  }

  /** Clear the count and require the top hold again. */
  reset(): void {
    this.count = 0;
    this.attemptLog = [];
    this.statFrames = 0;
    this.statLost = 0;
    this.resetCalibration();
    this.phase = "searching";
    this.guidance = SEARCH_MSG;
  }

  /**
   * Feed one frame of pose landmarks (normalized 0..1, as MediaPipe returns
   * them) plus the video size in px and a timestamp in ms.
   */
  update(
    landmarks: Landmark[] | undefined,
    width: number,
    height: number,
    timeMs: number,
  ): CounterEvent[] {
    const events: CounterEvent[] = [];
    const m = this.measure(landmarks, width, height);

    if (this.calibrated) {
      this.statFrames++;
      if (m.kind !== "ok") this.statLost++;
    }

    if (m.kind !== "ok") {
      this.handleLost(timeMs, events, m.kind === "partial" ? m.guidance : null);
      return events;
    }

    if (this.lostSince !== null) {
      const gap = timeMs - this.lostSince;
      this.lostSince = null;
      if (gap > this.cfg.lostResetMs) this.resetCalibration();
    }
    if (this.lastSeen !== null && timeMs - this.lastSeen > 250) this.resetFilters();
    this.lastSeen = timeMs;

    const p = m.pose;

    // State-machine signal: light averaging at normal frame rates, raw at low
    // ones, so quick reps aren't flattened.
    const frameGap = this.lastFrameAt === null ? 0 : timeMs - this.lastFrameAt;
    this.lastFrameAt = timeMs;
    this.rawElbow.push(p.elbowAngle);
    const keep = frameGap > 55 ? 1 : frameGap > 40 ? 2 : 3;
    while (this.rawElbow.length > keep) this.rawElbow.shift();
    const elbow = avg(this.rawElbow);

    const smooth: Smoothed = {
      elbow: this.elbowF.filter(p.elbowAngle, timeMs),
      elbowConfirm: this.pushElbowWindow(p.elbowAngle, timeMs),
      shoulderH: this.shoulderHF.filter(p.shoulderH, timeMs),
      kneeH: this.kneeHF.filter(p.kneeH, timeMs),
      hipDev: this.hipDevF.filter(p.hipDev, timeMs),
      kneeAngle: this.kneeAngleF.filter(p.kneeAngle, timeMs),
      kneeDev: this.kneeDevF.filter(p.kneeDev, timeMs),
    };

    // Only flag form once the person is actually in a pushup position, so the
    // skeleton doesn't turn orange while walking into frame or setting up.
    this.formIssue = this.basicProblem(p) ? null : this.liveFormIssue(smooth);
    this.debug = {
      side: p.side,
      elbow: Math.round(p.elbowAngle),
      kneeAngle: Math.round(smooth.kneeAngle),
      kneeHeight: +smooth.kneeH.toFixed(3),
      hipOffset: +smooth.hipDev.toFixed(3),
      kneeOffset: +smooth.kneeDev.toFixed(3),
      bodyToFloor: Math.round(p.bodyToFloor),
      tilt: Math.round(p.tilt),
      portraitFrame: p.portraitFrame,
    };

    if (!this.calibrated) this.calibrate(p, elbow, smooth, timeMs, events);
    else this.track(p, elbow, smooth, timeMs, events);
    return events;
  }

  // ---------------------------------------------------------------------------

  private measure(landmarks: Landmark[] | undefined, width: number, height: number): Measured {
    if (!landmarks || landmarks.length < 33) return { kind: "none" };

    const vis = (i: number) => landmarks[i]?.visibility ?? 1;
    const score = (s: SideName) => {
      const k = SIDES[s];
      return vis(k.shoulder) + vis(k.elbow) + vis(k.wrist) + vis(k.hip) + vis(k.knee) + vis(k.ankle);
    };
    // Use the side facing the camera, smoothed so it doesn't flip-flop.
    for (const s of ["left", "right"] as SideName[]) {
      this.sideScore[s] = 0.7 * this.sideScore[s] + 0.3 * score(s);
    }
    const sideName: SideName = this.sideScore.left >= this.sideScore.right ? "left" : "right";
    const k = SIDES[sideName];

    const upperMin = this.cfg.visibilityMin;
    const lowerMin = this.calibrated ? this.cfg.visibilityLenient : this.cfg.visibilityMin;
    if (vis(k.shoulder) < upperMin || vis(k.elbow) < upperMin || vis(k.wrist) < upperMin) {
      return { kind: "none" };
    }

    const portrait = height > width;
    const fitMsg = (what: string) =>
      portrait
        ? `Turn your phone sideways (landscape) so your ${what} fits`
        : `Move the phone further away so your ${what} is in view`;

    if (vis(k.hip) < lowerMin || vis(k.knee) < lowerMin) {
      return { kind: "partial", guidance: fitMsg("whole body") };
    }

    const footMin = this.cfg.footVisibilityMin;
    const ankleOk = vis(k.ankle) >= footMin;
    const toeOk = vis(k.toe) >= footMin;
    const heelOk = vis(k.heel) >= footMin;
    if (!ankleOk && !toeOk && !heelOk) {
      return { kind: "partial", guidance: portrait ? fitMsg("whole body") : fitMsg("feet") };
    }

    const px = (i: number): Pt => ({ x: landmarks[i].x * width, y: landmarks[i].y * height });
    const S = px(k.shoulder);
    const E = px(k.elbow);
    const W = px(k.wrist);
    const H = px(k.hip);
    const K = px(k.knee);
    const A = ankleOk ? px(k.ankle) : toeOk ? px(k.toe) : px(k.heel);
    const foot = toeOk ? px(k.toe) : A;

    const bodyLenRaw = norm(sub(S, A));
    if (bodyLenRaw < 1) return { kind: "none" };
    this.bodyLen =
      this.bodyLen === null ? bodyLenRaw : this.bodyLen + 0.2 * (bodyLenRaw - this.bodyLen);
    const L = this.bodyLen;

    // Floor line: through the hands and the toes, which are on the floor in
    // any pushup. It doesn't use the image's up/down, so it works however the
    // camera image is rotated or the phone is tilted.
    let dir = sub(foot, W);
    if (norm(dir) < L * 0.2) dir = sub(A, S);
    const dn = norm(dir);
    let n: Pt = { x: -dir.y / dn, y: dir.x / dn };
    if (dot(sub(S, W), n) < 0) n = { x: -n.x, y: -n.y };
    const heightOf = (q: Pt) => dot(sub(q, W), n) / L;

    // Hip offset from the shoulder–ankle line, signed (+ away from the floor).
    const sa = sub(A, S);
    const t = dot(sub(H, S), sa) / (dot(sa, sa) || 1);
    const proj = { x: S.x + sa.x * t, y: S.y + sa.y * t };
    const hipDev = dot(sub(H, proj), n) / L;
    const tk = dot(sub(K, S), sa) / (dot(sa, sa) || 1);
    const projK = { x: S.x + sa.x * tk, y: S.y + sa.y * tk };
    const kneeDev = dot(sub(K, projK), n) / L;

    const tilt = (Math.atan2(Math.abs(S.y - A.y), Math.abs(S.x - A.x)) * 180) / Math.PI;
    const bodyDir = sub(A, S);
    const cosBF = Math.abs(dot(bodyDir, dir)) / ((norm(bodyDir) * norm(dir)) || 1);
    const bodyToFloor = (Math.acos(Math.min(1, cosBF)) * 180) / Math.PI;
    const margin = 0.01;
    const atEdge = [S, W, K, A, foot].some(
      (q) =>
        q.x < width * margin ||
        q.x > width * (1 - margin) ||
        q.y < height * margin ||
        q.y > height * (1 - margin),
    );

    return {
      kind: "ok",
      pose: {
        wrist: W,
        elbowAngle: angleAt(S, E, W),
        kneeAngle: angleAt(H, K, A),
        shoulderH: heightOf(S),
        kneeH: heightOf(K),
        hipDev,
        kneeDev,
        bodyFrac: L / width,
        tilt,
        bodyToFloor,
        portraitFrame: height > width,
        side: sideName,
        atEdge,
      },
    };
  }

  private pushElbowWindow(angle: number, t: number): number {
    this.elbowWindow.push({ t, a: angle });
    while (this.elbowWindow.length > 1 && t - this.elbowWindow[0].t > this.cfg.depthConfirmMs) {
      this.elbowWindow.shift();
    }
    return median(this.elbowWindow.map((e) => e.a));
  }

  private liveFormIssue(s: Smoothed): FormIssue {
    if (s.kneeAngle < this.cfg.minKneeAngle || s.kneeH < this.cfg.minKneeHeight * 0.6) return "knees";
    if (s.hipDev < -this.cfg.maxSag) return "hips-sagging";
    if (s.hipDev > this.cfg.maxPike) return "hips-piking";
    return null;
  }

  private formMessage(issue: FormIssue): string {
    if (issue === "knees") return "Full pushups only: legs straight, knees off the floor";
    if (issue === "hips-sagging") return "Lift your hips: keep your body in a straight line";
    if (issue === "hips-piking") return "Lower your hips: keep your body in a straight line";
    return "";
  }

  /**
   * Is this person in a pushup position at all (framing + orientation)?
   * Returns a guidance message if not. Form (knees/hips) is checked separately.
   */
  private basicProblem(p: Pose): string | null {
    // An upright body in a landscape frame is someone standing or doing wall
    // pushups. An upright body in a PORTRAIT frame is what a sideways phone
    // with screen rotation locked produces, so that's allowed.
    const rotatedFrameOk =
      p.portraitFrame &&
      p.tilt > 90 - this.cfg.maxBodyTilt &&
      // If the motion sensor says the phone is physically upright, the image
      // isn't rotated: an upright body really is upright (wall pushup).
      this.deviceOrientation !== "portrait";
    if (p.tilt > this.cfg.maxBodyTilt && !rotatedFrameOk) {
      return "Film from the side with the phone sideways, and get into pushup position";
    }
    if (p.atEdge) return "Move the phone further away so your whole body is in view";
    if (p.bodyFrac < this.cfg.minBodyFrac) return "Move the phone a little closer";
    if (p.bodyToFloor > this.cfg.maxBodyToFloorAngle || p.shoulderH < 0.1) {
      return "Get into pushup position: hands and toes on the floor";
    }
    return null;
  }

  /** Problems that block calibration. */
  private positionProblem(p: Pose, elbow: number): string | null {
    const basic = this.basicProblem(p);
    if (basic) return basic;
    if (this.formIssue) return this.formMessage(this.formIssue);
    if (elbow < this.cfg.minTopElbow) return "Straighten your arms and hold the top position";
    return null;
  }

  private calibrate(p: Pose, elbow: number, smooth: Smoothed, t: number, events: CounterEvent[]) {
    const problem = this.positionProblem(p, elbow);
    this.depth = 0;
    if (problem) {
      this.phase = "positioning";
      this.guidance = problem;
      this.clearCalibrationSamples();
      this.calibrationProgress = 0;
      return;
    }

    // Sliding window of steady samples: arriving slowly doesn't reset the hold.
    this.calElbow.push(smooth.elbow);
    this.calShoulder.push(smooth.shoulderH);
    this.calTimes.push(t);
    const steady = () =>
      this.calElbow.length < 4 ||
      (std(this.calElbow) <= this.cfg.calibrationAngleStd &&
        std(this.calShoulder) / avg(this.calShoulder) <= this.cfg.calibrationHeightNoise);
    while (this.calElbow.length > 1 && !steady()) {
      this.calElbow.shift();
      this.calShoulder.shift();
      this.calTimes.shift();
    }

    const start = this.calTimes[0];
    this.phase = "calibrating";
    this.guidance = "Hold still at the top…";
    this.calibrationProgress = Math.min(1, (t - start) / this.cfg.calibrationMs);

    if (t - start >= this.cfg.calibrationMs) {
      this.topElbow = median(this.calElbow);
      this.calibrated = true;
      this.clearCalibrationSamples();
      this.phase = "ready";
      this.guidance = "Go! Elbows to 90°, body straight";
      this.armAtTop(p, smooth, t, true);
      events.push({ type: "calibrated" });
    }
  }

  private clearCalibrationSamples() {
    this.calElbow = [];
    this.calShoulder = [];
    this.calTimes = [];
  }

  /**
   * Called on every frame at the top. `fresh` marks the first frame of a new
   * top hold (after calibration or a finished rep), which restarts the
   * top-of-rep reference samples.
   */
  private armAtTop(p: Pose, smooth: Smoothed, t: number, fresh = false) {
    if (fresh || !this.armed) this.topKneeSamples = [];
    this.armed = true;
    this.topTime = t;
    this.dipMin = smooth.elbow;
    this.handAnchor = p.wrist;
    this.topShoulderH = smooth.shoulderH;
    this.topKneeSamples.push(smooth.kneeH);
    if (this.topKneeSamples.length > 8) this.topKneeSamples.shift();
    this.topKneeH = median(this.topKneeSamples);
    this.minShoulderH = smooth.shoulderH;
    this.minKneeH = smooth.kneeH;
    this.kneeAngles = [];
    this.hipDevs = [];
    this.kneeDevs = [];
    this.heightPairs = [[smooth.shoulderH, smooth.kneeH]];
    this.handsMoved = false;
  }

  private accumulate(p: Pose, smooth: Smoothed) {
    this.minShoulderH = Math.min(this.minShoulderH, smooth.shoulderH);
    this.minKneeH = Math.min(this.minKneeH, smooth.kneeH);
    this.kneeAngles.push(smooth.kneeAngle);
    this.hipDevs.push(smooth.hipDev);
    this.kneeDevs.push(smooth.kneeDev);
    this.heightPairs.push([smooth.shoulderH, smooth.kneeH]);
    if (this.handAnchor && this.bodyLen) {
      const drift = norm(sub(p.wrist, this.handAnchor)) / this.bodyLen;
      if (drift > this.cfg.maxHandDrift) this.handsMoved = true;
    }
  }

  private track(p: Pose, elbow: number, smooth: Smoothed, t: number, events: CounterEvent[]) {
    const { downAngle } = this.cfg;
    const upAngle = this.upEff;
    this.depth = Math.max(0, (this.topElbow - smooth.elbow) / (this.topElbow - downAngle));

    if (this.phase === "down") {
      this.bottomElbow = Math.min(this.bottomElbow, elbow);
      this.accumulate(p, smooth);

      // Came most of the way up, then went back down without locking out.
      if (elbow > this.bottomElbow + this.cfg.noLockoutRise) {
        this.risePeak = Math.max(this.risePeak ?? elbow, elbow);
      }
      if (this.risePeak !== null && elbow < this.risePeak - this.cfg.noLockoutFall) {
        events.push({ type: "no-lockout", highestElbow: this.risePeak });
        this.logAttempt({ result: "no-lockout", lowestElbow: this.bottomElbow, highestElbow: this.risePeak });
        this.guidance = "Straighten your arms fully at the top";
        this.bottomElbow = elbow;
        this.risePeak = null;
        this.kneeAngles = [];
        this.hipDevs = [];
        this.kneeDevs = [];
        this.heightPairs = [];
      }

      if (elbow >= upAngle) {
        this.heightPairs.push([smooth.shoulderH, smooth.kneeH]);
        this.finishRep(t, events);
        this.phase = "ready";
        this.armAtTop(p, smooth, t, true);
      } else {
        this.guidance = this.formIssue ? this.formMessage(this.formIssue) : "Push up!";
      }
      return;
    }

    this.phase = "ready";

    if (!this.armed) {
      this.guidance = "Push back up to the top to continue";
      if (elbow >= upAngle) this.armAtTop(p, smooth, t, true);
      return;
    }

    if (elbow >= upAngle) {
      // Back at the top: a dip that never reached depth gets a "go lower" cue.
      if (this.dipMin <= this.cfg.shallowAngle) {
        events.push({ type: "shallow", lowestElbow: this.dipMin });
        this.logAttempt({ result: "shallow", lowestElbow: this.dipMin });
        this.guidance = "Go lower: elbows to 90°";
      } else if (this.formIssue) {
        this.guidance = this.formMessage(this.formIssue);
      }
      this.armAtTop(p, smooth, t);
      return;
    }

    this.dipMin = Math.min(this.dipMin, elbow);
    this.accumulate(p, smooth);

    const dropped = smooth.shoulderH <= this.topShoulderH * (1 - this.cfg.minShoulderDrop);
    const confirmed = smooth.elbowConfirm <= downAngle + this.cfg.depthConfirmMargin;
    if (elbow <= downAngle && dropped && confirmed) {
      this.phase = "down";
      this.repStart = this.topTime;
      this.bottomElbow = elbow;
      this.risePeak = null;
      this.guidance = "Push up!";
    }
  }

  private finishRep(t: number, events: CounterEvent[]) {
    const cfg = this.cfg;
    const durationMs = t - this.repStart;
    const kneeAngle = median(this.kneeAngles);
    const hipDev = median(this.hipDevs);
    const pivot = this.kneePivot();

    let reason: RepRejectReason | null = null;
    if (this.handsMoved) reason = "hands-moved";
    else if (durationMs < cfg.minRepMs) reason = "too-fast";
    else if (this.looksLikeKneePushup(kneeAngle, pivot)) reason = "knees"; else if (hipDev < -cfg.maxSag) reason = "hips-sagging";
    else if (hipDev > cfg.maxPike) reason = "hips-piking";

    if (reason) {
      events.push({ type: "rejected", reason });
      this.logAttempt({ result: reason, lowestElbow: this.bottomElbow, durationMs });
      if (reason === "hands-moved") this.guidance = "Keep your hands planted on the floor";
      else if (reason === "too-fast") this.guidance = "Keep going";
      else this.guidance = this.formMessage(reason);
      return;
    }

    this.count += 1;
    events.push({ type: "rep", count: this.count, durationMs, bottomElbow: this.bottomElbow });
    this.logAttempt({ result: "counted", lowestElbow: this.bottomElbow, durationMs });
    this.guidance = "Nice! Keep going";
  }

  /**
   * Knee pushup if the knee is clearly bent, or if at least two of three
   * independent cues agree: knee close to the floor at the top, knees not
   * moving with the body (pivot), knee well below the shoulder–ankle line.
   * Requiring two stops one noisy cue from rejecting a real pushup.
   */
  private looksLikeKneePushup(kneeAngle: number, pivot: number): boolean {
    const cfg = this.cfg;
    if (kneeAngle < cfg.minKneeAngle) return true;
    const votes =
      Number(this.topKneeH < cfg.minKneeHeight) +
      Number(pivot < cfg.minKneePivot) +
      Number(median(this.kneeDevs) < -cfg.maxKneeBelowLine);
    return votes >= 2;
  }

  /**
   * How much the knees move per unit of shoulder movement across the rep
   * (least-squares slope). Full pushup ≈ 0.3: the body pivots at the toes, so
   * the knees travel with you. Knee pushup ≈ 0: the knees stay on the floor.
   * Fitting all frames is robust to noise and smoothing lag.
   */
  private kneePivot(): number {
    const pts = this.heightPairs;
    if (pts.length < 3) return 0;
    const mx = avg(pts.map((q) => q[0]));
    const my = avg(pts.map((q) => q[1]));
    let cov = 0;
    let varX = 0;
    for (const [x, y] of pts) {
      cov += (x - mx) * (y - my);
      varX += (x - mx) ** 2;
    }
    if (varX / pts.length < 1e-4) return 0; // shoulders barely moved
    return cov / varX;
  }

  private handleLost(t: number, events: CounterEvent[], guidance: string | null) {
    if (this.lostSince === null) this.lostSince = t;
    const gap = t - this.lostSince;

    if (this.phase === "down" && gap > this.cfg.lostRepMs) {
      events.push({ type: "rejected", reason: "lost-tracking" });
      this.logAttempt({ result: "lost-tracking", lowestElbow: this.bottomElbow });
      this.phase = "ready";
      this.armed = false;
    }
    if (gap > this.cfg.lostResetMs && this.calibrated) this.resetCalibration();

    if (!this.calibrated) {
      this.phase = guidance ? "positioning" : "searching";
      this.guidance = guidance ?? SEARCH_MSG;
      this.calibrationProgress = 0;
      this.clearCalibrationSamples();
    } else if (this.phase !== "down") {
      this.guidance = guidance ?? "Lost you: keep your whole body in view";
    }
  }

  private resetFilters() {
    this.elbowF.reset();
    this.elbowWindow = [];
    this.shoulderHF.reset();
    this.kneeHF.reset();
    this.hipDevF.reset();
    this.kneeAngleF.reset();
    this.kneeDevF.reset();
    this.rawElbow = [];
  }

  private resetCalibration() {
    this.calibrated = false;
    this.topKneeSamples = [];
    this.clearCalibrationSamples();
    this.calibrationProgress = 0;
    this.armed = false;
    this.depth = 0;
    this.formIssue = null;
    this.resetFilters();
    if (this.phase === "down" || this.phase === "ready") this.phase = "positioning";
  }
}
