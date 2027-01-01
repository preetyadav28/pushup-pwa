/**
 * Side-view simulation tests for the rep counter.
 *
 * A jointed stick figure with real limb lengths (cm) is posed for each frame:
 * the elbow angle drives the rep; the shoulder is solved so the body pivots at
 * the toes (full pushup) or at the knees (knee pushup); hips can sag or pike.
 * The figure is projected into a 640×480 landscape frame with camera noise,
 * fed to RepCounter, and the count checked.
 *
 * Run: npm run test:reps
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { RepCounter, type Landmark, type CounterEvent } from "../src/lib/repCounter";

type V = { x: number; y: number };

const UPPER_ARM = 31;
const FOREARM = 29;
const TORSO = 52;
const THIGH = 45;
const SHIN = 45;

function circleIntersect(c1: V, r1: number, c2: V, r2: number): [V, V] | null {
  const dx = c2.x - c1.x;
  const dy = c2.y - c1.y;
  const d = Math.hypot(dx, dy);
  if (d > r1 + r2 || d < Math.abs(r1 - r2) || d === 0) return null;
  const a = (r1 * r1 - r2 * r2 + d * d) / (2 * d);
  const h = Math.sqrt(Math.max(0, r1 * r1 - a * a));
  const mx = c1.x + (a * dx) / d;
  const my = c1.y + (a * dy) / d;
  return [
    { x: mx + (h * dy) / d, y: my - (h * dx) / d },
    { x: mx - (h * dy) / d, y: my + (h * dx) / d },
  ];
}

type Mode = "full" | "knees-flat" | "knees-raised";
type PoseOpts = {
  mode?: Mode;
  hipOffset?: number; // cm, + pike (up), − sag (down)
};

/** World pose (cm, y up, facing +x, hands at the origin) for an elbow angle. */
function pose(elbowDeg: number, o: PoseOpts = {}) {
  const mode = o.mode ?? "full";
  const W: V = { x: 0, y: 0 };
  const th = (elbowDeg * Math.PI) / 180;
  const d = Math.sqrt(UPPER_ARM ** 2 + FOREARM ** 2 - 2 * UPPER_ARM * FOREARM * Math.cos(th));

  const pivot: V = mode === "full" ? { x: -138, y: 8 } : { x: -88, y: 5 };
  const radius = mode === "full" ? TORSO + THIGH + SHIN : TORSO + THIGH;
  const sol = circleIntersect(W, d, pivot, radius);
  if (!sol) throw new Error(`no shoulder solution for ${elbowDeg}°`);
  const S = sol[0].y > sol[1].y ? sol[0] : sol[1];

  const elbowSol = circleIntersect(S, UPPER_ARM, W, FOREARM);
  if (!elbowSol) throw new Error("no elbow solution");
  const E = elbowSol[0].x < elbowSol[1].x ? elbowSol[0] : elbowSol[1]; // points toward the feet

  const along = (a: V, b: V, dist: number): V => {
    const l = Math.hypot(b.x - a.x, b.y - a.y);
    return { x: a.x + ((b.x - a.x) * dist) / l, y: a.y + ((b.y - a.y) * dist) / l };
  };
  // Unit normal to the body line pointing up (away from the floor).
  const bx = pivot.x - S.x;
  const by = pivot.y - S.y;
  const bl = Math.hypot(bx, by);
  let nx = -by / bl;
  let ny = bx / bl;
  if (ny < 0) {
    nx = -nx;
    ny = -ny;
  }
  const off = o.hipOffset ?? 0;
  const Hline = along(S, pivot, TORSO);
  const H: V = { x: Hline.x + nx * off, y: Hline.y + ny * off };

  let K: V;
  let A: V;
  if (mode === "full") {
    K = along(H, pivot, THIGH);
    A = pivot;
  } else {
    K = pivot;
    A = mode === "knees-flat" ? { x: K.x - SHIN, y: 7 } : { x: K.x - 30, y: 32 };
  }
  const toe: V = mode === "knees-raised" ? { x: A.x - 4, y: A.y + 4 } : { x: A.x + 4, y: 0 };
  const heel: V = { x: A.x - 5, y: A.y + 2 };
  const nose: V = { x: S.x + 14, y: S.y + 8 };
  return { S, E, W, H, K, A, toe, heel, nose };
}

type FrameOpts = PoseOpts & {
  noisePx?: number;
  scale?: number; // px per cm
  facing?: "right" | "left";
  rotated?: boolean; // sideways phone with rotation locked: portrait frame, body upright
  uprightInLandscape?: boolean; // person genuinely upright (wall pushups) in a landscape frame
  visible?: boolean;
  wristShiftPx?: number;
};

