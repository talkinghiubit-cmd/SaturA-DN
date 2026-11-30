import { canTransitionAsioState, validateAsioBufferSize } from '../dsp/asioCodec';
import type {
  AsioCapabilitiesSnapshot,
  AsioDriverState,
  AsioMessageSelector,
  AsioRuntimeEnvironment,
  AsioTimeInfo,
} from '../types/audio';

export const ASIO_ENGINE_VERSION = 2;
export const ASIO_SYNC_WARMUP_CALLBACKS = 3;

export interface AsioResetAction {
  deferred: boolean;
  reason: string;
}

export function createInitialAsioCapabilities(
  environment: AsioRuntimeEnvironment = 'browser-sandbox'
): AsioCapabilitiesSnapshot {
  return {
    state: 'UNLOADED',
    environment,
    asioVersion: ASIO_ENGINE_VERSION,
    driverName:
      environment === 'browser-sandbox'
        ? 'Steinberg ASIO® 2.3.4 (Browser Sandbox — Use AudioWorklet or Windows Host)'
        : 'Steinberg ASIO® 2.3.4 Host Ready',
    inputChannels: 0,
    outputChannels: 0,
    sampleRate: 48000,
    sampleType: 'ASIOSTFloat32LSB',
    bufferCaps: null,
    latencies: null,
    clockSources: [],
    overloadCount: 0,
    canReportOverload: false,
    supportsInputMonitor: false,
    supportsOutputReady: false,
    timeInfoMode: true,
    syncStabilized: false,
    callbackCount: 0,
  };
}

/**
 * Pure Steinberg ASIO 2.3.4 Host Controller managing the driver FSM,
 * post-ASIOCreateBuffers latency inquiry sequencing, first-3-callback media-sync
 * stabilization, asioMessage() host responses, and deferred reset handling.
 */
export class AsioHostController {
  private snapshot: AsioCapabilitiesSnapshot;
  private pendingReset = false;
  private lastSamplePosition = 0;

  constructor(environment: AsioRuntimeEnvironment = 'browser-sandbox') {
    this.snapshot = createInitialAsioCapabilities(environment);
  }

  getSnapshot(): AsioCapabilitiesSnapshot {
    return this.snapshot;
  }

  setEnvironment(environment: AsioRuntimeEnvironment): AsioCapabilitiesSnapshot {
    this.snapshot = { ...this.snapshot, environment };
    return this.snapshot;
  }

  transitionTo(next: AsioDriverState): boolean {
    if (!canTransitionAsioState(this.snapshot.state, next)) {
      return false;
    }
    const resetCounters = next === 'PREPARED' || next === 'UNLOADED';
    this.snapshot = {
      ...this.snapshot,
      state: next,
      ...(resetCounters
        ? {
            callbackCount: 0,
            syncStabilized: false,
          }
        : {}),
    };
    if (resetCounters) {
      this.lastSamplePosition = 0;
    }
    return true;
  }

  resolveBufferSize(requested: number): number {
    return validateAsioBufferSize(requested, this.snapshot.bufferCaps);
  }

  /**
   * Per Steinberg ASIO SDK §II.3 (p. 6):
   * ASIOGetLatencies() includes buffer size from ASIOCreateBuffers(),
   * so exact latency queries are valid once PREPARED or RUNNING.
   */
  canQueryExactLatencies(): boolean {
    return this.snapshot.state === 'PREPARED' || this.snapshot.state === 'RUNNING';
  }

  /**
   * Per Steinberg ASIO SDK §II.6 (p. 8):
   * Hardware may use identical timestamps for the first callbacks before streaming stabilizes;
   * synchronization locks cleanly after ASIO_SYNC_WARMUP_CALLBACKS (3) callbacks.
   */
  recordBufferSwitchCallback(timeInfo?: AsioTimeInfo): {
    callbackCount: number;
    syncStabilized: boolean;
    samplePositionDelta: number;
  } {
    const nextCount = this.snapshot.callbackCount + 1;
    const syncStabilized = nextCount >= ASIO_SYNC_WARMUP_CALLBACKS;
    const currentPos = timeInfo?.samplePosition ?? this.lastSamplePosition;
    const samplePositionDelta =
      nextCount === 1 ? 0 : Math.max(0, currentPos - this.lastSamplePosition);
    this.lastSamplePosition = currentPos;

    this.snapshot = {
      ...this.snapshot,
      callbackCount: nextCount,
      syncStabilized,
      ...(timeInfo?.sampleRate ? { sampleRate: timeInfo.sampleRate } : {}),
    };

    return { callbackCount: nextCount, syncStabilized, samplePositionDelta };
  }

  /**
   * Implements host responses to driver `asioMessage()` callbacks per Steinberg ASIO SDK §III.6 (pp. 29–32).
   * Returns 1L / ASIO_ENGINE_VERSION / 0L per selector specification and never unloads inside the callback.
   */
  handleAsioMessage(selector: AsioMessageSelector, value = 0): {
    returnValue: number;
    resetAction?: AsioResetAction;
  } {
    switch (selector) {
      case 'kAsioSelectorSupported': {
        const supported = value !== 0;
        return { returnValue: supported ? 1 : 0 };
      }
      case 'kAsioEngineVersion':
        return { returnValue: ASIO_ENGINE_VERSION };
      case 'kAsioSupportsTimeInfo':
        this.snapshot = { ...this.snapshot, timeInfoMode: true };
        return { returnValue: 1 };
      case 'kAsioSupportsTimeCode':
        return { returnValue: 0 };
      case 'kAsioResetRequest':
        // §II.7 p. 9: MUST defer driver reset outside the callback so driver stack unwinds safely
        this.pendingReset = true;
        return {
          returnValue: 1,
          resetAction: {
            deferred: true,
            reason: 'Driver issued kAsioResetRequest; reset scheduled on host idle loop.',
          },
        };
      case 'kAsioBufferSizeChange':
        this.pendingReset = true;
        return { returnValue: 1 };
      case 'kAsioResyncRequest':
        this.snapshot = { ...this.snapshot, syncStabilized: false, callbackCount: 0 };
        return { returnValue: 1 };
      case 'kAsioLatenciesChanged':
        return { returnValue: 1 };
      case 'kAsioOverload':
        this.snapshot = { ...this.snapshot, overloadCount: this.snapshot.overloadCount + 1 };
        return { returnValue: 1 };
      default:
        return { returnValue: 0 };
    }
  }

  consumePendingReset(): boolean {
    if (!this.pendingReset) return false;
    this.pendingReset = false;
    return true;
  }

  reset(environment = this.snapshot.environment): AsioCapabilitiesSnapshot {
    this.pendingReset = false;
    this.lastSamplePosition = 0;
    this.snapshot = createInitialAsioCapabilities(environment);
    return this.snapshot;
  }
}
