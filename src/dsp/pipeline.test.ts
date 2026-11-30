import test from 'node:test';
import assert from 'node:assert/strict';
import {
  RingBuffer,
  HighPassFilter,
  NoiseGateProcessor,
  VoiceEqProcessor,
  SslCompressorProcessor,
  LimiterProcessor,
  DspPipeline,
  calculateLatencyMs,
  computeFftMagnitudeDb,
  computeRealQualityMetrics,
  computeCombinedFilterCurveDb,
  type ProcessContext,
} from './pipeline';
import { encodeWav, encodeFlacVerbatim, estimateExportSizeKb } from './exporter';
import { DEFAULT_DSP_CONFIG } from './presets';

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

test('DspPipeline phaseInvert flips input polarity cleanly (-1.0x)', () => {
  const pipeline = new DspPipeline(48000, {
    phaseInvert: true,
    inputGainDb: 0,
    hpfEnabled: false,
    gateEnabled: false,
    vadEnabled: false,
    deepFilterEnabled: false,
    rnnoiseEnabled: false,
    eqEnabled: false,
    compEnabled: false,
    agcEnabled: false,
    limiterEnabled: false,
  });

  const block = new Float32Array([0.25, -0.4, 0.125, -0.75]);
  const res = pipeline.processBlock(block);
  for (let i = 0; i < block.length; i++) {
    assert.ok(Math.abs(res.output[i] - -block[i]) < 1e-6, `Expected inverted sample at ${i}`);
  }
});

test('NoiseGateProcessor silences low-level background noise and opens on loud signal', () => {
  const gate = new NoiseGateProcessor(-30, 50, true);
  const ctx: ProcessContext = {
    sampleRate: 48000,
    vadConfidence: 0.5,
    vadState: 'NOISE',
    noiseFloorRms: 0.005,
    gainReductionDb: 0,
    noiseReductionDb: 0,
  };

  // Quiet -50 dBFS noise (amplitude ~ 0.003) -> should close and attenuate
  const quiet = new Float32Array(4800);
  for (let i = 0; i < quiet.length; i++) {
    quiet[i] = 0.003 * Math.sin((2 * Math.PI * 200 * i) / 48000);
  }
  gate.process(quiet, ctx);
  const quietOut = gate.process(quiet, ctx);
  assert.equal(ctx.gateState, 'CLOSED');
  assert.ok((ctx.gateAttenuationDb ?? 0) > 20, `Expected heavy gate attenuation, got ${ctx.gateAttenuationDb}`);
  assert.ok(Math.abs(quietOut[quietOut.length - 1]) < 0.0002);

  // Loud -12 dBFS voice tone (amplitude 0.25) -> should open immediately
  const loud = new Float32Array(1024);
  for (let i = 0; i < loud.length; i++) {
    loud[i] = 0.25 * Math.sin((2 * Math.PI * 440 * i) / 48000);
  }
  const loudOut = gate.process(loud, ctx);
  assert.equal(ctx.gateState, 'OPEN');
  assert.ok(Math.abs(loudOut[loudOut.length - 1]) > 0.05);
});

test('SslCompressorProcessor reduces peaks above threshold according to ratio and reports gain reduction', () => {
  const comp = new SslCompressorProcessor(-20, 4.0, 1.0, 80, true);
  const ctx: ProcessContext = {
    sampleRate: 48000,
    vadConfidence: 0.9,
    vadState: 'SPEECH',
    noiseFloorRms: 0.002,
    gainReductionDb: 0,
    noiseReductionDb: 0,
  };

  // Hot -6 dBFS sine (0.5 peak) -> 14 dB over -20 dBFS threshold -> ~10.5 dB GR at 4:1
  const hot = new Float32Array(2400);
  for (let i = 0; i < hot.length; i++) {
    hot[i] = 0.5 * Math.sin((2 * Math.PI * 1000 * i) / 48000);
  }
  const compressed = comp.process(hot, ctx);
  assert.ok((ctx.compGainReductionDb ?? 0) > 4, `Expected compressor GR > 4 dB, got ${ctx.compGainReductionDb}`);
  let outPeak = 0;
  for (let i = 1200; i < compressed.length; i++) {
    const a = Math.abs(compressed[i]);
    if (a > outPeak) outPeak = a;
  }
  assert.ok(outPeak < 0.35, `Expected compressed peak well below 0.5, got ${outPeak}`);
});

