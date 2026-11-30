import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateAsioRoundTripLatencyMs,
  canTransitionAsioState,
  decodeAsioSampleBuffer,
  decodeNonInterleavedAsioChannels,
  encodeAsioSampleBuffer,
  getAsioSampleByteSize,
  join64BitAsioPair,
  mixToMonoOrStereoFrame,
  split64BitAsioPair,
  validateAsioBufferSize,
} from './asioCodec';

test('canTransitionAsioState enforces Steinberg ASIO 2.3.4 SDK state machine', () => {
  assert.equal(canTransitionAsioState('UNLOADED', 'LOADED'), true);
  assert.equal(canTransitionAsioState('LOADED', 'INITIALIZED'), true);
  assert.equal(canTransitionAsioState('INITIALIZED', 'PREPARED'), true);
  assert.equal(canTransitionAsioState('PREPARED', 'RUNNING'), true);
  assert.equal(canTransitionAsioState('RUNNING', 'PREPARED'), true);
  assert.equal(canTransitionAsioState('UNLOADED', 'RUNNING'), false);
  assert.equal(canTransitionAsioState('LOADED', 'RUNNING'), false);
});

test('decodeAsioSampleBuffer decodes Int16LSB/MSB, Int24LSB/MSB, Int32LSB24, Float32MSB, and Float64LSB', () => {
  // Int16LSB
  const buf16 = new ArrayBuffer(4);
  const view16 = new DataView(buf16);
  view16.setInt16(0, 16384, true);
  view16.setInt16(2, -32768, true);
  const res16 = decodeAsioSampleBuffer(buf16, 'ASIOSTInt16LSB');
  assert.ok(Math.abs(res16[0] - 0.5) < 1e-4);
  assert.ok(Math.abs(res16[1] - -1.0) < 1e-4);

  // Int16MSB
  const buf16Msb = new ArrayBuffer(4);
  const view16Msb = new DataView(buf16Msb);
  view16Msb.setInt16(0, 16384, false);
  view16Msb.setInt16(2, -16384, false);
  const res16Msb = decodeAsioSampleBuffer(buf16Msb, 'ASIOSTInt16MSB');
  assert.ok(Math.abs(res16Msb[0] - 0.5) < 1e-4);
  assert.ok(Math.abs(res16Msb[1] - -0.5) < 1e-4);

  // Int24LSB (2 samples * 3 bytes = 6 bytes)
  const buf24 = new ArrayBuffer(6);
  const bytes24 = new Uint8Array(buf24);
  bytes24[0] = 0x00;
  bytes24[1] = 0x00;
  bytes24[2] = 0x40;
  bytes24[3] = 0x00;
  bytes24[4] = 0x00;
  bytes24[5] = 0xc0;
  const res24 = decodeAsioSampleBuffer(buf24, 'ASIOSTInt24LSB');
  assert.ok(Math.abs(res24[0] - 0.5) < 1e-5);
  assert.ok(Math.abs(res24[1] - -0.5) < 1e-5);

  // Int32LSB24 (24-bit right-aligned inside 32-bit container)
  const buf32_24 = new ArrayBuffer(8);
  const view32_24 = new DataView(buf32_24);
  view32_24.setInt32(0, 0x00400000, true); // +0.5 of 2^23
  view32_24.setInt32(4, 0x00c00000, true); // -0.5 (sign-extended at bit 23)
  const res32_24 = decodeAsioSampleBuffer(buf32_24, 'ASIOSTInt32LSB24');
  assert.ok(Math.abs(res32_24[0] - 0.5) < 1e-5);
  assert.ok(Math.abs(res32_24[1] - -0.5) < 1e-5);

  // Float32MSB
  const bufF32Msb = new ArrayBuffer(8);
  const viewF32Msb = new DataView(bufF32Msb);
  viewF32Msb.setFloat32(0, 0.25, false);
  viewF32Msb.setFloat32(4, -0.75, false);
  const resF32Msb = decodeAsioSampleBuffer(bufF32Msb, 'ASIOSTFloat32MSB');
  assert.ok(Math.abs(resF32Msb[0] - 0.25) < 1e-6);
  assert.ok(Math.abs(resF32Msb[1] - -0.75) < 1e-6);

  // Float64LSB
  const buf64 = new ArrayBuffer(16);
  const view64 = new DataView(buf64);
  view64.setFloat64(0, 0.75, true);
  view64.setFloat64(8, -0.25, true);
  const res64 = decodeAsioSampleBuffer(buf64, 'ASIOSTFloat64LSB');
  assert.ok(Math.abs(res64[0] - 0.75) < 1e-6);
  assert.ok(Math.abs(res64[1] - -0.25) < 1e-6);
});

