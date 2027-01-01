/**
 * One Euro filter (Casiez et al., 2012): smooths a noisy signal with very
 * little lag. It smooths heavily when the value is steady (killing landmark
 * jitter) and lightly when it moves fast (so quick reps aren't flattened).
 */
function smoothingFactor(dtSeconds: number, cutoffHz: number): number {
  const tau = 1 / (2 * Math.PI * cutoffHz);
  return 1 / (1 + tau / dtSeconds);
}

export class OneEuroFilter {
  private value: number | null = null;
  private derivative = 0;
  private lastTimeMs: number | null = null;

  constructor(
    private readonly minCutoffHz = 2.0,
    private readonly beta = 1.0,
    private readonly derivativeCutoffHz = 1.0,
  ) {}

  filter(raw: number, timeMs: number): number {
    if (this.value === null || this.lastTimeMs === null) {
      this.value = raw;
      this.derivative = 0;
      this.lastTimeMs = timeMs;
      return raw;
    }

    const dt = Math.max((timeMs - this.lastTimeMs) / 1000, 1e-3);
    this.lastTimeMs = timeMs;

    const rawDerivative = (raw - this.value) / dt;
    const aD = smoothingFactor(dt, this.derivativeCutoffHz);
    this.derivative = aD * rawDerivative + (1 - aD) * this.derivative;

    const cutoff = this.minCutoffHz + this.beta * Math.abs(this.derivative);
    const a = smoothingFactor(dt, cutoff);
    this.value = a * raw + (1 - a) * this.value;
    return this.value;
  }

  reset(): void {
    this.value = null;
    this.derivative = 0;
    this.lastTimeMs = null;
  }
}
