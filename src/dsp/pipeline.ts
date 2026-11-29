import type { DspConfig, QualityMetrics, VadState } from '../types/audio';
import { evaluatePreDspClip } from './gainKnob';
import { PhaseCancelProcessor } from './phaseCancel';

export interface ProcessContext {
  sampleRate: number;
  vadConfidence: number;
  vadState: VadState;
  noiseFloorRms: number;
  gainReductionDb: number;
  noiseReductionDb: number;
  preampPeakDb?: number;
  preampClipSamples?: number;
  phaseCancelDb?: number;
}

export interface AudioProcessor {
  readonly name: string;
  enabled: boolean;
  process(buffer: Float32Array, ctx: ProcessContext): Float32Array;
  reset(): void;
}

/**
 * Single-producer single-consumer circular buffer for Float32 PCM frames.
 */
export class RingBuffer {
  private readonly buffer: Float32Array;
  private readonly capacity: number;
  private writeIndex = 0;
  private readIndex = 0;
  private count = 0;
  public underruns = 0;
  public overruns = 0;

  constructor(capacitySamples: number) {
    if (capacitySamples <= 0 || !Number.isInteger(capacitySamples)) {
      throw new Error('RingBuffer capacity must be a positive integer');
    }
    this.capacity = capacitySamples;
    this.buffer = new Float32Array(capacitySamples);
  }

  get availableRead(): number {
    return this.count;
  }

  get availableWrite(): number {
    return this.capacity - this.count;
  }

  get fillRatio(): number {
    return this.count / this.capacity;
  }

  push(input: Float32Array): number {
    const toWrite = Math.min(input.length, this.availableWrite);
    if (toWrite < input.length) {
      this.overruns += 1;
    }
    for (let i = 0; i < toWrite; i++) {
      this.buffer[this.writeIndex] = input[i];
      this.writeIndex = (this.writeIndex + 1) % this.capacity;
    }
    this.count += toWrite;
    return toWrite;
  }

  pop(output: Float32Array): number {
    const toRead = Math.min(output.length, this.count);
    if (toRead < output.length) {
      this.underruns += 1;
    }
    for (let i = 0; i < toRead; i++) {
      output[i] = this.buffer[this.readIndex];
      this.readIndex = (this.readIndex + 1) % this.capacity;
    }
    if (toRead < output.length) {
      output.fill(0, toRead);
    }
    this.count -= toRead;
    return toRead;
  }

  clear(): void {
    this.writeIndex = 0;
    this.readIndex = 0;
    this.count = 0;
    this.buffer.fill(0);
  }
}

export function calcHighPassCoeffs(cutoffHz: number, sampleRate: number): BiquadCoeffs {
  const omega = (2 * Math.PI * Math.max(20, Math.min(300, cutoffHz))) / Math.max(8000, sampleRate);
  const cosW = Math.cos(omega);
  const sinW = Math.sin(omega);
  const alpha = sinW / Math.SQRT2;
  const a0 = 1 + alpha;
  return {
    b0: (1 + cosW) / 2 / a0,
    b1: -(1 + cosW) / a0,
    b2: (1 + cosW) / 2 / a0,
    a1: (-2 * cosW) / a0,
    a2: (1 - alpha) / a0,
  };
}

/**
 * 2nd-order Butterworth High-Pass Filter.
 */
export class HighPassFilter implements AudioProcessor {
  readonly name = 'HighPassFilter';
  enabled = true;
  private cutoffHz: number;
  private x1 = 0;
  private x2 = 0;
  private y1 = 0;
  private y2 = 0;

  constructor(cutoffHz = 85, enabled = true) {
    this.cutoffHz = cutoffHz;
    this.enabled = enabled;
  }

  setCutoff(hz: number): void {
    this.cutoffHz = Math.max(20, Math.min(300, hz));
  }

  process(buffer: Float32Array, ctx: ProcessContext): Float32Array {
    if (!this.enabled) return buffer;
    const out = new Float32Array(buffer.length);
    const { b0, b1, b2, a1, a2 } = calcHighPassCoeffs(this.cutoffHz, ctx.sampleRate);

    for (let i = 0; i < buffer.length; i++) {
      const x0 = buffer[i];
      const y0 = b0 * x0 + b1 * this.x1 + b2 * this.x2 - a1 * this.y1 - a2 * this.y2;
      this.x2 = this.x1;
      this.x1 = x0;
      this.y2 = this.y1;
      this.y1 = y0;
      out[i] = y0;
    }
    return out;
  }

