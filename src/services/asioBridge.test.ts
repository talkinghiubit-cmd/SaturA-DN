import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AsioBridgeClient,
  buildAsioControlPanelPayload,
  buildAsioFuturePayload,
  buildAsioSubscribePayload,
  createInitialAsioCapabilities,
  detectAsioRuntimeEnvironment,
  formatBrowserSandboxAsioNotice,
  parseAsioCapabilitiesMessage,
  parseAsioDriversMessage,
} from './asioBridge';

test('parseAsioDriversMessage extracts valid driver metadata and rejects malformed items', () => {
  assert.deepEqual(parseAsioDriversMessage(null), []);
  assert.deepEqual(parseAsioDriversMessage({ drivers: [{ id: '', name: '' }, 42] }), []);

  const parsed = parseAsioDriversMessage({
    type: 'asio_drivers',
    drivers: [
      {
        id: 'focusrite-usb-asio',
        name: 'Focusrite USB ASIO',
        clsid: '{AAA-BBB}',
        registryRoot: 'HKLM\\Software\\ASIO',
        channelCount: 2,
        preferredBufferSize: 128,
        sampleRates: [44100, 48000, 96000],
      },
      { name: 'RME Fireface ASIO' },
      { id: 'invalid-no-name' },
    ],
  });

  assert.equal(parsed.length, 2);
  assert.equal(parsed[0].id, 'focusrite-usb-asio');
  assert.equal(parsed[0].clsid, '{AAA-BBB}');
  assert.equal(parsed[0].registryRoot, 'HKLM\\Software\\ASIO');
  assert.equal(parsed[0].channelCount, 2);
  assert.equal(parsed[0].preferredBufferSize, 128);
  assert.deepEqual(parsed[0].sampleRates, [44100, 48000, 96000]);
  assert.equal(parsed[1].id, 'RME Fireface ASIO');
  assert.equal(parsed[1].name, 'RME Fireface ASIO');
});

test('buildAsioSubscribePayload serializes sdkVersion, sampleRate, bufferSize, and optional driverId', () => {
  const withoutDriver = JSON.parse(buildAsioSubscribePayload(48000, 128));
  assert.deepEqual(withoutDriver, {
    type: 'asio_subscribe',
    sdkVersion: '2.3.4',
    sampleRate: 48000,
    bufferSize: 128,
  });

  const withDriver = JSON.parse(buildAsioSubscribePayload(96000, 64, 'rme-asio', '24bit', 'sum12'));
  assert.deepEqual(withDriver, {
    type: 'asio_subscribe',
    sdkVersion: '2.3.4',
    sampleRate: 96000,
    bufferSize: 64,
    driverId: 'rme-asio',
    bitDepth: '24bit',
    channelMode: 'sum12',
  });
});

test('parseAsioCapabilitiesMessage parses ASIO 2.3.4 bufferCaps, latencies, clockSources, and valid FSM transitions', () => {
  const init = createInitialAsioCapabilities();
  assert.equal(init.state, 'UNLOADED');
  assert.equal(init.environment, 'browser-sandbox');

  const loaded = parseAsioCapabilitiesMessage({ state: 'LOADED', driverName: 'Focusrite USB ASIO' }, init);
  assert.equal(loaded.state, 'LOADED');

  const prepared = parseAsioCapabilitiesMessage(
    {
      state: 'INITIALIZED',
      inputChannels: 2,
      outputChannels: 2,
      sampleRate: 96000,
      sampleType: 'ASIOSTInt24LSB',
      bufferCaps: { minSize: 32, maxSize: 2048, preferredSize: 128, granularity: 0 },
      latencies: { inputLatencySamples: 64, outputLatencySamples: 96 },
      clockSources: [{ index: 0, associatedChannel: -1, associatedGroup: -1, isCurrentSource: true, name: 'Internal' }],
    },
    loaded
  );

  assert.equal(prepared.state, 'INITIALIZED');
  assert.equal(prepared.sampleRate, 96000);
  assert.equal(prepared.sampleType, 'ASIOSTInt24LSB');
  assert.equal(prepared.bufferCaps?.preferredSize, 128);
  assert.equal(prepared.latencies?.outputLatencySamples, 96);
  assert.equal(prepared.clockSources[0].name, 'Internal');

  assert.deepEqual(JSON.parse(buildAsioControlPanelPayload('rme')), {
    type: 'asio_control_panel',
    driverId: 'rme',
  });
  assert.deepEqual(JSON.parse(buildAsioFuturePayload('kAsioCanReportOverload')), {
    type: 'asio_future',
    selector: 'kAsioCanReportOverload',
  });
});

test('browser sandbox detection and clean ASIO notice never emit broken bridge daemon error', async () => {
  assert.equal(detectAsioRuntimeEnvironment(), 'browser-sandbox');
  const notice = formatBrowserSandboxAsioNotice();
  assert.equal(notice.includes('No native ASIO® bridge at ws://127.0.0.1:48080/asio'), false);
  assert.equal(notice.includes('AudioWorklet'), true);
  assert.equal(notice.includes('HKLM\\Software\\ASIO'), true);

  let lastStatus = '';
  let lastMsg = '';
  const client = new AsioBridgeClient({
    onStatusChange: (status, message) => {
      lastStatus = status;
      lastMsg = message;
    },
    onPcmFrame: () => {},
  });

  await client.connect('ws://127.0.0.1:48080/asio', 48000, 128);
  assert.equal(lastStatus, 'idle');
  assert.equal(lastMsg, notice);
});
