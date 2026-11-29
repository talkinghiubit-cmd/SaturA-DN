import {
  DspPipeline,
  RingBuffer,
  calculateLatencyMs,
  computeFftMagnitudeDb,
  computeRealQualityMetrics,
  measurePeakAndRmsDb,
} from '../dsp/pipeline';
import { computeEngineMemoryFootprintBytes, getCompactionPlan } from '../dsp/memoryOptimizer';
import type {
  AsioBridgeStatus,
  AsioChannelMode,
  AudioDriverMode,
  AudioInputDeviceInfo,
  AudioInputKind,
  BitDepthOption,
  DeepFilterMetrics,
  DspConfig,
  InternalEventType,
  MeterMetrics,
  PreampMetrics,
  QualityMetrics,
  RamOptimizationReport,
  TelemetryMetrics,
  VadMetrics,
  VadState,
} from '../types/audio';

export interface EngineSnapshot {
  driverMode: AudioDriverMode;
  asioStatus: AsioBridgeStatus;
  asioMessage: string;
  asioChannelMode: AsioChannelMode;
  bitDepth: BitDepthOption;
  rawCaptureMode: boolean;
  inputKind: AudioInputKind;
  activeLabel: string;
  actualSampleRate: number;
  lowRamMode: boolean;
  engineFootprintBytes: number;
  meters: MeterMetrics;
  preamp: PreampMetrics;
  vad: VadMetrics;
  deepFilter: DeepFilterMetrics;
  telemetry: TelemetryMetrics;
  quality: QualityMetrics;
}

type EventCallback = (
  type: InternalEventType,
  detail: string,
  severity?: 'info' | 'success' | 'warning' | 'error'
) => void;

export class StudioAudioEngine {
  readonly ringBuffer = new RingBuffer(32768);
  readonly pipeline = new DspPipeline(48000);

  // Rolling ring history read directly by 60 FPS Canvas / WebGL (compactable via Low-RAM Mode)
  waveformHistoryRaw = new Float32Array(4096);
  waveformHistoryProc = new Float32Array(4096);
  waveformHistoryInverted = new Float32Array(4096);
  private historyCursor = 0;

  latestFftRaw: Float32Array = new Float32Array(1024).fill(-96);
  latestFftProc: Float32Array = new Float32Array(1024).fill(-96);
  fftSize = 2048;
  fftFrameCounter = 0;
  private fftRingCapacity = 64;
  private fftRing: Array<{ counter: number; mags: Float32Array }> = [];

  private requestedSampleRate = 48000;
  private actualSampleRate = 48000;
  private bufferSize = 512;
  private driverMode: AudioDriverMode = 'web-audio';
  private asioStatus: AsioBridgeStatus = 'idle';
  private asioMessage = 'Select Connect ASIO Host to probe a local Steinberg ASIO 2.3.4 bridge.';
  private asioChannelMode: AsioChannelMode = 'ch1';
  private bitDepth: BitDepthOption = '32f';
  private lowRamMode = false;
  private rawCaptureMode = true;
  private clippedSamplesCount = 0;
  private preampClipLatched = false;
  private preampClipCount = 0;
  private inputKind: AudioInputKind = 'none';
  private activeLabel = 'No Input Connected';
  private dspConfig: DspConfig;
  private monitorEnabled = false;

  private lastVadState: VadState = 'SILENCE';
  private speechActiveMs = 0;
  private inputPeakHoldDb = -60;
  private outputPeakHoldDb = -60;
  private peakDecayCounter = 0;

  // Dual-track capture state
  private isRecording = false;
  private isPaused = false;
  private rawChunks: Float32Array[] = [];
  private procChunks: Float32Array[] = [];
  private recordedSamplesCount = 0;

  // Live Web Audio API nodes (real microphone or real user audio file)
  private audioCtx: AudioContext | null = null;
  private micStream: MediaStream | null = null;
  private processorNode: ScriptProcessorNode | null = null;
  private monitorGain: GainNode | null = null;
  private fileBufferSource: AudioBufferSourceNode | null = null;

