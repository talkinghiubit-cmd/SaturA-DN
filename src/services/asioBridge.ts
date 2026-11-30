import {
  calculateAsioRoundTripLatencyMs,
  canTransitionAsioState,
  decodeAsioSampleBuffer,
  decodeNonInterleavedAsioChannels,
  encodeAsioSampleBuffer,
} from '../dsp/asioCodec';
import { AsioHostController, createInitialAsioCapabilities } from './asioHost';
import type {
  AsioBridgeStatus,
  AsioBufferCapabilities,
  AsioCapabilitiesSnapshot,
  AsioChannelMode,
  AsioClockSource,
  AsioDriverInfo,
  AsioDriverState,
  AsioLatencyInfo,
  AsioMessageSelector,
  AsioRuntimeEnvironment,
  AsioSampleType,
  AsioTimeInfo,
  BitDepthOption,
  ChannelLayoutMode,
} from '../types/audio';

export { createInitialAsioCapabilities } from './asioHost';

export interface AsioBridgeHostInfo {
  driverId?: string;
  driverName: string;
  sampleRate?: number;
  bufferSize?: number;
  bitDepth?: BitDepthOption;
  channelMode?: AsioChannelMode;
  sampleType?: AsioSampleType;
  latencyMs?: number;
  timeInfo?: AsioTimeInfo;
}

export interface AsioBridgeCallbacks {
  onStatusChange: (status: AsioBridgeStatus, message: string, hostInfo?: AsioBridgeHostInfo) => void;
  onDriversDiscovered?: (drivers: AsioDriverInfo[]) => void;
  onCapabilitiesChange?: (caps: AsioCapabilitiesSnapshot) => void;
  onPcmFrame: (samples: Float32Array, hostInfo?: AsioBridgeHostInfo) => void;
}

interface TauriWindow extends Window {
  __TAURI_INTERNALS__?: {
    invoke?: <T = unknown>(cmd: string, args?: Record<string, unknown>) => Promise<T>;
  };
}

export const DEFAULT_ASIO_BRIDGE_URL = 'ws://127.0.0.1:48080/asio';

export type AsioFutureSelector =
  | 'kAsioCanReportOverload'
  | 'kAsioGetInternalBufferSamples'
  | 'kAsioSetInputMonitor'
  | 'kAsioCanTimeInfo'
  | 'kAsioEnableTimeCodeRead';

export function detectAsioRuntimeEnvironment(): AsioRuntimeEnvironment {
  if (AsioBridgeClient.hasTauriRuntime()) {
    return 'native-tauri';
  }
  return 'browser-sandbox';
}

export function formatBrowserSandboxAsioNotice(): string {
  return 'Browser security prevents direct loading of Windows HKLM\\Software\\ASIO COM .dll drivers. Use Web Audio AudioWorklet for live hardware I/O in this browser, or run the included Windows C++20 ASIO® 2.3.4 Host from Settings.';
}

export function parseAsioDriversMessage(raw: unknown): AsioDriverInfo[] {
  if (!raw || typeof raw !== 'object') return [];
  const obj = raw as { drivers?: unknown };
  if (!Array.isArray(obj.drivers)) return [];

  const result: AsioDriverInfo[] = [];
  for (const item of obj.drivers) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const name = typeof rec.name === 'string' ? rec.name.trim() : '';
    const id = typeof rec.id === 'string' && rec.id.trim() ? rec.id.trim() : name;
    if (!id || !name) continue;
    result.push({
      id,
      name,
      clsid: typeof rec.clsid === 'string' ? rec.clsid : undefined,
      registryRoot:
        rec.registryRoot === 'HKLM\\Software\\ASIO' ||
        rec.registryRoot === 'HKLM\\Software\\Wow6432Node\\ASIO'
          ? rec.registryRoot
          : undefined,
      asioVersion: typeof rec.asioVersion === 'number' ? rec.asioVersion : 2,
      driverVersion: typeof rec.driverVersion === 'number' ? rec.driverVersion : undefined,
      channelCount: typeof rec.channelCount === 'number' ? rec.channelCount : undefined,
      inputChannels: typeof rec.inputChannels === 'number' ? rec.inputChannels : undefined,
      outputChannels: typeof rec.outputChannels === 'number' ? rec.outputChannels : undefined,
      sampleRates: Array.isArray(rec.sampleRates)
        ? rec.sampleRates.filter((v): v is number => typeof v === 'number' && Number.isFinite(v))
        : undefined,
      preferredBufferSize: typeof rec.preferredBufferSize === 'number' ? rec.preferredBufferSize : undefined,
    });
  }
  return result;
}

