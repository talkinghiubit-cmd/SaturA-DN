import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeEngineMemoryFootprintBytes,
  formatBytesCompact,
  getCompactionPlan,
} from './memoryOptimizer';

test('getCompactionPlan reduces ring buffers and retains smaller pools in lowRamMode', () => {
  const std = getCompactionPlan(false);
  const low = getCompactionPlan(true);
  assert.equal(std.targetHistoryLength, 4096);
  assert.equal(low.targetHistoryLength, 2048);
  assert.ok(low.targetFftRingCapacity < std.targetFftRingCapacity);
  assert.ok(low.retainMaxEvents < std.retainMaxEvents);
});

test('computeEngineMemoryFootprintBytes and formatBytesCompact format KB and MB cleanly', () => {
  const bytes = computeEngineMemoryFootprintBytes({
    waveformHistoryBytes: 4096 * 4 * 3,
    fftBuffersBytes: 64 * 1024 * 4,
    recordingChunksBytes: 0,
    noisePrintBytes: 1024 * 4 * 3,
    sessionCacheBytes: 1024 * 1024 * 2,
  });
  assert.ok(bytes > 2 * 1024 * 1024);
  assert.ok(formatBytesCompact(bytes).endsWith('MB'));
  assert.equal(formatBytesCompact(49152), '48 KB');
});