  private onEvent?: EventCallback;

  snapshot: EngineSnapshot = {
    driverMode: 'web-audio',
    asioStatus: 'idle',
    asioMessage: 'Select Connect ASIO Host to probe a local Steinberg ASIO 2.3.4 bridge.',
    asioChannelMode: 'ch1',
    bitDepth: '32f',
    rawCaptureMode: true,
    inputKind: 'none',
    activeLabel: 'No Input Connected',
    actualSampleRate: 48000,
    lowRamMode: false,
    engineFootprintBytes: 0,
    meters: {
      inputDb: -60,
      inputPeakDb: -60,
      outputDb: -60,
      outputPeakDb: -60,
      noiseReductionDb: 0,
      phaseCancelDb: 0,
    },
    preamp: {
      peakDb: null,
      clipActive: false,
      clipLatched: false,
      clipSamples: 0,
      noisePrintReady: false,
      noisePrintCapturing: false,
      noisePrintProgress: 0,
    },
    vad: {
      confidence: 0,
      state: 'SILENCE',
      speechActiveMs: 0,
    },
    deepFilter: {
      loadStatus: 'Standby',
      loadedModelName: 'Spectral ERB + Wiener DSP',
      inferenceTimeMs: 0,
      fps: 0,
      frameQueueDepth: 0,
      maxQueueCapacity: 16,
    },
    telemetry: {
      cpuPercent: 0,
      ramMb: getBrowserHeapMb(),
      latencyMs: 0,
      xruns: 0,
      bufferFillPercent: 0,
      inferenceTimeMs: 0,
    },
    quality: {
      snrDb: null,
      noiseFloorDb: null,
      crestFactorDb: null,
      gainReductionDb: 0,
      headroomDb: null,
      dcOffsetPct: null,
      clippedSamples: 0,
    },
  };

  constructor(initialConfig: DspConfig, onEvent?: EventCallback) {
    this.dspConfig = { ...initialConfig };
    this.onEvent = onEvent;
    this.pipeline.updateConfig(this.dspConfig, this.actualSampleRate);
    this.snapshot.engineFootprintBytes = this.measureFootprintBytes();
  }

  async enumerateInputDevices(): Promise<AudioInputDeviceInfo[]> {
    if (!navigator.mediaDevices?.enumerateDevices) return [];
    const list = await navigator.mediaDevices.enumerateDevices();
    return list
      .filter((d) => d.kind === 'audioinput')
      .map((d, idx) => ({
        deviceId: d.deviceId,
        label: d.label || `Audio Input ${idx + 1} (Grant permission for hardware name)`,
        groupId: d.groupId,
      }));
  }