export function buildAsioSubscribePayload(
  sampleRate: number,
  bufferSize: number,
  driverId?: string,
  bitDepth?: BitDepthOption,
  channelMode?: AsioChannelMode
): string {
  return JSON.stringify({
    type: 'asio_subscribe',
    sdkVersion: '2.3.4',
    sampleRate,
    bufferSize,
    ...(driverId ? { driverId } : {}),
    ...(bitDepth ? { bitDepth } : {}),
    ...(channelMode ? { channelMode } : {}),
  });
}

export function buildAsioControlPanelPayload(driverId?: string): string {
  return JSON.stringify({
    type: 'asio_control_panel',
    ...(driverId ? { driverId } : {}),
  });
}

export function buildAsioFuturePayload(selector: AsioFutureSelector, opt?: Record<string, unknown>): string {
  return JSON.stringify({
    type: 'asio_future',
    selector,
    ...(opt ? { opt } : {}),
  });
}

export function parseAsioCapabilitiesMessage(
  raw: unknown,
  prev: AsioCapabilitiesSnapshot
): AsioCapabilitiesSnapshot {
  if (!raw || typeof raw !== 'object') return prev;
  const rec = raw as Record<string, unknown>;

  let nextState = prev.state;
  if (typeof rec.state === 'string') {
    const cand = rec.state as AsioDriverState;
    if (canTransitionAsioState(prev.state, cand)) {
      nextState = cand;
    }
  }

  const bufferCapsRaw = rec.bufferCaps as Partial<AsioBufferCapabilities> | undefined;
  const bufferCaps: AsioBufferCapabilities | null =
    bufferCapsRaw &&
    typeof bufferCapsRaw.minSize === 'number' &&
    typeof bufferCapsRaw.maxSize === 'number' &&
    typeof bufferCapsRaw.preferredSize === 'number'
      ? {
          minSize: bufferCapsRaw.minSize,
          maxSize: bufferCapsRaw.maxSize,
          preferredSize: bufferCapsRaw.preferredSize,
          granularity: typeof bufferCapsRaw.granularity === 'number' ? bufferCapsRaw.granularity : 0,
        }
      : prev.bufferCaps;

  const latRaw = rec.latencies as Partial<AsioLatencyInfo> | undefined;
  const latencies: AsioLatencyInfo | null =
    latRaw &&
    typeof latRaw.inputLatencySamples === 'number' &&
    typeof latRaw.outputLatencySamples === 'number'
      ? {
          inputLatencySamples: latRaw.inputLatencySamples,
          outputLatencySamples: latRaw.outputLatencySamples,
          internalInputSamples:
            typeof latRaw.internalInputSamples === 'number' ? latRaw.internalInputSamples : undefined,
          internalOutputSamples:
            typeof latRaw.internalOutputSamples === 'number' ? latRaw.internalOutputSamples : undefined,
        }
      : prev.latencies;

  const clockSources: AsioClockSource[] = Array.isArray(rec.clockSources)
    ? rec.clockSources
        .filter((c): c is Record<string, unknown> => Boolean(c && typeof c === 'object'))
        .map((c, idx) => ({
          index: typeof c.index === 'number' ? c.index : idx,
          associatedChannel: typeof c.associatedChannel === 'number' ? c.associatedChannel : -1,
          associatedGroup: typeof c.associatedGroup === 'number' ? c.associatedGroup : -1,
          isCurrentSource: Boolean(c.isCurrentSource),
          name: typeof c.name === 'string' ? c.name : `Clock ${idx + 1}`,
        }))
    : prev.clockSources;

  return {
    state: nextState,
    environment: prev.environment,
    asioVersion: typeof rec.asioVersion === 'number' ? rec.asioVersion : prev.asioVersion,
    driverName: typeof rec.driverName === 'string' ? rec.driverName : prev.driverName,
    inputChannels: typeof rec.inputChannels === 'number' ? rec.inputChannels : prev.inputChannels,
    outputChannels: typeof rec.outputChannels === 'number' ? rec.outputChannels : prev.outputChannels,
    sampleRate: typeof rec.sampleRate === 'number' ? rec.sampleRate : prev.sampleRate,
    sampleType: typeof rec.sampleType === 'string' ? (rec.sampleType as AsioSampleType) : prev.sampleType,
    bufferCaps,
    latencies,
    clockSources,
    overloadCount: typeof rec.overloadCount === 'number' ? rec.overloadCount : prev.overloadCount,
    canReportOverload:
      typeof rec.canReportOverload === 'boolean' ? rec.canReportOverload : prev.canReportOverload,
    supportsInputMonitor:
      typeof rec.supportsInputMonitor === 'boolean' ? rec.supportsInputMonitor : prev.supportsInputMonitor,
    supportsOutputReady:
      typeof rec.supportsOutputReady === 'boolean' ? rec.supportsOutputReady : prev.supportsOutputReady,
    timeInfoMode: typeof rec.timeInfoMode === 'boolean' ? rec.timeInfoMode : prev.timeInfoMode,
    syncStabilized:
      typeof rec.syncStabilized === 'boolean' ? rec.syncStabilized : prev.syncStabilized,
    callbackCount: typeof rec.callbackCount === 'number' ? rec.callbackCount : prev.callbackCount,
  };
}

