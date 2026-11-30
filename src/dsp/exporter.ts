import type { BitDepthOption, ExportFormat, RecordingSession } from '../types/audio';

/**
 * Encodes mono or stereo Float32Array samples into 32-bit IEEE Float, 24-bit PCM, or 16-bit PCM RIFF/WAV buffer.
 */
export function encodeWav(
  samples: Float32Array,
  sampleRate: number,
  bitDepth: BitDepthOption = '32f',
  rightSamples?: Float32Array
): Uint8Array {
  const isStereo = Boolean(rightSamples && rightSamples.length === samples.length);
  const numChannels = isStereo ? 2 : 1;
  const bytesPerSample = bitDepth === '32f' ? 4 : bitDepth === '24bit' ? 3 : 2;
  const audioFormat = bitDepth === '32f' ? 3 : 1;
  const frameCount = samples.length;
  const dataSize = frameCount * numChannels * bytesPerSample;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  const writeStr = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, audioFormat, true);
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * numChannels * bytesPerSample, true);
  view.setUint16(32, numChannels * bytesPerSample, true);
  view.setUint16(34, bytesPerSample * 8, true);
  writeStr(36, 'data');
  view.setUint32(40, dataSize, true);

  let offset = 44;
  const writeOneSample = (val: number) => {
    const safe = Number.isFinite(val) ? val : 0;
    if (bitDepth === '32f') {
      view.setFloat32(offset, safe, true);
      offset += 4;
    } else if (bitDepth === '24bit') {
      const outBytes = new Uint8Array(buffer);
      const clamped = Math.max(-1, Math.min(1, safe));
      const int24 = clamped < 0 ? Math.round(clamped * 0x800000) : Math.round(clamped * 0x7fffff);
      outBytes[offset++] = int24 & 0xff;
      outBytes[offset++] = (int24 >> 8) & 0xff;
      outBytes[offset++] = (int24 >> 16) & 0xff;
    } else {
      const clamped = Math.max(-1, Math.min(1, safe));
      view.setInt16(offset, clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff, true);
      offset += 2;
    }
  };

  if (isStereo && rightSamples) {
    for (let i = 0; i < frameCount; i++) {
      writeOneSample(samples[i]);
      writeOneSample(rightSamples[i]);
    }
  } else {
    for (let i = 0; i < frameCount; i++) {
      writeOneSample(samples[i]);
    }
  }

  return new Uint8Array(buffer);
}

/**
 * Generates a compliant FLAC container with STREAMINFO and 16-bit verbatim frames (mono or stereo).
 */
export function encodeFlacVerbatim(
  samples: Float32Array,
  sampleRate: number,
  rightSamples?: Float32Array
): Uint8Array {
  const isStereo = Boolean(rightSamples && rightSamples.length === samples.length);
  const numChannels = isStereo ? 2 : 1;
  const channelsMinus1 = numChannels - 1;
  const totalSamples = samples.length;
  const blockSize = Math.min(4096, Math.max(16, totalSamples));
  const numFrames = Math.ceil(totalSamples / blockSize);
  const estimatedBytes = 42 + numFrames * (18 + blockSize * 2 * numChannels);
  const out = new Uint8Array(estimatedBytes);
  let pos = 0;

  out[pos++] = 0x66;
  out[pos++] = 0x4c;
  out[pos++] = 0x61;
  out[pos++] = 0x43;

  out[pos++] = 0x80;
  out[pos++] = 0x00;
  out[pos++] = 0x00;
  out[pos++] = 34;

  out[pos++] = (blockSize >> 8) & 0xff;
  out[pos++] = blockSize & 0xff;
  out[pos++] = (blockSize >> 8) & 0xff;
  out[pos++] = blockSize & 0xff;

  pos += 6;

  const sr = sampleRate & 0xfffff;
  const bpsMinus1 = 15;
  out[pos++] = (sr >> 12) & 0xff;
  out[pos++] = (sr >> 4) & 0xff;
  out[pos++] = ((sr & 0x0f) << 4) | ((channelsMinus1 & 0x07) << 1) | ((bpsMinus1 >> 4) & 0x01);
  out[pos++] = ((bpsMinus1 & 0x0f) << 4) | 0;
  out[pos++] = (totalSamples >>> 24) & 0xff;
  out[pos++] = (totalSamples >>> 16) & 0xff;
  out[pos++] = (totalSamples >>> 8) & 0xff;
  out[pos++] = totalSamples & 0xff;

  pos += 16;

  let sampleIdx = 0;
  for (let frameNum = 0; frameNum < numFrames; frameNum++) {
    const count = Math.min(blockSize, totalSamples - sampleIdx);
    out[pos++] = 0xff;
    out[pos++] = 0xf8;
    out[pos++] = 0x70;
    out[pos++] = ((channelsMinus1 & 0x0f) << 4) | 0x08;
    out[pos++] = frameNum & 0x7f;
    out[pos++] = ((count - 1) >> 8) & 0xff;
    out[pos++] = (count - 1) & 0xff;
    out[pos++] = 0x00;
    out[pos++] = 0x02;
    for (let i = 0; i < count; i++) {
      const clamped = Math.max(-1, Math.min(1, samples[sampleIdx + i]));
      const pcm = clamped < 0 ? Math.round(clamped * 0x8000) : Math.round(clamped * 0x7fff);
      out[pos++] = (pcm >> 8) & 0xff;
      out[pos++] = pcm & 0xff;
    }
    if (isStereo && rightSamples) {
      out[pos++] = 0x02;
      for (let i = 0; i < count; i++) {
        const clamped = Math.max(-1, Math.min(1, rightSamples[sampleIdx + i]));
        const pcm = clamped < 0 ? Math.round(clamped * 0x8000) : Math.round(clamped * 0x7fff);
        out[pos++] = (pcm >> 8) & 0xff;
        out[pos++] = pcm & 0xff;
      }
    }
    sampleIdx += count;
    out[pos++] = 0x00;
    out[pos++] = 0x00;
  }

  return out.subarray(0, pos);
}

