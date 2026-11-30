import type {
  Asio64BitPair,
  AsioBufferCapabilities,
  AsioDriverState,
  AsioSampleType,
  ChannelLayoutMode,
} from '../types/audio';

/**
 * Pure Steinberg ASIO 2.3.4 SDK binary sample format codec, buffer-size validator,
 * 64-bit samplePosition/timeStamp packing, non-interleaved channel router,
 * and finite state machine validator (Steinberg ASIO Spec v2.3 §§II.2, III.3, III.7, V.B).
 */

const VALID_TRANSITIONS: Record<AsioDriverState, AsioDriverState[]> = {
  UNLOADED: ['LOADED'],
  LOADED: ['INITIALIZED', 'UNLOADED'],
  INITIALIZED: ['PREPARED', 'LOADED', 'UNLOADED'],
  PREPARED: ['RUNNING', 'INITIALIZED', 'UNLOADED'],
  RUNNING: ['PREPARED', 'INITIALIZED', 'UNLOADED'],
};

export function canTransitionAsioState(from: AsioDriverState, to: AsioDriverState): boolean {
  if (from === to) return true;
  return VALID_TRANSITIONS[from]?.includes(to) ?? false;
}

/**
 * Per Steinberg ASIO SDK §III.7 (p. 36): 64-bit ASIOSamples / ASIOTimeStamp are stored
 * as { hi: uint32 (bits 32..63), lo: uint32 (bits 0..31) } with hi first in memory.
 */
export function split64BitAsioPair(value: number): Asio64BitPair {
  if (!Number.isFinite(value) || value <= 0) {
    return { hi: 0, lo: 0 };
  }
  const big = BigInt(Math.floor(value));
  const hi = Number((big >> 32n) & 0xffffffffn);
  const lo = Number(big & 0xffffffffn);
  return { hi, lo };
}

export function join64BitAsioPair(pair: Asio64BitPair): number {
  const hi = BigInt(pair.hi >>> 0);
  const lo = BigInt(pair.lo >>> 0);
  return Number((hi << 32n) | lo);
}

/**
 * Per Steinberg ASIO SDK §III.3 (p. 15):
 * Validates and clamps a requested bufferSize against driver minSize/maxSize/preferredSize/granularity.
 * - granularity === -1: powers of 2 starting from minSize up to maxSize.
 * - granularity === 0: fixed size (min === max === preferred).
 * - granularity > 0: linear step increments of `granularity` from minSize up to maxSize.
 */
export function validateAsioBufferSize(
  requested: number,
  caps: AsioBufferCapabilities | null | undefined
): number {
  const safeReq = Number.isFinite(requested) ? Math.max(16, Math.round(requested)) : 512;
  if (!caps) return safeReq;

  const min = Math.max(16, Math.round(caps.minSize));
  const max = Math.max(min, Math.round(caps.maxSize));
  const preferred = Math.max(min, Math.min(max, Math.round(caps.preferredSize)));

  if (min === max || caps.granularity === 0) {
    return preferred;
  }

  const clamped = Math.max(min, Math.min(max, safeReq));

  if (caps.granularity === -1) {
    let best = min;
    let bestDist = Math.abs(clamped - best);
    let candidate = min;
    while (candidate <= max && candidate > 0) {
      const dist = Math.abs(clamped - candidate);
      if (dist < bestDist) {
        best = candidate;
        bestDist = dist;
      }
      candidate *= 2;
    }
    return best;
  }

  const step = Math.max(1, Math.round(caps.granularity));
  const steps = Math.round((clamped - min) / step);
  return Math.max(min, Math.min(max, min + steps * step));
}

function signExtendRightAligned(raw: number, bits: 16 | 18 | 20 | 24): number {
  const signBit = 1 << (bits - 1);
  const mask = (1 << bits) - 1;
  const masked = raw & mask;
  const signed = masked & signBit ? masked - (1 << bits) : masked;
  return signed / signBit;
}

