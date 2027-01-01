/**
 * Simulation tests for the rep counter. Each test synthesizes a stream of
 * MediaPipe-style landmarks for a person doing pushups in front of the camera
 * (with camera noise), feeds it through RepCounter, and checks the count.
 *
 * Run: npm run test:reps
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { RepCounter, type Landmark, type CounterEvent } from "../src/lib/repCounter";

const FRAME_W = 640;
const FRAME_H = 480;
const TOP = 1.4; // shoulders 1.4 shoulder-widths above the hands at lockout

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

type FrameOpts = {
  shoulderWidthPx?: number;
  noisePx?: number;
  shoulderVis?: number;
  wristOffsetY?: number; // px, moves the hands (for cheating tests)
  visible?: boolean;
};

class Sim {
  private t = 0;
  private readonly rand: () => number;
  readonly counter = new RepCounter();
  readonly events: CounterEvent[] = [];

  constructor(private readonly fps = 30, seed = 1) {
    this.rand = rng(seed);
  }

  private gauss(): number {
    const u = Math.max(this.rand(), 1e-9);
    const v = this.rand();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  }

  private frame(s: number, o: FrameOpts): Landmark[] | undefined {
    if (o.visible === false) return undefined;
    const W = o.shoulderWidthPx ?? 180;
    const n = o.noisePx ?? 3;
    const wristY = 420 + (o.wristOffsetY ?? 0);
    const shoulderY = 420 - s * W;
    const j = () => this.gauss() * n;
    const lm: Landmark[] = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, visibility: 0.9 }));
    const put = (i: number, x: number, y: number, vis = 0.95) => {
      lm[i] = { x: (x + j()) / FRAME_W, y: (y + j()) / FRAME_H, visibility: vis };
    };
    const sv = o.shoulderVis ?? 0.95;
    put(0, 320, shoulderY - 0.5 * W); // nose
    put(11, 320 - W / 2, shoulderY, sv);
    put(12, 320 + W / 2, shoulderY, sv);
    put(13, 320 - W * 0.65, (shoulderY + wristY) / 2);
    put(14, 320 + W * 0.65, (shoulderY + wristY) / 2);
    put(15, 320 - W * 0.6, wristY);
    put(16, 320 + W * 0.6, wristY);
    return lm;
  }

  private step(s: number, o: FrameOpts) {
    const evs = this.counter.update(this.frame(s, o), FRAME_W, FRAME_H, this.t);
    this.events.push(...evs);
    this.t += 1000 / this.fps;
  }

  hold(s: number, ms: number, o: FrameOpts = {}) {
    const frames = Math.round((ms / 1000) * this.fps);
    for (let i = 0; i < frames; i++) this.step(s, o);
    return this;
  }

  /** One rep: top → bottom → top over periodMs (cosine profile). */
  rep(periodMs: number, bottomRatio: number, o: FrameOpts = {}, optsAtBottom: FrameOpts = {}, bottomWindow = 0.2) {
    const frames = Math.max(2, Math.round((periodMs / 1000) * this.fps));
    const bottom = TOP * bottomRatio;
    for (let i = 0; i < frames; i++) {
      const u = i / frames;
      const s = bottom + ((TOP - bottom) * (1 + Math.cos(2 * Math.PI * u))) / 2;
      const nearBottom = Math.abs(u - 0.5) < bottomWindow;
      this.step(s, nearBottom ? { ...o, ...optsAtBottom } : o);
    }
    return this;
  }

  reps(n: number, periodMs: number, bottomRatio: number, o: FrameOpts = {}, atBottom: FrameOpts = {}, bottomWindow = 0.2) {
    for (let i = 0; i < n; i++) this.rep(periodMs, bottomRatio, o, atBottom, bottomWindow);
    return this;
  }

  /** Start: hold the top so the counter calibrates. */
  start(o: FrameOpts = {}) {
    return this.hold(TOP, 1500, o);
  }

  get count() {
    return this.counter.snapshot.count;
  }
  countOf(type: CounterEvent["type"]) {
    return this.events.filter((e) => e.type === type).length;
  }
}

test("calibrates after holding the top position", () => {
  const sim = new Sim().start();
  assert.equal(sim.countOf("calibrated"), 1);
  assert.equal(sim.counter.snapshot.phase, "ready");
});

test("counts 10 normal full reps", () => {
  const sim = new Sim().start().reps(10, 1500, 0.45).hold(TOP, 500);
  assert.equal(sim.count, 10);
});

test("counts 10 rushed but complete reps (0.5 s each)", () => {
  const sim = new Sim().start().reps(10, 500, 0.45).hold(TOP, 500);
  assert.equal(sim.count, 10);
});

test("counts very fast complete reps (0.4 s) on a slow phone (15 fps)", () => {
  const sim = new Sim(15).start().reps(10, 400, 0.45).hold(TOP, 500);
  assert.equal(sim.count, 10);
});

test("counts reps at 10 fps (CPU fallback)", () => {
  const sim = new Sim(10).start().reps(10, 800, 0.45).hold(TOP, 500);
  assert.equal(sim.count, 10);
});

test("counts reps that only just reach 90° elbows (bottom at 55%)", () => {
  const sim = new Sim().start().reps(8, 1200, 0.55).hold(TOP, 500);
  assert.equal(sim.count, 8);
});

