import { mixToMonoOrStereoFrame } from './asioCodec';
import { DspPipeline, computeRealQualityMetrics, measurePeakAndRmsDb } from './pipeline';
import { applyStereoWidthAndPan } from './stereoImaging';
import type { DspConfig, QualityMetrics } from '../types/audio';

export interface BufferPairResult {
  left: Float32Array;
  right?: Float32Array;
}

export interface TrimResult extends BufferPairResult {
  durationSec: number;
  startSample: number;
  endSample: number;
}

export interface OfflineDspRenderResult extends BufferPairResult {
  quality: QualityMetrics;
  peakDb: number;
  rmsDb: number;
  maxGainReductionDb: number;
}

export interface WaveformPeakBucket {
  min: number;
  max: number;
}

export function trimAudioBuffers(
  left: Float32Array,
  right: Float32Array | undefined,
  sampleRate: number,
  startSec: number,
  endSec: number
): TrimResult {
  const sr = Math.max(8000, sampleRate);
  const total = left.length;
  if (total === 0) {
    return { left: new Float32Array(0), right: right ? new Float32Array(0) : undefined, durationSec: 0, startSample: 0, endSample: 0 };
  }

  const rawStart = Math.max(0, Math.min(total - 1, Math.floor(startSec * sr)));
  const rawEnd = Math.max(rawStart + 1, Math.min(total, Math.ceil(endSec * sr)));
  const slicedL = new Float32Array(left.subarray(rawStart, rawEnd));
  const slicedR =
    right && right.length === total ? new Float32Array(right.subarray(rawStart, rawEnd)) : undefined;

  return {
    left: slicedL,
    right: slicedR,
    durationSec: Number((slicedL.length / sr).toFixed(2)),
    startSample: rawStart,
    endSample: rawEnd,
  };
}

export function normalizeAudioBuffers(
  left: Float32Array,
  right: Float32Array | undefined,
  targetPeakDb = -1.0
): BufferPairResult {
  const targetLin = Math.pow(10, Math.max(-24, Math.min(-0.1, targetPeakDb)) / 20);
  let maxAbs = 0;
  for (let i = 0; i < left.length; i++) {
    const a = Math.abs(left[i]);
    if (a > maxAbs) maxAbs = a;
  }
  const hasRight = Boolean(right && right.length === left.length);
  if (hasRight && right) {
    for (let i = 0; i < right.length; i++) {
      const a = Math.abs(right[i]);
      if (a > maxAbs) maxAbs = a;
    }
  }

  if (maxAbs < 1e-6) {
    return {
      left: new Float32Array(left),
      right: hasRight && right ? new Float32Array(right) : undefined,
    };
  }

  const scale = targetLin / maxAbs;
  const outL = new Float32Array(left.length);
  for (let i = 0; i < left.length; i++) {
    outL[i] = Math.max(-1, Math.min(1, left[i] * scale));
  }

  let outR: Float32Array | undefined;
  if (hasRight && right) {
    outR = new Float32Array(right.length);
    for (let i = 0; i < right.length; i++) {
      outR[i] = Math.max(-1, Math.min(1, right[i] * scale));
    }
  }

  return { left: outL, right: outR };
}

export function applyLinearGainBuffers(
  left: Float32Array,
  right: Float32Array | undefined,
  gainDb: number
): BufferPairResult {
  const gainLin = Math.pow(10, Math.max(-36, Math.min(24, gainDb)) / 20);
  const outL = new Float32Array(left.length);
  for (let i = 0; i < left.length; i++) {
    outL[i] = Math.max(-1, Math.min(1, left[i] * gainLin));
  }
  const hasRight = Boolean(right && right.length === left.length);
  let outR: Float32Array | undefined;
  if (hasRight && right) {
    outR = new Float32Array(right.length);
    for (let i = 0; i < right.length; i++) {
      outR[i] = Math.max(-1, Math.min(1, right[i] * gainLin));
    }
  }
  return { left: outL, right: outR };
}

export function applyFadeBuffers(
  left: Float32Array,
  right: Float32Array | undefined,
  sampleRate: number,
  fadeInSec: number,
  fadeOutSec: number
): BufferPairResult {
  const sr = Math.max(8000, sampleRate);
  const total = left.length;
  const outL = new Float32Array(left);
  const hasRight = Boolean(right && right.length === total);
  const outR = hasRight && right ? new Float32Array(right) : undefined;

  const fadeInSamples = Math.min(total, Math.max(0, Math.round(fadeInSec * sr)));
  const fadeOutSamples = Math.min(total, Math.max(0, Math.round(fadeOutSec * sr)));

  for (let i = 0; i < fadeInSamples; i++) {
    const t = (i + 1) / fadeInSamples;
    const gain = 0.5 * (1 - Math.cos(Math.PI * t));
    outL[i] *= gain;
    if (outR) outR[i] *= gain;
  }

  const outStart = Math.max(0, total - fadeOutSamples);
  for (let i = 0; i < fadeOutSamples; i++) {
    const idx = outStart + i;
    const t = 1 - (i + 1) / fadeOutSamples;
    const gain = 0.5 * (1 - Math.cos(Math.PI * Math.max(0, t)));
    outL[idx] *= gain;
    if (outR) outR[idx] *= gain;
  }

  return { left: outL, right: outR };
}

