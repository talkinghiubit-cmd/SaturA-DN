import type { AsioBridgeStatus, AsioChannelMode, AsioDriverInfo, BitDepthOption } from '../types/audio';

export interface AsioBridgeHostInfo {
  driverId?: string;
  driverName: string;
  sampleRate?: number;
  bufferSize?: number;
  bitDepth?: BitDepthOption;
  channelMode?: AsioChannelMode;
  latencyMs?: number;
}

export interface AsioBridgeCallbacks {
  onStatusChange: (status: AsioBridgeStatus, message: string, hostInfo?: AsioBridgeHostInfo) => void;
  onDriversDiscovered?: (drivers: AsioDriverInfo[]) => void;
  onPcmFrame: (samples: Float32Array, hostInfo?: AsioBridgeHostInfo) => void;
}

interface TauriWindow extends Window {
  __TAURI_INTERNALS__?: {
    invoke?: <T = unknown>(cmd: string, args?: Record<string, unknown>) => Promise<T>;
  };
}

export const DEFAULT_ASIO_BRIDGE_URL = 'ws://127.0.0.1:48080/asio';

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
      channelCount: typeof rec.channelCount === 'number' ? rec.channelCount : undefined,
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
    sampleRate,
    bufferSize,
    ...(driverId ? { driverId } : {}),
    ...(bitDepth ? { bitDepth } : {}),
    ...(channelMode ? { channelMode } : {}),
  });
}

/**
 * Connects strictly to a real local native Steinberg ASIO 2.3.4 bridge (Tauri IPC or local WebSocket daemon).
 * Zero simulated fallback: if no local ASIO host responds, status honestly transitions to 'unavailable'
 * and discovered drivers remain empty.
 */
export class AsioBridgeClient {
  private ws: WebSocket | null = null;
  private timeoutId: number | null = null;
  private hostInfo: AsioBridgeHostInfo = { driverName: 'Steinberg ASIO 2.3.4 (Native Bridge)' };
  private callbacks: AsioBridgeCallbacks;

  constructor(callbacks: AsioBridgeCallbacks) {
    this.callbacks = callbacks;
  }

  static hasTauriRuntime(): boolean {
    if (typeof window === 'undefined') return false;
    return Boolean((window as TauriWindow).__TAURI_INTERNALS__?.invoke);
  }

