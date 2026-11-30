export type NavPage = 'settings' | 'recording' | 'editing';

export type CpuThrottleMode = 'performance' | 'eco';

export type ThemeMode = 'dark' | 'light' | 'system';

export type GlobalEngineState = 'STANDBY' | 'READY' | 'RECORDING' | 'PAUSED' | 'ERROR';

export type VadState = 'SILENCE' | 'SPEECH' | 'NOISE' | 'OVERLOAD';

export type AudioInputKind = 'none' | 'microphone' | 'audio-file' | 'asio';

export type AudioDriverMode = 'web-audio' | 'asio';

export type AudioBackendPath = 'audioworklet' | 'scriptprocessor' | 'asio';

export type AsioBridgeStatus = 'idle' | 'connecting' | 'connected' | 'unavailable';

export type AsioDriverState = 'UNLOADED' | 'LOADED' | 'INITIALIZED' | 'PREPARED' | 'RUNNING';

export type AsioRuntimeEnvironment = 'native-tauri' | 'native-local-host' | 'browser-sandbox';

export type AsioSampleType =
  | 'ASIOSTInt16MSB'
  | 'ASIOSTInt24MSB'
  | 'ASIOSTInt32MSB'
  | 'ASIOSTFloat32MSB'
  | 'ASIOSTFloat64MSB'
  | 'ASIOSTInt32MSB16'
  | 'ASIOSTInt32MSB18'
  | 'ASIOSTInt32MSB20'
  | 'ASIOSTInt32MSB24'
  | 'ASIOSTInt16LSB'
  | 'ASIOSTInt24LSB'
  | 'ASIOSTInt32LSB'
  | 'ASIOSTFloat32LSB'
  | 'ASIOSTFloat64LSB'
  | 'ASIOSTInt32LSB16'
  | 'ASIOSTInt32LSB18'
  | 'ASIOSTInt32LSB20'
  | 'ASIOSTInt32LSB24';

export type AsioErrorCode =
  | 'ASE_OK'
  | 'ASE_SUCCESS'
  | 'ASE_NotPresent'
  | 'ASE_HWMalfunction'
  | 'ASE_InvalidParameter'
  | 'ASE_InvalidMode'
  | 'ASE_SPNotAdvancing'
  | 'ASE_NoClock'
  | 'ASE_NoMemory';

export type AsioMessageSelector =
  | 'kAsioSelectorSupported'
  | 'kAsioEngineVersion'
  | 'kAsioResetRequest'
  | 'kAsioBufferSizeChange'
  | 'kAsioResyncRequest'
  | 'kAsioLatenciesChanged'
  | 'kAsioSupportsTimeInfo'
  | 'kAsioSupportsTimeCode'
  | 'kAsioOverload';

export type AsioChannelMode = 'ch1' | 'ch2' | 'sum12';

export type ChannelLayoutMode = 'stereo' | 'mono-sum' | 'mono-left' | 'mono-right';

export type GateState = 'OPEN' | 'HOLD' | 'CLOSED';

export type BitDepthOption = '32f' | '24bit' | '16bit';

export type PhaseCancelMode = 'adaptive' | 'noise-print';

export interface AsioDriverInfo {
  id: string;
  name: string;
  clsid?: string;
  registryRoot?: 'HKLM\\Software\\ASIO' | 'HKLM\\Software\\Wow6432Node\\ASIO';
  asioVersion?: number;
  driverVersion?: number;
  channelCount?: number;
  inputChannels?: number;
  outputChannels?: number;
  sampleRates?: number[];
  preferredBufferSize?: number;
}

export interface AsioBufferCapabilities {
  minSize: number;
  maxSize: number;
  preferredSize: number;
  granularity: number;
}

export interface AsioLatencyInfo {
  inputLatencySamples: number;
  outputLatencySamples: number;
  internalInputSamples?: number;
  internalOutputSamples?: number;
}

export interface AsioChannelInfo {
  channel: number;
  isInput: boolean;
  isActive: boolean;
  channelGroup: number;
  type: AsioSampleType;
  name: string;
}

export interface AsioClockSource {
  index: number;
  associatedChannel: number;
  associatedGroup: number;
  isCurrentSource: boolean;
  name: string;
}

export interface Asio64BitPair {
  hi: number;
  lo: number;
}