test("does NOT count half reps, and cues 'go lower'", () => {
  const sim = new Sim().start().reps(10, 1000, 0.75).hold(TOP, 500);
  assert.equal(sim.count, 0);
  assert.ok(sim.countOf("shallow") >= 9, `expected shallow cues, got ${sim.countOf("shallow")}`);
});

test("mixed set: 5 full + 3 half + 2 full = 7", () => {
  const sim = new Sim().start().reps(5, 1200, 0.45).reps(3, 900, 0.75).reps(2, 1200, 0.45).hold(TOP, 500);
  assert.equal(sim.count, 7);
});

test("heavy jitter while holding the top counts nothing", () => {
  const sim = new Sim(30, 7).start().hold(TOP, 8000, { noisePx: 8 });
  assert.equal(sim.count, 0);
});

test("noisy camera still counts every full rep without double counting", () => {
  const sim = new Sim(30, 11).start({ noisePx: 6 }).reps(12, 1000, 0.45, { noisePx: 6 }).hold(TOP, 500, { noisePx: 6 });
  assert.equal(sim.count, 12);
});

test("shoulders half-hidden behind the head at the bottom still count", () => {
  const sim = new Sim().start().reps(6, 1200, 0.45, {}, { shoulderVis: 0.3 }).hold(TOP, 500);
  assert.equal(sim.count, 6);
});

test("a brief tracking dropout at the bottom (0.3 s) doesn't lose the rep", () => {
  // Dropout covers the middle 20% of each 1.5 s rep; the depth is seen before it.
  const sim = new Sim().start().reps(5, 1500, 0.45, {}, { visible: false }, 0.1).hold(TOP, 500);
  assert.equal(sim.count, 5);
});

test("a dropout hiding the whole bottom (0.6 s) still counts the rep", () => {
  // Dropout covers the middle 40% of each rep: the required depth is never seen,
  // but the body disappears and reappears close to it.
  const sim = new Sim().start().reps(5, 1500, 0.45, {}, { visible: false }, 0.2).hold(TOP, 500);
  assert.equal(sim.count, 5);
});

test("a dropout during a half rep does not invent a rep", () => {
  const sim = new Sim().start().reps(5, 1500, 0.78, {}, { visible: false }, 0.15).hold(TOP, 500);
  assert.equal(sim.count, 0);
});

test("a long tracking loss mid-rep cancels that rep only", () => {
  const sim = new Sim().start().reps(3, 1200, 0.45);
  sim.hold(TOP * 0.45, 300).hold(TOP * 0.45, 1500, { visible: false }).hold(TOP * 0.45, 300);
  sim.hold(TOP, 600).reps(3, 1200, 0.45).hold(TOP, 500);
  assert.equal(sim.count, 6);
  assert.equal(sim.events.filter((e) => e.type === "rejected" && e.reason === "lost-tracking").length, 1);
});

test("waving the hands toward the shoulders is not a pushup", () => {
  const sim = new Sim().start();
  // Shoulders stay put; the hands move up (shrinking the gap) and back.
  for (let i = 0; i < 6; i++) {
    for (let k = 0; k < 30; k++) {
      const u = k / 30;
      const lift = (200 * (1 - Math.cos(2 * Math.PI * u))) / 2; // up to 200 px
      sim.hold(TOP, 1000 / 30, { wristOffsetY: -lift });
    }
  }
  sim.hold(TOP, 500);
  assert.equal(sim.count, 0);
});

test("moving the phone closer mid-set (30% bigger) keeps counting", () => {
  const sim = new Sim().start().reps(4, 1200, 0.45).reps(4, 1200, 0.45, { shoulderWidthPx: 234 }).hold(TOP, 500, { shoulderWidthPx: 234 });
  assert.equal(sim.count, 8);
});

test("slightly soft lockouts (90% of top) still count", () => {
  const sim = new Sim().start();
  for (let i = 0; i < 6; i++) {
    // Go down to 45% and only come back to ~91% of the top.
    const frames = 36;
    for (let k = 0; k < frames; k++) {
      const u = k / frames;
      const hi = TOP * 0.91;
      const lo = TOP * 0.45;
      const s = lo + ((hi - lo) * (1 + Math.cos(2 * Math.PI * u))) / 2;
      sim.hold(s, 1000 / 30);
    }
  }
  sim.hold(TOP * 0.91, 500);
  assert.equal(sim.count, 6);
});

test("starting reps without holding still doesn't count until calibrated", () => {
  const sim = new Sim().reps(3, 1000, 0.45); // never holds the top
  assert.equal(sim.count, 0);
  sim.start().reps(3, 1000, 0.45).hold(TOP, 500);
  assert.equal(sim.count, 3);
});

test("reset clears the count and asks for calibration again", () => {
  const sim = new Sim().start().reps(3, 1000, 0.45).hold(TOP, 300);
  assert.equal(sim.count, 3);
  sim.counter.reset();
  assert.equal(sim.count, 0);
  sim.reps(2, 1000, 0.45);
  assert.equal(sim.count, 0);
  sim.start().reps(2, 1000, 0.45).hold(TOP, 300);
  assert.equal(sim.count, 2);
});
