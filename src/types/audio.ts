export type NavPage =
  | 'dashboard'
  | 'recording'
  | 'sessions'
  | 'models'
  | 'telemetry'
  | 'export'
  | 'settings';

export type ThemeMode = 'dark' | 'light' | 'system';

export type GlobalEngineState = 'STANDBY' | 'READY' | 'RECORDING' | 'PAUSED' | 'ERROR';

export type VadState = 'SILENCE' | 'SPEECH' | 'NOISE' | 'OVERLOAD';

export type AudioInputKind = 'none' | 'microphone' | 'audio-file' | 'asio';

export type AudioDriverMode = 'web-audio' | 'asio';

export type AsioBridgeStatus = 'idle' | 'connecting' | 'connected' | 'unavailable';

export type AsioChannelMode = 'ch1' | 'ch2' | 'sum12';

export type BitDepthOption = '32f' | '24bit' | '16bit';

export type PhaseCancelMode = 'adaptive' | 'noise-print';

export interface AsioDriverInfo {
  id: string;
  name: string;
  channelCount?: number;
  sampleRates?: number[];
  preferredBufferSize?: number;
}

export type ExportFormat = 'WAV' | 'FLAC' | 'OPUS';

export type ColormapType = 'inferno' | 'ssl-amber' | 'viridis' | 'arctic';

export type InternalEventType =
  | 'DeviceConnected'
  | 'DeviceDisconnected'
  | 'RecordingStarted'
  | 'RecordingStopped'
  | 'RecordingPaused'
  | 'DspConfigured'
  | 'SpeechDetected'
  | 'SpeechEnded'
  | 'NoisePrintCaptured'
  | 'MemoryOptimized'
  | 'ExportStarted'
  | 'ExportCompleted'
  | 'PresetSaved'
  | 'PresetLoaded'
  | 'PresetDeleted'
  | 'BufferUnderrun'
  | 'BufferOverrun'
  | 'EngineError';

export interface InternalEvent {
  id: string;
  type: InternalEventType;
  timestamp: string;
  detail: string;
  severity: 'info' | 'success' | 'warning' | 'error';
}

export interface AudioInputDeviceInfo {
  deviceId: string;
  label: string;
  groupId: string;
}

export interface DspConfig {
  inputGainDb: number; // -12..+12 dB pre-DSP trim
  phaseCancelEnabled: boolean; // strictly on-demand by user
  phaseCancelMode: PhaseCancelMode;
  phaseCancelMix: number; // 0..1.5 (0%..150%) inverted wave blend
  phaseCancelShiftSamples: number; // -8..+8 sample alignment trim
  hpfEnabled: boolean;
  hpfCutoffHz: number;
  vadEnabled: boolean;
  vadThreshold: number;
  deepFilterEnabled: boolean;
  deepFilterStrength: number; // 0..1
  rnnoiseEnabled: boolean;
  eqEnabled: boolean;
  eqLowGainDb: number; // 120 Hz low shelf (-12..+12)
  eqMidGainDb: number; // Parametric mid presence (-12..+12)
  eqMidFreqHz: number; // 400..4000 Hz center frequency
  eqMidQ: number; // 0.5..3.0 Q factor
  eqHighGainDb: number; // 8.0 kHz air high shelf (-12..+12)
  agcEnabled: boolean;
  agcTargetLufs: number;
  limiterEnabled: boolean;
  limiterCeilingDb: number;
  wetDryMix: number; // 0..1 DSP wet/dry parallel blend
  monitorGain: number; // 0..1.5 headphone/control room monitor trim
}

export interface NoiseReductionProfileSettings {
  vadEnabled: boolean;
  vadThreshold: number;
  deepFilterEnabled: boolean;
  deepFilterStrength: number;
  rnnoiseEnabled: boolean;
}

export interface EqProfileSettings {
  hpfEnabled: boolean;
  hpfCutoffHz: number;
  eqEnabled: boolean;
  eqLowGainDb: number;
  eqMidGainDb: number;
  eqHighGainDb: number;
}

export interface DspPreset {
  id: string;
  name: string;
  description: string;
  category: 'built-in' | 'user';
  createdAt: string;
  updatedAt: string;
  noiseReduction: NoiseReductionProfileSettings;
  eq: EqProfileSettings;
}

export interface DspProfileInfo {
  id: string;
  name: string;
  algorithm: string;
  sampleRate: number;
  frameSizeSamples: number;
  active: boolean;
  description: string;
}

export interface DeepFilterMetrics {
  loadStatus: 'Active' | 'Bypassed' | 'Standby' | 'Error';
  loadedModelName: string;
  inferenceTimeMs: number;
  fps: number;
  frameQueueDepth: number;
  maxQueueCapacity: number;
}

export interface VadMetrics {
  confidence: number; // 0..1
  state: VadState;
  speechActiveMs: number;
}

export interface MeterMetrics {
  inputDb: number;
  inputPeakDb: number;
  outputDb: number;
  outputPeakDb: number;
  noiseReductionDb: number;
  phaseCancelDb: number;
}

export interface PreampMetrics {
  peakDb: number | null;
  clipActive: boolean;
  clipLatched: boolean;
  clipSamples: number;
  noisePrintReady: boolean;
  noisePrintCapturing: boolean;
  noisePrintProgress: number; // 0..1
}

export interface RamOptimizationReport {
  timestamp: string;
  beforeBytes: number;
  afterBytes: number;
  freedKb: number;
  heapBeforeMb: number | null;
  heapAfterMb: number | null;
  lowRamMode: boolean;
}

export interface TelemetryMetrics {
  cpuPercent: number;
  ramMb: number | null;
  latencyMs: number;
  xruns: number;
  bufferFillPercent: number;
  inferenceTimeMs: number;
}

export interface QualityMetrics {
  snrDb: number | null;
  noiseFloorDb: number | null;
  crestFactorDb: number | null;
  gainReductionDb: number;
  headroomDb: number | null;
  dcOffsetPct: number | null;
  clippedSamples: number;
}

export interface RecordingSession {
  id: string;
  name: string;
  createdAt: string;
  durationSec: number;
  sampleRate: number;
  bufferSize: number;
  driverName: string;
  deviceName: string;
  format: ExportFormat;
  hasRawTrack: boolean;
  hasProcessedTrack: boolean;
  dspConfig: DspConfig;
  dspProfileName: string;
  quality: QualityMetrics;
  peakDb: number;
  rmsDb: number;
  rawSamples?: Float32Array;
  processedSamples?: Float32Array;
}

export interface ExportJob {
  id: string;
  sessionId: string;
  sessionName: string;
  format: ExportFormat;
  track: 'RAW' | 'PROCESSED';
  bitDepth: BitDepthOption;
  status: 'COMPLETED' | 'FAILED';
  createdAt: string;
  fileSizeKb: number;
}
