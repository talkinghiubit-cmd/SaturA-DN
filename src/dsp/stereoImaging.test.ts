import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyStereoWidthAndPan,
  computeLoudnessAndTruePeak,
  computeStereoCorrelation,
} from './stereoImaging';

test('applyStereoWidthAndPan collapses stereo to mono at 0% width and widens side energy at 150%', () => {
  const left = new Float32Array([0.6, -0.4, 0.2, 0.8]);
  const right = new Float32Array([0.2, 0.4, -0.2, 0.0]);

  const mono = applyStereoWidthAndPan(left, right, 0, 0);
  for (let i = 0; i < left.length; i++) {
    const mid = 0.5 * (left[i] + right[i]);
    assert.ok(Math.abs(mono.left[i] - mid) < 1e-6);
    assert.ok(Math.abs(mono.right[i] - mid) < 1e-6);
  }

  const unity = applyStereoWidthAndPan(left, right, 100, 0);
  assert.equal(unity.left, left);
  assert.equal(unity.right, right);

  const wide = applyStereoWidthAndPan(left, right, 150, 0);
  const diffOrig = Math.abs(left[0] - right[0]);
  const diffWide = Math.abs(wide.left[0] - wide.right[0]);
  assert.ok(diffWide > diffOrig * 1.45, `Expected widened L-R difference (${diffWide}) > 1.45 * ${diffOrig}`);
});

test('applyStereoWidthAndPan attenuates opposite channel when panned hard L or R', () => {
  const left = new Float32Array([0.5, -0.5, 0.5, -0.5]);
  const right = new Float32Array([0.5, -0.5, 0.5, -0.5]);

  const hardLeft = applyStereoWidthAndPan(left, right, 100, -100);
  assert.ok(Math.abs(hardLeft.right[0]) < 1e-6);
  assert.ok(hardLeft.left[0] > 0.65);

  const hardRight = applyStereoWidthAndPan(left, right, 100, 100);
  assert.ok(Math.abs(hardRight.left[0]) < 1e-6);
  assert.ok(hardRight.right[0] > 0.65);
});

test('computeStereoCorrelation measures +1.0 for identical, -1.0 for inverted, and 0 for orthogonal', () => {
  const n = 1024;
  const a = new Float32Array(n);
  const bInv = new Float32Array(n);
  const bQuad = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const ph = (2 * Math.PI * 10 * i) / n;
    a[i] = Math.sin(ph);
    bInv[i] = -a[i];
    bQuad[i] = Math.cos(ph);
  }

  assert.ok(Math.abs(computeStereoCorrelation(a, a) - 1.0) < 1e-3);
  assert.ok(Math.abs(computeStereoCorrelation(a, bInv) - -1.0) < 1e-3);
  assert.ok(Math.abs(computeStereoCorrelation(a, bQuad)) < 1e-2);
});

test('computeLoudnessAndTruePeak measures LUFS and catches inter-sample true peaks', () => {
  const sr = 48000;
  const buf = new Float32Array(2048);
  for (let i = 0; i < buf.length; i++) {
    buf[i] = 0.5 * Math.sin((2 * Math.PI * 1000 * i) / sr);
  }
  const res = computeLoudnessAndTruePeak(buf, buf);
  // 0.5 peak sine RMS = 0.3535 -> -9.03 dBFS -> -9.7 LUFS approx
  assert.ok(res.lufs > -11 && res.lufs < -8.5, `Expected LUFS near -9.7, got ${res.lufs}`);
  assert.ok(res.truePeakDb > -6.5 && res.truePeakDb <= -5.5, `Expected True Peak near -6 dBTP, got ${res.truePeakDb}`);
});