export function channelModeToLayout(mode: AsioChannelMode): ChannelLayoutMode {
  if (mode === 'ch2') return 'mono-right';
  if (mode === 'sum12') return 'mono-sum';
  return 'mono-left';
}

/**
 * Steinberg ASIO® 2.3.4 Host Client.
 * Connects directly to Tauri native COM IPC (`__TAURI_INTERNALS__`) or an explicitly started
 * native Windows C++ ASIO® Host (`saturn-asio-host.exe`), implementing the full Steinberg ASIO 2.3 FSM
 * (`UNLOADED -> LOADED -> INITIALIZED -> PREPARED -> RUNNING`) and full-duplex sample codec.
 * When running in a standard web browser without a native Windows host binary, reports sandbox status
 * cleanly without failing into broken WebSocket errors so AudioWorklet I/O remains uninterrupted.
 */
export class AsioBridgeClient {
  private ws: WebSocket | null = null;
  private timeoutId: number | null = null;
  private hostInfo: AsioBridgeHostInfo = { driverName: 'Steinberg ASIO® 2.3.4 Host' };
  private hostController = new AsioHostController(detectAsioRuntimeEnvironment());
  private capabilities: AsioCapabilitiesSnapshot = this.hostController.getSnapshot();
  private callbacks: AsioBridgeCallbacks;

  constructor(callbacks: AsioBridgeCallbacks) {
    this.callbacks = callbacks;
  }

  static hasTauriRuntime(): boolean {
    if (typeof window === 'undefined') return false;
    return Boolean((window as TauriWindow).__TAURI_INTERNALS__?.invoke);
  }

  getCapabilities(): AsioCapabilitiesSnapshot {
    return this.capabilities;
  }

  private transitionState(next: AsioDriverState): void {
    if (this.hostController.transitionTo(next)) {
      this.capabilities = {
        ...this.capabilities,
        state: next,
        callbackCount: this.hostController.getSnapshot().callbackCount,
        syncStabilized: this.hostController.getSnapshot().syncStabilized,
      };
      this.callbacks.onCapabilitiesChange?.(this.capabilities);
    }
  }

