import test from 'node:test';
import assert from 'node:assert/strict';
import { PhaseCancelProcessor, PHASE_PRINT_FRAMES } from './phaseCancel';

test('PhaseCancelProcessor is strictly passthrough with zero inverted wave when disabled', () => {
  const proc = new PhaseCancelProcessor();
  const block = new Float32Array(256);
  for (let i = 0; i < block.length; i++) {
    block[i] = 0.25 * Math.sin((2 * Math.PI * 187.5 * i) / 48000);
  }
  const res = proc.processBlock(block, 'NOISE');
  assert.equal(res.output, block);
  assert.equal(res.cancelDb, 0);
  assert.ok(res.invertedWave.every((v) => v === 0));
});

test('PhaseCancelProcessor captures noise print and eliminates steady background tone on demand via inverted wave', () => {
  const proc = new PhaseCancelProcessor();
  proc.setConfig({ enabled: false, mode: 'noise-print', mix: 1.0, shiftSamples: 0 });
  proc.armNoisePrintCapture(PHASE_PRINT_FRAMES);

  // Feed steady harmonic background hum aligned with PHASE_PRINT_SIZE (1024 samples -> 48000/1024 * 4 = 187.5 Hz)
  const bgFrame = new Float32Array(256);
  const makeBg = (offset: number) => {
    for (let i = 0; i < bgFrame.length; i++) {
      bgFrame[i] = 0.2 * Math.sin((2 * Math.PI * 4 * (offset + i)) / 1024);
    }
    return bgFrame;
  };

  let cursor = 0;
  for (let f = 0; f < PHASE_PRINT_FRAMES; f++) {
    proc.processBlock(makeBg(cursor), 'NOISE');
    cursor += bgFrame.length;
  }
  assert.equal(proc.printReady, true);

  // Enable on-demand phase cancellation
  proc.setConfig({ enabled: true, mode: 'noise-print', mix: 1.0, shiftSamples: 0 });
  const testFrame = new Float32Array(makeBg(cursor));
  const cancelled = proc.processBlock(testFrame, 'NOISE');

  let rmsIn = 0;
  let rmsOut = 0;
  for (let i = 0; i < testFrame.length; i++) {
    rmsIn += testFrame[i] * testFrame[i];
    rmsOut += cancelled.output[i] * cancelled.output[i];
  }
  rmsIn = Math.sqrt(rmsIn / testFrame.length);
  rmsOut = Math.sqrt(rmsOut / testFrame.length);

  assert.ok(rmsOut < rmsIn * 0.05, `Expected inverted wave cancellation to drop RMS by >26 dB, in=${rmsIn}, out=${rmsOut}`);
  assert.ok(cancelled.cancelDb > 20, `Expected >20 dB cancel depth, got ${cancelled.cancelDb}`);
});

test('PhaseCancelProcessor adaptive mode preserves active speech and does not learn speech into cancellation print', () => {
  const proc = new PhaseCancelProcessor();
  proc.setConfig({ enabled: true, mode: 'adaptive', mix: 1.0 });

  // Feed 1500 Hz speech burst labeled SPEECH (not aligned to adaptive noise)
  const speech = new Float32Array(256);
  for (let i = 0; i < speech.length; i++) {
    speech[i] = 0.35 * Math.sin((2 * Math.PI * 1500 * i) / 48000);
  }
  const res = proc.processBlock(speech, 'SPEECH');
  assert.ok(Math.abs(res.output[40] - speech[40]) < 1e-6, 'Speech must remain untouched when adaptive print has not learned speech');
});