function rng(seed: number) {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class Sim {
  private t = 0;
  private readonly rand: () => number;
  readonly counter = new RepCounter();
  readonly events: CounterEvent[] = [];

  constructor(
    private readonly fps = 30,
    seed = 1,
  ) {
    this.rand = rng(seed);
  }

  private gauss() {
    const u = Math.max(this.rand(), 1e-9);
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * this.rand());
  }

  private frame(elbow: number, o: FrameOpts) {
    const rotated = o.rotated ?? false;
    const width = rotated ? 480 : 640;
    const height = rotated ? 640 : 480;
    if (o.visible === false) return { lm: undefined, width, height };

    const p = pose(elbow, o);
    const scale = o.scale ?? 2.7;
    const noise = o.noisePx ?? 3;
    const project = (v: V, far = false) => {
      let x = 470 + v.x * scale + (far ? 2 : 0);
      let y = 400 - v.y * scale + (far ? -2 : 0);
      if ((o.facing ?? "right") === "left") x = 640 - x;
      if (v === p.W) x += o.wristShiftPx ?? 0;
      if (rotated) [x, y] = [480 - y, x]; // rotate 90° into a portrait frame
      if (o.uprightInLandscape) [x, y] = [320 - (y - 240) * 0.62, 240 + (x - 320) * 0.62];
      return { x: (x + this.gauss() * noise) / width, y: (y + this.gauss() * noise) / height };
    };

    const lm: Landmark[] = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, visibility: 0.1 }));
    const put = (near: number, far: number, v: V) => {
      lm[near] = { ...project(v), visibility: 0.95 };
      lm[far] = { ...project(v, true), visibility: 0.35 }; // far side, partly hidden
    };
    // Facing right, the camera sees the body's left side.
    put(11, 12, p.S);
    put(13, 14, p.E);
    put(15, 16, p.W);
    put(23, 24, p.H);
    put(25, 26, p.K);
    put(27, 28, p.A);
    put(29, 30, p.heel);
    put(31, 32, p.toe);
    lm[0] = { ...project(p.nose), visibility: 0.95 };
    return { lm, width, height };
  }

  private step(elbow: number, o: FrameOpts) {
    const f = this.frame(elbow, o);
    this.events.push(...this.counter.update(f.lm, f.width, f.height, this.t));
    this.t += 1000 / this.fps;
  }

  hold(elbow: number, ms: number, o: FrameOpts = {}) {
    const n = Math.round((ms / 1000) * this.fps);
    for (let i = 0; i < n; i++) this.step(elbow, o);
    return this;
  }

  /** One rep: top (172°) → bottom → top over periodMs. */
  rep(periodMs: number, bottom: number, o: FrameOpts = {}, atBottom: FrameOpts = {}, top = 172) {
    const n = Math.max(2, Math.round((periodMs / 1000) * this.fps));
    for (let i = 0; i < n; i++) {
      const u = i / n;
      const e = bottom + ((top - bottom) * (1 + Math.cos(2 * Math.PI * u))) / 2;
      this.step(e, Math.abs(u - 0.5) < 0.15 ? { ...o, ...atBottom } : o);
    }
    return this;
  }

  reps(n: number, periodMs: number, bottom: number, o: FrameOpts = {}, atBottom: FrameOpts = {}) {
    for (let i = 0; i < n; i++) this.rep(periodMs, bottom, o, atBottom);
    return this;
  }

  start(o: FrameOpts = {}) {
    return this.hold(172, 1500, o);
  }

  get count() {
    return this.counter.snapshot.count;
  }
  rejected(reason: string) {
    return this.events.filter((e) => e.type === "rejected" && e.reason === reason).length;
  }
  countOf(type: CounterEvent["type"]) {
    return this.events.filter((e) => e.type === type).length;
  }
}

const TOP = 172;

// --- Basics -----------------------------------------------------------------

test("calibrates after holding the top of a proper plank", () => {
  const sim = new Sim().start();
  assert.equal(sim.countOf("calibrated"), 1);
  assert.equal(sim.counter.snapshot.phase, "ready");
});

test("counts 10 full pushups", () => {
  const sim = new Sim().start().reps(10, 1500, 65).hold(TOP, 500);
  assert.equal(sim.count, 10);
});

test("counts rushed but complete pushups (0.5 s each)", () => {
  const sim = new Sim().start().reps(10, 500, 65).hold(TOP, 500);
  assert.equal(sim.count, 10);
});

test("counts very fast full pushups (0.45 s) at 15 fps", () => {
  const sim = new Sim(15).start().reps(10, 450, 65).hold(TOP, 500);
  assert.equal(sim.count, 10);
});

test("counts full pushups at 10 fps", () => {
  const sim = new Sim(10).start().reps(10, 900, 65).hold(TOP, 500);
  assert.equal(sim.count, 10);
});