  async connect(
    url: string,
    requestedSampleRate: number,
    requestedBufferSize: number,
    driverId?: string,
    bitDepth: BitDepthOption = '32f',
    channelMode: AsioChannelMode = 'ch1',
    probeExternalSocket = false
  ): Promise<void> {
    this.disconnect(true);

    if (AsioBridgeClient.hasTauriRuntime()) {
      this.hostController.setEnvironment('native-tauri');
      this.callbacks.onStatusChange('connecting', 'Initializing Tauri Steinberg ASIO® 2.3.4 native COM host...');
      try {
        const invoke = (window as TauriWindow).__TAURI_INTERNALS__!.invoke!;
        this.transitionState('LOADED');
        try {
          const listRes = await invoke<unknown>('asio_list_drivers');
          const parsedDrivers = parseAsioDriversMessage({ drivers: listRes });
          if (parsedDrivers.length > 0) {
            this.callbacks.onDriversDiscovered?.(parsedDrivers);
          }
        } catch {
          // asio_list_drivers may be optional depending on Tauri host build
        }
        const res = await invoke<AsioBridgeHostInfo>('asio_open_stream', {
          sampleRate: requestedSampleRate,
          bufferSize: requestedBufferSize,
          driverId: driverId || undefined,
          bitDepth,
          channelMode,
        });
        this.hostInfo = res ?? this.hostInfo;
        this.transitionState('INITIALIZED');
        this.transitionState('PREPARED');
        this.transitionState('RUNNING');
        this.capabilities = {
          ...this.capabilities,
          environment: 'native-tauri',
          driverName: this.hostInfo.driverName,
          sampleRate: this.hostInfo.sampleRate ?? requestedSampleRate,
        };
        this.callbacks.onCapabilitiesChange?.(this.capabilities);
        this.callbacks.onStatusChange(
          'connected',
          `Connected via Tauri Steinberg ASIO® COM Host (${this.hostInfo.driverName})`,
          this.hostInfo
        );
        return;
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Tauri ASIO® COM host unavailable';
        this.capabilities = createInitialAsioCapabilities('native-tauri');
        this.callbacks.onCapabilitiesChange?.(this.capabilities);
        this.callbacks.onStatusChange('unavailable', `Tauri ASIO® COM host unavailable: ${msg}`);
        return;
      }
    }

    if (!probeExternalSocket) {
      this.capabilities = createInitialAsioCapabilities('browser-sandbox');
      this.callbacks.onCapabilitiesChange?.(this.capabilities);
      this.callbacks.onStatusChange('idle', formatBrowserSandboxAsioNotice());
      return;
    }

    const trimmedUrl = url.trim();
    if (!trimmedUrl.startsWith('ws://') && !trimmedUrl.startsWith('wss://')) {
      this.callbacks.onStatusChange(
        'unavailable',
        'Invalid local ASIO® host IPC URL. Expected ws:// or wss:// from saturn-asio-host.exe.'
      );
      return;
    }

    this.callbacks.onStatusChange(
      'connecting',
      `Probing local Windows Steinberg ASIO® 2.3.4 host at ${trimmedUrl}...`
    );

    try {
      const ws = new WebSocket(trimmedUrl);
      ws.binaryType = 'arraybuffer';
      this.ws = ws;

      let opened = false;
      this.timeoutId = window.setTimeout(() => {
        if (!opened) {
          this.disconnect(true);
          this.callbacks.onStatusChange('unavailable', formatBrowserSandboxAsioNotice());
        }
      }, 1400);

      ws.onopen = () => {
        opened = true;
        if (this.timeoutId !== null) {
          window.clearTimeout(this.timeoutId);
          this.timeoutId = null;
        }
        this.hostController.setEnvironment('native-local-host');
        this.capabilities = { ...this.capabilities, environment: 'native-local-host' };
        this.transitionState('LOADED');
        ws.send(JSON.stringify({ type: 'asio_list_drivers' }));
        ws.send(JSON.stringify({ type: 'asio_init', ...(driverId ? { driverId } : {}) }));
        ws.send(JSON.stringify({ type: 'asio_get_channels' }));
        ws.send(JSON.stringify({ type: 'asio_get_buffer_size' }));
        ws.send(JSON.stringify({ type: 'asio_get_clock_sources' }));
        ws.send(buildAsioFuturePayload('kAsioCanTimeInfo'));
        ws.send(buildAsioFuturePayload('kAsioCanReportOverload'));
        ws.send(buildAsioFuturePayload('kAsioGetInternalBufferSamples'));
        ws.send(
          buildAsioSubscribePayload(requestedSampleRate, requestedBufferSize, driverId, bitDepth, channelMode)
        );
        this.callbacks.onStatusChange(
          'connected',
          `Connected to Windows Steinberg ASIO® 2.3.4 Host (${trimmedUrl})`,
          this.hostInfo
        );
      };

      ws.onmessage = (event) => {
        if (event.data instanceof ArrayBuffer) {
          const sampleType = this.capabilities.sampleType || 'ASIOSTFloat32LSB';
          const activeChannels = Math.max(1, this.hostInfo.channelMode === 'sum12' ? 2 : 1);
          const samples =
            activeChannels > 1
              ? decodeNonInterleavedAsioChannels(
                  event.data,
                  sampleType,
                  activeChannels,
                  channelModeToLayout(this.hostInfo.channelMode ?? channelMode)
                )
              : decodeAsioSampleBuffer(event.data, sampleType);
          const syncStats = this.hostController.recordBufferSwitchCallback(this.hostInfo.timeInfo);
          this.capabilities = {
            ...this.capabilities,
            callbackCount: syncStats.callbackCount,
            syncStabilized: syncStats.syncStabilized,
          };
          if (samples.length > 0) {
            this.callbacks.onPcmFrame(samples, this.hostInfo);
          }
          return;
        }
        if (typeof event.data === 'string') {
          try {
            const payload = JSON.parse(event.data) as Record<string, unknown> & {
              type?: string;
              driverId?: string;
              driverName?: string;
              sampleRate?: number;
              bufferSize?: number;
              bitDepth?: BitDepthOption;
              channelMode?: AsioChannelMode;
              sampleType?: AsioSampleType;
              latencyMs?: number;
              samples?: number[];
              selector?: AsioMessageSelector;
              value?: number;
              timeInfo?: AsioTimeInfo;
            };
            if (payload.type === 'asio_drivers') {
              const discovered = parseAsioDriversMessage(payload);
              this.callbacks.onDriversDiscovered?.(discovered);
            } else if (payload.type === 'asio_capabilities' || payload.type === 'asio_status') {
              this.capabilities = parseAsioCapabilitiesMessage(payload, this.capabilities);
              this.callbacks.onCapabilitiesChange?.(this.capabilities);

              const lat = this.capabilities.latencies;
              const computedLatencyMs =
                typeof payload.latencyMs === 'number'
                  ? payload.latencyMs
                  : lat
                    ? calculateAsioRoundTripLatencyMs(
                        payload.bufferSize ?? requestedBufferSize,
                        payload.sampleRate ?? requestedSampleRate,
                        lat.inputLatencySamples,
                        lat.outputLatencySamples
                      )
                    : undefined;

              this.hostInfo = {
                driverId: payload.driverId ?? this.hostInfo.driverId,
                driverName: payload.driverName || this.capabilities.driverName || 'Steinberg ASIO® 2.3.4',
                sampleRate: payload.sampleRate ?? this.capabilities.sampleRate,
                bufferSize: payload.bufferSize ?? this.hostInfo.bufferSize,
                bitDepth: payload.bitDepth ?? this.hostInfo.bitDepth,
                channelMode: payload.channelMode ?? this.hostInfo.channelMode,
                sampleType: payload.sampleType ?? this.capabilities.sampleType,
                latencyMs: computedLatencyMs,
                timeInfo: payload.timeInfo,
              };
              this.callbacks.onStatusChange(
                'connected',
                `${this.hostInfo.driverName} (${this.capabilities.state}) @ ${this.hostInfo.sampleRate ?? requestedSampleRate} Hz`,
                this.hostInfo
              );
            } else if (payload.type === 'asio_message' && payload.selector) {
              const handled = this.hostController.handleAsioMessage(payload.selector, payload.value);
              this.capabilities = {
                ...this.capabilities,
                overloadCount: this.hostController.getSnapshot().overloadCount,
              };
              this.callbacks.onCapabilitiesChange?.(this.capabilities);
              if (handled.resetAction?.deferred && this.hostController.consumePendingReset()) {
                window.setTimeout(() => {
                  this.updateStreamParams(requestedSampleRate, requestedBufferSize, driverId, bitDepth, channelMode);
                }, 0);
              }
            } else if (payload.type === 'pcm_f32' && Array.isArray(payload.samples)) {
              const floatFrame = Float32Array.from(payload.samples);
              this.hostController.recordBufferSwitchCallback(payload.timeInfo);
              this.callbacks.onPcmFrame(floatFrame, {
                ...this.hostInfo,
                sampleRate: payload.sampleRate ?? this.hostInfo.sampleRate,
                timeInfo: payload.timeInfo,
              });
            }
          } catch {
            // Ignore malformed JSON frames
          }
        }
      };

      ws.onerror = () => {
        if (this.timeoutId !== null) {
          window.clearTimeout(this.timeoutId);
          this.timeoutId = null;
        }
        if (this.ws === ws) {
          this.ws = null;
          this.capabilities = createInitialAsioCapabilities('browser-sandbox');
          this.callbacks.onCapabilitiesChange?.(this.capabilities);
          this.callbacks.onStatusChange('unavailable', formatBrowserSandboxAsioNotice());
        }
      };

      ws.onclose = () => {
        if (this.timeoutId !== null) {
          window.clearTimeout(this.timeoutId);
          this.timeoutId = null;
        }
        if (this.ws === ws) {
          this.ws = null;
          this.capabilities = createInitialAsioCapabilities('browser-sandbox');
          this.callbacks.onCapabilitiesChange?.(this.capabilities);
          if (opened) {
            this.callbacks.onStatusChange('idle', 'Windows Steinberg ASIO® host disconnected.');
          } else {
            this.callbacks.onStatusChange('unavailable', formatBrowserSandboxAsioNotice());
          }
        }
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : formatBrowserSandboxAsioNotice();
      this.callbacks.onStatusChange('unavailable', msg);
    }
  }

  /**
   * Sends processed DSP output samples back to the native ASIO host for full-duplex DMA playback
   * and triggers ASIOOutputReady() notification when supported.
   */
  sendProcessedOutputFrame(samples: Float32Array): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    const encoded = encodeAsioSampleBuffer(samples, this.capabilities.sampleType || 'ASIOSTFloat32LSB');
    this.ws.send(encoded);
  }

