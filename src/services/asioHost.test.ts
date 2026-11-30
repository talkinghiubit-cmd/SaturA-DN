import test from 'node:test';
import assert from 'node:assert/strict';
import { ASIO_ENGINE_VERSION, ASIO_SYNC_WARMUP_CALLBACKS, AsioHostController } from './asioHost';

test('AsioHostController enforces Steinberg ASIO 2.3.4 FSM and post-buffer latency rules', () => {
  const host = new AsioHostController('native-local-host');
  assert.equal(host.getSnapshot().state, 'UNLOADED');
  assert.equal(host.canQueryExactLatencies(), false);

  assert.equal(host.transitionTo('RUNNING'), false);
  assert.equal(host.transitionTo('LOADED'), true);
  assert.equal(host.transitionTo('INITIALIZED'), true);
  assert.equal(host.canQueryExactLatencies(), false);

  assert.equal(host.transitionTo('PREPARED'), true);
  assert.equal(host.canQueryExactLatencies(), true);
  assert.equal(host.transitionTo('RUNNING'), true);
  assert.equal(host.canQueryExactLatencies(), true);
});

test('AsioHostController stabilizes synchronization after 3 bufferSwitch callbacks', () => {
  const host = new AsioHostController('native-local-host');
  host.transitionTo('LOADED');
  host.transitionTo('INITIALIZED');
  host.transitionTo('PREPARED');
  host.transitionTo('RUNNING');

  for (let i = 1; i < ASIO_SYNC_WARMUP_CALLBACKS; i++) {
    const res = host.recordBufferSwitchCallback({
      samplePosition: i * 128,
      systemTimeNs: i * 2666667,
      sampleRate: 48000,
      speed: 1.0,
    });
    assert.equal(res.syncStabilized, false);
  }

  const stabilized = host.recordBufferSwitchCallback({
    samplePosition: ASIO_SYNC_WARMUP_CALLBACKS * 128,
    systemTimeNs: 8000000,
    sampleRate: 48000,
    speed: 1.0,
  });
  assert.equal(stabilized.callbackCount, ASIO_SYNC_WARMUP_CALLBACKS);
  assert.equal(stabilized.syncStabilized, true);
  assert.equal(host.getSnapshot().syncStabilized, true);
});

test('AsioHostController handles asioMessage selectors and defers kAsioResetRequest safely', () => {
  const host = new AsioHostController('native-local-host');

  assert.equal(host.handleAsioMessage('kAsioEngineVersion').returnValue, ASIO_ENGINE_VERSION);
  assert.equal(host.handleAsioMessage('kAsioSupportsTimeInfo').returnValue, 1);
  assert.equal(host.handleAsioMessage('kAsioSupportsTimeCode').returnValue, 0);
  assert.equal(host.handleAsioMessage('kAsioSelectorSupported', 1).returnValue, 1);
  assert.equal(host.handleAsioMessage('kAsioSelectorSupported', 0).returnValue, 0);

  host.handleAsioMessage('kAsioOverload');
  assert.equal(host.getSnapshot().overloadCount, 1);

  const resetRes = host.handleAsioMessage('kAsioResetRequest');
  assert.equal(resetRes.returnValue, 1);
  assert.equal(resetRes.resetAction?.deferred, true);
  assert.equal(host.consumePendingReset(), true);
  assert.equal(host.consumePendingReset(), false);
});
