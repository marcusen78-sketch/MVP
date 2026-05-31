/**
 * One Euro Filter — Adaptive low-pass filter for real-time signal smoothing.
 *
 * Designed for human motion tracking: aggressively smooths when the signal
 * is stable (reduces jitter) but backs off when the signal changes rapidly
 * (preserves responsiveness and precision during intentional movement).
 *
 * Reference: Casiez, Roussel, Vogel — "1€ Filter: A Simple Speed-Based
 * Low-Pass Filter for Noisy Input in Interactive Systems" (CHI 2012)
 *
 * @param minCutoff  Minimum cutoff frequency (Hz). Lower = more smoothing
 *                   when still. Controls jitter reduction.
 * @param beta       Speed coefficient. Higher = faster reaction to movement.
 *                   Controls lag reduction.
 * @param dCutoff    Cutoff for the derivative filter. Usually 1.0.
 */

export class OneEuroFilter {
  private minCutoff: number;
  private beta: number;
  private dCutoff: number;

  private xPrev: number | null = null;
  private dxPrev: number = 0;
  private tPrev: number | null = null;

  constructor(minCutoff = 0.8, beta = 0.4, dCutoff = 1.0) {
    this.minCutoff = minCutoff;
    this.beta = beta;
    this.dCutoff = dCutoff;
  }

  private alpha(cutoff: number, dt: number): number {
    const tau = 1.0 / (2 * Math.PI * cutoff);
    return 1.0 / (1.0 + tau / dt);
  }

  filter(x: number, timestamp: number): number {
    if (this.tPrev === null || this.xPrev === null) {
      this.xPrev = x;
      this.tPrev = timestamp;
      this.dxPrev = 0;
      return x;
    }

    const dt = Math.max((timestamp - this.tPrev) / 1000, 1e-6); // seconds
    this.tPrev = timestamp;

    // Estimate derivative (speed) of the signal
    const dx = (x - this.xPrev) / dt;

    // Smooth the derivative with a fixed low-pass
    const aD = this.alpha(this.dCutoff, dt);
    const dxSmoothed = aD * dx + (1 - aD) * this.dxPrev;
    this.dxPrev = dxSmoothed;

    // Adaptive cutoff: higher speed → higher cutoff → less smoothing
    const cutoff = this.minCutoff + this.beta * Math.abs(dxSmoothed);

    // Smooth the actual signal
    const a = this.alpha(cutoff, dt);
    const xFiltered = a * x + (1 - a) * this.xPrev;
    this.xPrev = xFiltered;

    return xFiltered;
  }

  reset(): void {
    this.xPrev = null;
    this.dxPrev = 0;
    this.tPrev = null;
  }
}

/**
 * Manages a bank of One Euro Filters for 3D landmark tracking.
 * One filter per coordinate (x, y, z) per joint per hand.
 */
export class LandmarkFilterBank {
  private filters: OneEuroFilter[][][]; // [hand][joint][xyz]

  constructor(
    numHands: number,
    numJoints: number,
    minCutoff = 0.8,
    beta = 0.4,
    dCutoff = 1.0
  ) {
    this.filters = [];
    for (let h = 0; h < numHands; h++) {
      const handFilters: OneEuroFilter[][] = [];
      for (let j = 0; j < numJoints; j++) {
        handFilters.push([
          new OneEuroFilter(minCutoff, beta, dCutoff), // x
          new OneEuroFilter(minCutoff, beta, dCutoff), // y
          new OneEuroFilter(minCutoff, beta, dCutoff), // z
        ]);
      }
      this.filters.push(handFilters);
    }
  }

  /**
   * Filters a single landmark coordinate.
   * @returns Smoothed value
   */
  apply(
    handIdx: number,
    jointIdx: number,
    axis: 0 | 1 | 2,
    value: number,
    timestamp: number
  ): number {
    return this.filters[handIdx][jointIdx][axis].filter(value, timestamp);
  }

  /** Reset all filters for a hand (e.g. when hand is lost and re-detected) */
  resetHand(handIdx: number): void {
    for (const joint of this.filters[handIdx]) {
      for (const f of joint) {
        f.reset();
      }
    }
  }
}
