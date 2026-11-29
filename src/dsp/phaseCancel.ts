import type { PhaseCancelMode, VadState } from '../types/audio';

export const PHASE_PRINT_SIZE = 1024;
export const PHASE_PRINT_FRAMES = 16;

export interface PhaseCancelStepResult {
  output: Float32Array;
  invertedWave: Float32Array;
  cancelDb: number;
}

/**
 * Generates an on-demand phase-inverted (-1.0x) cancellation waveform from either:
 * 1) an explicit user-captured room noise print ('noise-print'), or
 * 2) an adaptive background profile learned only when speech is absent ('adaptive').
 *
 * Strictly inactive (zero processing, zero inverted wave) unless `enabled` is true.
 */
export class PhaseCancelProcessor {
  enabled = false;
  mode: PhaseCancelMode = 'adaptive';
  mix = 1.0; // 0..1.5
  shiftSamples = 0; // -8..+8

  readonly printBuffer = new Float32Array(PHASE_PRINT_SIZE);
  readonly lastInvertedWave = new Float32Array(PHASE_PRINT_SIZE);
  private adaptivePrint = new Float32Array(PHASE_PRINT_SIZE);
  private adaptiveInitialized = false;
  private readCursor = 0;
  private adaptiveCursor = 0;

  private capturing = false;
  private captureFramesLeft = 0;
  private captureAccum = new Float32Array(PHASE_PRINT_SIZE);
  private captureSampleCounts = new Uint16Array(PHASE_PRINT_SIZE);
  private captureCursor = 0;
  public printReady = false;

  setConfig(opts: {
    enabled?: boolean;
    mode?: PhaseCancelMode;
    mix?: number;
    shiftSamples?: number;
  }): void {
    if (typeof opts.enabled === 'boolean') this.enabled = opts.enabled;
    if (opts.mode) this.mode = opts.mode;
    if (typeof opts.mix === 'number' && Number.isFinite(opts.mix)) {
      this.mix = Math.max(0, Math.min(1.5, opts.mix));
    }
    if (typeof opts.shiftSamples === 'number' && Number.isFinite(opts.shiftSamples)) {
      this.shiftSamples = Math.max(-8, Math.min(8, Math.round(opts.shiftSamples)));
    }
  }

  armNoisePrintCapture(frames = PHASE_PRINT_FRAMES): void {
    this.capturing = true;
    this.captureFramesLeft = Math.max(4, frames);
    this.captureAccum.fill(0);
    this.captureSampleCounts.fill(0);
    this.captureCursor = 0;
  }

  isCapturing(): boolean {
    return this.capturing;
  }

  getCaptureProgress(): number {
    if (!this.capturing) return this.printReady ? 1 : 0;
    return Math.max(0, Math.min(1, 1 - this.captureFramesLeft / PHASE_PRINT_FRAMES));
  }

  clearNoisePrint(): void {
    this.capturing = false;
    this.captureFramesLeft = 0;
    this.printReady = false;
    this.printBuffer.fill(0);
    this.adaptivePrint.fill(0);
    this.adaptiveInitialized = false;
    this.lastInvertedWave.fill(0);
  }

  /**
   * Aligns phase offset via cross-correlation peak against active buffer when lock starts or advances.
   */
  private feedNoisePrintCapture(input: Float32Array): boolean {
    if (!this.capturing) return false;
    for (let i = 0; i < input.length; i++) {
      this.captureAccum[this.captureCursor] += input[i];
      this.captureSampleCounts[this.captureCursor] += 1;
      this.captureCursor = (this.captureCursor + 1) % PHASE_PRINT_SIZE;
    }
    this.captureFramesLeft -= 1;
    if (this.captureFramesLeft <= 0) {
      for (let i = 0; i < PHASE_PRINT_SIZE; i++) {
        const count = this.captureSampleCounts[i];
        this.printBuffer[i] = count > 0 ? this.captureAccum[i] / count : 0;
      }
      this.capturing = false;
      this.printReady = true;
      return true;
    }
    return false;
  }