  reset(): void {
    this.x1 = 0;
    this.x2 = 0;
    this.y1 = 0;
    this.y2 = 0;
  }
}

/**
 * Real-time Energy + Zero-Crossing Voice Activity Detector.
 */
export class VadProcessor implements AudioProcessor {
  readonly name = 'VAD';
  enabled = true;
  private threshold: number;
  private smoothConfidence = 0;

  constructor(threshold = 0.42, enabled = true) {
    this.threshold = threshold;
    this.enabled = enabled;
  }

  setThreshold(threshold: number): void {
    this.threshold = Math.max(0.05, Math.min(0.95, threshold));
  }

  process(buffer: Float32Array, ctx: ProcessContext): Float32Array {
    if (!this.enabled) {
      ctx.vadConfidence = 0;
      ctx.vadState = 'SILENCE';
      return buffer;
    }

    let sumSq = 0;
    let peak = 0;
    let zcr = 0;
    for (let i = 0; i < buffer.length; i++) {
      const s = buffer[i];
      const abs = Math.abs(s);
      sumSq += s * s;
      if (abs > peak) peak = abs;
      if (i > 0 && ((s >= 0 && buffer[i - 1] < 0) || (s < 0 && buffer[i - 1] >= 0))) {
        zcr++;
      }
    }

    const rms = Math.sqrt(sumSq / Math.max(1, buffer.length));
    const zcrNorm = zcr / Math.max(1, buffer.length);

    if (peak >= 0.98) {
      this.smoothConfidence = 0.95;
      ctx.vadConfidence = this.smoothConfidence;
      ctx.vadState = 'OVERLOAD';
      return buffer;
    }

    if (rms < 1e-5) {
      this.smoothConfidence = this.smoothConfidence * 0.6;
      ctx.vadConfidence = this.smoothConfidence;
      ctx.vadState = 'SILENCE';
      return buffer;
    }

    if (ctx.noiseFloorRms <= 1e-6 || rms < ctx.noiseFloorRms * 1.35) {
      ctx.noiseFloorRms = ctx.noiseFloorRms <= 1e-6 ? rms : ctx.noiseFloorRms * 0.9 + rms * 0.1;
    }

    const snrFactor = Math.min(1, Math.max(0, (rms - ctx.noiseFloorRms * 1.15) / Math.max(0.015, ctx.noiseFloorRms * 4)));
    const harmonicity = zcrNorm > 0.01 && zcrNorm < 0.32 ? 1.0 : 0.45;
    const rawConf = Math.min(1, snrFactor * harmonicity * 1.15);
    this.smoothConfidence = this.smoothConfidence * 0.72 + rawConf * 0.28;
    ctx.vadConfidence = this.smoothConfidence;

    if (rms < 0.002) {
      ctx.vadState = 'SILENCE';
    } else if (this.smoothConfidence >= this.threshold) {
      ctx.vadState = 'SPEECH';
    } else {
      ctx.vadState = 'NOISE';
    }

    return buffer;
  }

  reset(): void {
    this.smoothConfidence = 0;
  }
}

/**
 * Real-time Spectral Envelope / Noise Floor Suppressor.
 */
export class DeepFilterNetProcessor implements AudioProcessor {
  readonly name = 'DeepFilterNet';
  enabled = true;
  private strength: number;
  private gainEnv = 1;

  constructor(strength = 0.85, enabled = true) {
    this.strength = strength;
    this.enabled = enabled;
  }

  setStrength(strength: number): void {
    this.strength = Math.max(0, Math.min(1, strength));
  }