test('DspPipeline digitalTrimDb allows +/- 24 dB adjustment before hitting the dynamics chain', () => {
  // Quiet -32 dBFS signal (amp ~ 0.025) below -18 dBFS compressor threshold
  const quiet = new Float32Array(2048);
  for (let i = 0; i < quiet.length; i++) {
    quiet[i] = 0.025 * Math.sin((2 * Math.PI * 1000 * i) / 48000);
  }

  const pipeTrimmed = new DspPipeline(48000, {
    digitalTrimDb: 24,
    hpfEnabled: false,
    gateEnabled: false,
    vadEnabled: false,
    deepFilterEnabled: false,
    rnnoiseEnabled: false,
    eqEnabled: false,
    compEnabled: true,
    compThresholdDb: -18,
    compRatio: 4.0,
    compAttackMs: 1.0,
    compReleaseMs: 80,
    agcEnabled: false,
    limiterEnabled: false,
  });
  const boostedRes = pipeTrimmed.processBlock(quiet);
  // +24 dB pushes -32 dBFS -> -8 dBFS (10 dB above -18 dBFS threshold), triggering SSL GR
  assert.ok(
    (boostedRes.context.compGainReductionDb ?? 0) > 3,
    `Expected +24dB trim to drive compressor GR > 3 dB, got ${boostedRes.context.compGainReductionDb}`
  );

  // Hot 0 dBFS signal cut by -24 dB drops to -24 dBFS (below -18 dBFS threshold), zero GR
  const hot = new Float32Array(2048);
  for (let i = 0; i < hot.length; i++) {
    hot[i] = 0.9 * Math.sin((2 * Math.PI * 1000 * i) / 48000);
  }
  pipeTrimmed.reset();
  pipeTrimmed.updateConfig({
    ...DEFAULT_DSP_CONFIG,
    inputGainDb: 0,
    digitalTrimDb: -24,
    phaseInvert: false,
    channelLayout: 'stereo',
    phaseCancelEnabled: false,
    hpfEnabled: false,
    gateEnabled: false,
    vadEnabled: false,
    deepFilterEnabled: false,
    rnnoiseEnabled: false,
    eqEnabled: false,
    deEsserEnabled: false,
    compEnabled: true,
    compThresholdDb: -18,
    compRatio: 4.0,
    compAttackMs: 1.0,
    compReleaseMs: 80,
    agcEnabled: false,
    limiterEnabled: false,
    wetDryMix: 1.0,
    monitorGain: 1.0,
    masterVolume: 1.0,
  });
  const cutRes = pipeTrimmed.processBlock(hot);
  assert.ok(
    (cutRes.context.compGainReductionDb ?? 0) < 0.05,
    `Expected -24dB trim to keep hot signal below compressor threshold, got GR=${cutRes.context.compGainReductionDb}`
  );
  assert.equal(cutRes.context.preampClipSamples, 0);
});

test('DspPipeline De-Esser tames sibilance in processed vocal chain before compressor', () => {
  const sr = 48000;
  const pipeline = new DspPipeline(sr, {
    hpfEnabled: false,
    gateEnabled: false,
    vadEnabled: false,
    deepFilterEnabled: false,
    rnnoiseEnabled: false,
    eqEnabled: false,
    deEsserEnabled: true,
    deEsserFreqHz: 7000,
    deEsserThresholdDb: -26,
    compEnabled: false,
    agcEnabled: false,
    limiterEnabled: false,
  });

  const harsh = new Float32Array(3072);
  for (let i = 0; i < harsh.length; i++) {
    harsh[i] = 0.4 * Math.sin((2 * Math.PI * 7000 * i) / sr);
  }
  const res = pipeline.processBlock(harsh);
  assert.ok(
    (res.context.deEsserGainReductionDb ?? 0) > 5,
    `Expected pipeline De-Esser GR > 5 dB on 7 kHz sibilance, got ${res.context.deEsserGainReductionDb}`
  );
  assert.ok((res.context.deEsserSidechainDb ?? -96) > -15);
});

test('Default DspPipeline preserves clean sine wave linearly without zero-crossing chopping distortion', () => {
  const sr = 48000;
  const pipeline = new DspPipeline(sr);

  // Feed quiet ambient noise floor first so DeepFilterNet learns the room floor
  const floor = new Float32Array(2048);
  for (let i = 0; i < floor.length; i++) {
    floor[i] = 0.002 * Math.sin((2 * Math.PI * 120 * i) / sr);
  }
  const floorOut = pipeline.processBlock(floor);
  assert.ok(floorOut.context.noiseReductionDb >= 0);

  // Now feed a clean -14 dBFS 440 Hz vocal-level sine wave across multiple blocks
  const block = new Float32Array(1024);
  for (let i = 0; i < block.length; i++) {
    block[i] = 0.2 * Math.sin((2 * Math.PI * 440 * i) / sr);
  }
  pipeline.processBlock(block);
  const res = pipeline.processBlock(block);

  // Compute zero-lag normalized correlation (excluding minor phase shift by comparing smoothness & THD via 2nd diff)
  let signalEnergy = 0;
  let highFreqGlitchEnergy = 0;
  for (let i = 2; i < res.output.length; i++) {
    const s = res.output[i];
    signalEnergy += s * s;
    const d2 = res.output[i] - 2 * res.output[i - 1] + res.output[i - 2];
    highFreqGlitchEnergy += d2 * d2;
  }
  const smoothnessRatio = Math.sqrt(highFreqGlitchEnergy / Math.max(1e-9, signalEnergy));
  // Pure 440Hz at 48kHz has d2/s ~ (2*pi*440/48000)^2 ~ 0.0033. Zero-crossing discontinuities spike this > 0.08.
  assert.ok(
    smoothnessRatio < 0.025,
    `Expected smooth linear waveform without zero-crossing steps, got roughness ratio=${smoothnessRatio}`
  );
});

