import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEESSER_MAX_FREQ_HZ,
  DEESSER_MAX_THRESH_DB,
  DEESSER_MIN_FREQ_HZ,
  DEESSER_MIN_THRESH_DB,
  SslDeEsserProcessor,
  clampDeEsserFreqHz,
  clampDeEsserThresholdDb,
} from './deEsser';
import type { ProcessContext } from './pipeline';

function makeContext(sampleRate = 48000): ProcessContext {
  return {
    sampleRate,
    vadConfidence: 0.9,
    vadState: 'SPEECH',
    noiseFloorRms: 0.002,
    gainReductionDb: 0,
    noiseReductionDb: 0,
  };
}

function measureRms(buf: Float32Array, start = 0): number {
  let sum = 0;
  const count = Math.max(1, buf.length - start);
  for (let i = start; i < buf.length; i++) {
    sum += buf[i] * buf[i];
  }
  return Math.sqrt(sum / count);
}

test('clampDeEsserFreqHz and clampDeEsserThresholdDb enforce valid SSL bounds', () => {
  assert.equal(clampDeEsserFreqHz(1200), DEESSER_MIN_FREQ_HZ);
  assert.equal(clampDeEsserFreqHz(18000), DEESSER_MAX_FREQ_HZ);
  assert.equal(clampDeEsserFreqHz(6540), 6500);
  assert.equal(clampDeEsserFreqHz(Number.NaN), 6500);

  assert.equal(clampDeEsserThresholdDb(-80), DEESSER_MIN_THRESH_DB);
  assert.equal(clampDeEsserThresholdDb(12), DEESSER_MAX_THRESH_DB);
  assert.equal(clampDeEsserThresholdDb(-24.44), -24.4);
  assert.equal(clampDeEsserThresholdDb(Number.POSITIVE_INFINITY), -24);
});

test('SslDeEsserProcessor tames harsh sibilance at tuned frequency while preserving vocal body', () => {
  const sr = 48000;
  const deEsser = new SslDeEsserProcessor(6500, -24, true);
  const ctx = makeContext(sr);

  // 350 Hz fundamental vocal vowel at -6 dBFS (amp 0.5) -> should pass untouched
  const vowel = new Float32Array(2400);
  for (let i = 0; i < vowel.length; i++) {
    vowel[i] = 0.5 * Math.sin((2 * Math.PI * 350 * i) / sr);
  }
  const vowelOut = deEsser.process(vowel, ctx);
  const vowelInRms = measureRms(vowel, 600);
  const vowelOutRms = measureRms(vowelOut, 600);
  const vowelDiffDb = Math.abs(20 * Math.log10(vowelOutRms / vowelInRms));
  assert.ok(vowelDiffDb < 0.5, `Expected 350 Hz vocal body preserved (<0.5 dB change), got ${vowelDiffDb} dB`);
  assert.equal(ctx.deEsserGainReductionDb, 0);

  // 6.5 kHz harsh sibilant burst at -6 dBFS (amp 0.5) -> strongly attenuated
  const sibilance = new Float32Array(3072);
  for (let i = 0; i < sibilance.length; i++) {
    sibilance[i] = 0.5 * Math.sin((2 * Math.PI * 6500 * i) / sr);
  }
  const sibOut = deEsser.process(sibilance, ctx);
  const sibInRms = measureRms(sibilance, 1024);
  const sibOutRms = measureRms(sibOut, 1024);
  const reductionDb = 20 * Math.log10(sibInRms / Math.max(1e-6, sibOutRms));
  assert.ok(reductionDb > 6, `Expected >6 dB sibilance reduction at 6.5 kHz, got ${reductionDb.toFixed(2)} dB`);
  assert.ok((ctx.deEsserGainReductionDb ?? 0) > 6, `Expected metered GR > 6 dB, got ${ctx.deEsserGainReductionDb}`);
});

test('SslDeEsserProcessor responds selectively to tunable frequency and threshold controls', () => {
  const sr = 48000;
  const tone4k = new Float32Array(2400);
  for (let i = 0; i < tone4k.length; i++) {
    tone4k[i] = 0.35 * Math.sin((2 * Math.PI * 4000 * i) / sr); // ~ -9 dBFS
  }

  // Tuned far away (10.5 kHz) should barely trigger on 4 kHz energy
  const deEsserHigh = new SslDeEsserProcessor(10500, -24, true);
  const ctxHigh = makeContext(sr);
  deEsserHigh.process(tone4k, ctxHigh);
  assert.ok((ctxHigh.deEsserGainReductionDb ?? 0) < 1.5, `Expected minimal GR at 10.5 kHz for 4 kHz tone, got ${ctxHigh.deEsserGainReductionDb}`);

  // Tuned directly to 4.0 kHz should engage strongly
  const deEsser4k = new SslDeEsserProcessor(4000, -24, true);
  const ctx4k = makeContext(sr);
  deEsser4k.process(tone4k, ctx4k);
  assert.ok((ctx4k.deEsserGainReductionDb ?? 0) > 6, `Expected strong GR when tuned to 4 kHz, got ${ctx4k.deEsserGainReductionDb}`);

  // Raising threshold to 0 dBFS prevents attenuation on -9 dBFS signal
  deEsser4k.reset();
  deEsser4k.setParams(4000, 0);
  const ctxThresh = makeContext(sr);
  deEsser4k.process(tone4k, ctxThresh);
  assert.equal(ctxThresh.deEsserGainReductionDb, 0);
});

test('SslDeEsserProcessor passes signal unchanged when bypassed', () => {
  const deEsser = new SslDeEsserProcessor(6500, -35, false);
  const ctx = makeContext(48000);
  const input = new Float32Array([0.4, -0.4, 0.25, -0.25]);
  const out = deEsser.process(input, ctx);
  assert.equal(out, input);
  assert.equal(ctx.deEsserGainReductionDb, 0);
});