  async connectMicrophone(deviceId?: string): Promise<{ ok: boolean; error?: string; devices: AudioInputDeviceInfo[] }> {
    this.disconnectInput();
    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error('navigator.mediaDevices.getUserMedia is unavailable in this browser');
      }
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          deviceId: deviceId ? { exact: deviceId } : undefined,
          echoCancellation: !this.rawCaptureMode,
          noiseSuppression: !this.rawCaptureMode,
          autoGainControl: !this.rawCaptureMode,
          sampleRate: this.requestedSampleRate,
        },
      });

      const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new Ctx({ sampleRate: this.requestedSampleRate, latencyHint: 'interactive' });
      if (ctx.state === 'suspended') {
        await ctx.resume();
      }

      this.actualSampleRate = ctx.sampleRate;
      this.clippedSamplesCount = 0;
      this.preampClipLatched = false;
      this.preampClipCount = 0;
      this.pipeline.reset();
      this.pipeline.updateConfig(this.dspConfig, this.actualSampleRate);

      const source = ctx.createMediaStreamSource(stream);
      const proc = ctx.createScriptProcessor(this.safeScriptProcessorSize(), 1, 1);
      const gain = ctx.createGain();
      gain.gain.value = this.monitorEnabled ? this.dspConfig.monitorGain : 0.0;

      proc.onaudioprocess = (ev) => {
        const input = ev.inputBuffer.getChannelData(0);
        const output = ev.outputBuffer.getChannelData(0);
        const processed = this.handleAudioFrame(input);
        output.set(processed);
      };

      source.connect(proc);
      proc.connect(gain);
      gain.connect(ctx.destination);

      this.audioCtx = ctx;
      this.micStream = stream;
      this.processorNode = proc;
      this.monitorGain = gain;
      this.inputKind = 'microphone';

      const trackLabel = stream.getAudioTracks()[0]?.label || 'Live Audio Input';
      this.activeLabel = trackLabel;
      const devices = await this.enumerateInputDevices();

      this.snapshot.driverMode = this.driverMode;
      this.snapshot.rawCaptureMode = this.rawCaptureMode;
      this.snapshot.inputKind = 'microphone';
      this.snapshot.activeLabel = trackLabel;
      this.snapshot.actualSampleRate = this.actualSampleRate;
      this.onEvent?.('DeviceConnected', `Connected "${trackLabel}" @ ${this.actualSampleRate} Hz (${this.bufferSize} smp · ${this.bitDepth} · ${this.rawCaptureMode ? 'Raw Capture' : 'Browser AEC/NS'})`, 'success');
      return { ok: true, devices };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to open audio input device';
      this.onEvent?.('EngineError', msg, 'error');
      const devices = await this.enumerateInputDevices().catch(() => []);
      return { ok: false, error: msg, devices };
    }
  }

  async playAudioFile(file: File): Promise<{ ok: boolean; error?: string }> {
    this.disconnectInput();
    try {
      const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new Ctx({ sampleRate: this.requestedSampleRate, latencyHint: 'interactive' });
      if (ctx.state === 'suspended') {
        await ctx.resume();
      }

      const arrayBuf = await file.arrayBuffer();
      const decoded = await ctx.decodeAudioData(arrayBuf);

      this.actualSampleRate = ctx.sampleRate;
      this.clippedSamplesCount = 0;
      this.preampClipLatched = false;
      this.preampClipCount = 0;
      this.pipeline.reset();
      this.pipeline.updateConfig(this.dspConfig, this.actualSampleRate);

      const src = ctx.createBufferSource();
      src.buffer = decoded;
      src.loop = true;

      const proc = ctx.createScriptProcessor(this.safeScriptProcessorSize(), 1, 1);
      const gain = ctx.createGain();
      gain.gain.value = this.monitorEnabled ? this.dspConfig.monitorGain : 0.0;

      proc.onaudioprocess = (ev) => {
        const input = ev.inputBuffer.getChannelData(0);
        const output = ev.outputBuffer.getChannelData(0);
        const processed = this.handleAudioFrame(input);
        output.set(processed);
      };

      src.connect(proc);
      proc.connect(gain);
      gain.connect(ctx.destination);
      src.start();

      this.audioCtx = ctx;
      this.fileBufferSource = src;
      this.processorNode = proc;
      this.monitorGain = gain;
      this.inputKind = 'audio-file';
      this.activeLabel = file.name;

      this.snapshot.inputKind = 'audio-file';
      this.snapshot.activeLabel = file.name;
      this.snapshot.actualSampleRate = this.actualSampleRate;
      this.onEvent?.('DeviceConnected', `Streaming real audio file "${file.name}" (${decoded.duration.toFixed(1)}s @ ${this.actualSampleRate} Hz)`, 'success');
      return { ok: true };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to decode audio file';
      this.onEvent?.('EngineError', msg, 'error');
      return { ok: false, error: msg };
    }
  }

  disconnectInput(): void {
    if (this.fileBufferSource) {
      try {
        this.fileBufferSource.stop();
        this.fileBufferSource.disconnect();
      } catch {
        // ignore
      }
      this.fileBufferSource = null;
    }
    if (this.processorNode) {
      this.processorNode.disconnect();
      this.processorNode.onaudioprocess = null;
      this.processorNode = null;
    }
    if (this.monitorGain) {
      this.monitorGain.disconnect();
      this.monitorGain = null;
    }
    if (this.micStream) {
      this.micStream.getTracks().forEach((t) => t.stop());
      this.micStream = null;
    }
    if (this.audioCtx) {
      this.audioCtx.close().catch(() => {});
      this.audioCtx = null;
    }

    if (this.inputKind !== 'none') {
      this.onEvent?.('DeviceDisconnected', `Disconnected "${this.activeLabel}"`, 'info');
    }

    this.inputKind = 'none';
    this.activeLabel = 'No Input Connected';
    this.clippedSamplesCount = 0;
    this.preampClipLatched = false;
    this.preampClipCount = 0;
    this.historyCursor = 0;
    this.ringBuffer.clear();
    this.waveformHistoryRaw.fill(0);
    this.waveformHistoryProc.fill(0);
    this.waveformHistoryInverted.fill(0);
    this.latestFftRaw.fill(-96);
    this.latestFftProc.fill(-96);
    this.fftRing = [];
    this.fftFrameCounter += 1;

    this.snapshot = {
      driverMode: this.driverMode,
      asioStatus: this.asioStatus,
      asioMessage: this.asioMessage,
      asioChannelMode: this.asioChannelMode,
      bitDepth: this.bitDepth,
      rawCaptureMode: this.rawCaptureMode,
      inputKind: 'none',
      activeLabel: 'No Input Connected',
      actualSampleRate: this.requestedSampleRate,
      lowRamMode: this.lowRamMode,
      engineFootprintBytes: this.measureFootprintBytes(),
      meters: {
        inputDb: -60,
        inputPeakDb: -60,
        outputDb: -60,
        outputPeakDb: -60,
        noiseReductionDb: 0,
        phaseCancelDb: 0,
      },
      preamp: {
        peakDb: null,
        clipActive: false,
        clipLatched: false,
        clipSamples: 0,
        noisePrintReady: this.pipeline.phaseCancel.printReady,
        noisePrintCapturing: this.pipeline.phaseCancel.isCapturing(),
        noisePrintProgress: this.pipeline.phaseCancel.getCaptureProgress(),
      },
      vad: {
        confidence: 0,
        state: 'SILENCE',
        speechActiveMs: 0,
      },
      deepFilter: {
        loadStatus: 'Standby',
        loadedModelName: 'Spectral ERB + Wiener DSP',
        inferenceTimeMs: 0,
        fps: 0,
        frameQueueDepth: 0,
        maxQueueCapacity: 16,
      },
      telemetry: {
        cpuPercent: 0,
        ramMb: getBrowserHeapMb(),
        latencyMs: 0,
        xruns: this.ringBuffer.underruns + this.ringBuffer.overruns,
        bufferFillPercent: 0,
        inferenceTimeMs: 0,
      },
      quality: {
        snrDb: null,
        noiseFloorDb: null,
        crestFactorDb: null,
        gainReductionDb: 0,
        headroomDb: null,
        dcOffsetPct: null,
        clippedSamples: 0,
      },
    };
  }

  private safeScriptProcessorSize(): number {
    // Web Audio ScriptProcessorNode requires power-of-two in [256, 16384]
    return Math.max(256, Math.min(16384, this.bufferSize));
  }

  setDriverMode(mode: AudioDriverMode): void {
    this.driverMode = mode;
    this.snapshot.driverMode = mode;
  }

  setAsioState(status: AsioBridgeStatus, message: string): void {
    this.asioStatus = status;
    this.asioMessage = message;
    this.snapshot.asioStatus = status;
    this.snapshot.asioMessage = message;
  }

  setAsioChannelMode(mode: AsioChannelMode): void {
    this.asioChannelMode = mode;
    this.snapshot.asioChannelMode = mode;
  }

  setBitDepth(bitDepth: BitDepthOption): void {
    this.bitDepth = bitDepth;
    this.snapshot.bitDepth = bitDepth;
  }

  setRawCaptureMode(enabled: boolean): void {
    this.rawCaptureMode = enabled;
    this.snapshot.rawCaptureMode = enabled;
  }

  armNoisePrintCapture(): void {
    this.pipeline.phaseCancel.armNoisePrintCapture();
    this.snapshot.preamp = {
      ...this.snapshot.preamp,
      noisePrintCapturing: true,
      noisePrintProgress: 0,
    };
  }

  clearNoisePrint(): void {
    this.pipeline.phaseCancel.clearNoisePrint();
    this.waveformHistoryInverted.fill(0);
    this.snapshot.preamp = {
      ...this.snapshot.preamp,
      noisePrintReady: false,
      noisePrintCapturing: false,
      noisePrintProgress: 0,
    };
  }

  measureFootprintBytes(sessionCacheBytes = 0): number {
    let chunkBytes = 0;
    for (const c of this.rawChunks) chunkBytes += c.byteLength;
    for (const c of this.procChunks) chunkBytes += c.byteLength;

    let fftBytes = this.latestFftRaw.byteLength + this.latestFftProc.byteLength;
    for (const f of this.fftRing) fftBytes += f.mags.byteLength;

    return computeEngineMemoryFootprintBytes({
      waveformHistoryBytes:
        this.waveformHistoryRaw.byteLength +
        this.waveformHistoryProc.byteLength +
        this.waveformHistoryInverted.byteLength,
      fftBuffersBytes: fftBytes,
      recordingChunksBytes: chunkBytes,
      noisePrintBytes:
        this.pipeline.phaseCancel.printBuffer.byteLength +
        this.pipeline.phaseCancel.lastInvertedWave.byteLength,
      sessionCacheBytes,
    });
  }

  optimizeRam(lowRamMode?: boolean, sessionCacheBytes = 0): RamOptimizationReport {
    const nextLowRam = typeof lowRamMode === 'boolean' ? lowRamMode : this.lowRamMode;
    this.lowRamMode = nextLowRam;
    const plan = getCompactionPlan(nextLowRam);

    const heapBeforeMb = getBrowserHeapMb();
    const beforeBytes = this.measureFootprintBytes(sessionCacheBytes);

    // Compact FFT ring cache down to latest active frame
    this.fftRingCapacity = plan.targetFftRingCapacity;
    if (this.fftRing.length > 1) {
      this.fftRing = [this.fftRing[this.fftRing.length - 1]];
    }

    // Reallocate rolling waveform history buffers if pool size changed
    if (this.waveformHistoryRaw.length !== plan.targetHistoryLength) {
      const nextRaw = new Float32Array(plan.targetHistoryLength);
      const nextProc = new Float32Array(plan.targetHistoryLength);
      const nextInv = new Float32Array(plan.targetHistoryLength);
      const keepLen = Math.min(plan.targetHistoryLength, this.waveformHistoryRaw.length);
      nextRaw.set(this.readOrderedHistory(this.waveformHistoryRaw, keepLen));
      nextProc.set(this.readOrderedHistory(this.waveformHistoryProc, keepLen));
      nextInv.set(this.readOrderedHistory(this.waveformHistoryInverted, keepLen));
      this.waveformHistoryRaw = nextRaw;
      this.waveformHistoryProc = nextProc;
      this.waveformHistoryInverted = nextInv;
      this.historyCursor = keepLen % plan.targetHistoryLength;
    }

    // If not recording, ensure chunk lists hold zero stale references
    if (!this.isRecording) {
      this.rawChunks = [];
      this.procChunks = [];
    }

    // Trigger browser GC hook when Chromium exposes window.gc
    const gcFn = (globalThis as unknown as { gc?: () => void }).gc;
    if (typeof gcFn === 'function') {
      try {
        gcFn();
      } catch {
        // ignore
      }
    }

    const afterBytes = this.measureFootprintBytes(sessionCacheBytes);
    const heapAfterMb = getBrowserHeapMb();
    const freedKb = Math.max(0, Math.round((beforeBytes - afterBytes) / 1024));

    this.snapshot.lowRamMode = nextLowRam;
    this.snapshot.engineFootprintBytes = afterBytes;
    this.snapshot.telemetry.ramMb = heapAfterMb;

    return {
      timestamp: new Date().toISOString(),
      beforeBytes,
      afterBytes,
      freedKb,
      heapBeforeMb,
      heapAfterMb,
      lowRamMode: nextLowRam,
    };
  }

  resetClipCounter(): void {
    this.clippedSamplesCount = 0;
    this.preampClipCount = 0;
    this.preampClipLatched = false;
    this.snapshot.quality.clippedSamples = 0;
    this.snapshot.preamp = {
      ...this.snapshot.preamp,
      clipActive: false,
      clipLatched: false,
      clipSamples: 0,
    };
  }

  ingestExternalAsioFrame(
    samples: Float32Array,
    deviceLabel: string,
    hwLatencyMs?: number,
    sampleRate?: number
  ): void {
    if (sampleRate && sampleRate !== this.actualSampleRate) {
      this.actualSampleRate = sampleRate;
      this.pipeline.updateConfig(this.dspConfig, sampleRate);
    }
    this.inputKind = 'asio';
    this.activeLabel = deviceLabel;
    this.handleAudioFrame(samples, typeof hwLatencyMs === 'number' ? hwLatencyMs / 1000 : 0);
  }

  setMonitorEnabled(enabled: boolean): void {
    this.monitorEnabled = enabled;
    if (this.monitorGain && this.audioCtx) {
      const target = enabled ? this.dspConfig.monitorGain : 0.0;
      this.monitorGain.gain.setValueAtTime(target, this.audioCtx.currentTime);
    }
  }

  setParams(sampleRate: number, bufferSize: number): void {
    this.requestedSampleRate = sampleRate;
    this.bufferSize = bufferSize;
    this.pipeline.updateConfig(this.dspConfig, this.actualSampleRate);
  }

  setDspConfig(config: DspConfig): void {
    this.dspConfig = { ...config };
    this.pipeline.updateConfig(config, this.actualSampleRate);
    if (this.monitorGain && this.audioCtx && this.monitorEnabled) {
      this.monitorGain.gain.setValueAtTime(config.monitorGain ?? 1.0, this.audioCtx.currentTime);
    }
  }

  setFftSize(size: number): void {
    this.fftSize = size;
  }

  resetPeakHold(): void {
    this.inputPeakHoldDb = -60;
    this.outputPeakHoldDb = -60;
    this.snapshot.meters.inputPeakDb = -60;
    this.snapshot.meters.outputPeakDb = -60;
  }

  startRecording(): void {
    this.rawChunks = [];
    this.procChunks = [];
    this.recordedSamplesCount = 0;
    this.isRecording = true;
    this.isPaused = false;
  }

  pauseRecording(paused: boolean): void {
    this.isPaused = paused;
  }

  stopRecording(): { rawSamples: Float32Array; processedSamples: Float32Array; durationSec: number; sampleRate: number } {
    this.isRecording = false;
    this.isPaused = false;
    const rawSamples = concatFloat32(this.rawChunks, this.recordedSamplesCount);
    const processedSamples = concatFloat32(this.procChunks, this.recordedSamplesCount);
    const durationSec = Number((this.recordedSamplesCount / this.actualSampleRate).toFixed(2));
    this.rawChunks = [];
    this.procChunks = [];
    this.recordedSamplesCount = 0;
    return { rawSamples, processedSamples, durationSec, sampleRate: this.actualSampleRate };
  }

  getRecordedDurationSec(): number {
    return Number((this.recordedSamplesCount / this.actualSampleRate).toFixed(1));
  }

  private handleAudioFrame(rawInput: Float32Array, overrideHwLatencySec?: number): Float32Array {
    const prevUnderruns = this.ringBuffer.underruns;
    const prevOverruns = this.ringBuffer.overruns;

    this.ringBuffer.push(rawInput);
    const popped = new Float32Array(rawInput.length);
    this.ringBuffer.pop(popped);

    if (this.ringBuffer.overruns > prevOverruns) {
      this.onEvent?.('BufferOverrun', 'RingBuffer overrun detected on audio input callback', 'warning');
    }
    if (this.ringBuffer.underruns > prevUnderruns) {
      this.onEvent?.('BufferUnderrun', 'RingBuffer underrun detected on DSP read', 'warning');
    }

    const t0 = performance.now();
    this.pipeline.updateConfig(this.dspConfig, this.actualSampleRate);
    const { output: processed, invertedWave, justFinishedCapture, context } = this.pipeline.processBlock(popped);
    const elapsedMs = performance.now() - t0;

    if (justFinishedCapture) {
      this.onEvent?.('NoisePrintCaptured', 'Captured 1024-sample background noise print for on-demand phase inversion', 'success');
    }

    const histLen = this.waveformHistoryRaw.length;
    for (let i = 0; i < popped.length; i++) {
      this.waveformHistoryRaw[this.historyCursor] = popped[i];
      this.waveformHistoryProc[this.historyCursor] = processed[i];
      this.waveformHistoryInverted[this.historyCursor] = invertedWave[i] ?? 0;
      this.historyCursor = (this.historyCursor + 1) % histLen;
      if (Math.abs(popped[i]) >= 0.999 || Math.abs(processed[i]) >= 0.999) {
        this.clippedSamplesCount += 1;
      }
    }

    if (this.isRecording && !this.isPaused) {
      this.rawChunks.push(new Float32Array(popped));
      this.procChunks.push(new Float32Array(processed));
      this.recordedSamplesCount += popped.length;
    }

    const recentSliceRaw = this.readOrderedHistory(this.waveformHistoryRaw, this.fftSize);
    const recentSliceProc = this.readOrderedHistory(this.waveformHistoryProc, this.fftSize);
    this.latestFftRaw = computeFftMagnitudeDb(recentSliceRaw, this.fftSize);
    this.latestFftProc = computeFftMagnitudeDb(recentSliceProc, this.fftSize);
    this.fftFrameCounter += 1;
    this.fftRing.push({ counter: this.fftFrameCounter, mags: this.latestFftProc });
    if (this.fftRing.length > this.fftRingCapacity) {
      this.fftRing.shift();
    }

    const frameDurationMs = (popped.length / this.actualSampleRate) * 1000;
    if (context.vadState === 'SPEECH' && this.lastVadState !== 'SPEECH') {
      this.onEvent?.('SpeechDetected', `VAD speech detected (${Math.round(context.vadConfidence * 100)}%)`, 'info');
    } else if (context.vadState !== 'SPEECH' && this.lastVadState === 'SPEECH') {
      this.onEvent?.('SpeechEnded', 'VAD speech ended', 'info');
    }
    this.lastVadState = context.vadState;
    if (context.vadState === 'SPEECH') {
      this.speechActiveMs += Math.round(frameDurationMs);
    }

    const inStats = measurePeakAndRmsDb(popped);
    const outStats = measurePeakAndRmsDb(processed);

    this.peakDecayCounter++;
    if (inStats.peakDb >= this.inputPeakHoldDb || this.peakDecayCounter > 45) {
      this.inputPeakHoldDb = Math.max(inStats.peakDb, this.inputPeakHoldDb - 0.8);
    }
    if (outStats.peakDb >= this.outputPeakHoldDb || this.peakDecayCounter > 45) {
      this.outputPeakHoldDb = Math.max(outStats.peakDb, this.outputPeakHoldDb - 0.8);
      if (this.peakDecayCounter > 45) this.peakDecayCounter = 0;
    }

    const preClipCount = context.preampClipSamples ?? 0;
    if (preClipCount > 0) {
      this.preampClipLatched = true;
      this.preampClipCount += preClipCount;
    }

    const baseLatency = overrideHwLatencySec ?? (this.audioCtx?.baseLatency ?? 0);
    const latencyMs = calculateLatencyMs(this.bufferSize, this.actualSampleRate, baseLatency);
    const cpuPercent = Math.min(100, (elapsedMs / Math.max(0.1, frameDurationMs)) * 100);
    const fps = frameDurationMs > 0 ? Math.round(1000 / frameDurationMs) : 0;

    this.snapshot = {
      driverMode: this.driverMode,
      asioStatus: this.asioStatus,
      asioMessage: this.asioMessage,
      asioChannelMode: this.asioChannelMode,
      bitDepth: this.bitDepth,
      rawCaptureMode: this.rawCaptureMode,
      inputKind: this.inputKind,
      activeLabel: this.activeLabel,
      actualSampleRate: this.actualSampleRate,
      lowRamMode: this.lowRamMode,
      engineFootprintBytes: this.measureFootprintBytes(),
      meters: {
        inputDb: Number(inStats.rmsDb.toFixed(1)),
        inputPeakDb: Number(this.inputPeakHoldDb.toFixed(1)),
        outputDb: Number(outStats.rmsDb.toFixed(1)),
        outputPeakDb: Number(this.outputPeakHoldDb.toFixed(1)),
        noiseReductionDb: Number(context.noiseReductionDb.toFixed(1)),
        phaseCancelDb: Number((context.phaseCancelDb ?? 0).toFixed(1)),
      },
      preamp: {
        peakDb: context.preampPeakDb ?? -60,
        clipActive: preClipCount > 0,
        clipLatched: this.preampClipLatched,
        clipSamples: this.preampClipCount,
        noisePrintReady: this.pipeline.phaseCancel.printReady,
        noisePrintCapturing: this.pipeline.phaseCancel.isCapturing(),
        noisePrintProgress: Number(this.pipeline.phaseCancel.getCaptureProgress().toFixed(2)),
      },
      vad: {
        confidence: Number(context.vadConfidence.toFixed(2)),
        state: context.vadState,
        speechActiveMs: this.speechActiveMs,
      },
      deepFilter: {
        loadStatus: this.dspConfig.deepFilterEnabled ? 'Active' : 'Bypassed',
        loadedModelName: 'Spectral ERB + Wiener DSP',
        inferenceTimeMs: Number(elapsedMs.toFixed(2)),
        fps: this.dspConfig.deepFilterEnabled ? fps : 0,
        frameQueueDepth: Math.round(this.ringBuffer.availableRead / 480),
        maxQueueCapacity: 16,
      },
      telemetry: {
        cpuPercent: Number(cpuPercent.toFixed(1)),
        ramMb: getBrowserHeapMb(),
        latencyMs,
        xruns: this.ringBuffer.underruns + this.ringBuffer.overruns,
        bufferFillPercent: Math.round(this.ringBuffer.fillRatio * 100),
        inferenceTimeMs: Number(elapsedMs.toFixed(2)),
      },
      quality: computeRealQualityMetrics(
        processed,
        context.noiseFloorRms,
        context.gainReductionDb,
        this.clippedSamplesCount
      ),
    };

    return processed;
  }

  readOrderedHistory(source: Float32Array, length: number): Float32Array {
    const len = Math.min(length, source.length);
    const out = new Float32Array(len);
    const start = (this.historyCursor - len + source.length) % source.length;
    for (let i = 0; i < len; i++) {
      out[i] = source[(start + i) % source.length];
    }
    return out;
  }

  getFftFramesSince(lastCounter: number): Array<{ counter: number; mags: Float32Array }> {
    if (this.fftRing.length === 0) return [];
    const frames = this.fftRing.filter((f) => f.counter > lastCounter);
    return frames;
  }
}

function getBrowserHeapMb(): number | null {
  const perf = performance as Performance & { memory?: { usedJSHeapSize: number } };
  if (perf?.memory && typeof perf.memory.usedJSHeapSize === 'number') {
    return Math.round(perf.memory.usedJSHeapSize / (1024 * 1024));
  }
  return null;
}

function concatFloat32(chunks: Float32Array[], totalLength: number): Float32Array {
  const out = new Float32Array(totalLength);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.length;
  }
  return out;
}
