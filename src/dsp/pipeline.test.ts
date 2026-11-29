import test from 'node:test';
import assert from 'node:assert/strict';
import {
  RingBuffer,
  HighPassFilter,
  VoiceEqProcessor,
  LimiterProcessor,
  DspPipeline,
  calculateLatencyMs,
  computeFftMagnitudeDb,
  computeRealQualityMetrics,
  computeCombinedFilterCurveDb,
} from './pipeline';
import { encodeWav, encodeFlacVerbatim, estimateExportSizeKb } from './exporter';

test('RingBuffer pushes, pops, and tracks overruns/underruns accurately', () => {
  const rb = new RingBuffer(8);
  const input = new Float32Array([0.1, 0.2, 0.3, 0.4]);
  assert.equal(rb.push(input), 4);
  assert.equal(rb.availableRead, 4);
  assert.equal(rb.fillRatio, 0.5);

  const out = new Float32Array(4);
  assert.equal(rb.pop(out), 4);
  assert.ok(Math.abs(out[0] - 0.1) < 1e-6);
  assert.ok(Math.abs(out[3] - 0.4) < 1e-6);
  assert.equal(rb.availableRead, 0);

  rb.pop(out);
  assert.equal(rb.underruns, 1);

  const oversize = new Float32Array(12);
  assert.equal(rb.push(oversize), 8);
  assert.equal(rb.overruns, 1);
});

test('HighPassFilter attenuates DC / sub-bass while passing 1 kHz speech energy', () => {
  const hpf = new HighPassFilter(100, true);
  const ctx = {
    sampleRate: 48000,
    vadConfidence: 0,
    vadState: 'SILENCE' as const,
    noiseFloorRms: 0.01,
    gainReductionDb: 0,
    noiseReductionDb: 0,
  };

  const dc = new Float32Array(2048).fill(0.5);
  const dcOut = hpf.process(dc, ctx);
  assert.ok(Math.abs(dcOut[2047]) < 0.05, `Expected DC settled near 0, got ${dcOut[2047]}`);

  hpf.reset();
  const sine = new Float32Array(1024);
  for (let i = 0; i < sine.length; i++) {
    sine[i] = 0.5 * Math.sin((2 * Math.PI * 1000 * i) / 48000);
  }
  const sineOut = hpf.process(sine, ctx);
  let rmsOut = 0;
  for (let i = 256; i < sineOut.length; i++) {
    rmsOut += sineOut[i] * sineOut[i];
  }
  rmsOut = Math.sqrt(rmsOut / (sineOut.length - 256));
  assert.ok(rmsOut > 0.3, `Expected 1 kHz tone preserved, RMS=${rmsOut}`);
});

test('LimiterProcessor prevents samples from exceeding -1 dB ceiling', () => {
  const limiter = new LimiterProcessor(-1.0, true);
  const ceiling = Math.pow(10, -1.0 / 20);
  const ctx = {
    sampleRate: 48000,
    vadConfidence: 0.9,
    vadState: 'SPEECH' as const,
    noiseFloorRms: 0.01,
    gainReductionDb: 0,
    noiseReductionDb: 0,
  };

  const hot = new Float32Array([1.8, -1.5, 0.99, -0.95, 2.5]);
  const limited = limiter.process(hot, ctx);
  for (const sample of limited) {
    assert.ok(Math.abs(sample) <= ceiling + 1e-6, `Sample ${sample} exceeded ceiling ${ceiling}`);
  }
  assert.ok(ctx.gainReductionDb > 0);
});

test('DspPipeline detects SILENCE on zero frames and SPEECH on active harmonic frames', () => {
  const pipeline = new DspPipeline(48000);
  const silence = new Float32Array(512).fill(0);
  const silRes = pipeline.processBlock(silence);
  assert.equal(silRes.context.vadState, 'SILENCE');

  // Feed quiet background floor first, then active vocal signal
  const bg = new Float32Array(512);
  for (let i = 0; i < bg.length; i++) {
    bg[i] = 0.004 * Math.sin(2 * Math.PI * 60 * (i / 48000));
  }
  pipeline.processBlock(bg);

  const speech = new Float32Array(1024);
  for (let i = 0; i < speech.length; i++) {
    const t = i / 48000;
    speech[i] = 0.25 * Math.sin(2 * Math.PI * 180 * t) + 0.15 * Math.sin(2 * Math.PI * 540 * t);
  }
  let lastState = 'SILENCE';
  for (let k = 0; k < 6; k++) {
    lastState = pipeline.processBlock(speech).context.vadState;
  }
  assert.equal(lastState, 'SPEECH');
});

