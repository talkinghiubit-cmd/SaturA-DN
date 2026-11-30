import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clampDigitalTrimDb,
  clampPreampGainDb,
  dbToLinearGain,
  dragDeltaToGainDb,
  evaluatePreDspClip,
  gainDbToAngleDeg,
  getClipLedStatus,
  stepPreampGainDb,
} from './gainKnob';

test('gainDbToAngleDeg maps [-12, 0, +12] dB cleanly to [-135, 0, +135] deg', () => {
  assert.equal(gainDbToAngleDeg(-12), -135);
  assert.equal(gainDbToAngleDeg(0), 0);
  assert.equal(gainDbToAngleDeg(12), 135);
  assert.equal(gainDbToAngleDeg(99), 135);
  assert.equal(gainDbToAngleDeg(-99), -135);
});

test('clampDigitalTrimDb enforces [-24, +24] dB bounds and dbToLinearGain scales accurately', () => {
  assert.equal(clampDigitalTrimDb(-24), -24);
  assert.equal(clampDigitalTrimDb(24), 24);
  assert.equal(clampDigitalTrimDb(-36), -24);
  assert.equal(clampDigitalTrimDb(36), 24);
  assert.equal(clampDigitalTrimDb(Number.NaN), 0);
  assert.ok(Math.abs(dbToLinearGain(24) - Math.pow(10, 24 / 20)) < 1e-6);
  assert.ok(Math.abs(dbToLinearGain(-24) - Math.pow(10, -24 / 20)) < 1e-6);
  assert.equal(dbToLinearGain(0), 1);
});

test('dragDeltaToGainDb and stepPreampGainDb handle coarse, fine, and clamped adjustments', () => {
  assert.equal(dragDeltaToGainDb(0, -50, 0, false), 7);
  assert.equal(dragDeltaToGainDb(0, 50, 0, false), -7);
  assert.equal(dragDeltaToGainDb(10, -100, 0, false), 12);
  assert.equal(dragDeltaToGainDb(0, -10, 0, true), 0.4);
  assert.equal(stepPreampGainDb(0, 3), 1.5);
  assert.equal(stepPreampGainDb(-11.5, -4), -12);
  assert.equal(clampPreampGainDb(Number.NaN), 0);
});

test('evaluatePreDspClip measures true pre-DSP peaks and clip sample counts', () => {
  const clean = new Float32Array([0.25, -0.5, 0.7]);
  const cleanRes = evaluatePreDspClip(clean);
  assert.equal(cleanRes.clipped, false);
  assert.equal(cleanRes.clipSamples, 0);
  assert.ok(Math.abs(cleanRes.peakDb - -3.1) < 0.2);

  const hot = new Float32Array([0.5, 1.05, -1.2, 0.3]);
  const hotRes = evaluatePreDspClip(hot);
  assert.equal(hotRes.clipped, true);
  assert.equal(hotRes.clipSamples, 2);
  assert.ok(hotRes.peakDb > 0);
});

test('getClipLedStatus resolves standby, signal, hot, and latched clip states', () => {
  assert.equal(getClipLedStatus(false, null, false, false), 'standby');
  assert.equal(getClipLedStatus(true, -18, false, false), 'signal');
  assert.equal(getClipLedStatus(true, -2.1, false, false), 'hot');
  assert.equal(getClipLedStatus(true, -18, false, true), 'clip');
  assert.equal(getClipLedStatus(true, 0.2, true, false), 'clip');
});