function clampFloatSample(v: number): number {
  if (!Number.isFinite(v)) return 0;
  if (v > 1) return 1;
  if (v < -1) return -1;
  return v;
}

export function getAsioSampleByteSize(sampleType: AsioSampleType): number {
  switch (sampleType) {
    case 'ASIOSTInt16MSB':
    case 'ASIOSTInt16LSB':
      return 2;
    case 'ASIOSTInt24MSB':
    case 'ASIOSTInt24LSB':
      return 3;
    case 'ASIOSTFloat64MSB':
    case 'ASIOSTFloat64LSB':
      return 8;
    default:
      return 4;
  }
}

export function decodeAsioSampleBuffer(
  buffer: ArrayBuffer,
  sampleType: AsioSampleType = 'ASIOSTFloat32LSB',
  byteOffset = 0,
  byteLength?: number
): Float32Array {
  const len = byteLength ?? buffer.byteLength - byteOffset;
  if (len <= 0 || byteOffset < 0 || byteOffset + len > buffer.byteLength) {
    return new Float32Array(0);
  }
  const view = new DataView(buffer, byteOffset, len);
  const littleEndian = sampleType.endsWith('LSB') || sampleType.includes('LSB');

  switch (sampleType) {
    case 'ASIOSTInt16LSB':
    case 'ASIOSTInt16MSB': {
      const count = Math.floor(len / 2);
      const out = new Float32Array(count);
      for (let i = 0; i < count; i++) {
        out[i] = view.getInt16(i * 2, littleEndian) / 32768;
      }
      return out;
    }
    case 'ASIOSTInt24LSB': {
      const count = Math.floor(len / 3);
      const out = new Float32Array(count);
      const bytes = new Uint8Array(buffer, byteOffset, len);
      for (let i = 0; i < count; i++) {
        const idx = i * 3;
        let val = bytes[idx] | (bytes[idx + 1] << 8) | (bytes[idx + 2] << 16);
        if (val & 0x800000) val |= ~0xffffff;
        out[i] = val / 8388608;
      }
      return out;
    }
    case 'ASIOSTInt24MSB': {
      const count = Math.floor(len / 3);
      const out = new Float32Array(count);
      const bytes = new Uint8Array(buffer, byteOffset, len);
      for (let i = 0; i < count; i++) {
        const idx = i * 3;
        let val = (bytes[idx] << 16) | (bytes[idx + 1] << 8) | bytes[idx + 2];
        if (val & 0x800000) val |= ~0xffffff;
        out[i] = val / 8388608;
      }
      return out;
    }
    case 'ASIOSTInt32LSB':
    case 'ASIOSTInt32MSB': {
      const count = Math.floor(len / 4);
      const out = new Float32Array(count);
      for (let i = 0; i < count; i++) {
        out[i] = view.getInt32(i * 4, littleEndian) / 2147483648;
      }
      return out;
    }
    case 'ASIOSTInt32LSB16':
    case 'ASIOSTInt32MSB16': {
      const count = Math.floor(len / 4);
      const out = new Float32Array(count);
      for (let i = 0; i < count; i++) {
        out[i] = signExtendRightAligned(view.getInt32(i * 4, littleEndian), 16);
      }
      return out;
    }
    case 'ASIOSTInt32LSB18':
    case 'ASIOSTInt32MSB18': {
      const count = Math.floor(len / 4);
      const out = new Float32Array(count);
      for (let i = 0; i < count; i++) {
        out[i] = signExtendRightAligned(view.getInt32(i * 4, littleEndian), 18);
      }
      return out;
    }
    case 'ASIOSTInt32LSB20':
    case 'ASIOSTInt32MSB20': {
      const count = Math.floor(len / 4);
      const out = new Float32Array(count);
      for (let i = 0; i < count; i++) {
        out[i] = signExtendRightAligned(view.getInt32(i * 4, littleEndian), 20);
      }
      return out;
    }
    case 'ASIOSTInt32LSB24':
    case 'ASIOSTInt32MSB24': {
      const count = Math.floor(len / 4);
      const out = new Float32Array(count);
      for (let i = 0; i < count; i++) {
        out[i] = signExtendRightAligned(view.getInt32(i * 4, littleEndian), 24);
      }
      return out;
    }
    case 'ASIOSTFloat64LSB':
    case 'ASIOSTFloat64MSB': {
      const count = Math.floor(len / 8);
      const out = new Float32Array(count);
      for (let i = 0; i < count; i++) {
        out[i] = view.getFloat64(i * 8, littleEndian);
      }
      return out;
    }
    case 'ASIOSTFloat32MSB':
    case 'ASIOSTFloat32LSB':
    default: {
      const count = Math.floor(len / 4);
      const out = new Float32Array(count);
      for (let i = 0; i < count; i++) {
        out[i] = view.getFloat32(i * 4, littleEndian);
      }
      return out;
    }
  }
}

