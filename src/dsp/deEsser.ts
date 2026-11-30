import type { AudioProcessor, BiquadCoeffs, ProcessContext } from './pipeline';

export const DEESSER_MIN_FREQ_HZ = 3000;
export const DEESSER_MAX_FREQ_HZ = 12000;
export const DEESSER_STEP_FREQ_HZ = 100;
export const DEESSER_MIN_THRESH_DB = -50;
export const DEESSER_MAX_THRESH_DB = 0;
export const DEESSER_STEP_THRESH_DB = 1;
export const DEESSER_MAX_REDUCTION_DB = 18;

export function clampDeEsserFreqHz(hz: number): number {
  if (!Number.isFinite(hz)) return 6500;
  const clamped = Math.max(DEESSER_MIN_FREQ_HZ, Math.min(DEESSER_MAX_FREQ_HZ, hz));
  return Math.round(clamped / DEESSER_STEP_FREQ_HZ) * DEESSER_STEP_FREQ_HZ;
}

export function clampDeEsserThresholdDb(db: number): number {
  if (!Number.isFinite(db)) return -24;
  const clamped = Math.max(DEESSER_MIN_THRESH_DB, Math.min(DEESSER_MAX_THRESH_DB, db));
  return Math.round(clamped * 10) / 10;
}

export function calcBandpassCoeffs(freqHz: number, q: number, sampleRate: number): BiquadCoeffs {
  const sr = Math.max(8000, sampleRate);
  const safeFreq = Math.max(200, Math.min(sr * 0.45, freqHz));
  const w0 = (2 * Math.PI * safeFreq) / sr;
  const cosW0 = Math.cos(w0);
  const sinW0 = Math.sin(w0);
  const alpha = sinW0 / (2 * Math.max(0.3, q));
  const a0 = 1 + alpha;
  return {
    b0: alpha / a0,
    b1: 0,
    b2: -alpha / a0,
    a1: (-2 * cosW0) / a0,
    a2: (1 - alpha) / a0,
  };
}

class BiquadFilterState {
  private x1 = 0;
  private x2 = 0;
  private y1 = 0;
  private y2 = 0;

  processSample(x0: number, b0: number, b1: number, b2: number, a1: number, a2: number): number {
    const y0 = b0 * x0 + b1 * this.x1 + b2 * this.x2 - a1 * this.y1 - a2 * this.y2;
    this.x2 = this.x1;
    this.x1 = x0;
    this.y2 = this.y1;
    this.y1 = y0;
    return y0;
  }

  reset(): void {
    this.x1 = 0;
    this.x2 = 0;
    this.y1 = 0;
    this.y2 = 0;
  }
}

/**
 * SSL-Style Sibilance De-Esser:
 * - Bandpass sidechain detector tuned to `freqHz` (3.0–12.0 kHz, Q=2.2)
 * - Fast vocal-sibilant envelope detector (1 ms attack, 45 ms release)
 * - Soft-knee threshold detector (-50..0 dBFS) driving a dynamic peaking notch (Q=1.6)
 *   centered at `freqHz` so harsh sibilance is tamed without dulling vocal body.
 */
export class SslDeEsserProcessor implements AudioProcessor {
  readonly name = 'SslDeEsser';
  enabled = true;
  private freqHz = 6500;
  private thresholdDb = -24;
  private readonly sidechainFilter = new BiquadFilterState();
  private readonly dynamicNotchFilter = new BiquadFilterState();
  private envDb = -96;
  private smoothGrDb = 0;

  constructor(freqHz = 6500, thresholdDb = -24, enabled = true) {
    this.setParams(freqHz, thresholdDb);
    this.enabled = enabled;
  }

  setParams(freqHz: number, thresholdDb: number): void {
    this.freqHz = clampDeEsserFreqHz(freqHz);
    this.thresholdDb = clampDeEsserThresholdDb(thresholdDb);
  }