  openControlPanel(driverId?: string): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(buildAsioControlPanelPayload(driverId));
      return;
    }
    if (AsioBridgeClient.hasTauriRuntime()) {
      const invoke = (window as TauriWindow).__TAURI_INTERNALS__!.invoke!;
      invoke('asio_control_panel', { driverId }).catch(() => {});
    }
  }

  selectDriver(
    driverId: string,
    sampleRate: number,
    bufferSize: number,
    bitDepth: BitDepthOption = '32f',
    channelMode: AsioChannelMode = 'ch1'
  ): void {
    this.updateStreamParams(sampleRate, bufferSize, driverId, bitDepth, channelMode);
  }

  updateStreamParams(
    sampleRate: number,
    bufferSize: number,
    driverId?: string,
    bitDepth: BitDepthOption = '32f',
    channelMode: AsioChannelMode = 'ch1'
  ): void {
    const validatedBufferSize = this.hostController.resolveBufferSize(bufferSize);
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(
        buildAsioSubscribePayload(sampleRate, validatedBufferSize, driverId, bitDepth, channelMode)
      );
      return;
    }
    if (AsioBridgeClient.hasTauriRuntime()) {
      const invoke = (window as TauriWindow).__TAURI_INTERNALS__!.invoke!;
      invoke('asio_open_stream', {
        sampleRate,
        bufferSize: validatedBufferSize,
        driverId,
        bitDepth,
        channelMode,
      }).catch(() => {});
    }
  }

  rescanDrivers(): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({ type: 'asio_list_drivers' }));
      return;
    }
    if (AsioBridgeClient.hasTauriRuntime()) {
      const invoke = (window as TauriWindow).__TAURI_INTERNALS__!.invoke!;
      invoke<unknown>('asio_list_drivers')
        .then((listRes) => {
          const parsedDrivers = parseAsioDriversMessage({ drivers: listRes });
          if (parsedDrivers.length > 0) this.callbacks.onDriversDiscovered?.(parsedDrivers);
        })
        .catch(() => {});
    }
  }

  disconnect(silent = false): void {
    if (this.timeoutId !== null) {
      window.clearTimeout(this.timeoutId);
      this.timeoutId = null;
    }
    if (this.ws) {
      const target = this.ws;
      this.ws = null;
      try {
        if (target.readyState === WebSocket.OPEN) {
          target.send(JSON.stringify({ type: 'asio_stop' }));
          target.send(JSON.stringify({ type: 'asio_dispose_buffers' }));
          target.send(JSON.stringify({ type: 'asio_exit' }));
        }
        target.close();
      } catch {
        // ignore
      }
      this.capabilities = this.hostController.reset(detectAsioRuntimeEnvironment());
      this.callbacks.onCapabilitiesChange?.(this.capabilities);
      if (!silent) {
        this.callbacks.onStatusChange('idle', 'Steinberg ASIO® host disconnected.');
      }
    }
  }
}