  async connect(
    url: string,
    requestedSampleRate: number,
    requestedBufferSize: number,
    driverId?: string,
    bitDepth: BitDepthOption = '32f',
    channelMode: AsioChannelMode = 'ch1'
  ): Promise<void> {
    this.disconnect(true);

    const trimmedUrl = url.trim();
    if (!trimmedUrl.startsWith('ws://') && !trimmedUrl.startsWith('wss://')) {
      this.callbacks.onStatusChange(
        'unavailable',
        'Invalid bridge endpoint. Use ws:// or wss:// pointing to a local native ASIO host.'
      );
      return;
    }

    if (AsioBridgeClient.hasTauriRuntime()) {
      this.callbacks.onStatusChange('connecting', 'Probing Tauri Steinberg ASIO 2.3.4 native backend...');
      try {
        const invoke = (window as TauriWindow).__TAURI_INTERNALS__!.invoke!;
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
        this.callbacks.onStatusChange(
          'connected',
          `Connected via Tauri ASIO IPC (${this.hostInfo.driverName})`,
          this.hostInfo
        );
        return;
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Tauri ASIO command rejected';
        this.callbacks.onStatusChange('unavailable', `Tauri ASIO unavailable: ${msg}`);
        return;
      }
    }

    this.callbacks.onStatusChange(
      'connecting',
      `Connecting to local ASIO bridge at ${trimmedUrl}...`
    );

    try {
      const ws = new WebSocket(trimmedUrl);
      ws.binaryType = 'arraybuffer';
      this.ws = ws;

      let opened = false;
      this.timeoutId = window.setTimeout(() => {
        if (!opened) {
          this.disconnect(true);
          this.callbacks.onStatusChange(
            'unavailable',
            `No native ASIO host responding at ${trimmedUrl}. Browsers cannot load Windows ASIO .dll drivers directly without the local Saturn ASIO bridge running.`
          );
        }
      }, 1800);

      ws.onopen = () => {
        opened = true;
        if (this.timeoutId !== null) {
          window.clearTimeout(this.timeoutId);
          this.timeoutId = null;
        }
        ws.send(JSON.stringify({ type: 'asio_list_drivers' }));
        ws.send(
          buildAsioSubscribePayload(requestedSampleRate, requestedBufferSize, driverId, bitDepth, channelMode)
        );
        this.callbacks.onStatusChange(
          'connected',
          `Connected to ${trimmedUrl} · awaiting Float32 ASIO PCM stream`,
          this.hostInfo
        );
      };

      ws.onmessage = (event) => {
        if (event.data instanceof ArrayBuffer) {
          if (event.data.byteLength >= 4 && event.data.byteLength % 4 === 0) {
            const floatFrame = new Float32Array(event.data);
            this.callbacks.onPcmFrame(floatFrame, this.hostInfo);
          }
          return;
        }
        if (typeof event.data === 'string') {
          try {
            const payload = JSON.parse(event.data) as {
              type?: string;
              driverId?: string;
              driverName?: string;
              sampleRate?: number;
              bufferSize?: number;
              bitDepth?: BitDepthOption;
              channelMode?: AsioChannelMode;
              latencyMs?: number;
              samples?: number[];
              drivers?: unknown;
            };
            if (payload.type === 'asio_drivers') {
              const discovered = parseAsioDriversMessage(payload);
              this.callbacks.onDriversDiscovered?.(discovered);
            } else if (payload.type === 'asio_status') {
              this.hostInfo = {
                driverId: payload.driverId,
                driverName: payload.driverName || 'Steinberg ASIO 2.3.4',
                sampleRate: payload.sampleRate,
                bufferSize: payload.bufferSize,
                bitDepth: payload.bitDepth,
                channelMode: payload.channelMode,
                latencyMs: payload.latencyMs,
              };
              this.callbacks.onStatusChange(
                'connected',
                `${this.hostInfo.driverName} active @ ${payload.sampleRate ?? requestedSampleRate} Hz`,
                this.hostInfo
              );
            } else if (payload.type === 'pcm_f32' && Array.isArray(payload.samples)) {
              const floatFrame = Float32Array.from(payload.samples);
              this.callbacks.onPcmFrame(floatFrame, {
                ...this.hostInfo,
                sampleRate: payload.sampleRate ?? this.hostInfo.sampleRate,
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
          this.callbacks.onStatusChange(
            'unavailable',
            `No native ASIO host found at ${trimmedUrl}. Start the local Steinberg ASIO 2.3.4 bridge or switch to Web Audio API.`
          );
        }
      };

      ws.onclose = () => {
        if (this.timeoutId !== null) {
          window.clearTimeout(this.timeoutId);
          this.timeoutId = null;
        }
        if (this.ws === ws) {
          this.ws = null;
          if (opened) {
            this.callbacks.onStatusChange('idle', 'Local ASIO bridge disconnected.');
          } else {
            this.callbacks.onStatusChange(
              'unavailable',
              `ASIO bridge connection refused at ${trimmedUrl}. Local native host is not running.`
            );
          }
        }
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to open ASIO WebSocket bridge';
      this.callbacks.onStatusChange('unavailable', msg);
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
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(buildAsioSubscribePayload(sampleRate, bufferSize, driverId, bitDepth, channelMode));
      return;
    }
    if (AsioBridgeClient.hasTauriRuntime()) {
      const invoke = (window as TauriWindow).__TAURI_INTERNALS__!.invoke!;
      invoke('asio_open_stream', { sampleRate, bufferSize, driverId, bitDepth, channelMode }).catch(() => {});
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
        target.close();
      } catch {
        // ignore
      }
      if (!silent) {
        this.callbacks.onStatusChange('idle', 'Steinberg ASIO bridge disconnected.');
      }
    }
  }
}