test('encodeWav and encodeFlacVerbatim support 2-channel stereo PCM encoding', () => {
  const left = new Float32Array([0.1, -0.2, 0.3, -0.4]);
  const right = new Float32Array([-0.1, 0.2, -0.3, 0.4]);

  const stereoWav = encodeWav(left, 48000, '24bit', right);
  assert.equal(String.fromCharCode(...stereoWav.slice(0, 4)), 'RIFF');
  const view = new DataView(stereoWav.buffer, stereoWav.byteOffset, stereoWav.byteLength);
  assert.equal(view.getUint16(22, true), 2); // 2 channels
  assert.equal(stereoWav.length, 44 + left.length * 2 * 3);

  const stereoFlac = encodeFlacVerbatim(left, 48000, right);
  assert.equal(String.fromCharCode(...stereoFlac.slice(0, 4)), 'fLaC');
  assert.ok(estimateExportSizeKb(10, 48000, 'WAV', '24bit', 128, 2) > estimateExportSizeKb(10, 48000, 'WAV', '24bit', 128, 1));
});

test('HighPassFilter 24 dB/oct slope provides steeper sub-cutoff attenuation than 12 dB/oct', () => {
  const sr = 48000;
  const ctx: ProcessContext = {
    sampleRate: sr,
    vadConfidence: 0.9,
    vadState: 'SPEECH',
    noiseFloorRms: 0.001,
    gainReductionDb: 0,
    noiseReductionDb: 0,
  };
  const rumble = new Float32Array(4096);
  for (let i = 0; i < rumble.length; i++) {
    rumble[i] = 0.5 * Math.sin((2 * Math.PI * 35 * i) / sr);
  }
  const hpf12 = new HighPassFilter(140, true, 12);
  const hpf24 = new HighPassFilter(140, true, 24);
  const out12 = hpf12.process(rumble, ctx);
  const out24 = hpf24.process(rumble, ctx);

  const rmsTail = (arr: Float32Array) => {
    let s = 0;
    for (let i = 2048; i < arr.length; i++) s += arr[i] * arr[i];
    return Math.sqrt(s / (arr.length - 2048));
  };
  assert.ok(rmsTail(out24) < rmsTail(out12) * 0.25, 'Expected 24 dB/oct HPF to attenuate 35 Hz much more than 12 dB/oct');

  const curve12 = computeCombinedFilterCurveDb([35], {
    inputGainDb: 0,
    hpfEnabled: true,
    hpfCutoffHz: 140,
    hpfSlopeDb: 12,
    eqEnabled: false,
    eqLowGainDb: 0,
    eqMidGainDb: 0,
    eqHighGainDb: 0,
  }, sr);
  const curve24 = computeCombinedFilterCurveDb([35], {
    inputGainDb: 0,
    hpfEnabled: true,
    hpfCutoffHz: 140,
    hpfSlopeDb: 24,
    eqEnabled: false,
    eqLowGainDb: 0,
    eqMidGainDb: 0,
    eqHighGainDb: 0,
  }, sr);
  assert.ok(curve24[0] < curve12[0] - 10, `Expected 24 dB/oct curve (${curve24[0]}) << 12 dB/oct (${curve12[0]})`);
});

test('SslCompressorProcessor applies makeup gain and distinguishes Hard vs Wide knee', () => {
  const sr = 48000;
  const ctx: ProcessContext = {
    sampleRate: sr,
    vadConfidence: 0.9,
    vadState: 'SPEECH',
    noiseFloorRms: 0.001,
    gainReductionDb: 0,
    noiseReductionDb: 0,
  };
  // Signal at -20 dBFS (0.1 peak) right at threshold -20 dBFS: Hard knee = 0 GR, Wide knee (8 dB) engages smoothly
  const tone = new Float32Array(2048);
  for (let i = 0; i < tone.length; i++) {
    tone[i] = 0.1 * Math.sin((2 * Math.PI * 1000 * i) / sr);
  }
  const hard = new SslCompressorProcessor(-20, 4.0, 1.0, 80, true, 0, 0);
  const wide = new SslCompressorProcessor(-20, 4.0, 1.0, 80, true, 0, 8);
  hard.process(tone, ctx);
  const hardGr = ctx.compGainReductionDb ?? 0;
  wide.process(tone, ctx);
  const wideGr = ctx.compGainReductionDb ?? 0;
  assert.ok(wideGr > hardGr + 0.3, `Expected Wide knee GR (${wideGr}) > Hard knee GR (${hardGr}) right at threshold`);

  // With +6 dB makeup gain, output doubles (~2x) relative to 0 dB makeup
  const dryComp = new SslCompressorProcessor(-18, 4.0, 1.0, 80, true, 0, 4);
  const makeupComp = new SslCompressorProcessor(-18, 4.0, 1.0, 80, true, 6, 4);
  const outDry = dryComp.process(tone, ctx);
  const outMakeup = makeupComp.process(tone, ctx);
  assert.ok(Math.abs(outMakeup[1500]) > Math.abs(outDry[1500]) * 1.9);
});



