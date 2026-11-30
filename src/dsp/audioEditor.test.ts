import assert from 'node:assert/strict';
import test from 'node:test';
import {
  applyFadeBuffers,
  applyLinearGainBuffers,
  buildWaveformPeaks,
  normalizeAudioBuffers,
  renderOfflineDspChain,
  reverseAudioBuffers,
  trimAudioBuffers,
} from './audioEditor';
import { DEFAULT_DSP_CONFIG } from './presets';

test('trimAudioBuffers slices stereo buffers cleanly and computes accurate duration', () => {
  const sr = 48000;
  const left = new Float32Array(sr * 2);
  const right = new Float32Array(sr * 2);
  for (let i = 0; i < left.length; i++) {
    left[i] = i / left.length;
    right[i] = -i / right.length;
  }

  const trimmed = trimAudioBuffers(left, right, sr, 0.5, 1.5);
  assert.equal(trimmed.left.length, sr);
  assert.equal(trimmed.right?.length, sr);
  assert.equal(trimmed.durationSec, 1);
  assert.ok(Math.abs(trimmed.left[0] - 0.25) < 1e-4);
  assert.ok(Math.abs((trimmed.right?.[0] ?? 0) + 0.25) < 1e-4);
});

test('normalizeAudioBuffers scales stereo peak to target dBFS without changing channel balance', () => {
  const left = new Float32Array([0.1, -0.2, 0.05]);
  const right = new Float32Array([0.05, -0.1, 0.025]);
  const norm = normalizeAudioBuffers(left, right, -1.0);
  const expectedPeak = Math.pow(10, -1.0 / 20);
  const actualPeak = Math.max(...Array.from(norm.left).map(Math.abs));
  assert.ok(Math.abs(actualPeak - expectedPeak) < 1e-4);
  assert.ok(Math.abs((norm.right?.[1] ?? 0) / norm.left[1] - 0.5) < 1e-4);
});

test('applyLinearGainBuffers and reverseAudioBuffers transform samples accurately', () => {
  const left = new Float32Array([0.1, 0.2, 0.3]);
  const boosted = applyLinearGainBuffers(left, undefined, 6.0206);
  assert.ok(Math.abs(boosted.left[0] - 0.2) < 1e-3);

  const reversed = reverseAudioBuffers(left, undefined);
  assert.deepEqual(Array.from(reversed.left).map((v) => Number(v.toFixed(2))), [0.3, 0.2, 0.1]);
});

test('applyFadeBuffers ramps start and end smoothly to zero', () => {
  const sr = 8000;
  const ones = new Float32Array(8000).fill(0.5);
  const faded = applyFadeBuffers(ones, undefined, sr, 0.25, 0.25);
  assert.ok(faded.left[0] < 0.01);
  assert.ok(Math.abs(faded.left[4000] - 0.5) < 1e-5);
  assert.ok(faded.left[7999] < 0.01);
});

test('renderOfflineDspChain applies HPF + Limiter + EQ to recorded buffers offline', () => {
  const sr = 48000;
  const n = 4800;
  const raw = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    // Low 30 Hz rumble + 1 kHz speech-band tone
    raw[i] = 0.45 * Math.sin((2 * Math.PI * 30 * i) / sr) + 0.35 * Math.sin((2 * Math.PI * 1000 * i) / sr);
  }

  const rendered = renderOfflineDspChain(raw, undefined, sr, {
    ...DEFAULT_DSP_CONFIG,
    hpfEnabled: true,
    hpfCutoffHz: 120,
    hpfSlopeDb: 24,
    limiterEnabled: true,
    limiterCeilingDb: -1.0,
    deepFilterEnabled: false,
  });

  assert.equal(rendered.left.length, n);
  assert.ok(rendered.peakDb <= -0.9);
  assert.ok(rendered.rmsDb > -30);
});

test('buildWaveformPeaks produces bounded min/max buckets for timeline UI', () => {
  const wave = new Float32Array(1000);
  for (let i = 0; i < wave.length; i++) {
    wave[i] = Math.sin(i * 0.2) * 0.8;
  }
  const buckets = buildWaveformPeaks(wave, undefined, 50);
  assert.equal(buckets.length, 50);
  assert.ok(buckets.some((b) => b.max > 0.5 && b.min < -0.5));
});