  process(buffer: Float32Array, ctx: ProcessContext): Float32Array {
    if (!this.enabled || this.strength <= 0.01) {
      ctx.noiseReductionDb = 0;
      return buffer;
    }

    const out = new Float32Array(buffer.length);
    const speechProb = ctx.vadState === 'SPEECH' ? Math.max(0.75, ctx.vadConfidence) : ctx.vadConfidence * 0.4;
    const targetGain =
      ctx.vadState === 'SPEECH'
        ? 1 - (1 - speechProb) * 0.14 * this.strength
        : Math.max(0.04, 1 - 0.92 * this.strength);

    let inputEnergy = 0;
    let outputEnergy = 0;
    for (let i = 0; i < buffer.length; i++) {
      this.gainEnv = this.gainEnv * 0.94 + targetGain * 0.06;
      const s = buffer[i];
      inputEnergy += s * s;
      const isBelowFloor = Math.abs(s) < ctx.noiseFloorRms * 1.65;
      const sampleOut = isBelowFloor ? s * Math.max(0.04, 1 - 0.9 * this.strength) : s * this.gainEnv;
      out[i] = sampleOut;
      outputEnergy += sampleOut * sampleOut;
    }

    if (inputEnergy > 1e-10 && outputEnergy > 1e-12) {
      const ratio = Math.min(1, outputEnergy / inputEnergy);
      ctx.noiseReductionDb = Math.max(0, -10 * Math.log10(ratio));
    } else {
      ctx.noiseReductionDb = 0;
    }

    return out;
  }

  reset(): void {
    this.gainEnv = 1;
  }
}

/**
 * Secondary RNNoise-style vocal gate stage.
 */
export class RnnoiseProcessor implements AudioProcessor {
  readonly name = 'RNNoise';
  enabled = false;
  private envelope = 1;

  constructor(enabled = false) {
    this.enabled = enabled;
  }

  process(buffer: Float32Array, ctx: ProcessContext): Float32Array {
    if (!this.enabled) return buffer;
    const out = new Float32Array(buffer.length);
    const target = ctx.vadState === 'SPEECH' ? 1.0 : 0.25;
    for (let i = 0; i < buffer.length; i++) {
      this.envelope = this.envelope * 0.94 + target * 0.06;
      out[i] = buffer[i] * this.envelope;
    }
    return out;
  }

  reset(): void {
    this.envelope = 1;
  }
}

export interface BiquadCoeffs {
  b0: number;
  b1: number;
  b2: number;
  a1: number;
  a2: number;
}

class BiquadState {
  private x1 = 0;
  private x2 = 0;
  private y1 = 0;
  private y2 = 0;

