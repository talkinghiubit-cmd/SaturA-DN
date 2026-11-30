export const PREAMP_GAIN_MIN_DB = -12;
export const PREAMP_GAIN_MAX_DB = 12;
export const PREAMP_GAIN_STEP_DB = 0.5;
export const DIGITAL_TRIM_MIN_DB = -24;
export const DIGITAL_TRIM_MAX_DB = 24;
export const DIGITAL_TRIM_STEP_DB = 0.5;
export const PREAMP_CLIP_THRESHOLD_LINEAR = 0.99;

export function clampPreampGainDb(db: number): number {
  if (!Number.isFinite(db)) return 0;
  const clamped = Math.max(PREAMP_GAIN_MIN_DB, Math.min(PREAMP_GAIN_MAX_DB, db));
  return Math.round(clamped * 10) / 10;
}

export function clampDigitalTrimDb(db: number): number {
  if (!Number.isFinite(db)) return 0;
  const clamped = Math.max(DIGITAL_TRIM_MIN_DB, Math.min(DIGITAL_TRIM_MAX_DB, db));
  return Math.round(clamped * 10) / 10;
}

export function dbToLinearGain(db: number): number {
  if (!Number.isFinite(db)) return 1;
  return Math.pow(10, db / 20);
}

export function snapPreampGainDb(db: number, step = PREAMP_GAIN_STEP_DB): number {
  const clamped = clampPreampGainDb(db);
  const snapped = Math.round(clamped / step) * step;
  return clampPreampGainDb(snapped);
}

/**
 * Maps [-12 dB, +12 dB] to [-135 deg, +135 deg] (0 dB sits at 12 o'clock = 0 deg).
 */
export function gainDbToAngleDeg(db: number): number {
  const clamped = clampPreampGainDb(db);
  const norm = (clamped - PREAMP_GAIN_MIN_DB) / (PREAMP_GAIN_MAX_DB - PREAMP_GAIN_MIN_DB);
  return -135 + norm * 270;
}

/**
 * Computes updated preamp gain from pointer drag delta (dragging up or right increases gain).
 */
export function dragDeltaToGainDb(
  startDb: number,
  deltaY: number,
  deltaX = 0,
  fineMode = false
): number {
  const sensitivity = fineMode ? 0.04 : 0.14;
  const raw = startDb + (-deltaY + deltaX * 0.5) * sensitivity;
  return fineMode ? clampPreampGainDb(raw) : snapPreampGainDb(raw);
}

export function stepPreampGainDb(currentDb: number, steps: number, step = PREAMP_GAIN_STEP_DB): number {
  return snapPreampGainDb(currentDb + steps * step, step);
}

export type ClipLedStatus = 'standby' | 'signal' | 'hot' | 'clip';

export function getClipLedStatus(
  hasInput: boolean,
  peakDb: number | null,
  clipActive: boolean,
  clipLatched: boolean
): ClipLedStatus {
  if (clipActive || clipLatched) return 'clip';
  if (!hasInput || peakDb === null || peakDb <= -54) return 'standby';
  if (peakDb >= -3.0) return 'hot';
  return 'signal';
}

export function evaluatePreDspClip(
  preDspSamples: Float32Array,
  threshold = PREAMP_CLIP_THRESHOLD_LINEAR
): { clipped: boolean; peakLinear: number; peakDb: number; clipSamples: number } {
  if (preDspSamples.length === 0) {
    return { clipped: false, peakLinear: 0, peakDb: -60, clipSamples: 0 };
  }
  let peakLinear = 0;
  let clipSamples = 0;
  for (let i = 0; i < preDspSamples.length; i++) {
    const abs = Math.abs(preDspSamples[i]);
    if (abs > peakLinear) peakLinear = abs;
    if (abs >= threshold) clipSamples += 1;
  }
  const peakDb = peakLinear > 1e-6 ? Math.max(-60, 20 * Math.log10(peakLinear)) : -60;
  return {
    clipped: clipSamples > 0,
    peakLinear,
    peakDb: Number(peakDb.toFixed(1)),
    clipSamples,
  };
}