export interface AsioTimeInfo {
  samplePosition: number;
  systemTimeNs: number;
  speed: number;
  sampleRate: number;
  flags?: number;
  timeCodeSamples?: number;
}

export interface AsioCapabilitiesSnapshot {
  state: AsioDriverState;
  environment: AsioRuntimeEnvironment;
  asioVersion: number;
  driverName: string;
  inputChannels: number;
  outputChannels: number;
  sampleRate: number;
  sampleType: AsioSampleType;
  bufferCaps: AsioBufferCapabilities | null;
  latencies: AsioLatencyInfo | null;
  clockSources: AsioClockSource[];
  overloadCount: number;
  canReportOverload: boolean;
  supportsInputMonitor: boolean;
  supportsOutputReady: boolean;
  timeInfoMode: boolean;
  syncStabilized: boolean;
  callbackCount: number;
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

export interface AudioOutputDeviceInfo {
  deviceId: string;
  label: string;
  groupId: string;
}

export interface DspConfig {
  inputGainDb: number; // -12..+12 dB preamp trim
  digitalTrimDb: number; // -24..+24 dB dedicated channel-strip digital trim before dynamics chain
  phaseInvert: boolean; // Dedicated channel-strip input polarity flip (ø, -1.0x)
  channelLayout: ChannelLayoutMode; // Stereo vs Mono downmix/channel isolation
  stereoWidthPct: number; // 0..150% Mid-Side stereo width
  stereoPan: number; // -100..+100 stereo balance/pan
  phaseCancelEnabled: boolean; // strictly on-demand background noise cancellation
  phaseCancelMode: PhaseCancelMode;
  phaseCancelMix: number; // 0..1.5 (0%..150%) inverted wave blend
  phaseCancelShiftSamples: number; // -8..+8 sample alignment trim
  hpfEnabled: boolean;
  hpfCutoffHz: number;
  hpfSlopeDb: 12 | 24; // 2nd-order (12 dB/oct) or 4th-order cascaded (24 dB/oct)
  gateEnabled: boolean;
  gateThresholdDb: number; // -80..-10 dBFS
  gateReleaseMs: number; // 20..800 ms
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
  deEsserEnabled: boolean;
  deEsserFreqHz: number; // 3000..12000 Hz sibilance center frequency
  deEsserThresholdDb: number; // -50..0 dBFS sibilance sidechain threshold
  compEnabled: boolean;
  compThresholdDb: number; // -40..0 dBFS
  compRatio: number; // 1.5..20 (:1)
  compAttackMs: number; // 0.5..80 ms
  compReleaseMs: number; // 30..600 ms
  compMakeupDb: number; // 0..+18 dB post-compression makeup gain
  compKneeDb: 0 | 4 | 8; // Hard (0 dB), Soft (4 dB), Wide (8 dB)
  agcEnabled: boolean;
  agcTargetLufs: number;
  limiterEnabled: boolean;
  limiterCeilingDb: number;
  wetDryMix: number; // 0..1 DSP wet/dry parallel blend
  monitorGain: number; // 0..1.5 headphone/control room monitor trim
  masterVolume: number; // 0..1.5 master console output & playback volume
  monitorDim: boolean; // -20 dB control room dim switch
  monitorMono: boolean; // Mono sum check on monitor speakers only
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
  inputVuDb: number;
  inputLeftDb?: number;
  inputRightDb?: number;
  inputLeftPeakDb?: number;
  inputRightPeakDb?: number;
  outputDb: number;
  outputPeakDb: number;
  outputVuDb: number;
  noiseReductionDb: number;
  phaseCancelDb: number;
  gateState: GateState;
  gateAttenuationDb: number;
  deEsserGainReductionDb: number;
  deEsserSidechainDb: number;
  compGainReductionDb: number;
  phaseCorrelation: number;
  momentaryLufs: number;
  truePeakDb: number;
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
  editedAt?: string;
  isImported?: boolean;
  durationSec: number;
  sampleRate: number;
  bufferSize: number;
  channelLayout?: ChannelLayoutMode;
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
  rawSamplesRight?: Float32Array;
  processedSamples?: Float32Array;
  processedSamplesRight?: Float32Array;
  originalRawSamples?: Float32Array;
  originalRawSamplesRight?: Float32Array;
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