test('computeFftMagnitudeDb peaks at the injected 1.5 kHz bin', () => {
  const fftSize = 512;
  const sampleRate = 48000;
  const freq = 1500;
  const signal = new Float32Array(fftSize);
  for (let i = 0; i < fftSize; i++) {
    signal[i] = 0.8 * Math.sin((2 * Math.PI * freq * i) / sampleRate);
  }
  const mags = computeFftMagnitudeDb(signal, fftSize);
  let peakBin = 0;
  let peakVal = -Infinity;
  for (let i = 0; i < mags.length; i++) {
    if (mags[i] > peakVal) {
      peakVal = mags[i];
      peakBin = i;
    }
  }
  const expectedBin = Math.round((freq * fftSize) / sampleRate);
  assert.ok(Math.abs(peakBin - expectedBin) <= 1, `Expected peak near bin ${expectedBin}, got ${peakBin}`);
});

test('calculateLatencyMs and real quality metrics compute physical dB values and integrity', () => {
  assert.equal(calculateLatencyMs(256, 48000), 5.33);
  const silent = new Float32Array(256);
  const qSilent = computeRealQualityMetrics(silent, 0, 0);
  assert.equal(qSilent.snrDb, null);
  assert.equal(qSilent.headroomDb, null);
  assert.equal(qSilent.dcOffsetPct, null);
  assert.equal(qSilent.clippedSamples, 0);

  const proc = new Float32Array(256).fill(0.1); // -20 dBFS, +10% DC mean
  const qActive = computeRealQualityMetrics(proc, 0.005, 1.2, 3); // noise ~ -46 dBFS -> SNR ~ 26 dB
  assert.ok(qActive.snrDb !== null && qActive.snrDb > 20);
  assert.equal(qActive.gainReductionDb, 1.2);
  assert.ok(qActive.headroomDb !== null && Math.abs(qActive.headroomDb - 20.0) < 0.2);
  assert.equal(qActive.dcOffsetPct, 10.0);
  assert.equal(qActive.clippedSamples, 3);
});

test('encodeWav and encodeFlacVerbatim produce valid binary headers', () => {
  const samples = new Float32Array([0, 0.25, -0.25, 0.5]);
  const wav32 = encodeWav(samples, 48000, '32f');
  assert.equal(String.fromCharCode(...wav32.slice(0, 4)), 'RIFF');
  assert.equal(String.fromCharCode(...wav32.slice(8, 12)), 'WAVE');
  assert.equal(wav32.length, 44 + samples.length * 4);

  const flac = encodeFlacVerbatim(samples, 48000);
  assert.equal(String.fromCharCode(...flac.slice(0, 4)), 'fLaC');
  assert.ok(estimateExportSizeKb(10, 48000, 'WAV', '32f') > 1000);
});

test('VoiceEqProcessor shapes 3-band EQ gain accurately and passes flat signals untouched', () => {
  const ctx = {
    sampleRate: 48000,
    vadConfidence: 0.9,
    vadState: 'SPEECH' as const,
    noiseFloorRms: 0.005,
    gainReductionDb: 0,
    noiseReductionDb: 0,
  };

  const eq = new VoiceEqProcessor(0, 0, 0, true);
  const input100Hz = new Float32Array(2048);
  for (let i = 0; i < input100Hz.length; i++) {
    input100Hz[i] = 0.25 * Math.sin((2 * Math.PI * 100 * i) / 48000);
  }
  const flatOut = eq.process(input100Hz, ctx);
  assert.equal(flatOut[500], input100Hz[500]);

  eq.setGains(-6, 0, 6);
  const cutLowOut = eq.process(input100Hz, ctx);
  const rms = (buf: Float32Array) => {
    let sum = 0;
    for (let i = 512; i < buf.length; i++) sum += buf[i] * buf[i];
    return Math.sqrt(sum / (buf.length - 512));
  };
  assert.ok(rms(cutLowOut) < rms(input100Hz) * 0.65, 'Expected -6 dB low shelf to attenuate 100 Hz');

  eq.reset();
  const input10kHz = new Float32Array(2048);
  for (let i = 0; i < input10kHz.length; i++) {
    input10kHz[i] = 0.2 * Math.sin((2 * Math.PI * 10000 * i) / 48000);
  }
  const boostHighOut = eq.process(input10kHz, ctx);
  assert.ok(rms(boostHighOut) > rms(input10kHz) * 1.4, 'Expected +6 dB high shelf to boost 10 kHz');
});