test("counts pushups that reach exactly 90° elbows", () => {
  const sim = new Sim().start().reps(8, 1200, 88).hold(TOP, 500);
  assert.equal(sim.count, 8);
});

test("counts when filmed facing the other way", () => {
  const sim = new Sim().start({ facing: "left" }).reps(6, 1200, 65, { facing: "left" }).hold(TOP, 500, { facing: "left" });
  assert.equal(sim.count, 6);
});

// --- Lockout ----------------------------------------------------------------

test("arms that read only 150° when straight still count (relative lockout)", () => {
  const sim = new Sim().hold(150, 1500);
  assert.equal(sim.countOf("calibrated"), 1);
  for (let i = 0; i < 6; i++) sim.rep(1200, 65, {}, {}, 150);
  sim.hold(150, 500);
  assert.equal(sim.count, 6);
});

test("coming only partway up between reps gives a lockout cue, not a count", () => {
  const sim = new Sim().start();
  // Down to 65°, then up to only ~135° and back down, several times.
  for (let i = 0; i < 4; i++) sim.rep(1200, 65, {}, {}, 135);
  assert.equal(sim.count, 0);
  assert.ok(sim.countOf("no-lockout") >= 3, `no-lockout cues: ${sim.countOf("no-lockout")}`);
  // Locking out completes the rep already in progress (it did reach 65°),
  // then two more full reps.
  sim.hold(TOP, 400).reps(2, 1200, 65).hold(TOP, 400);
  assert.equal(sim.count, 3);
});

test("attempt log records counted, shallow and knee attempts", () => {
  const knees = { mode: "knees-flat" as const };
  const sim = new Sim().start().reps(2, 1200, 65).reps(1, 1000, 115).hold(TOP, 600, knees).reps(1, 1200, 65, knees).hold(TOP, 500, knees);
  const results = sim.counter.attempts.map((a) => a.result);
  assert.deepEqual(results.filter((r) => r === "counted").length, 2);
  assert.ok(results.includes("shallow"), JSON.stringify(results));
  assert.ok(results.includes("knees"), JSON.stringify(results));
  const shallow = sim.counter.attempts.find((a) => a.result === "shallow");
  assert.ok(shallow && shallow.lowestElbow > 105 && shallow.lowestElbow < 125, JSON.stringify(shallow));
});

// --- Depth ------------------------------------------------------------------

test("half pushups (elbows ~115°) don't count and cue 'go lower'", () => {
  const sim = new Sim().start().reps(8, 1000, 115).hold(TOP, 500);
  assert.equal(sim.count, 0);
  assert.ok(sim.countOf("shallow") >= 7, `shallow cues: ${sim.countOf("shallow")}`);
});

test("mixed: 4 full + 3 half + 3 full = 7", () => {
  const sim = new Sim().start().reps(4, 1200, 65).reps(3, 1000, 115).reps(3, 1200, 65).hold(TOP, 500);
  assert.equal(sim.count, 7);
});

// --- Knee pushups -------------------------------------------------------------

test("knee pushups (shins flat) never start counting", () => {
  const knees = { mode: "knees-flat" as const };
  const sim = new Sim().hold(TOP, 2000, knees).reps(8, 1200, 65, knees).hold(TOP, 500, knees);
  assert.equal(sim.count, 0);
  assert.equal(sim.countOf("calibrated"), 0);
});

test("switching to knee pushups (shins flat) mid-set: those reps are rejected", () => {
  const knees = { mode: "knees-flat" as const };
  const sim = new Sim().start().reps(3, 1200, 65).reps(5, 1200, 65, knees).hold(TOP, 500, knees);
  assert.equal(sim.count, 3);
  assert.ok(sim.rejected("knees") >= 4, `knees rejections: ${sim.rejected("knees")}`);
});

test("switching to knee pushups (feet raised) mid-set: those reps are rejected", () => {
  const knees = { mode: "knees-raised" as const };
  const sim = new Sim().start().reps(3, 1200, 65).reps(5, 1200, 65, knees).hold(TOP, 500, knees);
  assert.equal(sim.count, 3);
});

// --- Body line ----------------------------------------------------------------

test("sagging hips are rejected", () => {
  const sag = { hipOffset: -16 };
  const sim = new Sim().start().reps(2, 1200, 65).reps(5, 1200, 65, sag).hold(TOP, 500);
  assert.equal(sim.count, 2);
  assert.ok(sim.rejected("hips-sagging") >= 4, `sag rejections: ${sim.rejected("hips-sagging")}`);
});

test("piked hips are rejected", () => {
  const pike = { hipOffset: 22 };
  const sim = new Sim().start().reps(2, 1200, 65).reps(5, 1200, 65, pike).hold(TOP, 500);
  assert.equal(sim.count, 2);
  assert.ok(sim.rejected("hips-piking") >= 4, `pike rejections: ${sim.rejected("hips-piking")}`);
});