/**
 * Encodes normalized Float32 audio samples into any Steinberg ASIO 2.3 sample buffer format
 * for full-duplex hardware output DMA playback.
 */
export function encodeAsioSampleBuffer(
  samples: Float32Array,
  sampleType: AsioSampleType = 'ASIOSTFloat32LSB'
): ArrayBuffer {
  const bytesPerSample = getAsioSampleByteSize(sampleType);
  const buffer = new ArrayBuffer(samples.length * bytesPerSample);
  const view = new DataView(buffer);
  const littleEndian = sampleType.includes('LSB');

  switch (sampleType) {
    case 'ASIOSTInt16LSB':
    case 'ASIOSTInt16MSB':
      for (let i = 0; i < samples.length; i++) {
        const s = clampFloatSample(samples[i]);
        view.setInt16(i * 2, s < 0 ? Math.round(s * 32768) : Math.round(s * 32767), littleEndian);
      }
      return buffer;

    case 'ASIOSTInt24LSB': {
      const bytes = new Uint8Array(buffer);
      for (let i = 0; i < samples.length; i++) {
        const s = clampFloatSample(samples[i]);
        const v = Math.max(-8388608, Math.min(8388607, Math.round(s * 8388607)));
        const idx = i * 3;
        bytes[idx] = v & 0xff;
        bytes[idx + 1] = (v >> 8) & 0xff;
        bytes[idx + 2] = (v >> 16) & 0xff;
      }
      return buffer;
    }

    case 'ASIOSTInt24MSB': {
      const bytes = new Uint8Array(buffer);
      for (let i = 0; i < samples.length; i++) {
        const s = clampFloatSample(samples[i]);
        const v = Math.max(-8388608, Math.min(8388607, Math.round(s * 8388607)));
        const idx = i * 3;
        bytes[idx] = (v >> 16) & 0xff;
        bytes[idx + 1] = (v >> 8) & 0xff;
        bytes[idx + 2] = v & 0xff;
      }
      return buffer;
    }

    case 'ASIOSTInt32LSB':
    case 'ASIOSTInt32MSB':
      for (let i = 0; i < samples.length; i++) {
        const s = clampFloatSample(samples[i]);
        view.setInt32(i * 4, s < 0 ? Math.round(s * 2147483648) : Math.round(s * 2147483647), littleEndian);
      }
      return buffer;

    case 'ASIOSTInt32LSB16':
    case 'ASIOSTInt32MSB16':
    case 'ASIOSTInt32LSB18':
    case 'ASIOSTInt32MSB18':
    case 'ASIOSTInt32LSB20':
    case 'ASIOSTInt32MSB20':
    case 'ASIOSTInt32LSB24':
    case 'ASIOSTInt32MSB24': {
      const bits = sampleType.endsWith('16') ? 16 : sampleType.endsWith('18') ? 18 : sampleType.endsWith('20') ? 20 : 24;
      const maxPos = (1 << (bits - 1)) - 1;
      const minNeg = -(1 << (bits - 1));
      for (let i = 0; i < samples.length; i++) {
        const s = clampFloatSample(samples[i]);
        const scaled = Math.max(minNeg, Math.min(maxPos, Math.round(s * (s < 0 ? -minNeg : maxPos))));
        view.setInt32(i * 4, scaled, littleEndian);
      }
      return buffer;
    }

    case 'ASIOSTFloat64LSB':
    case 'ASIOSTFloat64MSB':
      for (let i = 0; i < samples.length; i++) {
        view.setFloat64(i * 8, samples[i], littleEndian);
      }
      return buffer;

    case 'ASIOSTFloat32MSB':
    case 'ASIOSTFloat32LSB':
    default:
      for (let i = 0; i < samples.length; i++) {
        view.setFloat32(i * 4, samples[i], littleEndian);
      }
      return buffer;
  }
}