  processSample(x0: number, c: BiquadCoeffs): number {
    const y0 = c.b0 * x0 + c.b1 * this.x1 + c.b2 * this.x2 - c.a1 * this.y1 - c.a2 * this.y2;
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

export function calcLowShelfCoeffs(freqHz: number, gainDb: number, sampleRate: number): BiquadCoeffs {
  const A = Math.pow(10, gainDb / 40);
  const w0 = (2 * Math.PI * freqHz) / Math.max(8000, sampleRate);
  const cosW0 = Math.cos(w0);
  const sinW0 = Math.sin(w0);
  const alpha = (sinW0 / 2) * Math.sqrt(2);
  const twoSqrtAAlpha = 2 * Math.sqrt(A) * alpha;
  const a0 = A + 1 + (A - 1) * cosW0 + twoSqrtAAlpha;
  return {
    b0: (A * (A + 1 - (A - 1) * cosW0 + twoSqrtAAlpha)) / a0,
    b1: (2 * A * (A - 1 - (A + 1) * cosW0)) / a0,
    b2: (A * (A + 1 - (A - 1) * cosW0 - twoSqrtAAlpha)) / a0,
    a1: (-2 * (A - 1 + (A + 1) * cosW0)) / a0,
    a2: (A + 1 + (A - 1) * cosW0 - twoSqrtAAlpha) / a0,
  };
}

export function calcPeakingCoeffs(freqHz: number, q: number, gainDb: number, sampleRate: number): BiquadCoeffs {
  const A = Math.pow(10, gainDb / 40);
  const w0 = (2 * Math.PI * freqHz) / Math.max(8000, sampleRate);
  const cosW0 = Math.cos(w0);
  const sinW0 = Math.sin(w0);
  const alpha = sinW0 / (2 * q);
  const a0 = 1 + alpha / A;
  return {
    b0: (1 + alpha * A) / a0,
    b1: (-2 * cosW0) / a0,
    b2: (1 - alpha * A) / a0,
    a1: (-2 * cosW0) / a0,
    a2: (1 - alpha / A) / a0,
  };
}

export function calcHighShelfCoeffs(freqHz: number, gainDb: number, sampleRate: number): BiquadCoeffs {
  const A = Math.pow(10, gainDb / 40);
  const w0 = (2 * Math.PI * freqHz) / Math.max(8000, sampleRate);
  const cosW0 = Math.cos(w0);
  const sinW0 = Math.sin(w0);
  const alpha = (sinW0 / 2) * Math.sqrt(2);
  const twoSqrtAAlpha = 2 * Math.sqrt(A) * alpha;
  const a0 = A + 1 - (A - 1) * cosW0 + twoSqrtAAlpha;
  return {
    b0: (A * (A + 1 + (A - 1) * cosW0 + twoSqrtAAlpha)) / a0,
    b1: (-2 * A * (A - 1 + (A + 1) * cosW0)) / a0,
    b2: (A * (A + 1 + (A - 1) * cosW0 - twoSqrtAAlpha)) / a0,
    a1: (2 * (A - 1 - (A + 1) * cosW0)) / a0,
    a2: (A + 1 - (A - 1) * cosW0 - twoSqrtAAlpha) / a0,
  };
}

/**
 * Evaluates exact complex magnitude response (dB) of a 2nd-order biquad filter at freqHz.
 */
export function calcBiquadMagDb(c: BiquadCoeffs, freqHz: number, sampleRate: number): number {
  const w = (2 * Math.PI * Math.max(1, freqHz)) / Math.max(8000, sampleRate);
  const cos1 = Math.cos(w);
  const sin1 = Math.sin(w);
  const cos2 = Math.cos(2 * w);
  const sin2 = Math.sin(2 * w);

  const numRe = c.b0 + c.b1 * cos1 + c.b2 * cos2;
  const numIm = -c.b1 * sin1 - c.b2 * sin2;
  const denRe = 1 + c.a1 * cos1 + c.a2 * cos2;
  const denIm = -c.a1 * sin1 - c.a2 * sin2;

  const numSq = numRe * numRe + numIm * numIm;
  const denSq = Math.max(1e-18, denRe * denRe + denIm * denIm);
  const mag = Math.sqrt(numSq / denSq);
  return mag > 1e-6 ? 20 * Math.log10(mag) : -96;
}

/**
 * Computes exact combined transfer response (dB) for pre-gain + HPF + 3-Band Voice EQ.
 */
export function computeCombinedFilterCurveDb(
  freqsHz: number[],
  config: Pick<
    DspConfig,
    'inputGainDb' | 'hpfEnabled' | 'hpfCutoffHz' | 'eqEnabled' | 'eqLowGainDb' | 'eqMidGainDb' | 'eqHighGainDb'
  > &
    Partial<Pick<DspConfig, 'eqMidFreqHz' | 'eqMidQ'>>,
  sampleRate: number
): number[] {
  const midFreq = Math.max(300, Math.min(5000, config.eqMidFreqHz ?? 1800));
  const midQ = Math.max(0.4, Math.min(4.0, config.eqMidQ ?? 1.0));
  const hpfC = config.hpfEnabled ? calcHighPassCoeffs(config.hpfCutoffHz, sampleRate) : null;
  const lowC = config.eqEnabled && Math.abs(config.eqLowGainDb) >= 0.05 ? calcLowShelfCoeffs(120, config.eqLowGainDb, sampleRate) : null;
  const midC = config.eqEnabled && Math.abs(config.eqMidGainDb) >= 0.05 ? calcPeakingCoeffs(midFreq, midQ, config.eqMidGainDb, sampleRate) : null;
  const highC = config.eqEnabled && Math.abs(config.eqHighGainDb) >= 0.05 ? calcHighShelfCoeffs(8000, config.eqHighGainDb, sampleRate) : null;

  return freqsHz.map((f) => {
    let db = config.inputGainDb ?? 0;
    if (hpfC) db += calcBiquadMagDb(hpfC, f, sampleRate);
    if (lowC) db += calcBiquadMagDb(lowC, f, sampleRate);
    if (midC) db += calcBiquadMagDb(midC, f, sampleRate);
    if (highC) db += calcBiquadMagDb(highC, f, sampleRate);
    return Math.max(-48, Math.min(24, db));
  });
}

/**
 * 3-Band Broadcast Voice Equalizer:
 * - Low Shelf @ 120 Hz
 * - Parametric Presence Peaking @ eqMidFreqHz (Q = eqMidQ)
 * - High Shelf @ 8.0 kHz
 */
export class VoiceEqProcessor implements AudioProcessor {
  readonly name = 'VoiceEQ';
  enabled = true;
  private lowGainDb = 0;
  private midGainDb = 0;
  private midFreqHz = 1800;
  private midQ = 1.0;
  private highGainDb = 0;
  private readonly lowStage = new BiquadState();
  private readonly midStage = new BiquadState();
  private readonly highStage = new BiquadState();

  constructor(lowGainDb = 0, midGainDb = 0, highGainDb = 0, enabled = true, midFreqHz = 1800, midQ = 1.0) {
    this.setGains(lowGainDb, midGainDb, highGainDb, midFreqHz, midQ);
    this.enabled = enabled;
  }

  setGains(lowGainDb: number, midGainDb: number, highGainDb: number, midFreqHz = this.midFreqHz, midQ = this.midQ): void {
    this.lowGainDb = Math.max(-12, Math.min(12, lowGainDb));
    this.midGainDb = Math.max(-12, Math.min(12, midGainDb));
    this.highGainDb = Math.max(-12, Math.min(12, highGainDb));
    this.midFreqHz = Math.max(300, Math.min(5000, midFreqHz));
    this.midQ = Math.max(0.4, Math.min(4.0, midQ));
  }

  process(buffer: Float32Array, ctx: ProcessContext): Float32Array {
    if (!this.enabled) return buffer;
    const lowActive = Math.abs(this.lowGainDb) >= 0.05;
    const midActive = Math.abs(this.midGainDb) >= 0.05;
    const highActive = Math.abs(this.highGainDb) >= 0.05;
    if (!lowActive && !midActive && !highActive) {
      return buffer;
    }

    const lowC = lowActive ? calcLowShelfCoeffs(120, this.lowGainDb, ctx.sampleRate) : null;
    const midC = midActive ? calcPeakingCoeffs(this.midFreqHz, this.midQ, this.midGainDb, ctx.sampleRate) : null;
    const highC = highActive ? calcHighShelfCoeffs(8000, this.highGainDb, ctx.sampleRate) : null;

    const out = new Float32Array(buffer.length);
    for (let i = 0; i < buffer.length; i++) {
      let s = buffer[i];
      if (lowC) s = this.lowStage.processSample(s, lowC);
      if (midC) s = this.midStage.processSample(s, midC);
      if (highC) s = this.highStage.processSample(s, highC);
      out[i] = s;
    }
    return out;
  }

  reset(): void {
    this.lowStage.reset();
    this.midStage.reset();
    this.highStage.reset();
  }
}

/**
 * Automatic Gain Control targeting configurable LUFS / dBFS RMS.
 */
export class AgcProcessor implements AudioProcessor {
  readonly name = 'AGC';
  enabled = true;
  private targetLufs: number;
  private currentGain = 1;

  constructor(targetLufs = -16, enabled = true) {
    this.targetLufs = targetLufs;
    this.enabled = enabled;
  }

  setTargetLufs(lufs: number): void {
    this.targetLufs = Math.max(-28, Math.min(-6, lufs));
  }

  process(buffer: Float32Array, ctx: ProcessContext): Float32Array {
    if (!this.enabled) return buffer;
    let sumSq = 0;
    for (let i = 0; i < buffer.length; i++) {
      sumSq += buffer[i] * buffer[i];
    }
    const rms = Math.sqrt(sumSq / Math.max(1, buffer.length));
    const targetRms = Math.pow(10, this.targetLufs / 20);

    let desiredGain = this.currentGain;
    if (ctx.vadState === 'SPEECH' && rms > 0.004) {
      desiredGain = Math.min(4.0, Math.max(0.35, targetRms / rms));
    }

    const out = new Float32Array(buffer.length);
    for (let i = 0; i < buffer.length; i++) {
      const coeff = desiredGain > this.currentGain ? 0.0015 : 0.006;
      this.currentGain = this.currentGain * (1 - coeff) + desiredGain * coeff;
      out[i] = buffer[i] * this.currentGain;
    }
    return out;
  }

  reset(): void {
    this.currentGain = 1;
  }
}

/**
 * True-Peak Brickwall Limiter.
 */
export class LimiterProcessor implements AudioProcessor {
  readonly name = 'Limiter';
  enabled = true;
  private ceilingLinear: number;
  private envGain = 1;

  constructor(ceilingDb = -1.0, enabled = true) {
    this.ceilingLinear = Math.pow(10, ceilingDb / 20);
    this.enabled = enabled;
  }

  setCeilingDb(db: number): void {
    const clamped = Math.max(-12, Math.min(-0.1, db));
    this.ceilingLinear = Math.pow(10, clamped / 20);
  }

  process(buffer: Float32Array, ctx: ProcessContext): Float32Array {
    if (!this.enabled) {
      ctx.gainReductionDb = 0;
      return buffer;
    }
    const out = new Float32Array(buffer.length);
    let minGain = 1;
    for (let i = 0; i < buffer.length; i++) {
      const abs = Math.abs(buffer[i]);
      const needed = abs > this.ceilingLinear ? this.ceilingLinear / abs : 1;
      if (needed < this.envGain) {
        this.envGain = needed;
      } else {
        this.envGain = this.envGain * 0.992 + needed * 0.008;
      }
      if (this.envGain < minGain) minGain = this.envGain;
      const sample = buffer[i] * this.envGain;
      out[i] = Math.max(-this.ceilingLinear, Math.min(this.ceilingLinear, sample));
    }
    ctx.gainReductionDb = minGain < 1 ? -20 * Math.log10(minGain) : 0;
    return out;
  }

  reset(): void {
    this.envGain = 1;
  }
}

export class DspPipeline {
  readonly hpf: HighPassFilter;
  readonly vad: VadProcessor;
  readonly phaseCancel: PhaseCancelProcessor;
  readonly deepFilter: DeepFilterNetProcessor;
  readonly rnnoise: RnnoiseProcessor;
  readonly eq: VoiceEqProcessor;
  readonly agc: AgcProcessor;
  readonly limiter: LimiterProcessor;
  readonly processors: AudioProcessor[];

  private inputGainDb = 0;
  private wetDryMix = 1.0;
  private context: ProcessContext;

  constructor(sampleRate = 48000, config?: Partial<DspConfig>) {
    this.inputGainDb = Math.max(-12, Math.min(12, config?.inputGainDb ?? 0));
    this.wetDryMix = Math.max(0, Math.min(1, config?.wetDryMix ?? 1.0));
    this.hpf = new HighPassFilter(config?.hpfCutoffHz ?? 85, config?.hpfEnabled ?? true);
    this.vad = new VadProcessor(config?.vadThreshold ?? 0.42, config?.vadEnabled ?? true);
    this.phaseCancel = new PhaseCancelProcessor();
    this.phaseCancel.setConfig({
      enabled: config?.phaseCancelEnabled ?? false,
      mode: config?.phaseCancelMode ?? 'adaptive',
      mix: config?.phaseCancelMix ?? 1.0,
      shiftSamples: config?.phaseCancelShiftSamples ?? 0,
    });
    this.deepFilter = new DeepFilterNetProcessor(
      config?.deepFilterStrength ?? 0.85,
      config?.deepFilterEnabled ?? true
    );
    this.rnnoise = new RnnoiseProcessor(config?.rnnoiseEnabled ?? false);
    this.eq = new VoiceEqProcessor(
      config?.eqLowGainDb ?? 0,
      config?.eqMidGainDb ?? 0,
      config?.eqHighGainDb ?? 0,
      config?.eqEnabled ?? true,
      config?.eqMidFreqHz ?? 1800,
      config?.eqMidQ ?? 1.0
    );
    this.agc = new AgcProcessor(config?.agcTargetLufs ?? -16, config?.agcEnabled ?? true);
    this.limiter = new LimiterProcessor(
      config?.limiterCeilingDb ?? -1.0,
      config?.limiterEnabled ?? true
    );
    this.processors = [
      this.hpf,
      this.vad,
      this.deepFilter,
      this.rnnoise,
      this.eq,
      this.agc,
      this.limiter,
    ];
    this.context = {
      sampleRate,
      vadConfidence: 0,
      vadState: 'SILENCE',
      noiseFloorRms: 0,
      gainReductionDb: 0,
      noiseReductionDb: 0,
      preampPeakDb: -60,
      preampClipSamples: 0,
      phaseCancelDb: 0,
    };
  }

  updateConfig(config: DspConfig, sampleRate?: number): void {
    if (sampleRate) this.context.sampleRate = sampleRate;
    this.inputGainDb = Math.max(-12, Math.min(12, config.inputGainDb ?? 0));
    this.wetDryMix = Math.max(0, Math.min(1, config.wetDryMix ?? 1.0));
    this.phaseCancel.setConfig({
      enabled: config.phaseCancelEnabled ?? false,
      mode: config.phaseCancelMode ?? 'adaptive',
      mix: config.phaseCancelMix ?? 1.0,
      shiftSamples: config.phaseCancelShiftSamples ?? 0,
    });
    this.hpf.enabled = config.hpfEnabled;
    this.hpf.setCutoff(config.hpfCutoffHz);
    this.vad.enabled = config.vadEnabled;
    this.vad.setThreshold(config.vadThreshold);
    this.deepFilter.enabled = config.deepFilterEnabled;
    this.deepFilter.setStrength(config.deepFilterStrength);
    this.rnnoise.enabled = config.rnnoiseEnabled;
    this.eq.enabled = config.eqEnabled;
    this.eq.setGains(
      config.eqLowGainDb,
      config.eqMidGainDb,
      config.eqHighGainDb,
      config.eqMidFreqHz ?? 1800,
      config.eqMidQ ?? 1.0
    );
    this.agc.enabled = config.agcEnabled;
    this.agc.setTargetLufs(config.agcTargetLufs);
    this.limiter.enabled = config.limiterEnabled;
    this.limiter.setCeilingDb(config.limiterCeilingDb);
  }

  processBlock(input: Float32Array): {
    output: Float32Array;
    invertedWave: Float32Array;
    justFinishedCapture: boolean;
    context: ProcessContext;
  } {
    let trimmedInput = input;
    if (Math.abs(this.inputGainDb) >= 0.05) {
      const gainLinear = Math.pow(10, this.inputGainDb / 20);
      const trimmed = new Float32Array(input.length);
      for (let i = 0; i < input.length; i++) {
        trimmed[i] = input[i] * gainLinear;
      }
      trimmedInput = trimmed;
    }
    const preStats = evaluatePreDspClip(trimmedInput);
    this.context.preampPeakDb = preStats.peakDb;
    this.context.preampClipSamples = preStats.clipSamples;

    let signal = this.hpf.process(trimmedInput, this.context);
    signal = this.vad.process(signal, this.context);

    const cancelStep = this.phaseCancel.processBlock(signal, this.context.vadState);
    signal = cancelStep.output;
    this.context.phaseCancelDb = cancelStep.cancelDb;

    signal = this.deepFilter.process(signal, this.context);
    signal = this.rnnoise.process(signal, this.context);
    signal = this.eq.process(signal, this.context);
    signal = this.agc.process(signal, this.context);
    signal = this.limiter.process(signal, this.context);

    if (this.wetDryMix < 0.995) {
      const blended = new Float32Array(signal.length);
      const wet = this.wetDryMix;
      const dry = 1 - wet;
      for (let i = 0; i < signal.length; i++) {
        blended[i] = signal[i] * wet + trimmedInput[i] * dry;
      }
      signal = blended;
    }

    return {
      output: signal,
      invertedWave: cancelStep.invertedWave,
      justFinishedCapture: cancelStep.justFinishedCapture,
      context: { ...this.context },
    };
  }

  reset(): void {
    for (const proc of this.processors) {
      proc.reset();
    }
    this.phaseCancel.reset();
    this.context.vadConfidence = 0;
    this.context.vadState = 'SILENCE';
    this.context.noiseFloorRms = 0;
    this.context.gainReductionDb = 0;
    this.context.noiseReductionDb = 0;
    this.context.preampPeakDb = -60;
    this.context.preampClipSamples = 0;
    this.context.phaseCancelDb = 0;
  }
}

export function calculateLatencyMs(bufferSize: number, sampleRate: number, hwBaseLatencySec = 0): number {
  if (sampleRate <= 0) return 0;
  return Number((((bufferSize / sampleRate) + hwBaseLatencySec) * 1000).toFixed(2));
}

export function linearToDb(linear: number, floorDb = -60): number {
  if (linear <= 1e-6) return floorDb;
  return Math.max(floorDb, Math.min(0, 20 * Math.log10(linear)));
}

export function measurePeakAndRmsDb(samples: Float32Array): { peakDb: number; rmsDb: number } {
  if (samples.length === 0) return { peakDb: -60, rmsDb: -60 };
  let peak = 0;
  let sumSq = 0;
  for (let i = 0; i < samples.length; i++) {
    const abs = Math.abs(samples[i]);
    if (abs > peak) peak = abs;
    sumSq += samples[i] * samples[i];
  }
  const rms = Math.sqrt(sumSq / samples.length);
  return {
    peakDb: linearToDb(peak),
    rmsDb: linearToDb(rms),
  };
}

/**
 * Iterative Radix-2 Cooley-Tukey FFT returning magnitude spectrum in dB (-96..0 dB).
 */
export function computeFftMagnitudeDb(input: Float32Array, fftSize: number): Float32Array {
  const n = fftSize;
  const re = new Float32Array(n);
  const im = new Float32Array(n);

  const copyLen = Math.min(input.length, n);
  for (let i = 0; i < copyLen; i++) {
    const w = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (n - 1)));
    re[i] = input[i] * w;
  }

