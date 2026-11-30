import { mixToMonoOrStereoFrame } from '../dsp/asioCodec';
import { computeEngineMemoryFootprintBytes, getCompactionPlan } from '../dsp/memoryOptimizer';
import {
  DspPipeline,
  RingBuffer,
  calculateLatencyMs,
  computeFftMagnitudeDb,
  computeRealQualityMetrics,
  linearToDb,
  measurePeakAndRmsDb,
} from '../dsp/pipeline';
import {
  applyStereoWidthAndPan,
  computeLoudnessAndTruePeak,
  computeStereoCorrelation,
} from '../dsp/stereoImaging';
import type {
  AsioBridgeStatus,
  AsioChannelMode,
  AudioBackendPath,
  AudioDriverMode,
  AudioInputDeviceInfo,
  AudioInputKind,
  AudioOutputDeviceInfo,
  BitDepthOption,
  ChannelLayoutMode,
  CpuThrottleMode,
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
  audioBackendPath: AudioBackendPath;
  asioStatus: AsioBridgeStatus;
  asioMessage: string;
  asioChannelMode: AsioChannelMode;
  bitDepth: BitDepthOption;
  rawCaptureMode: boolean;
  rawRecordingOnly: boolean;
  cpuMode: CpuThrottleMode;
  channelLayout: ChannelLayoutMode;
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

const WORKLET_PROCESSOR_NAME = 'saturn-capture-processor';

const WORKLET_PROCESSOR_CODE = `
class SaturnCaptureProcessor extends AudioWorkletProcessor {
  constructor(options) {
    super();
    const blockSize = (options && options.processorOptions && options.processorOptions.blockSize) || 512;
    this.blockSize = Math.max(128, Math.min(4096, blockSize));
    this.capLeft = new Float32Array(this.blockSize);
    this.capRight = new Float32Array(this.blockSize);
    this.capWrite = 0;

    // Stereo jitter-buffered playback FIFO fed by main-thread DSP pipeline
    this.outRingSize = 32768;
    this.outRingL = new Float32Array(this.outRingSize);
    this.outRingR = new Float32Array(this.outRingSize);
    this.outRead = 0;
    this.outWrite = 0;
    this.outCount = 0;
    this.preRollSamples = Math.min(2048, this.blockSize);
    this.primed = false;
    this.lastL = 0;
    this.lastR = 0;

    this.port.onmessage = (e) => {
      const data = e.data;
      if (!data) return;
      if (data.type === 'reset') {
        this.outRead = 0;
        this.outWrite = 0;
        this.outCount = 0;
        this.primed = false;
        this.lastL = 0;
        this.lastR = 0;
        this.capWrite = 0;
        return;
      }
      if (data.type === 'out') {
        const sL = data.left || data.samples;
        if (!sL) return;
        const sR = data.right || sL;
        for (let i = 0; i < sL.length; i++) {
          if (this.outCount < this.outRingSize) {
            this.outRingL[this.outWrite] = sL[i];
            this.outRingR[this.outWrite] = sR[i];
            this.outWrite = (this.outWrite + 1) % this.outRingSize;
            this.outCount++;
          } else {
            // Drop oldest sample smoothly if ring overflows to cap latency
            this.outRead = (this.outRead + 1) % this.outRingSize;
            this.outRingL[this.outWrite] = sL[i];
            this.outRingR[this.outWrite] = sR[i];
            this.outWrite = (this.outWrite + 1) % this.outRingSize;
          }
        }
        if (!this.primed && this.outCount >= this.preRollSamples) {
          this.primed = true;
        }
      } else if (data.type === 'config' && typeof data.blockSize === 'number') {
        const nextSize = Math.max(128, Math.min(4096, data.blockSize));
        if (nextSize !== this.blockSize) {
          this.blockSize = nextSize;
          this.preRollSamples = Math.min(2048, nextSize);
          this.capLeft = new Float32Array(nextSize);
          this.capRight = new Float32Array(nextSize);
          this.capWrite = 0;
        }
      }
    };
  }

  process(inputs, outputs) {
    const input = inputs[0];
    const output = outputs[0];
    const inL = input && input[0] ? input[0] : null;
    const inR = input && input[1] ? input[1] : inL;
    const frames = inL ? inL.length : (output && output[0] ? output[0].length : 128);

    if (inL) {
      for (let i = 0; i < frames; i++) {
        this.capLeft[this.capWrite] = inL[i];
        this.capRight[this.capWrite] = inR ? inR[i] : inL[i];
        this.capWrite++;
        if (this.capWrite >= this.blockSize) {
          const leftCopy = new Float32Array(this.capLeft);
          const rightCopy = new Float32Array(this.capRight);
          this.port.postMessage(
            { type: 'frame', left: leftCopy, right: rightCopy },
            [leftCopy.buffer, rightCopy.buffer]
          );
          this.capWrite = 0;
        }
      }
    }

    if (output && output.length > 0) {
      const outL = output[0];
      const outR = output[1] || null;
      for (let i = 0; i < outL.length; i++) {
        let sL = 0;
        let sR = 0;
        if (this.primed && this.outCount > 0) {
          sL = this.outRingL[this.outRead];
          sR = this.outRingR[this.outRead];
          this.outRead = (this.outRead + 1) % this.outRingSize;
          this.outCount--;
          this.lastL = sL;
          this.lastR = sR;
        } else {
          if (this.primed && this.outCount === 0) {
            this.primed = false;
          }
          // Exponential decay avoids audible clicks if an underrun occurs
          this.lastL *= 0.94;
          this.lastR *= 0.94;
          sL = this.lastL;
          sR = this.lastR;
        }
        outL[i] = sL;
        if (outR) outR[i] = sR;
      }
    }

    return true;
  }
}
registerProcessor('${WORKLET_PROCESSOR_NAME}', SaturnCaptureProcessor);
`;

export class StudioAudioEngine {
  readonly ringBuffer = new RingBuffer(32768);
  readonly pipeline = new DspPipeline(48000);
  private readonly pipelineRight = new DspPipeline(48000);

  // Rolling ring history read directly by 60 FPS Canvas / WebGL (compactable via Low-RAM Mode)
  waveformHistoryRaw = new Float32Array(4096);
  waveformHistoryProc = new Float32Array(4096);
  waveformHistoryProcL = new Float32Array(4096);
  waveformHistoryProcR = new Float32Array(4096);
  waveformHistoryInverted = new Float32Array(4096);
  private historyCursor = 0;

  latestFftRaw: Float32Array = new Float32Array(1024).fill(-96);
  latestFftProc: Float32Array = new Float32Array(1024).fill(-96);
  fftSize = 2048;
  fftFrameCounter = 0;
  private fftSampleAccum = 0;
  private fftRingCapacity = 64;
  private fftRing: Array<{ counter: number; mags: Float32Array }> = [];

  private requestedSampleRate = 48000;
  private actualSampleRate = 48000;
  private bufferSize = 512;
  private driverMode: AudioDriverMode = 'web-audio';
  private audioBackendPath: AudioBackendPath = 'audioworklet';
  private asioStatus: AsioBridgeStatus = 'idle';
  private asioMessage = 'Web Audio · AudioWorklet engine active.';
  private asioChannelMode: AsioChannelMode = 'ch1';
  private bitDepth: BitDepthOption = '32f';
  private lowRamMode = false;
  private rawCaptureMode = true;
  private rawRecordingOnly = true;
  private cpuMode: CpuThrottleMode = 'performance';
  private monitorFaderDb = 0;
  private clippedSamplesCount = 0;
  private preampClipLatched = false;
  private preampClipCount = 0;
  private inputKind: AudioInputKind = 'none';
  private activeLabel = 'No Input Connected';
  private dspConfig: DspConfig;
  private monitorEnabled = false;
  private selectedSinkId = '';

  private lastVadState: VadState = 'SILENCE';
  private speechActiveMs = 0;
  private inputPeakHoldDb = -60;
  private inputLeftPeakHoldDb = -60;
  private inputRightPeakHoldDb = -60;
  private outputPeakHoldDb = -60;
  private peakDecayCounter = 0;
  // 300ms VU RMS power integrators
  private inputVuPower = 0;
  private outputVuPower = 0;

  // Dual-track capture state (mono or true stereo)
  private isRecording = false;
  private isPaused = false;
  private rawChunks: Float32Array[] = [];
  private rawChunksRight: Float32Array[] = [];
  private procChunks: Float32Array[] = [];
  private procChunksRight: Float32Array[] = [];
  private recordedSamplesCount = 0;

  // Live Web Audio API nodes (real microphone, real audio file, or session playback)
  private audioCtx: AudioContext | null = null;
  private micStream: MediaStream | null = null;
  private processorNode: ScriptProcessorNode | null = null;
  private workletNode: AudioWorkletNode | null = null;
  private monitorGain: GainNode | null = null;
  private analyserInput: AnalyserNode | null = null;
  private analyserOutput: AnalyserNode | null = null;
  private fileBufferSource: AudioBufferSourceNode | null = null;

  // External playback analyser attachment for real VU + Spectrum during session playback
  private playbackAnalyser: AnalyserNode | null = null;
  private playbackGain: GainNode | null = null;
  private playbackCtx: AudioContext | null = null;

  private onEvent?: EventCallback;

  snapshot: EngineSnapshot = {
    driverMode: 'web-audio',
    audioBackendPath: 'audioworklet',
    asioStatus: 'idle',
    asioMessage: 'Web Audio · AudioWorklet engine active.',
    asioChannelMode: 'ch1',
    bitDepth: '32f',
    rawCaptureMode: true,
    rawRecordingOnly: true,
    cpuMode: 'performance',
    channelLayout: 'stereo',
    inputKind: 'none',
    activeLabel: 'No Input Connected',
    actualSampleRate: 48000,
    lowRamMode: false,
    engineFootprintBytes: 0,
    meters: {
      inputDb: -60,
      inputPeakDb: -60,
      inputVuDb: -60,
      outputDb: -60,
      outputPeakDb: -60,
      outputVuDb: -60,
      noiseReductionDb: 0,
      phaseCancelDb: 0,
      gateState: 'OPEN',
      gateAttenuationDb: 0,
      deEsserGainReductionDb: 0,
      deEsserSidechainDb: -96,
      compGainReductionDb: 0,
      phaseCorrelation: 1,
      momentaryLufs: -70,
      truePeakDb: -60,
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
    this.snapshot.channelLayout = initialConfig.channelLayout;
    this.snapshot.asioMessage = this.asioMessage;
    this.onEvent = onEvent;
    this.pipeline.updateConfig(this.dspConfig, this.actualSampleRate);
    this.pipelineRight.updateConfig(this.dspConfig, this.actualSampleRate);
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

  async enumerateOutputDevices(): Promise<AudioOutputDeviceInfo[]> {
    if (!navigator.mediaDevices?.enumerateDevices) return [];
    const list = await navigator.mediaDevices.enumerateDevices();
    return list
      .filter((d) => d.kind === 'audiooutput')
      .map((d, idx) => ({
        deviceId: d.deviceId,
        label: d.label || `Audio Output ${idx + 1}`,
        groupId: d.groupId,
      }));
  }

  static supportsSetSinkId(): boolean {
    if (typeof AudioContext === 'undefined') return false;
    return typeof (AudioContext.prototype as AudioContext & { setSinkId?: (id: string) => Promise<void> }).setSinkId === 'function';
  }

  async setOutputSinkId(sinkId: string): Promise<boolean> {
    this.selectedSinkId = sinkId;
    const applySink = async (ctx: AudioContext | null) => {
      if (!ctx) return;
      const sinkCtx = ctx as AudioContext & { setSinkId?: (id: string) => Promise<void> };
      if (typeof sinkCtx.setSinkId === 'function') {
        await sinkCtx.setSinkId(sinkId);
      }
    };
    try {
      await applySink(this.audioCtx);
      await applySink(this.playbackCtx);
      return true;
    } catch {
      return false;
    }
  }

  private effectiveMonitorGainValue(): number {
    if (!this.monitorEnabled) return 0;
    if (this.monitorFaderDb <= -59.5) return 0;
    const faderLin = Math.pow(10, Math.max(-60, Math.min(12, this.monitorFaderDb)) / 20);
    const monitor = this.dspConfig.monitorGain ?? 1.0;
    const master = this.dspConfig.masterVolume ?? 1.0;
    const dimMult = this.dspConfig.monitorDim ? 0.1 : 1.0;
    return Math.max(0, Math.min(2.5, faderLin * monitor * master * dimMult));
  }

  private createAnalysers(ctx: AudioContext): { inAn: AnalyserNode; outAn: AnalyserNode } {
    const inAn = ctx.createAnalyser();
    inAn.fftSize = 2048;
    inAn.smoothingTimeConstant = 0.72;
    inAn.minDecibels = -96;
    inAn.maxDecibels = 0;

    const outAn = ctx.createAnalyser();
    outAn.fftSize = 2048;
    outAn.smoothingTimeConstant = 0.72;
    outAn.minDecibels = -96;
    outAn.maxDecibels = 0;

    return { inAn, outAn };
  }

  private createResilientAudioContext(latencyHint: AudioContextLatencyCategory): AudioContext {
    const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    try {
      return new Ctx({ sampleRate: this.requestedSampleRate, latencyHint });
    } catch {
      return new Ctx({ latencyHint });
    }
  }

  private async attachProcessingGraph(
    ctx: AudioContext,
    source: AudioNode,
    channelCountHint: number
  ): Promise<{ backendPath: AudioBackendPath }> {
    const { inAn, outAn } = this.createAnalysers(ctx);
    const gain = ctx.createGain();
    gain.gain.value = this.effectiveMonitorGainValue();

    this.analyserInput = inAn;
    this.analyserOutput = outAn;
    this.monitorGain = gain;

    source.connect(inAn);

    // Prefer AudioWorkletNode for lock-free 128-sample dedicated audio-thread rendering
    if (typeof AudioWorkletNode !== 'undefined' && ctx.audioWorklet && typeof Blob !== 'undefined') {
      try {
        const blob = new Blob([WORKLET_PROCESSOR_CODE], { type: 'application/javascript' });
        const url = URL.createObjectURL(blob);
        try {
          await ctx.audioWorklet.addModule(url);
        } finally {
          URL.revokeObjectURL(url);
        }

        const blockSize = Math.max(128, Math.min(2048, this.bufferSize));
        const worklet = new AudioWorkletNode(ctx, WORKLET_PROCESSOR_NAME, {
          numberOfInputs: 1,
          numberOfOutputs: 1,
          outputChannelCount: [2],
          processorOptions: { blockSize },
        });

        worklet.port.onmessage = (ev) => {
          const msg = ev.data;
          if (!msg || msg.type !== 'frame') return;
          const left = msg.left as Float32Array;
          const right = (msg.right as Float32Array) || left;
          const mixed = mixToMonoOrStereoFrame([left, right], this.dspConfig.channelLayout);
          const result = this.handleAudioFrame(
            mixed.mono,
            undefined,
            !mixed.isMono ? mixed.left : undefined,
            !mixed.isMono ? mixed.right : undefined
          );
          const copyL = new Float32Array(result.left);
          const copyR = new Float32Array(result.right);
          worklet.port.postMessage({ type: 'out', left: copyL, right: copyR }, [copyL.buffer, copyR.buffer]);
        };

        inAn.connect(worklet);
        worklet.connect(outAn);
        outAn.connect(gain);
        gain.connect(ctx.destination);

        this.workletNode = worklet;
        this.audioBackendPath = 'audioworklet';
        this.snapshot.audioBackendPath = 'audioworklet';
        return { backendPath: 'audioworklet' };
      } catch {
        // Fallback to ScriptProcessorNode below if AudioWorklet is blocked/unavailable
      }
    }

    const chIn = Math.max(1, Math.min(2, channelCountHint));
    const proc = ctx.createScriptProcessor(this.safeScriptProcessorSize(), chIn, 2);
    proc.onaudioprocess = (ev) => {
      const channels: Float32Array[] = [];
      for (let c = 0; c < ev.inputBuffer.numberOfChannels; c++) {
        channels.push(ev.inputBuffer.getChannelData(c));
      }
      const mixed = mixToMonoOrStereoFrame(channels, this.dspConfig.channelLayout);
      const result = this.handleAudioFrame(
        mixed.mono,
        undefined,
        !mixed.isMono ? mixed.left : undefined,
        !mixed.isMono ? mixed.right : undefined
      );
      ev.outputBuffer.getChannelData(0).set(result.left);
      if (ev.outputBuffer.numberOfChannels > 1) {
        ev.outputBuffer.getChannelData(1).set(result.right);
      }
    };

    inAn.connect(proc);
    proc.connect(outAn);
    outAn.connect(gain);
    gain.connect(ctx.destination);

    this.processorNode = proc;
    this.audioBackendPath = 'scriptprocessor';
    this.snapshot.audioBackendPath = 'scriptprocessor';
    return { backendPath: 'scriptprocessor' };
  }

  async connectMicrophone(deviceId?: string): Promise<{ ok: boolean; error?: string; devices: AudioInputDeviceInfo[] }> {
    this.disconnectInput();
    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error('navigator.mediaDevices.getUserMedia is unavailable in this browser');
      }
      const wantsMonoHardware = this.dspConfig.channelLayout === 'mono-left';
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            deviceId: deviceId ? { exact: deviceId } : undefined,
            echoCancellation: !this.rawCaptureMode,
            noiseSuppression: !this.rawCaptureMode,
            autoGainControl: !this.rawCaptureMode,
            channelCount: wantsMonoHardware ? 1 : 2,
            sampleRate: { ideal: this.requestedSampleRate },
          },
        });
      } catch {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            deviceId: deviceId ? { ideal: deviceId } : undefined,
            echoCancellation: !this.rawCaptureMode,
            noiseSuppression: !this.rawCaptureMode,
            autoGainControl: !this.rawCaptureMode,
          },
        });
      }

      const ctx = this.createResilientAudioContext('interactive');
      if (this.selectedSinkId) {
        await this.setOutputSinkId(this.selectedSinkId).catch(() => {});
      }
      if (ctx.state === 'suspended') {
        await ctx.resume();
      }

      this.actualSampleRate = ctx.sampleRate;
      this.clippedSamplesCount = 0;
      this.preampClipLatched = false;
      this.preampClipCount = 0;
      this.inputVuPower = 0;
      this.outputVuPower = 0;
      this.fftSampleAccum = 0;
      this.pipeline.reset();
      this.pipelineRight.reset();
      this.pipeline.updateConfig(this.dspConfig, this.actualSampleRate);
      this.pipelineRight.updateConfig(this.dspConfig, this.actualSampleRate);

      const source = ctx.createMediaStreamSource(stream);
      const trackChannels = stream.getAudioTracks()[0]?.getSettings()?.channelCount ?? 2;
      const { backendPath } = await this.attachProcessingGraph(ctx, source, trackChannels);

      this.audioCtx = ctx;
      this.micStream = stream;
      this.inputKind = 'microphone';

      const trackLabel = stream.getAudioTracks()[0]?.label || 'Live Audio Input';
      this.activeLabel = trackLabel;
      const devices = await this.enumerateInputDevices();

      this.snapshot.driverMode = this.driverMode;
      this.snapshot.audioBackendPath = backendPath;
      this.snapshot.rawCaptureMode = this.rawCaptureMode;
      this.snapshot.channelLayout = this.dspConfig.channelLayout;
      this.snapshot.inputKind = 'microphone';
      this.snapshot.activeLabel = trackLabel;
      this.snapshot.actualSampleRate = this.actualSampleRate;
      this.onEvent?.(
        'DeviceConnected',
        `Connected "${trackLabel}" via ${backendPath === 'audioworklet' ? 'AudioWorklet' : 'ScriptProcessor'} @ ${this.actualSampleRate} Hz (${this.dspConfig.channelLayout})`,
        'success'
      );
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
      const ctx = this.createResilientAudioContext('playback');
      if (this.selectedSinkId) {
        await this.setOutputSinkId(this.selectedSinkId).catch(() => {});
      }
      if (ctx.state === 'suspended') {
        await ctx.resume();
      }

      const arrayBuf = await file.arrayBuffer();
      const decoded = await ctx.decodeAudioData(arrayBuf);

      this.actualSampleRate = ctx.sampleRate;
      this.clippedSamplesCount = 0;
      this.preampClipLatched = false;
      this.preampClipCount = 0;
      this.inputVuPower = 0;
      this.outputVuPower = 0;
      this.fftSampleAccum = 0;
      this.pipeline.reset();
      this.pipelineRight.reset();
      this.pipeline.updateConfig(this.dspConfig, this.actualSampleRate);
      this.pipelineRight.updateConfig(this.dspConfig, this.actualSampleRate);

      const src = ctx.createBufferSource();
      src.buffer = decoded;
      src.loop = true;

      const { backendPath } = await this.attachProcessingGraph(ctx, src, decoded.numberOfChannels);
      src.start();

      this.audioCtx = ctx;
      this.fileBufferSource = src;
      this.inputKind = 'audio-file';
      this.activeLabel = file.name;

      this.snapshot.audioBackendPath = backendPath;
      this.snapshot.channelLayout = this.dspConfig.channelLayout;
      this.snapshot.inputKind = 'audio-file';
      this.snapshot.activeLabel = file.name;
      this.snapshot.actualSampleRate = this.actualSampleRate;
      this.onEvent?.(
        'DeviceConnected',
        `Streaming "${file.name}" (${decoded.numberOfChannels}ch · ${decoded.duration.toFixed(1)}s @ ${this.actualSampleRate} Hz · ${backendPath})`,
        'success'
      );
      return { ok: true };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to decode audio file';
      this.onEvent?.('EngineError', msg, 'error');
      return { ok: false, error: msg };
    }
  }

  /**
   * Attaches a session playback AudioContext/GainNode/AnalyserNode so the Channel Strip
   * Spectrum Analyzer and Master VU Meter reflect real session playback levels too.
   */
  attachPlaybackAnalyser(ctx: AudioContext, analyser: AnalyserNode, gain: GainNode): void {
    this.playbackCtx = ctx;
    this.playbackAnalyser = analyser;
    this.playbackGain = gain;
    if (this.selectedSinkId) {
      this.setOutputSinkId(this.selectedSinkId).catch(() => {});
    }
  }

  detachPlaybackAnalyser(): void {
    this.playbackCtx = null;
    this.playbackAnalyser = null;
    this.playbackGain = null;
  }

  /**
   * Reads live frequency-domain dB spectrum directly from the Web Audio API AnalyserNode.
   * Returns true if a real hardware/playback AnalyserNode is connected and populated `outBins`.
   */
  readWebAudioAnalyserSpectrum(target: 'input' | 'output', outBins: Float32Array): boolean {
    const node =
      target === 'input'
        ? this.analyserInput
        : this.analyserOutput ?? this.playbackAnalyser;
    if (!node) return false;
    const count = Math.min(outBins.length, node.frequencyBinCount);
    const tmp = new Float32Array(node.frequencyBinCount);
    node.getFloatFrequencyData(tmp);
    let hasFinite = false;
    for (let i = 0; i < count; i++) {
      const v = tmp[i];
      if (Number.isFinite(v)) {
        outBins[i] = Math.max(-96, Math.min(0, v));
        if (v > -95) hasFinite = true;
      } else {
        outBins[i] = -96;
      }
    }
    return hasFinite || this.inputKind !== 'none' || this.playbackAnalyser !== null;
  }

  /**
   * Samples live playback AnalyserNode time-domain frame for real-time VU metering during session playback.
   */
  samplePlaybackMeters(): { vuDb: number; rmsDb: number; peakDb: number } | null {
    if (!this.playbackAnalyser) return null;
    const buf = new Float32Array(this.playbackAnalyser.fftSize);
    this.playbackAnalyser.getFloatTimeDomainData(buf);
    const stats = measurePeakAndRmsDb(buf);
    const rmsLin = Math.pow(10, stats.rmsDb / 20);
    const frameDurSec = buf.length / Math.max(8000, this.playbackCtx?.sampleRate ?? 48000);
    const alpha = 1 - Math.exp(-frameDurSec / 0.3);
    this.outputVuPower = this.outputVuPower * (1 - alpha) + rmsLin * rmsLin * alpha;
    const vuDb = linearToDb(Math.sqrt(Math.max(1e-12, this.outputVuPower)));
    return { vuDb, rmsDb: stats.rmsDb, peakDb: stats.peakDb };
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
    if (this.workletNode) {
      try {
        this.workletNode.port.onmessage = null;
        this.workletNode.disconnect();
      } catch {
        // ignore
      }
      this.workletNode = null;
    }
    if (this.processorNode) {
      this.processorNode.disconnect();
      this.processorNode.onaudioprocess = null;
      this.processorNode = null;
    }
    if (this.analyserInput) {
      this.analyserInput.disconnect();
      this.analyserInput = null;
    }
    if (this.analyserOutput) {
      this.analyserOutput.disconnect();
      this.analyserOutput = null;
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
    this.inputVuPower = 0;
    this.outputVuPower = 0;
    this.historyCursor = 0;
    this.ringBuffer.clear();
    this.waveformHistoryRaw.fill(0);
    this.waveformHistoryProc.fill(0);
    this.waveformHistoryProcL.fill(0);
    this.waveformHistoryProcR.fill(0);
    this.waveformHistoryInverted.fill(0);
    this.latestFftRaw.fill(-96);
    this.latestFftProc.fill(-96);
    this.fftRing = [];
    this.fftFrameCounter += 1;

    this.snapshot = {
      driverMode: this.driverMode,
      audioBackendPath: this.driverMode === 'asio' ? 'asio' : this.audioBackendPath,
      asioStatus: this.asioStatus,
      asioMessage: this.asioMessage,
      asioChannelMode: this.asioChannelMode,
      bitDepth: this.bitDepth,
      rawCaptureMode: this.rawCaptureMode,
      rawRecordingOnly: this.rawRecordingOnly,
      cpuMode: this.cpuMode,
      channelLayout: this.dspConfig.channelLayout,
      inputKind: 'none',
      activeLabel: 'No Input Connected',
      actualSampleRate: this.requestedSampleRate,
      lowRamMode: this.lowRamMode,
      engineFootprintBytes: this.measureFootprintBytes(),
      meters: {
        inputDb: -60,
        inputPeakDb: -60,
        inputVuDb: -60,
        inputLeftDb: -60,
        inputRightDb: -60,
        inputLeftPeakDb: -60,
        inputRightPeakDb: -60,
        outputDb: -60,
        outputPeakDb: -60,
        outputVuDb: -60,
        noiseReductionDb: 0,
        phaseCancelDb: 0,
        gateState: 'OPEN',
        gateAttenuationDb: 0,
        deEsserGainReductionDb: 0,
        deEsserSidechainDb: -96,
        compGainReductionDb: 0,
        phaseCorrelation: 1,
        momentaryLufs: -70,
        truePeakDb: -60,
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
    return Math.max(256, Math.min(16384, this.bufferSize));
  }

  setDriverMode(mode: AudioDriverMode): void {
    this.driverMode = mode;
    this.snapshot.driverMode = mode;
    this.snapshot.audioBackendPath = mode === 'asio' ? 'asio' : this.audioBackendPath;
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

  setRawRecordingOnly(enabled: boolean): void {
    this.rawRecordingOnly = enabled;
    this.snapshot.rawRecordingOnly = enabled;
  }

  setCpuMode(mode: CpuThrottleMode): void {
    this.cpuMode = mode;
    this.snapshot.cpuMode = mode;
    this.optimizeRam(mode === 'eco');
  }

  setMonitorFaderDb(db: number): void {
    this.monitorFaderDb = Math.max(-60, Math.min(12, db));
    if (this.monitorGain && this.audioCtx) {
      this.monitorGain.gain.setValueAtTime(this.effectiveMonitorGainValue(), this.audioCtx.currentTime);
    }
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
    for (const c of this.rawChunksRight) chunkBytes += c.byteLength;
    for (const c of this.procChunks) chunkBytes += c.byteLength;
    for (const c of this.procChunksRight) chunkBytes += c.byteLength;

    let fftBytes = this.latestFftRaw.byteLength + this.latestFftProc.byteLength;
    for (const f of this.fftRing) fftBytes += f.mags.byteLength;

    return computeEngineMemoryFootprintBytes({
      waveformHistoryBytes:
        this.waveformHistoryRaw.byteLength +
        this.waveformHistoryProc.byteLength +
        this.waveformHistoryProcL.byteLength +
        this.waveformHistoryProcR.byteLength +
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

    this.fftRingCapacity = plan.targetFftRingCapacity;
    if (this.fftRing.length > 1) {
      this.fftRing = [this.fftRing[this.fftRing.length - 1]];
    }

    if (this.waveformHistoryRaw.length !== plan.targetHistoryLength) {
      const nextRaw = new Float32Array(plan.targetHistoryLength);
      const nextProc = new Float32Array(plan.targetHistoryLength);
      const nextProcL = new Float32Array(plan.targetHistoryLength);
      const nextProcR = new Float32Array(plan.targetHistoryLength);
      const nextInv = new Float32Array(plan.targetHistoryLength);
      const keepLen = Math.min(plan.targetHistoryLength, this.waveformHistoryRaw.length);
      nextRaw.set(this.readOrderedHistory(this.waveformHistoryRaw, keepLen));
      nextProc.set(this.readOrderedHistory(this.waveformHistoryProc, keepLen));
      nextProcL.set(this.readOrderedHistory(this.waveformHistoryProcL, keepLen));
      nextProcR.set(this.readOrderedHistory(this.waveformHistoryProcR, keepLen));
      nextInv.set(this.readOrderedHistory(this.waveformHistoryInverted, keepLen));
      this.waveformHistoryRaw = nextRaw;
      this.waveformHistoryProc = nextProc;
      this.waveformHistoryProcL = nextProcL;
      this.waveformHistoryProcR = nextProcR;
      this.waveformHistoryInverted = nextInv;
      this.historyCursor = keepLen % plan.targetHistoryLength;
    }

    if (!this.isRecording) {
      this.rawChunks = [];
      this.rawChunksRight = [];
      this.procChunks = [];
      this.procChunksRight = [];
    }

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
    this.audioBackendPath = 'asio';
    this.activeLabel = deviceLabel;
    this.handleAudioFrame(samples, typeof hwLatencyMs === 'number' ? hwLatencyMs / 1000 : 0);
  }

  setMonitorEnabled(enabled: boolean): void {
    this.monitorEnabled = enabled;
    if (this.monitorGain && this.audioCtx) {
      this.monitorGain.gain.setValueAtTime(this.effectiveMonitorGainValue(), this.audioCtx.currentTime);
    }
  }

  setParams(sampleRate: number, bufferSize: number): void {
    this.requestedSampleRate = sampleRate;
    this.bufferSize = bufferSize;
    this.pipeline.updateConfig(this.dspConfig, this.actualSampleRate);
    if (this.workletNode) {
      this.workletNode.port.postMessage({
        type: 'config',
        blockSize: Math.max(128, Math.min(2048, bufferSize)),
      });
    }
  }

  setDspConfig(config: DspConfig): void {
    this.dspConfig = { ...config };
    this.snapshot.channelLayout = config.channelLayout;
    this.pipeline.updateConfig(config, this.actualSampleRate);
    this.pipelineRight.updateConfig(config, this.actualSampleRate);
    if (this.monitorGain && this.audioCtx) {
      this.monitorGain.gain.setValueAtTime(this.effectiveMonitorGainValue(), this.audioCtx.currentTime);
    }
    if (this.playbackGain && this.playbackCtx) {
      const playbackDim = config.monitorDim ? 0.1 : 1.0;
      this.playbackGain.gain.setValueAtTime(
        Math.max(0, Math.min(1.5, (config.masterVolume ?? 1.0) * playbackDim)),
        this.playbackCtx.currentTime
      );
    }
  }

  setFftSize(size: number): void {
    this.fftSize = size;
  }

  resetPeakHold(): void {
    this.inputPeakHoldDb = -60;
    this.inputLeftPeakHoldDb = -60;
    this.inputRightPeakHoldDb = -60;
    this.outputPeakHoldDb = -60;
    this.snapshot.meters.inputPeakDb = -60;
    this.snapshot.meters.inputLeftPeakDb = -60;
    this.snapshot.meters.inputRightPeakDb = -60;
    this.snapshot.meters.outputPeakDb = -60;
  }

  startRecording(): void {
    this.rawChunks = [];
    this.rawChunksRight = [];
    this.procChunks = [];
    this.procChunksRight = [];
    this.recordedSamplesCount = 0;
    this.isRecording = true;
    this.isPaused = false;
  }

  pauseRecording(paused: boolean): void {
    this.isPaused = paused;
  }

  stopRecording(): {
    rawSamples: Float32Array;
    rawSamplesRight?: Float32Array;
    processedSamples: Float32Array;
    processedSamplesRight?: Float32Array;
    hasProcessedTrack: boolean;
    durationSec: number;
    sampleRate: number;
  } {
    this.isRecording = false;
    this.isPaused = false;
    const hasProc = this.procChunks.length > 0;
    const rawSamples = concatFloat32(this.rawChunks, this.recordedSamplesCount);
    const hasStereoRaw = this.rawChunksRight.length === this.rawChunks.length && this.rawChunksRight.length > 0;
    const rawSamplesRight = hasStereoRaw ? concatFloat32(this.rawChunksRight, this.recordedSamplesCount) : undefined;

    const processedSamples = hasProc
      ? concatFloat32(this.procChunks, this.recordedSamplesCount)
      : new Float32Array(rawSamples);
    const hasStereoProc = hasProc && this.procChunksRight.length === this.procChunks.length && this.procChunksRight.length > 0;
    const processedSamplesRight = hasStereoProc
      ? concatFloat32(this.procChunksRight, this.recordedSamplesCount)
      : rawSamplesRight
        ? new Float32Array(rawSamplesRight)
        : undefined;

    const durationSec = Number((this.recordedSamplesCount / this.actualSampleRate).toFixed(2));
    this.rawChunks = [];
    this.rawChunksRight = [];
    this.procChunks = [];
    this.procChunksRight = [];
    this.recordedSamplesCount = 0;
    return {
      rawSamples,
      rawSamplesRight,
      processedSamples,
      processedSamplesRight,
      hasProcessedTrack: hasProc,
      durationSec,
      sampleRate: this.actualSampleRate,
    };
  }

  getRecordedDurationSec(): number {
    return Number((this.recordedSamplesCount / this.actualSampleRate).toFixed(1));
  }

  pushPlaybackVisualFrame(left: Float32Array, right?: Float32Array, sampleRate = 48000): void {
    const isStereo = Boolean(right && right.length === left.length);
    const rArr = isStereo && right ? right : left;
    const histLen = this.waveformHistoryRaw.length;
    for (let i = 0; i < left.length; i++) {
      const m = isStereo ? 0.5 * (left[i] + rArr[i]) : left[i];
      this.waveformHistoryRaw[this.historyCursor] = m;
      this.waveformHistoryProc[this.historyCursor] = m;
      this.waveformHistoryProcL[this.historyCursor] = left[i];
      this.waveformHistoryProcR[this.historyCursor] = rArr[i];
      this.historyCursor = (this.historyCursor + 1) % histLen;
    }

    const recent = this.readOrderedHistory(this.waveformHistoryProc, this.fftSize);
    const fftMags = computeFftMagnitudeDb(recent, this.fftSize);
    this.latestFftRaw = fftMags;
    this.latestFftProc = fftMags;
    this.fftFrameCounter += 1;
    this.fftRing.push({ counter: this.fftFrameCounter, mags: fftMags });
    if (this.fftRing.length > this.fftRingCapacity) {
      this.fftRing.shift();
    }

    const stats = measurePeakAndRmsDb(left);
    const statsR = isStereo ? measurePeakAndRmsDb(rArr) : stats;
    const corr = computeStereoCorrelation(left, rArr);
    const loudness = computeLoudnessAndTruePeak(left, isStereo ? rArr : undefined);
    const frameDurSec = left.length / Math.max(8000, sampleRate);
    const vuAlpha = 1 - Math.exp(-frameDurSec / 0.3);
    const rmsLin = Math.pow(10, stats.rmsDb / 20);
    this.outputVuPower = this.outputVuPower * (1 - vuAlpha) + rmsLin * rmsLin * vuAlpha;
    const vuDb = linearToDb(Math.sqrt(Math.max(1e-12, this.outputVuPower)));

    this.outputPeakHoldDb = Math.max(stats.peakDb, this.outputPeakHoldDb - 0.5);
    this.snapshot = {
      ...this.snapshot,
      actualSampleRate: sampleRate,
      meters: {
        ...this.snapshot.meters,
        inputDb: Number(stats.rmsDb.toFixed(1)),
        inputPeakDb: Number(stats.peakDb.toFixed(1)),
        inputLeftDb: Number(stats.rmsDb.toFixed(1)),
        inputRightDb: Number(statsR.rmsDb.toFixed(1)),
        inputLeftPeakDb: Number(stats.peakDb.toFixed(1)),
        inputRightPeakDb: Number(statsR.peakDb.toFixed(1)),
        outputDb: Number(stats.rmsDb.toFixed(1)),
        outputPeakDb: Number(this.outputPeakHoldDb.toFixed(1)),
        outputVuDb: Number(vuDb.toFixed(1)),
        phaseCorrelation: corr,
        momentaryLufs: loudness.lufs,
        truePeakDb: loudness.truePeakDb,
      },
    };
  }

  private handleAudioFrame(
    rawInput: Float32Array,
    overrideHwLatencySec?: number,
    rawLeft?: Float32Array,
    rawRight?: Float32Array
  ): { left: Float32Array; right: Float32Array } {
    const isStereo = Boolean(rawLeft && rawRight && rawLeft.length === rawRight.length);
    const leftIn = isStereo && rawLeft ? rawLeft : rawInput;
    const rightIn = isStereo && rawRight ? rawRight : leftIn;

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

    // Fast Zero-Restoration Path for Recording Mode: only digital trim + phase polarity + metering
    if (this.rawRecordingOnly) {
      const totalTrimDb = (this.dspConfig.inputGainDb ?? 0) + (this.dspConfig.digitalTrimDb ?? 0);
      const trimGain = Math.abs(totalTrimDb) >= 0.05 ? Math.pow(10, totalTrimDb / 20) : 1;
      const polarity = this.dspConfig.phaseInvert ? -1 : 1;
      const mult = trimGain * polarity;

      const capL = new Float32Array(leftIn.length);
      const capR = isStereo ? new Float32Array(rightIn.length) : capL;
      const histLen = this.waveformHistoryRaw.length;
      let clipBatch = 0;

      for (let i = 0; i < leftIn.length; i++) {
        const sL = mult === 1 ? leftIn[i] : leftIn[i] * mult;
        const sR = isStereo ? (mult === 1 ? rightIn[i] : rightIn[i] * mult) : sL;
        capL[i] = sL;
        if (isStereo) capR[i] = sR;
        const mono = isStereo ? 0.5 * (sL + sR) : sL;
        this.waveformHistoryRaw[this.historyCursor] = mono;
        this.waveformHistoryProc[this.historyCursor] = mono;
        this.waveformHistoryProcL[this.historyCursor] = sL;
        this.waveformHistoryProcR[this.historyCursor] = sR;
        this.historyCursor = (this.historyCursor + 1) % histLen;
        if (Math.abs(sL) >= 0.999 || (isStereo && Math.abs(sR) >= 0.999)) {
          clipBatch++;
          this.clippedSamplesCount++;
        }
      }

      if (this.isRecording && !this.isPaused) {
        this.rawChunks.push(capL);
        if (isStereo) {
          this.rawChunksRight.push(capR);
        }
        this.recordedSamplesCount += capL.length;
      }

      const elapsedMs = performance.now() - t0;
      const frameDurationSec = capL.length / Math.max(8000, this.actualSampleRate);
      const frameDurationMs = frameDurationSec * 1000;
      const inStats = measurePeakAndRmsDb(capL);
      const inStatsR = isStereo ? measurePeakAndRmsDb(capR) : inStats;
      const monoPeakDb = Math.max(inStats.peakDb, inStatsR.peakDb);
      const monoRmsDb = isStereo ? 0.5 * (inStats.rmsDb + inStatsR.rmsDb) : inStats.rmsDb;

      const vuAlpha = 1 - Math.exp(-frameDurationSec / 0.3);
      const inRmsLin = Math.pow(10, monoRmsDb / 20);
      this.inputVuPower = this.inputVuPower * (1 - vuAlpha) + inRmsLin * inRmsLin * vuAlpha;
      const inputVuDb = linearToDb(Math.sqrt(Math.max(1e-12, this.inputVuPower)));

      this.peakDecayCounter++;
      const decay = this.peakDecayCounter > 45;
      this.inputPeakHoldDb = monoPeakDb >= this.inputPeakHoldDb || decay ? Math.max(monoPeakDb, this.inputPeakHoldDb - 0.8) : this.inputPeakHoldDb;
      this.inputLeftPeakHoldDb = inStats.peakDb >= this.inputLeftPeakHoldDb || decay ? Math.max(inStats.peakDb, this.inputLeftPeakHoldDb - 0.8) : this.inputLeftPeakHoldDb;
      this.inputRightPeakHoldDb = inStatsR.peakDb >= this.inputRightPeakHoldDb || decay ? Math.max(inStatsR.peakDb, this.inputRightPeakHoldDb - 0.8) : this.inputRightPeakHoldDb;
      if (decay) this.peakDecayCounter = 0;

      if (clipBatch > 0) {
        this.preampClipLatched = true;
        this.preampClipCount += clipBatch;
      }

      const baseLatency = overrideHwLatencySec ?? (this.audioCtx?.baseLatency ?? 0);
      const latencyMs = calculateLatencyMs(this.bufferSize, this.actualSampleRate, baseLatency);
      const cpuPercent = Math.min(100, (elapsedMs / Math.max(0.1, frameDurationMs)) * 100);

      this.snapshot = {
        driverMode: this.driverMode,
        audioBackendPath: this.audioBackendPath,
        asioStatus: this.asioStatus,
        asioMessage: this.asioMessage,
        asioChannelMode: this.asioChannelMode,
        bitDepth: this.bitDepth,
        rawCaptureMode: this.rawCaptureMode,
        rawRecordingOnly: true,
        cpuMode: this.cpuMode,
        channelLayout: this.dspConfig.channelLayout,
        inputKind: this.inputKind,
        activeLabel: this.activeLabel,
        actualSampleRate: this.actualSampleRate,
        lowRamMode: this.lowRamMode,
        engineFootprintBytes: this.measureFootprintBytes(),
        meters: {
          inputDb: Number(monoRmsDb.toFixed(1)),
          inputPeakDb: Number(this.inputPeakHoldDb.toFixed(1)),
          inputVuDb: Number(inputVuDb.toFixed(1)),
          inputLeftDb: Number(inStats.rmsDb.toFixed(1)),
          inputRightDb: Number(inStatsR.rmsDb.toFixed(1)),
          inputLeftPeakDb: Number(this.inputLeftPeakHoldDb.toFixed(1)),
          inputRightPeakDb: Number(this.inputRightPeakHoldDb.toFixed(1)),
          outputDb: Number(monoRmsDb.toFixed(1)),
          outputPeakDb: Number(this.inputPeakHoldDb.toFixed(1)),
          outputVuDb: Number(inputVuDb.toFixed(1)),
          noiseReductionDb: 0,
          phaseCancelDb: 0,
          gateState: 'OPEN',
          gateAttenuationDb: 0,
          deEsserGainReductionDb: 0,
          deEsserSidechainDb: -96,
          compGainReductionDb: 0,
          phaseCorrelation: isStereo ? computeStereoCorrelation(capL, capR) : 1,
          momentaryLufs: -70,
          truePeakDb: Number(monoPeakDb.toFixed(1)),
        },
        preamp: {
          peakDb: Number(monoPeakDb.toFixed(1)),
          clipActive: clipBatch > 0,
          clipLatched: this.preampClipLatched,
          clipSamples: this.preampClipCount,
          noisePrintReady: false,
          noisePrintCapturing: false,
          noisePrintProgress: 0,
        },
        vad: {
          confidence: 0,
          state: 'SILENCE',
          speechActiveMs: this.speechActiveMs,
        },
        deepFilter: {
          loadStatus: 'Bypassed',
          loadedModelName: 'RAW Direct Capture (Zero DSP)',
          inferenceTimeMs: Number(elapsedMs.toFixed(2)),
          fps: 0,
          frameQueueDepth: 0,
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
        quality: computeRealQualityMetrics(capL, 1e-5, 0, this.clippedSamplesCount),
      };

      if (this.dspConfig.monitorMono && isStereo) {
        const monoOut = new Float32Array(capL.length);
        for (let i = 0; i < capL.length; i++) monoOut[i] = 0.5 * (capL[i] + capR[i]);
        return { left: monoOut, right: monoOut };
      }
      return { left: capL, right: capR };
    }

    this.pipeline.updateConfig(this.dspConfig, this.actualSampleRate);
    const leftRes = this.pipeline.processBlock(isStereo ? leftIn : popped);
    let processedL = leftRes.output;
    let processedR = leftRes.output;
    if (isStereo) {
      this.pipelineRight.updateConfig(this.dspConfig, this.actualSampleRate);
      processedR = this.pipelineRight.processBlock(rightIn).output;
    }
    if (isStereo || Math.abs(this.dspConfig.stereoPan ?? 0) >= 0.5) {
      const imaged = applyStereoWidthAndPan(
        processedL,
        processedR,
        this.dspConfig.stereoWidthPct ?? 100,
        this.dspConfig.stereoPan ?? 0
      );
      processedL = imaged.left;
      processedR = imaged.right;
    }
    const { invertedWave, justFinishedCapture, context } = leftRes;
    const elapsedMs = performance.now() - t0;

    if (justFinishedCapture) {
      this.onEvent?.('NoisePrintCaptured', 'Captured 1024-sample background noise print for on-demand phase inversion', 'success');
    }

    const processedMono = new Float32Array(processedL.length);
    const histLen = this.waveformHistoryRaw.length;
    for (let i = 0; i < popped.length; i++) {
      const pSample = isStereo || Math.abs(this.dspConfig.stereoPan ?? 0) >= 0.5 ? 0.5 * (processedL[i] + processedR[i]) : processedL[i];
      processedMono[i] = pSample;
      this.waveformHistoryRaw[this.historyCursor] = popped[i];
      this.waveformHistoryProc[this.historyCursor] = pSample;
      this.waveformHistoryProcL[this.historyCursor] = processedL[i];
      this.waveformHistoryProcR[this.historyCursor] = processedR[i];
      this.waveformHistoryInverted[this.historyCursor] = invertedWave[i] ?? 0;
      this.historyCursor = (this.historyCursor + 1) % histLen;
      if (Math.abs(leftIn[i]) >= 0.999 || Math.abs(processedL[i]) >= 0.999 || (isStereo && Math.abs(processedR[i]) >= 0.999)) {
        this.clippedSamplesCount += 1;
      }
    }

    if (this.isRecording && !this.isPaused) {
      if (isStereo) {
        this.rawChunks.push(new Float32Array(leftIn));
        this.rawChunksRight.push(new Float32Array(rightIn));
        this.procChunks.push(new Float32Array(processedL));
        this.procChunksRight.push(new Float32Array(processedR));
      } else {
        this.rawChunks.push(new Float32Array(popped));
        this.procChunks.push(new Float32Array(processedL));
      }
      this.recordedSamplesCount += popped.length;
    }

    // Throttle expensive JS FFT calculation (30 Hz standard, ~12 Hz in Eco CPU mode)
    const fftIntervalSamples = this.cpuMode === 'eco' ? 3840 : 1536;
    this.fftSampleAccum += popped.length;
    if (this.fftFrameCounter === 0 || this.fftSampleAccum >= fftIntervalSamples) {
      this.fftSampleAccum = 0;
      const recentSliceRaw = this.readOrderedHistory(this.waveformHistoryRaw, this.fftSize);
      const recentSliceProc = this.readOrderedHistory(this.waveformHistoryProc, this.fftSize);
      this.latestFftRaw = computeFftMagnitudeDb(recentSliceRaw, this.fftSize);
      this.latestFftProc = computeFftMagnitudeDb(recentSliceProc, this.fftSize);
      this.fftFrameCounter += 1;
      this.fftRing.push({ counter: this.fftFrameCounter, mags: this.latestFftProc });
      if (this.fftRing.length > this.fftRingCapacity) {
        this.fftRing.shift();
      }
    }

    const frameDurationSec = popped.length / Math.max(8000, this.actualSampleRate);
    const frameDurationMs = frameDurationSec * 1000;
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
    const inStatsR = isStereo ? measurePeakAndRmsDb(rightIn) : inStats;
    const outStats = measurePeakAndRmsDb(processedMono);

    // 300ms VU RMS integration ballistics
    const vuAlpha = 1 - Math.exp(-frameDurationSec / 0.3);
    const inRmsLin = Math.pow(10, inStats.rmsDb / 20);
    const outRmsLin = Math.pow(10, outStats.rmsDb / 20);
    this.inputVuPower = this.inputVuPower * (1 - vuAlpha) + inRmsLin * inRmsLin * vuAlpha;
    this.outputVuPower = this.outputVuPower * (1 - vuAlpha) + outRmsLin * outRmsLin * vuAlpha;
    const inputVuDb = linearToDb(Math.sqrt(Math.max(1e-12, this.inputVuPower)));
    const outputVuDb = linearToDb(Math.sqrt(Math.max(1e-12, this.outputVuPower)));

    this.peakDecayCounter++;
    if (inStats.peakDb >= this.inputPeakHoldDb || this.peakDecayCounter > 45) {
      this.inputPeakHoldDb = Math.max(inStats.peakDb, this.inputPeakHoldDb - 0.8);
      this.inputLeftPeakHoldDb = Math.max(inStats.peakDb, this.inputLeftPeakHoldDb - 0.8);
      this.inputRightPeakHoldDb = Math.max(inStatsR.peakDb, this.inputRightPeakHoldDb - 0.8);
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
    const phaseCorrelation = computeStereoCorrelation(processedL, processedR);
    const loudness = computeLoudnessAndTruePeak(processedL, isStereo || Math.abs(this.dspConfig.stereoPan ?? 0) >= 0.5 ? processedR : undefined);

    this.snapshot = {
      driverMode: this.driverMode,
      audioBackendPath: this.audioBackendPath,
      asioStatus: this.asioStatus,
      asioMessage: this.asioMessage,
      asioChannelMode: this.asioChannelMode,
      bitDepth: this.bitDepth,
      rawCaptureMode: this.rawCaptureMode,
      rawRecordingOnly: false,
      cpuMode: this.cpuMode,
      channelLayout: this.dspConfig.channelLayout,
      inputKind: this.inputKind,
      activeLabel: this.activeLabel,
      actualSampleRate: this.actualSampleRate,
      lowRamMode: this.lowRamMode,
      engineFootprintBytes: this.measureFootprintBytes(),
      meters: {
        inputDb: Number(inStats.rmsDb.toFixed(1)),
        inputPeakDb: Number(this.inputPeakHoldDb.toFixed(1)),
        inputVuDb: Number(inputVuDb.toFixed(1)),
        inputLeftDb: Number(inStats.rmsDb.toFixed(1)),
        inputRightDb: Number(inStatsR.rmsDb.toFixed(1)),
        inputLeftPeakDb: Number(this.inputLeftPeakHoldDb.toFixed(1)),
        inputRightPeakDb: Number(this.inputRightPeakHoldDb.toFixed(1)),
        outputDb: Number(outStats.rmsDb.toFixed(1)),
        outputPeakDb: Number(this.outputPeakHoldDb.toFixed(1)),
        outputVuDb: Number(outputVuDb.toFixed(1)),
        noiseReductionDb: Number(context.noiseReductionDb.toFixed(1)),
        phaseCancelDb: Number((context.phaseCancelDb ?? 0).toFixed(1)),
        gateState: context.gateState ?? 'OPEN',
        gateAttenuationDb: Number((context.gateAttenuationDb ?? 0).toFixed(1)),
        deEsserGainReductionDb: Number((context.deEsserGainReductionDb ?? 0).toFixed(1)),
        deEsserSidechainDb: Number((context.deEsserSidechainDb ?? -96).toFixed(1)),
        compGainReductionDb: Number((context.compGainReductionDb ?? 0).toFixed(1)),
        phaseCorrelation,
        momentaryLufs: loudness.lufs,
        truePeakDb: loudness.truePeakDb,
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
        processedMono,
        context.noiseFloorRms,
        Math.max(context.gainReductionDb, context.compGainReductionDb ?? 0),
        this.clippedSamplesCount
      ),
    };

    if (this.dspConfig.monitorMono) {
      return { left: processedMono, right: processedMono };
    }
    return { left: processedL, right: processedR };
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
    return this.fftRing.filter((f) => f.counter > lastCounter);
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
