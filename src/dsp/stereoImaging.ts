export const STEREO_WIDTH_MIN_PCT = 0;
export const STEREO_WIDTH_MAX_PCT = 150;
export const STEREO_PAN_MIN = -100;
export const STEREO_PAN_MAX = 100;

export function clampStereoWidthPct(pct: number): number {
  if (!Number.isFinite(pct)) return 100;
  return Math.round(Math.max(STEREO_WIDTH_MIN_PCT, Math.min(STEREO_WIDTH_MAX_PCT, pct)));
}

export function clampStereoPan(pan: number): number {
  if (!Number.isFinite(pan)) return 0;
  return Math.round(Math.max(STEREO_PAN_MIN, Math.min(STEREO_PAN_MAX, pan)));
}

/**
 * Applies Mid-Side stereo width matrix (0% = true mono sum, 100% = unity, 150% = widened side)
 * followed by smooth constant-power stereo balance (-100 L .. 0 C .. +100 R) in-place.
 */
export function applyStereoWidthAndPan(
  left: Float32Array,
  right: Float32Array,
  widthPct: number,
  pan: number
): { left: Float32Array; right: Float32Array } {
  const w = clampStereoWidthPct(widthPct) / 100;
  const p = clampStereoPan(pan) / 100; // -1..+1
  const len = Math.min(left.length, right.length);

  if (Math.abs(w - 1) < 1e-4 && Math.abs(p) < 1e-4) {
    return { left, right };
  }

  const outL = new Float32Array(len);
  const outR = new Float32Array(len);

  // Smooth balance law: at center (p=0), gainL=1, gainR=1.
  // Moving left (p<0) attenuates R linearly to 0 while giving L up to +3 dB (sqrt(2)) energy compensation.
  const gainL = p <= 0 ? 1 + (-p) * 0.41421356 : Math.max(0, 1 - p);
  const gainR = p >= 0 ? 1 + p * 0.41421356 : Math.max(0, 1 + p);

  for (let i = 0; i < len; i++) {
    const l = left[i];
    const r = right[i];
    const mid = 0.5 * (l + r);
    const side = 0.5 * (l - r) * w;
    outL[i] = (mid + side) * gainL;
    outR[i] = (mid - side) * gainR;
  }

  return { left: outL, right: outR };
}

/**
 * Computes normalized stereo phase correlation [-1.0 .. +1.0].
 * +1.0 = identical / perfectly in phase, 0.0 = uncorrelated or silent, -1.0 = 180 deg inverted.
 */
export function computeStereoCorrelation(left: Float32Array, right: Float32Array): number {
  const len = Math.min(left.length, right.length);
  if (len === 0) return 1;

  let sumLR = 0;
  let sumLL = 0;
  let sumRR = 0;
  for (let i = 0; i < len; i++) {
    const l = left[i];
    const r = right[i];
    sumLR += l * r;
    sumLL += l * l;
    sumRR += r * r;
  }

  const denom = Math.sqrt(sumLL * sumRR);
  if (denom < 1e-10) return 0;
  const corr = Math.max(-1, Math.min(1, sumLR / denom));
  return Number(corr.toFixed(3));
}

/**
 * Computes approximate momentary loudness (LUFS, ITU-R BS.1770 reference -0.691 offset)
 * and 4-point interpolated True Peak (dBTP) across stereo/mono buffers.
 */
export function computeLoudnessAndTruePeak(
  left: Float32Array,
  right?: Float32Array
): { lufs: number; truePeakDb: number } {
  const len = left.length;
  if (len === 0) return { lufs: -70, truePeakDb: -60 };

  let sumSq = 0;
  let maxPeak = 0;
  const hasRight = Boolean(right && right.length === len);

  const checkChannel = (buf: Float32Array) => {
    let chSum = 0;
    for (let i = 0; i < len; i++) {
      const s = buf[i];
      chSum += s * s;
      const abs = Math.abs(s);
      if (abs > maxPeak) maxPeak = abs;
      // 2x midpoint parabolic oversample estimate to catch inter-sample peaks
      if (i > 0 && i < len - 1) {
        const interp = Math.abs(0.5 * (buf[i] + buf[i + 1]) + 0.125 * (buf[i] - buf[i - 1] - (buf[i + 1] - buf[i])));
        if (interp > maxPeak) maxPeak = interp;
      }
    }
    return chSum / len;
  };

  sumSq += checkChannel(left);
  if (hasRight && right) {
    sumSq += checkChannel(right);
  }

  const meanSquare = sumSq / (hasRight ? 2 : 1);
  const lufs = meanSquare > 1e-10 ? Math.max(-70, Math.min(0, -0.691 + 10 * Math.log10(meanSquare))) : -70;
  const truePeakDb = maxPeak > 1e-6 ? Math.max(-60, Math.min(6, 20 * Math.log10(maxPeak))) : -60;

  return {
    lufs: Number(lufs.toFixed(1)),
    truePeakDb: Number(truePeakDb.toFixed(1)),
  };
}