/**
 * Encodes Float32Array PCM into real Opus audio using Web Audio + MediaRecorder (mono or stereo).
 */
export async function encodeOpusWebm(
  samples: Float32Array,
  sampleRate: number,
  bitrateKbps = 128,
  rightSamples?: Float32Array
): Promise<{ blob: Blob; ext: string }> {
  const mimeCandidates = ['audio/ogg;codecs=opus', 'audio/webm;codecs=opus', 'audio/webm'];
  const supportedMime = mimeCandidates.find((m) => typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(m));
  if (!supportedMime) {
    throw new Error('Opus MediaRecorder encoding is not supported by this browser');
  }

  const isStereo = Boolean(rightSamples && rightSamples.length === samples.length);
  const numChannels = isStereo ? 2 : 1;
  const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  let ctx: AudioContext;
  try {
    ctx = new Ctx({ sampleRate });
  } catch {
    ctx = new Ctx();
  }
  const buffer = ctx.createBuffer(numChannels, samples.length, sampleRate);
  buffer.getChannelData(0).set(samples);
  if (isStereo && rightSamples) {
    buffer.getChannelData(1).set(rightSamples);
  }

  const src = ctx.createBufferSource();
  src.buffer = buffer;
  const dest = ctx.createMediaStreamDestination();
  src.connect(dest);

  const clampedBitrate = Math.max(32, Math.min(510, bitrateKbps)) * 1000;
  const recorder = new MediaRecorder(dest.stream, { mimeType: supportedMime, audioBitsPerSecond: clampedBitrate });
  const chunks: BlobPart[] = [];

  return await new Promise((resolve, reject) => {
    recorder.ondataavailable = (e) => {
      if (e.data.size > 0) chunks.push(e.data);
    };
    recorder.onerror = () => {
      ctx.close().catch(() => {});
      reject(new Error('MediaRecorder Opus encoding failed'));
    };
    recorder.onstop = () => {
      ctx.close().catch(() => {});
      const ext = supportedMime.includes('ogg') ? 'ogg' : 'webm';
      resolve({ blob: new Blob(chunks, { type: supportedMime }), ext });
    };
    src.onended = () => {
      if (recorder.state === 'recording') recorder.stop();
    };
    recorder.start();
    src.start();
  });
}

export function buildSessionMetadataJson(session: RecordingSession): string {
  return JSON.stringify(
    {
      application: 'Saturn Pro Audio',
      sessionId: session.id,
      name: session.name,
      createdAt: session.createdAt,
      audio: {
        sampleRate: session.sampleRate,
        bufferSize: session.bufferSize,
        channelLayout: session.channelLayout ?? 'stereo',
        driver: session.driverName,
        device: session.deviceName,
        durationSec: session.durationSec,
        peakDb: session.peakDb,
        rmsDb: session.rmsDb,
      },
      tracks: {
        raw: session.hasRawTrack,
        processed: session.hasProcessedTrack,
      },
      dspConfig: session.dspConfig,
      dspProfileName: session.dspProfileName,
      quality: session.quality,
    },
    null,
    2
  );
}

export function estimateExportSizeKb(
  durationSec: number,
  sampleRate: number,
  format: ExportFormat,
  bitDepth: BitDepthOption,
  opusBitrateKbps = 128,
  channels = 1
): number {
  const ch = Math.max(1, channels);
  const samples = durationSec * sampleRate * ch;
  if (format === 'WAV') {
    const bps = bitDepth === '32f' ? 4 : bitDepth === '24bit' ? 3 : 2;
    return Math.max(1, Math.round((samples * bps + 44) / 1024));
  }
  if (format === 'FLAC') {
    const bps = bitDepth === '24bit' ? 3 : 2;
    return Math.max(1, Math.round((samples * bps * 0.58) / 1024));
  }
  return Math.max(1, Math.round((durationSec * opusBitrateKbps * 1000) / 8 / 1024));
}