test("small natural hip movement (±4 cm) still counts", () => {
  const sim = new Sim().start().reps(3, 1200, 65, { hipOffset: 4 }).reps(3, 1200, 65, { hipOffset: -4 }).hold(TOP, 500);
  assert.equal(sim.count, 6);
});

test("starting in a sagging plank doesn't calibrate", () => {
  const sim = new Sim().hold(TOP, 2000, { hipOffset: -18 });
  assert.equal(sim.countOf("calibrated"), 0);
  assert.match(sim.counter.snapshot.guidance, /hips/i);
});

// --- Cheating / framing ---------------------------------------------------------

test("sideways phone with screen rotation locked (image arrives rotated) still counts", () => {
  const rot = { rotated: true };
  const sim = new Sim().start(rot).reps(6, 1200, 65, rot).hold(TOP, 500, rot);
  assert.equal(sim.count, 6);
});

test("rotated image: knee pushups are still rejected", () => {
  const rot = { rotated: true };
  const knees = { rotated: true, mode: "knees-flat" as const };
  const sim = new Sim().start(rot).reps(2, 1200, 65, rot).hold(TOP, 600, knees).reps(4, 1200, 65, knees).hold(TOP, 500, knees);
  assert.equal(sim.count, 2);
});

test("rotated image + motion sensor says phone is upright = wall pushup, never counts", () => {
  const rot = { rotated: true };
  const sim = new Sim();
  sim.counter.setDeviceOrientation("portrait");
  sim.hold(TOP, 2000, rot).reps(5, 1200, 65, rot).hold(TOP, 500, rot);
  assert.equal(sim.count, 0);
});

test("rotated image + motion sensor says phone is sideways = floor pushup, counts", () => {
  const rot = { rotated: true };
  const sim = new Sim();
  sim.counter.setDeviceOrientation("landscape");
  sim.start(rot).reps(5, 1200, 65, rot).hold(TOP, 500, rot);
  assert.equal(sim.count, 5);
});

test("tracking stats count lost frames after setup", () => {
  const sim = new Sim().start().reps(2, 1200, 65).hold(TOP, 1000, { visible: false }).hold(TOP, 500);
  const { frames, lost } = sim.counter.trackingStats;
  assert.ok(frames > 100 && lost >= 28 && lost <= 32, JSON.stringify({ frames, lost }));
});

test("upright body in a landscape frame (wall pushups) never counts", () => {
  const up = { uprightInLandscape: true };
  const sim = new Sim().hold(TOP, 2000, up).reps(6, 1200, 65, up).hold(TOP, 500, up);
  assert.equal(sim.count, 0);
});

test("no orange form warning while not in pushup position", () => {
  const up = { uprightInLandscape: true, mode: "knees-flat" as const };
  const sim = new Sim().hold(TOP, 1500, up);
  assert.equal(sim.counter.snapshot.formIssue, null);
});

test("sliding the hands during a rep is rejected", () => {
  const sim = new Sim().start().reps(2, 1200, 65).rep(1200, 65, {}, { wristShiftPx: 90 }).hold(TOP, 500);
  assert.equal(sim.count, 2);
  assert.equal(sim.rejected("hands-moved"), 1);
});

test("heavy jitter while holding the top counts nothing", () => {
  const sim = new Sim(30, 5).start().hold(TOP, 8000, { noisePx: 7 });
  assert.equal(sim.count, 0);
});

test("noisy camera: every full rep counted once", () => {
  const n = { noisePx: 6 };
  const sim = new Sim(30, 9).start(n).reps(12, 1000, 65, n).hold(TOP, 500, n);
  assert.equal(sim.count, 12);
});

test("a long tracking loss mid-rep cancels only that rep", () => {
  const sim = new Sim().start().reps(3, 1200, 65);
  sim.hold(70, 300).hold(70, 1500, { visible: false }).hold(70, 300);
  sim.hold(TOP, 600).reps(3, 1200, 65).hold(TOP, 500);
  assert.equal(sim.count, 6);
  assert.equal(sim.rejected("lost-tracking"), 1);
});

test("moving the phone closer mid-set keeps counting", () => {
  const sim = new Sim().start().reps(4, 1200, 65).reps(4, 1200, 65, { scale: 3.2 }).hold(TOP, 500, { scale: 3.2 });
  assert.equal(sim.count, 8);
});

test("reset clears the count and asks for the top hold again", () => {
  const sim = new Sim().start().reps(3, 1000, 65).hold(TOP, 300);
  assert.equal(sim.count, 3);
  sim.counter.reset();
  sim.reps(2, 1000, 65);
  assert.equal(sim.count, 0);
  sim.start().reps(2, 1000, 65).hold(TOP, 300);
  assert.equal(sim.count, 2);
});