test('DspPipeline inputGainDb trims pre-DSP signal and computeCombinedFilterCurveDb matches HPF + EQ', () => {
  const pipeline = new DspPipeline(48000, {
    inputGainDb: 6,
    hpfEnabled: false,
    vadEnabled: false,
    deepFilterEnabled: false,
    rnnoiseEnabled: false,
    eqEnabled: false,
    agcEnabled: false,
    limiterEnabled: false,
  });

  const block = new Float32Array(256).fill(0.1);
  const res = pipeline.processBlock(block);
  const expected = 0.1 * Math.pow(10, 6 / 20);
  assert.ok(Math.abs(res.output[100] - expected) < 1e-4, `Expected ${expected}, got ${res.output[100]}`);

  const curve = computeCombinedFilterCurveDb(
    [30, 120, 1800, 8000],
    {
      inputGainDb: 0,
      hpfEnabled: true,
      hpfCutoffHz: 100,
      eqEnabled: true,
      eqLowGainDb: 0,
      eqMidGainDb: 6,
      eqHighGainDb: 0,
    },
    48000
  );
  assert.ok(curve[0] < -15, `Expected 30 Hz attenuation below -15 dB, got ${curve[0]}`);
  assert.ok(Math.abs(curve[2] - 6.0) < 0.3, `Expected 1.8 kHz peak near +6 dB, got ${curve[2]}`);
});

test('DspPipeline detects pre-DSP preamp clipping when inputGainDb overdrives input even with Limiter active', () => {
  const pipeline = new DspPipeline(48000, {
    inputGainDb: 12,
    hpfEnabled: false,
    vadEnabled: false,
    deepFilterEnabled: false,
    rnnoiseEnabled: false,
    eqEnabled: false,
    agcEnabled: false,
    limiterEnabled: true,
    limiterCeilingDb: -1.0,
  });

  const block = new Float32Array(256);
  for (let i = 0; i < block.length; i++) {
    block[i] = 0.4 * Math.sin((2 * Math.PI * 1000 * i) / 48000);
  }
  const res = pipeline.processBlock(block);
  assert.ok((res.context.preampClipSamples ?? 0) > 0, 'Expected pre-DSP clipped samples to be counted');
  assert.ok((res.context.preampPeakDb ?? -60) > 0, `Expected pre-DSP peak above 0 dBFS, got ${res.context.preampPeakDb}`);
  for (const s of res.output) {
    assert.ok(Math.abs(s) <= 0.892, `Expected limiter to keep output <= -1 dBFS, got ${s}`);
  }
});

test('encodeWav supports 24-bit integer PCM encoding and computeCombinedFilterCurveDb tracks eqMidFreqHz', () => {
  const samples = new Float32Array([0, 0.5, -0.5, 1.0]);
  const wav24 = encodeWav(samples, 96000, '24bit');
  assert.equal(String.fromCharCode(...wav24.slice(0, 4)), 'RIFF');
  assert.equal(wav24.length, 44 + samples.length * 3);
  assert.ok(estimateExportSizeKb(10, 96000, 'WAV', '24bit') > 2000);

  const curve = computeCombinedFilterCurveDb(
    [700, 1800],
    {
      inputGainDb: 0,
      hpfEnabled: false,
      hpfCutoffHz: 85,
      eqEnabled: true,
      eqLowGainDb: 0,
      eqMidGainDb: 6,
      eqMidFreqHz: 700,
      eqMidQ: 2.0,
      eqHighGainDb: 0,
    },
    48000
  );
  assert.ok(Math.abs(curve[0] - 6.0) < 0.3, `Expected 700 Hz peak near +6 dB, got ${curve[0]}`);
  assert.ok(curve[1] < 2.0, `Expected 1.8 kHz skirt well below 700 Hz narrow Q=2 peak, got ${curve[1]}`);
});