export function reverseAudioBuffers(
  left: Float32Array,
  right: Float32Array | undefined
): BufferPairResult {
  const outL = new Float32Array(left.length);
  for (let i = 0; i < left.length; i++) {
    outL[i] = left[left.length - 1 - i];
  }
  const hasRight = Boolean(right && right.length === left.length);
  let outR: Float32Array | undefined;
  if (hasRight && right) {
    outR = new Float32Array(right.length);
    for (let i = 0; i < right.length; i++) {
      outR[i] = right[right.length - 1 - i];
    }
  }
  return { left: outL, right: outR };
}

export function renderOfflineDspChain(
  left: Float32Array,
  right: Float32Array | undefined,
  sampleRate: number,
  dspConfig: DspConfig,
  blockSize = 512
): OfflineDspRenderResult {
  const sr = Math.max(8000, sampleRate);
  const total = left.length;
  const hasStereoInput = Boolean(right && right.length === total && dspConfig.channelLayout === 'stereo');

  const pipeL = new DspPipeline(sr, dspConfig);
  const pipeR = new DspPipeline(sr, dspConfig);
  pipeL.updateConfig(dspConfig, sr);
  pipeR.updateConfig(dspConfig, sr);

  const outL = new Float32Array(total);
  const outR = hasStereoInput || Math.abs(dspConfig.stereoPan ?? 0) >= 0.5 ? new Float32Array(total) : undefined;
  const monoMix = new Float32Array(total);

  let noiseFloorAcc = 0;
  let blockCount = 0;
  let maxGr = 0;
  let clippedSamples = 0;

  for (let offset = 0; offset < total; offset += blockSize) {
    const end = Math.min(total, offset + blockSize);
    const len = end - offset;
    const rawL = left.subarray(offset, end);
    const rawR = right && right.length === total ? right.subarray(offset, end) : rawL;

    const mixed = mixToMonoOrStereoFrame([rawL, rawR], dspConfig.channelLayout);
    const resL = pipeL.processBlock(mixed.isMono ? mixed.mono : mixed.left);
    let blockL = resL.output;
    let blockR = resL.output;

    if (!mixed.isMono) {
      blockR = pipeR.processBlock(mixed.right).output;
    }

    if (!mixed.isMono || Math.abs(dspConfig.stereoPan ?? 0) >= 0.5) {
      const imaged = applyStereoWidthAndPan(
        blockL,
        blockR,
        dspConfig.stereoWidthPct ?? 100,
        dspConfig.stereoPan ?? 0
      );
      blockL = imaged.left;
      blockR = imaged.right;
    }

    outL.set(blockL.subarray(0, len), offset);
    if (outR) {
      outR.set(blockR.subarray(0, len), offset);
    }

    for (let i = 0; i < len; i++) {
      const m = outR ? 0.5 * (blockL[i] + blockR[i]) : blockL[i];
      monoMix[offset + i] = m;
      if (Math.abs(blockL[i]) >= 0.999 || (outR && Math.abs(blockR[i]) >= 0.999)) {
        clippedSamples++;
      }
    }

    noiseFloorAcc += resL.context.noiseFloorRms;
    blockCount++;
    const gr = Math.max(resL.context.gainReductionDb, resL.context.compGainReductionDb ?? 0);
    if (gr > maxGr) maxGr = gr;
  }

  const avgNoiseFloor = blockCount > 0 ? noiseFloorAcc / blockCount : 0;
  const stats = measurePeakAndRmsDb(monoMix);
  const quality = computeRealQualityMetrics(monoMix, avgNoiseFloor, maxGr, clippedSamples);

  return {
    left: outL,
    right: outR,
    quality,
    peakDb: Number(stats.peakDb.toFixed(1)),
    rmsDb: Number(stats.rmsDb.toFixed(1)),
    maxGainReductionDb: Number(maxGr.toFixed(1)),
  };
}

export function buildWaveformPeaks(
  left: Float32Array,
  right: Float32Array | undefined,
  bucketCount: number
): WaveformPeakBucket[] {
  const count = Math.max(16, Math.min(2048, Math.floor(bucketCount)));
  const buckets: WaveformPeakBucket[] = new Array(count);
  const total = left.length;
  if (total === 0) {
    for (let i = 0; i < count; i++) buckets[i] = { min: 0, max: 0 };
    return buckets;
  }

  const hasRight = Boolean(right && right.length === total);
  for (let b = 0; b < count; b++) {
    const start = Math.floor((b / count) * total);
    const end = Math.max(start + 1, Math.floor(((b + 1) / count) * total));
    let min = 1;
    let max = -1;
    const step = Math.max(1, Math.floor((end - start) / 64));
    for (let i = start; i < end; i += step) {
      const v = hasRight && right ? 0.5 * (left[i] + right[i]) : left[i];
      if (v < min) min = v;
      if (v > max) max = v;
    }
    buckets[b] = { min: Math.min(0, min), max: Math.max(0, max) };
  }
  return buckets;
}