  processBlock(input: Float32Array, vadState: VadState = 'NOISE'): PhaseCancelStepResult & {
    justFinishedCapture: boolean;
  } {
    const justFinishedCapture = this.feedNoisePrintCapture(input);

    // Update adaptive background buffer only on non-speech frames when not capturing
    if (!this.capturing && vadState !== 'SPEECH' && vadState !== 'OVERLOAD') {
      const alpha = this.adaptiveInitialized ? 0.12 : 1.0;
      for (let i = 0; i < input.length; i++) {
        const idx = (this.adaptiveCursor + i) % PHASE_PRINT_SIZE;
        this.adaptivePrint[idx] = this.adaptivePrint[idx] * (1 - alpha) + input[i] * alpha;
      }
      this.adaptiveInitialized = true;
    }

    if (!this.enabled || this.mix <= 0.005) {
      this.lastInvertedWave.fill(0);
      this.readCursor = (this.readCursor + input.length) % PHASE_PRINT_SIZE;
      this.adaptiveCursor = (this.adaptiveCursor + input.length) % PHASE_PRINT_SIZE;
      return {
        output: input,
        invertedWave: new Float32Array(input.length),
        cancelDb: 0,
        justFinishedCapture,
      };
    }

    const useManualPrint = this.mode === 'noise-print' && this.printReady;
    const reference = useManualPrint ? this.printBuffer : this.adaptivePrint;
    const cursorBase = useManualPrint ? this.readCursor : this.adaptiveCursor;

    // Estimate optimal phase-correlation offset if adaptive or manual print is locked
    const bestLag = findBestCorrelationLag(input, reference, cursorBase, this.shiftSamples);

    const out = new Float32Array(input.length);
    const inv = new Float32Array(input.length);
    let inEnergy = 0;
    let outEnergy = 0;

    for (let i = 0; i < input.length; i++) {
      const refIdx = (cursorBase + i + bestLag + PHASE_PRINT_SIZE * 4) % PHASE_PRINT_SIZE;
      const invertedSample = -reference[refIdx] * this.mix;
      const cancelled = input[i] + invertedSample;
      inv[i] = invertedSample;
      out[i] = cancelled;
      this.lastInvertedWave[i % PHASE_PRINT_SIZE] = invertedSample;
      inEnergy += input[i] * input[i];
      outEnergy += cancelled * cancelled;
    }

    this.readCursor = (this.readCursor + input.length) % PHASE_PRINT_SIZE;
    this.adaptiveCursor = (this.adaptiveCursor + input.length) % PHASE_PRINT_SIZE;

    let cancelDb = 0;
    if (inEnergy > 1e-10 && outEnergy < inEnergy) {
      const ratio = Math.max(1e-6, outEnergy / inEnergy);
      cancelDb = Math.max(0, -10 * Math.log10(ratio));
    }

    return {
      output: out,
      invertedWave: inv,
      cancelDb,
      justFinishedCapture,
    };
  }

  reset(): void {
    this.readCursor = 0;
    this.adaptiveCursor = 0;
    this.lastInvertedWave.fill(0);
  }
}

/**
 * Searches a tiny phase window around the user's shift trim to phase-lock cyclic noise prints
 * (such as 50/60 Hz mains hum or steady fan harmonics) before subtracting via inverted wave.
 */
export function findBestCorrelationLag(
  input: Float32Array,
  reference: Float32Array,
  cursorBase: number,
  userShiftSamples: number
): number {
  const sampleCount = Math.min(128, input.length);
  if (sampleCount === 0) return userShiftSamples;

  let bestLag = userShiftSamples;
  let bestScore = -Infinity;
  const searchRadius = 4;

  for (let delta = -searchRadius; delta <= searchRadius; delta++) {
    const lag = userShiftSamples + delta;
    let dot = 0;
    for (let i = 0; i < sampleCount; i++) {
      const refIdx = (cursorBase + i + lag + PHASE_PRINT_SIZE * 4) % PHASE_PRINT_SIZE;
      dot += input[i] * reference[refIdx];
    }
    if (dot > bestScore) {
      bestScore = dot;
      bestLag = lag;
    }
  }
  return bestLag;
}