  let j = 0;
  for (let i = 0; i < n; i++) {
    if (i < j) {
      const tr = re[i];
      re[i] = re[j];
      re[j] = tr;
      const ti = im[i];
      im[i] = im[j];
      im[j] = ti;
    }
    let m = n >> 1;
    while (m >= 1 && j >= m) {
      j -= m;
      m >>= 1;
    }
    j += m;
  }

  for (let size = 2; size <= n; size <<= 1) {
    const half = size >> 1;
    const theta = (-2 * Math.PI) / size;
    const wStepRe = Math.cos(theta);
    const wStepIm = Math.sin(theta);

    for (let start = 0; start < n; start += size) {
      let wRe = 1;
      let wIm = 0;
      for (let k = 0; k < half; k++) {
        const evenIdx = start + k;
        const oddIdx = evenIdx + half;
        const tRe = wRe * re[oddIdx] - wIm * im[oddIdx];
        const tIm = wRe * im[oddIdx] + wIm * re[oddIdx];

        re[oddIdx] = re[evenIdx] - tRe;
        im[oddIdx] = im[evenIdx] - tIm;
        re[evenIdx] += tRe;
        im[evenIdx] += tIm;

        const nextWRe = wRe * wStepRe - wIm * wStepIm;
        wIm = wRe * wStepIm + wIm * wStepRe;
        wRe = nextWRe;
      }
    }
  }