  process(buffer: Float32Array, ctx: ProcessContext): Float32Array {
    if (!this.enabled) {
      ctx.deEsserGainReductionDb = 0;
      ctx.deEsserSidechainDb = -96;
      return buffer;
    }

    const sr = Math.max(8000, ctx.sampleRate);
    const scCoeffs = calcBandpassCoeffs(this.freqHz, 2.2, sr);

    const safeCutFreq = Math.max(200, Math.min(sr * 0.45, this.freqHz));
    const w0 = (2 * Math.PI * safeCutFreq) / sr;
    const cosW0 = Math.cos(w0);
    const sinW0 = Math.sin(w0);
    const cutQ = 1.6;
    const cutAlpha = sinW0 / (2 * cutQ);

    const envAttackCoeff = Math.exp(-1 / Math.max(1, sr * 0.001));
    const envReleaseCoeff = Math.exp(-1 / Math.max(1, sr * 0.045));
    const grAttackCoeff = Math.exp(-1 / Math.max(1, sr * 0.0015));
    const grReleaseCoeff = Math.exp(-1 / Math.max(1, sr * 0.055));

    const kneeWidthDb = 3.0;
    const halfKnee = kneeWidthDb / 2;
    const ratioSlope = 0.82; // ~5.5:1 sibilance attenuation slope

    const out = new Float32Array(buffer.length);
    let maxGrDb = 0;
    let peakScDb = -96;

    for (let i = 0; i < buffer.length; i++) {
      const x = buffer[i];
      const scSample = this.sidechainFilter.processSample(
        x,
        scCoeffs.b0,
        scCoeffs.b1,
        scCoeffs.b2,
        scCoeffs.a1,
        scCoeffs.a2
      );
      const absSc = Math.abs(scSample);
      const scDb = absSc > 1e-5 ? 20 * Math.log10(absSc) : -96;

      if (scDb > this.envDb) {
        this.envDb = scDb + (this.envDb - scDb) * envAttackCoeff;
      } else {
        this.envDb = scDb + (this.envDb - scDb) * envReleaseCoeff;
      }
      if (this.envDb > peakScDb) {
        peakScDb = this.envDb;
      }

      const overDb = this.envDb - this.thresholdDb;
      let targetGrDb = 0;
      if (overDb > halfKnee) {
        targetGrDb = overDb * ratioSlope;
      } else if (overDb > -halfKnee) {
        const delta = overDb + halfKnee;
        targetGrDb = (ratioSlope * delta * delta) / (2 * kneeWidthDb);
      }
      targetGrDb = Math.min(DEESSER_MAX_REDUCTION_DB, Math.max(0, targetGrDb));

      if (targetGrDb > this.smoothGrDb) {
        this.smoothGrDb = targetGrDb + (this.smoothGrDb - targetGrDb) * grAttackCoeff;
      } else {
        this.smoothGrDb = targetGrDb + (this.smoothGrDb - targetGrDb) * grReleaseCoeff;
      }

      if (this.smoothGrDb > maxGrDb) {
        maxGrDb = this.smoothGrDb;
      }

      const appliedDb = this.smoothGrDb > 0.02 ? -this.smoothGrDb : 0;
      const A = appliedDb === 0 ? 1 : Math.pow(10, appliedDb / 40);
      const alphaMulA = cutAlpha * A;
      const alphaDivA = cutAlpha / A;
      const a0 = 1 + alphaDivA;
      const b0 = (1 + alphaMulA) / a0;
      const b1 = (-2 * cosW0) / a0;
      const b2 = (1 - alphaMulA) / a0;
      const a1 = b1;
      const a2 = (1 - alphaDivA) / a0;

      out[i] = this.dynamicNotchFilter.processSample(x, b0, b1, b2, a1, a2);
    }

    ctx.deEsserGainReductionDb = Number(maxGrDb.toFixed(2));
    ctx.deEsserSidechainDb = Number(Math.max(-96, Math.min(0, peakScDb)).toFixed(1));
    return out;
  }

  reset(): void {
    this.sidechainFilter.reset();
    this.dynamicNotchFilter.reset();
    this.envDb = -96;
    this.smoothGrDb = 0;
  }
}
