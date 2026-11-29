import test from 'node:test';
import assert from 'node:assert/strict';
import { buildAsioSubscribePayload, parseAsioDriversMessage } from './asioBridge';

test('parseAsioDriversMessage extracts valid driver metadata and rejects malformed items', () => {
  assert.deepEqual(parseAsioDriversMessage(null), []);
  assert.deepEqual(parseAsioDriversMessage({ drivers: [{ id: '', name: '' }, 42] }), []);

  const parsed = parseAsioDriversMessage({
    type: 'asio_drivers',
    drivers: [
      { id: 'focusrite-usb-asio', name: 'Focusrite USB ASIO', channelCount: 2, preferredBufferSize: 128, sampleRates: [44100, 48000, 96000] },
      { name: 'RME Fireface ASIO' },
      { id: 'invalid-no-name' },
    ],
  });

  assert.equal(parsed.length, 2);
  assert.equal(parsed[0].id, 'focusrite-usb-asio');
  assert.equal(parsed[0].channelCount, 2);
  assert.equal(parsed[0].preferredBufferSize, 128);
  assert.deepEqual(parsed[0].sampleRates, [44100, 48000, 96000]);
  assert.equal(parsed[1].id, 'RME Fireface ASIO');
  assert.equal(parsed[1].name, 'RME Fireface ASIO');
});

test('buildAsioSubscribePayload serializes sampleRate, bufferSize, and optional driverId', () => {
  const withoutDriver = JSON.parse(buildAsioSubscribePayload(48000, 128));
  assert.deepEqual(withoutDriver, {
    type: 'asio_subscribe',
    sampleRate: 48000,
    bufferSize: 128,
  });

  const withDriver = JSON.parse(buildAsioSubscribePayload(96000, 64, 'rme-asio', '24bit', 'sum12'));
  assert.deepEqual(withDriver, {
    type: 'asio_subscribe',
    sampleRate: 96000,
    bufferSize: 64,
    driverId: 'rme-asio',
    bitDepth: '24bit',
    channelMode: 'sum12',
  });
});