/**
 * Splits a non-interleaved multi-channel ASIO buffer (ch0 samples followed by ch1 samples)
 * and mixes to the requested console channel layout.
 */
export function decodeNonInterleavedAsioChannels(
  buffer: ArrayBuffer,
  sampleType: AsioSampleType,
  channelCount: number,
  layout: ChannelLayoutMode = 'mono-sum'
): Float32Array {
  const safeChannels = Math.max(1, channelCount);
  const allSamples = decodeAsioSampleBuffer(buffer, sampleType);
  if (allSamples.length === 0) return allSamples;
  if (safeChannels === 1) return allSamples;

  const frames = Math.floor(allSamples.length / safeChannels);
  if (frames <= 0) return new Float32Array(0);
  const ch0 = allSamples.subarray(0, frames);
  const ch1 = allSamples.subarray(frames, frames * 2);
  return mixToMonoOrStereoFrame([ch0, ch1], layout).mono;
}

/**
 * Deterministic mono/stereo routing mixer used by Web Audio capture, AudioWorklet,
 * file playback, and ASIO multichannel buffers.
 */
export function mixToMonoOrStereoFrame(
  channels: Float32Array[],
  layout: ChannelLayoutMode
): { mono: Float32Array; left: Float32Array; right: Float32Array; isMono: boolean } {
  const left = channels[0] ?? new Float32Array(0);
  const right = channels[1] ?? left;
  const len = left.length;

  if (layout === 'mono-left') {
    const out = new Float32Array(left);
    return { mono: out, left: out, right: out, isMono: true };
  }

  if (layout === 'mono-right') {
    const src = channels.length > 1 ? right : left;
    const out = new Float32Array(src);
    return { mono: out, left: out, right: out, isMono: true };
  }

  if (layout === 'mono-sum') {
    const out = new Float32Array(len);
    if (channels.length > 1) {
      for (let i = 0; i < len; i++) {
        out[i] = 0.5 * (left[i] + right[i]);
      }
    } else {
      out.set(left);
    }
    return { mono: out, left: out, right: out, isMono: true };
  }

  // 'stereo': preserve L/R monitoring while feeding balanced L+R mono DSP bus when multi-channel
  const mono = new Float32Array(len);
  if (channels.length > 1) {
    for (let i = 0; i < len; i++) {
      mono[i] = 0.5 * (left[i] + right[i]);
    }
  } else {
    mono.set(left);
  }
  return {
    mono,
    left: new Float32Array(left),
    right: new Float32Array(channels.length > 1 ? right : left),
    isMono: false,
  };
}

/**
 * Calculates total round-trip ASIO latency per Steinberg ASIO 2.3 SDK §V.B (pp. 42–43):
 * Total = (bufferSize * queuedBuffers + inputLatencySamples + outputLatencySamples) / sampleRate.
 */
export function calculateAsioRoundTripLatencyMs(
  bufferSize: number,
  sampleRate: number,
  inputLatencySamples = 0,
  outputLatencySamples = 0,
  queuedBuffers = 2
): number {
  if (sampleRate <= 0) return 0;
  const totalSamples = Math.max(0, bufferSize * queuedBuffers + inputLatencySamples + outputLatencySamples);
  return Number(((totalSamples / sampleRate) * 1000).toFixed(2));
}