test('encodeAsioSampleBuffer round-trips Int16MSB, Int24LSB, Int32LSB24, and Float32MSB', () => {
  const input = new Float32Array([0.5, -0.25, 0, 0.875]);

  for (const fmt of [
    'ASIOSTInt16MSB',
    'ASIOSTInt24LSB',
    'ASIOSTInt32LSB24',
    'ASIOSTFloat32MSB',
    'ASIOSTFloat64MSB',
  ] as const) {
    const encoded = encodeAsioSampleBuffer(input, fmt);
    assert.equal(encoded.byteLength, input.length * getAsioSampleByteSize(fmt));
    const decoded = decodeAsioSampleBuffer(encoded, fmt);
    assert.equal(decoded.length, input.length);
    for (let i = 0; i < input.length; i++) {
      assert.ok(Math.abs(decoded[i] - input[i]) < 1e-3, `Format ${fmt} sample ${i} mismatch`);
    }
  }
});

test('split64BitAsioPair and join64BitAsioPair round-trip ASIOSamples 64-bit {hi, lo}', () => {
  const samplePos = 4294967296 * 3 + 48000; // > 32-bit boundary
  const pair = split64BitAsioPair(samplePos);
  assert.equal(pair.hi, 3);
  assert.equal(pair.lo, 48000);
  assert.equal(join64BitAsioPair(pair), samplePos);
});

test('validateAsioBufferSize enforces Steinberg ASIO SDK granularity (-1, 0, >0)', () => {
  // Power-of-two granularity (-1)
  assert.equal(
    validateAsioBufferSize(190, { minSize: 64, maxSize: 1024, preferredSize: 256, granularity: -1 }),
    128
  );
  // Fixed buffer size (0)
  assert.equal(
    validateAsioBufferSize(128, { minSize: 256, maxSize: 256, preferredSize: 256, granularity: 0 }),
    256
  );
  // Linear step granularity (> 0)
  assert.equal(
    validateAsioBufferSize(110, { minSize: 64, maxSize: 512, preferredSize: 128, granularity: 32 }),
    96
  );
});

test('decodeNonInterleavedAsioChannels and mixToMonoOrStereoFrame handle mono-sum, mono-left, mono-right, stereo', () => {
  const ch0 = new Float32Array([0.8, 0.4]);
  const ch1 = new Float32Array([-0.2, 0.6]);

  const summed = mixToMonoOrStereoFrame([ch0, ch1], 'mono-sum');
  assert.equal(summed.isMono, true);
  assert.ok(Math.abs(summed.mono[0] - 0.3) < 1e-6);
  assert.ok(Math.abs(summed.mono[1] - 0.5) < 1e-6);

  const leftOnly = mixToMonoOrStereoFrame([ch0, ch1], 'mono-left');
  assert.equal(leftOnly.isMono, true);
  assert.ok(Math.abs(leftOnly.mono[0] - 0.8) < 1e-6);

  const rightOnly = mixToMonoOrStereoFrame([ch0, ch1], 'mono-right');
  assert.equal(rightOnly.isMono, true);
  assert.ok(Math.abs(rightOnly.mono[0] - -0.2) < 1e-6);

  const stereo = mixToMonoOrStereoFrame([ch0, ch1], 'stereo');
  assert.equal(stereo.isMono, false);
  assert.ok(Math.abs(stereo.left[0] - 0.8) < 1e-6);
  assert.ok(Math.abs(stereo.right[0] - -0.2) < 1e-6);

  const interleavedBuf = new Float32Array([0.8, 0.4, -0.2, 0.6]).buffer;
  const decodedRight = decodeNonInterleavedAsioChannels(interleavedBuf, 'ASIOSTFloat32LSB', 2, 'mono-right');
  assert.ok(Math.abs(decodedRight[0] - -0.2) < 1e-6);
  assert.ok(Math.abs(decodedRight[1] - 0.6) < 1e-6);
});

test('calculateAsioRoundTripLatencyMs computes ASIO double-buffered + hardware converter latency', () => {
  assert.equal(calculateAsioRoundTripLatencyMs(128, 48000, 32, 48, 2), 7);
});