  const bins = n >> 1;
  const magnitudes = new Float32Array(bins);
  const norm = n * 0.5;
  for (let i = 0; i < bins; i++) {
    const mag = Math.sqrt(re[i] * re[i] + im[i] * im[i]) / norm;
    const db = mag > 1e-6 ? 20 * Math.log10(mag) : -96;
    magnitudes[i] = Math.max(-96, Math.min(0, db));
  }
  return magnitudes;
}

/**
 * Computes strictly real, physically measured audio quality and signal integrity metrics.
 */
export function computeRealQualityMetrics(
  processed: Float32Array,
  noiseFloorRms: number,
  gainReductionDb: number,
  clippedSamples = 0
): QualityMetrics {
  const procStats = measurePeakAndRmsDb(processed);
  let mean = 0;
  for (let i = 0; i < processed.length; i++) {
    mean += processed[i];
  }
  mean = processed.length > 0 ? mean / processed.length : 0;
  const dcOffsetPct = processed.length > 0 ? Number((Math.abs(mean) * 100).toFixed(2)) : null;

  if (procStats.rmsDb <= -59.5) {
    return {
      snrDb: null,
      noiseFloorDb: noiseFloorRms > 1e-6 ? Number(linearToDb(noiseFloorRms).toFixed(1)) : null,
      crestFactorDb: null,
      gainReductionDb: Number(gainReductionDb.toFixed(1)),
      headroomDb: null,
      dcOffsetPct: processed.length > 0 && Math.abs(mean) >= 1e-5 ? dcOffsetPct : null,
      clippedSamples,
    };
  }

  const noiseFloorDb = noiseFloorRms > 1e-6 ? linearToDb(noiseFloorRms) : -60;
  const snrDb = Math.max(0, procStats.rmsDb - noiseFloorDb);
  const crestFactorDb = Math.max(0, procStats.peakDb - procStats.rmsDb);
  const headroomDb = Math.max(0, -procStats.peakDb);

  return {
    snrDb: Number(snrDb.toFixed(1)),
    noiseFloorDb: Number(noiseFloorDb.toFixed(1)),
    crestFactorDb: Number(crestFactorDb.toFixed(1)),
    gainReductionDb: Number(gainReductionDb.toFixed(1)),
    headroomDb: Number(headroomDb.toFixed(1)),
    dcOffsetPct,
    clippedSamples,
  };
}
