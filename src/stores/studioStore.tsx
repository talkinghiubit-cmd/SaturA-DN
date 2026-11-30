import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  applyFadeBuffers,
  applyLinearGainBuffers,
  normalizeAudioBuffers,
  renderOfflineDspChain,
  reverseAudioBuffers,
  trimAudioBuffers,
} from '../dsp/audioEditor';
import {
  encodeFlacVerbatim,
  encodeOpusWebm,
  encodeWav,
  estimateExportSizeKb,
} from '../dsp/exporter';
import { computeRealQualityMetrics, measurePeakAndRmsDb } from '../dsp/pipeline';
import {
  BUILT_IN_PRESETS,
  DEFAULT_DSP_CONFIG,
  applyPresetToDspConfig,
  buildUserPreset,
  isDspConfigMatchingPreset,
  mergeBuiltInAndUserPresets,
} from '../dsp/presets';
import { StudioAudioEngine, type EngineSnapshot } from '../services/audioEngine';
import {
  AsioBridgeClient,
  DEFAULT_ASIO_BRIDGE_URL,
  createInitialAsioCapabilities,
  formatBrowserSandboxAsioNotice,
} from '../services/asioBridge';
import {
  deletePresetFromDb,
  deleteSessionFromDb,
  loadActivePresetId,
  loadSavedPresets,
  loadSavedSessions,
  saveActivePresetId,
  savePresetToDb,
  saveSessionToDb,
} from '../services/sessionStorage';
import { getCompactionPlan } from '../dsp/memoryOptimizer';
import type {
  AsioBridgeStatus,
  AsioCapabilitiesSnapshot,
  AsioChannelMode,
  AsioDriverInfo,
  AudioDriverMode,
  AudioInputDeviceInfo,
  AudioOutputDeviceInfo,
  BitDepthOption,
  ChannelLayoutMode,
  ColormapType,
  CpuThrottleMode,
  DspConfig,
  DspPreset,
  DspProfileInfo,
  ExportFormat,
  ExportJob,
  GlobalEngineState,
  InternalEvent,
  InternalEventType,
  NavPage,
  RamOptimizationReport,
  RecordingSession,
  ThemeMode,
} from '../types/audio';

const DSP_PROFILES: DspProfileInfo[] = [
  {
    id: 'spectral-erb-wiener',
    name: 'Spectral ERB + Wiener DSP',
    algorithm: 'Real-Time Float32 Noise Floor & Gain Envelope Suppressor',
    sampleRate: 48000,
    frameSizeSamples: 512,
    active: true,
    description: 'Primary browser-native real-time speech noise suppressor.',
  },
  {
    id: 'rnnoise-gate',
    name: 'RNNoise Spectral Gate Stage',
    algorithm: 'VAD-Coupled Harmonic Attenuation Cascade',
    sampleRate: 48000,
    frameSizeSamples: 512,
    active: false,
    description: 'Optional secondary vocal gate cascaded after primary suppression.',
  },
];

interface StudioContextValue {
  activePage: NavPage;
  setActivePage: (p: NavPage) => void;
  consoleEnabled: boolean;
  toggleConsolePower: () => Promise<void>;
  cpuMode: CpuThrottleMode;
  setCpuMode: (mode: CpuThrottleMode) => void;
  monitorFaderDb: number;
  setMonitorFaderDb: (db: number) => void;
  themeMode: ThemeMode;
  setThemeMode: (mode: ThemeMode) => void;
  resolvedTheme: 'dark' | 'light';
  aboutOpen: boolean;
  setAboutOpen: (open: boolean) => void;
  engine: StudioAudioEngine;
  snapshot: EngineSnapshot;
  globalState: GlobalEngineState;
  lastError: string | null;
  clearError: () => void;

  // Real Audio Input Devices, Driver Backend & File Input
  driverMode: AudioDriverMode;
  setDriverMode: (mode: AudioDriverMode) => void;
  asioBridgeUrl: string;
  setAsioBridgeUrl: (url: string) => void;
  asioStatus: AsioBridgeStatus;
  asioMessage: string;
  asioDrivers: AsioDriverInfo[];
  asioCapabilities: AsioCapabilitiesSnapshot;
  selectedAsioDriverId: string;
  setSelectedAsioDriverId: (driverId: string) => void;
  asioChannelMode: AsioChannelMode;
  setAsioChannelMode: (mode: AsioChannelMode) => void;
  asioAutoReconnect: boolean;
  setAsioAutoReconnect: (enabled: boolean) => void;
  rescanAsioDrivers: () => void;
  connectAsioBridge: (probeExternalSocket?: boolean) => Promise<void>;
  disconnectAsioBridge: () => void;
  openAsioControlPanel: () => void;
  rawCaptureMode: boolean;
  setRawCaptureMode: (enabled: boolean) => void;
  resetClipCounter: () => void;
  captureNoisePrint: () => void;
  clearNoisePrint: () => void;
  devices: AudioInputDeviceInfo[];
  outputDevices: AudioOutputDeviceInfo[];
  selectedDeviceId: string;
  setSelectedDeviceId: (id: string) => void;
  selectedSinkId: string;
  setSelectedSinkId: (id: string) => Promise<void>;
  supportsSinkSelection: boolean;
  refreshDevices: () => Promise<void>;
  connectMicrophone: () => Promise<void>;
  loadAudioFile: (file: File) => Promise<void>;
  importAudioToRepository: (file: File) => Promise<{ ok: boolean; session?: RecordingSession; error?: string }>;
  disconnectInput: () => void;
  sampleRate: number;
  setSampleRate: (sr: number) => void;
  bufferSize: number;
  setBufferSize: (bs: number) => void;
  bitDepth: BitDepthOption;
  setBitDepth: (bd: BitDepthOption) => void;
  opusBitrateKbps: number;
  setOpusBitrateKbps: (kbps: number) => void;

  // RAM optimization
  lowRamMode: boolean;
  setLowRamMode: (enabled: boolean) => void;
  optimizeRam: (overrideLowRam?: boolean) => RamOptimizationReport;
  lastRamReport: RamOptimizationReport | null;

  // Recording & Console Transport state
  recordingState: 'IDLE' | 'RECORDING' | 'PAUSED';
  recordingFormat: ExportFormat;
  setRecordingFormat: (fmt: ExportFormat) => void;
  monitorEnabled: boolean;
  toggleMonitor: () => void;
  bypassDsp: boolean;
  toggleBypassDsp: () => void;
  elapsedSec: number;
  takeNameInput: string;
  setTakeNameInput: (name: string) => void;
  startRecording: () => void;
  pauseRecording: () => void;
  stopRecording: () => void;

  // Waveform & Spectrogram controls
  waveformZoom: number;
  setWaveformZoom: (z: number) => void;
  timeScaleMs: number;
  setTimeScaleMs: (ms: number) => void;
  peakHoldEnabled: boolean;
  setPeakHoldEnabled: (v: boolean) => void;
  fftSize: number;
  setFftSize: (s: number) => void;
  colormap: ColormapType;
  setColormap: (c: ColormapType) => void;
  showRawOverlay: boolean;
  setShowRawOverlay: (v: boolean) => void;
  showInvertedOverlay: boolean;
  setShowInvertedOverlay: (v: boolean) => void;

  // DSP Config, Presets & Profiles
  dspConfig: DspConfig;
  updateDspConfig: (patch: Partial<DspConfig>) => void;
  togglePhaseInvert: () => void;
  setChannelLayout: (layout: ChannelLayoutMode) => void;
  setMasterVolume: (vol: number) => void;
  resetDspDefaults: () => void;
  dspProfiles: DspProfileInfo[];
  presets: DspPreset[];
  activePresetId: string | null;
  activePreset: DspPreset | null;
  isPresetModified: boolean;
  savePreset: (name: string, description?: string) => Promise<{ ok: boolean; preset?: DspPreset; error?: string }>;
  loadPreset: (presetId: string) => boolean;
  deletePreset: (presetId: string) => Promise<void>;

  // Sessions Repository, Playback & Editing
  sessions: RecordingSession[];
  selectedSessionId: string | null;
  setSelectedSessionId: (id: string | null) => void;
  deleteSession: (id: string) => void;
  renameSession: (id: string, name: string) => void;
  auditionLiveDsp: boolean;
  setAuditionLiveDsp: (enabled: boolean) => void;
  playheadSec: number;
  playbackDurationSec: number;
  playSessionTrack: (
    session: RecordingSession,
    track: 'raw' | 'processed',
    options?: { startSec?: number; endSec?: number; useLiveDsp?: boolean }
  ) => void;
  playingSessionId: string | null;
  stopPlayback: () => void;
  trimSession: (id: string, startSec: number, endSec: number) => void;
  normalizeSession: (id: string, targetPeakDb?: number) => void;
  fadeSession: (id: string, fadeInSec: number, fadeOutSec: number) => void;
  gainSession: (id: string, gainDb: number) => void;
  reverseSession: (id: string) => void;
  applyDspToSession: (id: string) => void;
  revertSessionToOriginal: (id: string) => void;

  events: InternalEvent[];
  exportJobs: ExportJob[];
  runExport: (
    sessionId: string,
    format: ExportFormat,
    track: 'RAW' | 'PROCESSED',
    bitDepth: BitDepthOption
  ) => Promise<void>;
}

const StudioContext = createContext<StudioContextValue | null>(null);

export function StudioProvider({ children }: { children: React.ReactNode }) {
  const [activePage, setActivePageState] = useState<NavPage>('recording');
  const [consoleEnabled, setConsoleEnabled] = useState<boolean>(false);
  const [cpuMode, setCpuModeState] = useState<CpuThrottleMode>('performance');
  const [monitorFaderDb, setMonitorFaderDbState] = useState<number>(0);
  const [themeMode, setThemeMode] = useState<ThemeMode>('dark');
  const [systemDark, setSystemDark] = useState<boolean>(() =>
    typeof window !== 'undefined' && window.matchMedia
      ? window.matchMedia('(prefers-color-scheme: dark)').matches
      : true
  );
  const [aboutOpen, setAboutOpen] = useState(false);

  const [driverMode, setDriverModeState] = useState<AudioDriverMode>('web-audio');
  const [asioBridgeUrl, setAsioBridgeUrl] = useState<string>(DEFAULT_ASIO_BRIDGE_URL);
  const [asioStatus, setAsioStatus] = useState<AsioBridgeStatus>('idle');
  const [asioMessage, setAsioMessage] = useState<string>('Web Audio · AudioWorklet engine active.');
  const [asioDrivers, setAsioDrivers] = useState<AsioDriverInfo[]>([]);
  const [asioCapabilities, setAsioCapabilities] = useState<AsioCapabilitiesSnapshot>(createInitialAsioCapabilities);
  const [selectedAsioDriverId, setSelectedAsioDriverIdState] = useState<string>('');
  const [asioChannelMode, setAsioChannelModeState] = useState<AsioChannelMode>('ch1');
  const [asioAutoReconnect, setAsioAutoReconnect] = useState<boolean>(true);
  const [rawCaptureMode, setRawCaptureModeState] = useState<boolean>(true);
  const [devices, setDevices] = useState<AudioInputDeviceInfo[]>([]);
  const [outputDevices, setOutputDevices] = useState<AudioOutputDeviceInfo[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>('');
  const [selectedSinkId, setSelectedSinkIdState] = useState<string>('');
  const [sampleRate, setSampleRateState] = useState<number>(48000);
  const [bufferSize, setBufferSizeState] = useState<number>(512);
  const [bitDepth, setBitDepthState] = useState<BitDepthOption>('32f');
  const [opusBitrateKbps, setOpusBitrateKbps] = useState<number>(128);
  const [lowRamMode, setLowRamModeState] = useState<boolean>(false);
  const [lastRamReport, setLastRamReport] = useState<RamOptimizationReport | null>(null);
  const [lastError, setLastError] = useState<string | null>(null);

  const [recordingState, setRecordingState] = useState<'IDLE' | 'RECORDING' | 'PAUSED'>('IDLE');
  const [recordingFormat, setRecordingFormat] = useState<ExportFormat>('WAV');
  const [monitorEnabled, setMonitorEnabled] = useState(false);
  const [bypassDsp, setBypassDsp] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [takeNameInput, setTakeNameInput] = useState('');

  const [waveformZoom, setWaveformZoom] = useState(1.0);
  const [timeScaleMs, setTimeScaleMs] = useState(20);
  const [peakHoldEnabled, setPeakHoldEnabled] = useState(true);
  const [fftSize, setFftSizeState] = useState(2048);
  const [colormap, setColormap] = useState<ColormapType>('inferno');
  const [showRawOverlay, setShowRawOverlay] = useState(true);
  const [showInvertedOverlay, setShowInvertedOverlay] = useState(false);

  const [dspConfig, setDspConfig] = useState<DspConfig>(DEFAULT_DSP_CONFIG);
  const [userPresets, setUserPresets] = useState<DspPreset[]>([]);
  const [activePresetId, setActivePresetId] = useState<string | null>(() => loadActivePresetId() ?? BUILT_IN_PRESETS[0].id);
  const [sessions, setSessions] = useState<RecordingSession[]>([]);
  const [selectedSessionId, setSelectedSessionId] = useState<string | null>(null);
  const [auditionLiveDsp, setAuditionLiveDsp] = useState<boolean>(true);
  const [playheadSec, setPlayheadSec] = useState<number>(0);
  const [playbackDurationSec, setPlaybackDurationSec] = useState<number>(0);
  const [events, setEvents] = useState<InternalEvent[]>([]);
  const [exportJobs, setExportJobs] = useState<ExportJob[]>([]);

  const [playingSessionId, setPlayingSessionId] = useState<string | null>(null);
  const playbackRef = useRef<{
    ctx: AudioContext;
    source: AudioBufferSourceNode;
    gain: GainNode;
    rafTimer: number;
  } | null>(null);

  const pushEvent = useCallback(
    (type: InternalEventType, detail: string, severity: 'info' | 'success' | 'warning' | 'error' = 'info') => {
      setEvents((prev) => [
        {
          id: `evt-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          type,
          timestamp: new Date().toISOString(),
          detail,
          severity,
        },
        ...prev.slice(0, 79),
      ]);
    },
    []
  );

  const engineRef = useRef<StudioAudioEngine | null>(null);
  if (!engineRef.current) {
    engineRef.current = new StudioAudioEngine(DEFAULT_DSP_CONFIG, pushEvent);
  }
  const engine = engineRef.current;
  const asioBridgeRef = useRef<AsioBridgeClient | null>(null);
  const [snapshot, setSnapshot] = useState<EngineSnapshot>(engine.snapshot);

  // Load real saved sessions and DSP presets from IndexedDB
  useEffect(() => {
    loadSavedSessions().then((loaded) => {
      setSessions(loaded);
      if (loaded.length > 0) {
        setSelectedSessionId((prev) => prev ?? loaded[0].id);
      }
    });
    loadSavedPresets().then((loadedUser) => {
      setUserPresets(loadedUser);
      const merged = mergeBuiltInAndUserPresets(loadedUser);
      const savedId = loadActivePresetId();
      if (savedId) {
        const match = merged.find((p) => p.id === savedId);
        if (match) {
          setActivePresetId(match.id);
          setDspConfig((prev) => {
            const next = applyPresetToDspConfig(prev, match);
            engine.setDspConfig(next);
            return next;
          });
        }
      }
    });
  }, [engine]);

  // Enumerate real hardware audio input and output devices
  const supportsSinkSelection = useMemo(() => StudioAudioEngine.supportsSetSinkId(), []);

  const refreshDevices = useCallback(async () => {
    const [inList, outList] = await Promise.all([
      engine.enumerateInputDevices(),
      engine.enumerateOutputDevices(),
    ]);
    setDevices(inList);
    setOutputDevices(outList);
    if (inList.length > 0 && !selectedDeviceId) {
      setSelectedDeviceId(inList[0].deviceId);
    }
    if (outList.length > 0 && !selectedSinkId) {
      setSelectedSinkIdState(outList[0].deviceId);
    }
  }, [engine, selectedDeviceId, selectedSinkId]);

  const setSelectedSinkId = useCallback(
    async (id: string) => {
      setSelectedSinkIdState(id);
      const ok = await engine.setOutputSinkId(id);
      if (ok) {
        const label = outputDevices.find((d) => d.deviceId === id)?.label ?? id;
        pushEvent('DspConfigured', `Playback output routed to "${label}"`, 'info');
      }
    },
    [engine, outputDevices, pushEvent]
  );

  useEffect(() => {
    refreshDevices();
    if (navigator.mediaDevices?.addEventListener) {
      const handler = () => {
        refreshDevices();
      };
      navigator.mediaDevices.addEventListener('devicechange', handler);
      return () => navigator.mediaDevices.removeEventListener('devicechange', handler);
    }
  }, [refreshDevices]);

  // System color scheme listener
  useEffect(() => {
    if (!window.matchMedia) return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const handler = (e: MediaQueryListEvent) => setSystemDark(e.matches);
    mq.addEventListener('change', handler);
    return () => mq.removeEventListener('change', handler);
  }, []);

  const resolvedTheme: 'dark' | 'light' =
    themeMode === 'system' ? (systemDark ? 'dark' : 'light') : themeMode;

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', resolvedTheme);
  }, [resolvedTheme]);

  const syncEngineDsp = useCallback(
    (cfg: DspConfig, bypassed: boolean) => {
      if (bypassed) {
        engine.setDspConfig({
          ...cfg,
          phaseCancelEnabled: false,
          hpfEnabled: false,
          gateEnabled: false,
          deepFilterEnabled: false,
          rnnoiseEnabled: false,
          eqEnabled: false,
          deEsserEnabled: false,
          compEnabled: false,
          agcEnabled: false,
          limiterEnabled: false,
        });
      } else {
        engine.setDspConfig(cfg);
      }
    },
    [engine]
  );

  // Sync UI state from real AudioContext processing snapshots at ~12 Hz
  useEffect(() => {
    const uiInterval = window.setInterval(() => {
      const playbackMeters = playingSessionId ? engine.samplePlaybackMeters() : null;
      const baseMeters = engine.snapshot.meters;
      setSnapshot({
        ...engine.snapshot,
        meters: playbackMeters
          ? {
              ...baseMeters,
              outputDb: Number(playbackMeters.rmsDb.toFixed(1)),
              outputPeakDb: Number(Math.max(baseMeters.outputPeakDb, playbackMeters.peakDb).toFixed(1)),
              outputVuDb: Number(playbackMeters.vuDb.toFixed(1)),
            }
          : { ...baseMeters },
        preamp: { ...engine.snapshot.preamp },
        vad: { ...engine.snapshot.vad },
        deepFilter: { ...engine.snapshot.deepFilter },
        telemetry: { ...engine.snapshot.telemetry },
        quality: { ...engine.snapshot.quality },
      });
      if (recordingState === 'RECORDING') {
        setElapsedSec(engine.getRecordedDurationSec());
      }
    }, 85);

    return () => {
      window.clearInterval(uiInterval);
    };
  }, [engine, playingSessionId, recordingState]);

  useEffect(() => {
    return () => {
      asioBridgeRef.current?.disconnect(true);
      engine.disconnectInput();
    };
  }, [engine]);

  const setDriverMode = useCallback(
    (mode: AudioDriverMode) => {
      setDriverModeState(mode);
      engine.setDriverMode(mode);
      if (mode !== 'asio') {
        asioBridgeRef.current?.disconnect(true);
        setAsioStatus('idle');
      } else {
        setAsioMessage(
          AsioBridgeClient.hasTauriRuntime()
            ? 'Tauri native COM runtime detected. Initializing Steinberg ASIO® 2.3.4 Host...'
            : formatBrowserSandboxAsioNotice()
        );
      }
      pushEvent(
        'DspConfigured',
        mode === 'asio'
          ? 'Driver backend switched to Steinberg ASIO® 2.3.4 Host'
          : 'Driver backend switched to Web Audio · AudioWorklet Float32',
        'info'
      );
    },
    [engine, pushEvent]
  );

  const connectAsioBridge = useCallback(
    async (probeExternalSocket = false) => {
      setLastError(null);
      setDriverModeState('asio');
      engine.setDriverMode('asio');
      if (!asioBridgeRef.current) {
        asioBridgeRef.current = new AsioBridgeClient({
          onStatusChange: (status, message) => {
            setAsioStatus(status);
            setAsioMessage(message);
            engine.setAsioState(status, message);
            if (status === 'connected') {
              pushEvent('DeviceConnected', message, 'success');
            } else if (status === 'unavailable') {
              setAsioDrivers([]);
              pushEvent('DspConfigured', message, 'warning');
            }
          },
          onDriversDiscovered: (discovered) => {
            setAsioDrivers(discovered);
            setSelectedAsioDriverIdState((prev) => {
              if (prev && discovered.some((d) => d.id === prev)) return prev;
              return discovered[0]?.id ?? '';
            });
            pushEvent(
              'DspConfigured',
              `Discovered ${discovered.length} Steinberg ASIO® 2.3.4 driver${discovered.length === 1 ? '' : 's'}`,
              'info'
            );
          },
          onCapabilitiesChange: (caps) => {
            setAsioCapabilities(caps);
          },
          onPcmFrame: (samples, hostInfo) => {
            engine.ingestExternalAsioFrame(
              samples,
              hostInfo?.driverName || 'Steinberg ASIO® 2.3.4',
              hostInfo?.latencyMs,
              hostInfo?.sampleRate
            );
          },
        });
      }
      if (AsioBridgeClient.hasTauriRuntime() || probeExternalSocket) {
        engine.disconnectInput();
      }
      await asioBridgeRef.current.connect(
        asioBridgeUrl,
        sampleRate,
        bufferSize,
        selectedAsioDriverId || undefined,
        bitDepth,
        asioChannelMode,
        probeExternalSocket
      );
    },
    [asioBridgeUrl, asioChannelMode, bitDepth, bufferSize, engine, pushEvent, sampleRate, selectedAsioDriverId]
  );

  const openAsioControlPanel = useCallback(() => {
    asioBridgeRef.current?.openControlPanel(selectedAsioDriverId || undefined);
    pushEvent('DspConfigured', 'Requested Steinberg ASIO® Control Panel', 'info');
  }, [pushEvent, selectedAsioDriverId]);

  const setSelectedAsioDriverId = useCallback(
    (driverId: string) => {
      setSelectedAsioDriverIdState(driverId);
      const match = asioDrivers.find((d) => d.id === driverId);
      if (match) {
        pushEvent('DspConfigured', `Selected ASIO driver "${match.name}"`, 'info');
      }
      if (asioStatus === 'connected') {
        asioBridgeRef.current?.selectDriver(driverId, sampleRate, bufferSize, bitDepth, asioChannelMode);
      }
    },
    [asioChannelMode, asioDrivers, asioStatus, bitDepth, bufferSize, pushEvent, sampleRate]
  );

  const setAsioChannelMode = useCallback(
    (mode: AsioChannelMode) => {
      setAsioChannelModeState(mode);
      engine.setAsioChannelMode(mode);
      if (asioStatus === 'connected') {
        asioBridgeRef.current?.updateStreamParams(
          sampleRate,
          bufferSize,
          selectedAsioDriverId || undefined,
          bitDepth,
          mode
        );
      }
      pushEvent('DspConfigured', `ASIO channel routing set to ${mode.toUpperCase()}`, 'info');
    },
    [asioStatus, bitDepth, bufferSize, engine, pushEvent, sampleRate, selectedAsioDriverId]
  );

  const rescanAsioDrivers = useCallback(() => {
    if (asioStatus === 'connected') {
      asioBridgeRef.current?.rescanDrivers();
      pushEvent('DspConfigured', 'Requested ASIO driver bus rescan', 'info');
    } else {
      connectAsioBridge();
    }
  }, [asioStatus, connectAsioBridge, pushEvent]);

  const disconnectAsioBridge = useCallback(() => {
    asioBridgeRef.current?.disconnect();
    engine.disconnectInput();
    setAsioStatus('idle');
    setAsioDrivers([]);
    setAsioMessage('Steinberg ASIO bridge disconnected.');
    engine.setAsioState('idle', 'Steinberg ASIO bridge disconnected.');
  }, [engine]);

  const setRawCaptureMode = useCallback(
    (enabled: boolean) => {
      setRawCaptureModeState(enabled);
      engine.setRawCaptureMode(enabled);
      pushEvent(
        'DspConfigured',
        enabled
          ? 'Raw Capture enabled (browser echoCancellation/noiseSuppression/AGC disabled)'
          : 'Browser voice pre-processing enabled (AEC/NS/AGC active)',
        'info'
      );
    },
    [engine, pushEvent]
  );

  const resetClipCounter = useCallback(() => {
    engine.resetClipCounter();
    setSnapshot((prev) => ({
      ...prev,
      preamp: { ...engine.snapshot.preamp },
      quality: { ...engine.snapshot.quality },
    }));
  }, [engine]);

  const captureNoisePrint = useCallback(() => {
    engine.armNoisePrintCapture();
    setShowInvertedOverlay(true);
    setDspConfig((prev) => {
      const next = { ...prev, phaseCancelMode: 'noise-print' as const };
      syncEngineDsp(next, bypassDsp);
      return next;
    });
    setSnapshot((prev) => ({
      ...prev,
      preamp: { ...engine.snapshot.preamp },
    }));
    pushEvent('DspConfigured', 'Armed 1024-sample background noise print capture', 'info');
  }, [bypassDsp, engine, pushEvent, syncEngineDsp]);

  const clearNoisePrint = useCallback(() => {
    engine.clearNoisePrint();
    setSnapshot((prev) => ({
      ...prev,
      preamp: { ...engine.snapshot.preamp },
    }));
    pushEvent('DspConfigured', 'Cleared captured phase-cancel noise print', 'info');
  }, [engine, pushEvent]);

  const optimizeRam = useCallback(
    (overrideLowRam?: boolean): RamOptimizationReport => {
      const targetLow = typeof overrideLowRam === 'boolean' ? overrideLowRam : lowRamMode;
      const plan = getCompactionPlan(targetLow);
      let sessionCacheBytes = 0;
      for (const s of sessions) {
        if (s.rawSamples) sessionCacheBytes += s.rawSamples.byteLength;
        if (s.rawSamplesRight) sessionCacheBytes += s.rawSamplesRight.byteLength;
        if (s.processedSamples) sessionCacheBytes += s.processedSamples.byteLength;
        if (s.processedSamplesRight) sessionCacheBytes += s.processedSamplesRight.byteLength;
      }

      const report = engine.optimizeRam(targetLow, sessionCacheBytes);
      setEvents((prev) => prev.slice(0, plan.retainMaxEvents));
      setExportJobs((prev) => prev.slice(0, plan.retainMaxExportJobs));
      setLastRamReport(report);
      setSnapshot((prev) => ({
        ...prev,
        lowRamMode: engine.snapshot.lowRamMode,
        engineFootprintBytes: engine.snapshot.engineFootprintBytes,
        telemetry: { ...engine.snapshot.telemetry },
      }));
      pushEvent(
        'MemoryOptimized',
        `RAM optimized (${targetLow ? 'Low-RAM Pool' : 'Standard Pool'}) · Engine ${Math.round(report.afterBytes / 1024)} KB${report.freedKb > 0 ? ` · Reclaimed ${report.freedKb} KB` : ''}`,
        'success'
      );
      return report;
    },
    [engine, lowRamMode, pushEvent, sessions]
  );

  const setLowRamMode = useCallback(
    (enabled: boolean) => {
      setLowRamModeState(enabled);
      optimizeRam(enabled);
    },
    [optimizeRam]
  );

  const setActivePage = useCallback(
    (page: NavPage) => {
      setActivePageState(page);
      // Enforce zero-restoration raw capture in Recording Mode
      engine.setRawRecordingOnly(page === 'recording');
    },
    [engine]
  );

  const clearError = useCallback(() => setLastError(null), []);

  const setCpuMode = useCallback(
    (mode: CpuThrottleMode) => {
      setCpuModeState(mode);
      setLowRamModeState(mode === 'eco');
      engine.setCpuMode(mode);
      pushEvent(
        'MemoryOptimized',
        mode === 'eco' ? 'CPU Eco Mode enabled (compacted pools & throttled FFT)' : 'CPU High-Performance Mode enabled',
        'info'
      );
    },
    [engine, pushEvent]
  );

  const setMonitorFaderDb = useCallback(
    (db: number) => {
      const clamped = Math.max(-60, Math.min(12, db));
      setMonitorFaderDbState(clamped);
      engine.setMonitorFaderDb(clamped);
    },
    [engine]
  );

  const connectMicrophone = useCallback(async () => {
    setLastError(null);
    asioBridgeRef.current?.disconnect(true);
    const res = await engine.connectMicrophone(selectedDeviceId || undefined);
    setDevices(res.devices);
    if (!res.ok) {
      setLastError(res.error ?? 'Failed to open audio input');
      setConsoleEnabled(false);
    } else {
      setConsoleEnabled(true);
      if (res.devices.length > 0 && !selectedDeviceId) {
        setSelectedDeviceId(res.devices[0].deviceId);
      }
    }
  }, [engine, selectedDeviceId]);

  const loadAudioFile = useCallback(
    async (file: File) => {
      setLastError(null);
      asioBridgeRef.current?.disconnect(true);
      engine.setMonitorEnabled(true);
      setMonitorEnabled(true);
      const res = await engine.playAudioFile(file);
      if (!res.ok) {
        setLastError(res.error ?? 'Failed to decode audio file');
      } else {
        setConsoleEnabled(true);
      }
    },
    [engine]
  );

  const importAudioToRepository = useCallback(
    async (file: File): Promise<{ ok: boolean; session?: RecordingSession; error?: string }> => {
      setLastError(null);
      try {
        const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        const ctx = new Ctx();
        try {
          const arrayBuf = await file.arrayBuffer();
          const decoded = await ctx.decodeAudioData(arrayBuf);
          const left = new Float32Array(decoded.getChannelData(0));
          const isStereo = decoded.numberOfChannels > 1;
          const right = isStereo ? new Float32Array(decoded.getChannelData(1)) : undefined;
          const stats = measurePeakAndRmsDb(left);
          const cleanName = file.name.replace(/\.[^/.]+$/, '') || 'Imported Audio';

          const importedSession: RecordingSession = {
            id: `sess-imp-${Date.now()}`,
            name: cleanName,
            createdAt: new Date().toISOString(),
            isImported: true,
            durationSec: Number(decoded.duration.toFixed(2)),
            sampleRate: decoded.sampleRate,
            bufferSize,
            channelLayout: isStereo ? 'stereo' : 'mono-sum',
            driverName: 'External Audio Import',
            deviceName: file.name,
            format: 'WAV',
            hasRawTrack: true,
            hasProcessedTrack: false,
            dspConfig: { ...DEFAULT_DSP_CONFIG, channelLayout: isStereo ? 'stereo' : 'mono-sum' },
            dspProfileName: 'RAW Imported',
            quality: computeRealQualityMetrics(left, 1e-5, 0, 0),
            peakDb: Number(stats.peakDb.toFixed(1)),
            rmsDb: Number(stats.rmsDb.toFixed(1)),
            rawSamples: left,
            rawSamplesRight: right,
            processedSamples: new Float32Array(left),
            processedSamplesRight: right ? new Float32Array(right) : undefined,
            originalRawSamples: new Float32Array(left),
            originalRawSamplesRight: right ? new Float32Array(right) : undefined,
          };

          setSessions((prev) => [importedSession, ...prev]);
          setSelectedSessionId(importedSession.id);
          await saveSessionToDb(importedSession);
          pushEvent(
            'DeviceConnected',
            `Imported "${file.name}" (${isStereo ? 'Stereo' : 'Mono'} · ${decoded.duration.toFixed(1)}s @ ${(decoded.sampleRate / 1000).toFixed(1)} kHz)`,
            'success'
          );
          return { ok: true, session: importedSession };
        } finally {
          ctx.close().catch(() => {});
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unable to decode audio file';
        setLastError(msg);
        pushEvent('EngineError', msg, 'error');
        return { ok: false, error: msg };
      }
    },
    [bufferSize, pushEvent]
  );

  const disconnectInput = useCallback(() => {
    asioBridgeRef.current?.disconnect(true);
    if (recordingState !== 'IDLE') {
      engine.stopRecording();
      setRecordingState('IDLE');
      setElapsedSec(0);
    }
    engine.disconnectInput();
    setConsoleEnabled(false);
    setLastError(null);
  }, [engine, recordingState]);

  const setSampleRate = useCallback(
    (sr: number) => {
      setSampleRateState(sr);
      engine.setParams(sr, bufferSize);
      if (asioStatus === 'connected') {
        asioBridgeRef.current?.updateStreamParams(sr, bufferSize, selectedAsioDriverId || undefined, bitDepth, asioChannelMode);
      }
      pushEvent('DspConfigured', `Requested sample rate set to ${(sr / 1000).toFixed(1)} kHz`, 'info');
    },
    [asioChannelMode, asioStatus, bitDepth, bufferSize, engine, pushEvent, selectedAsioDriverId]
  );

  const setBufferSize = useCallback(
    (bs: number) => {
      setBufferSizeState(bs);
      engine.setParams(sampleRate, bs);
      if (asioStatus === 'connected') {
        asioBridgeRef.current?.updateStreamParams(sampleRate, bs, selectedAsioDriverId || undefined, bitDepth, asioChannelMode);
      }
      pushEvent('DspConfigured', `Buffer size set to ${bs} samples`, 'info');
    },
    [asioChannelMode, asioStatus, bitDepth, engine, pushEvent, sampleRate, selectedAsioDriverId]
  );

  const setBitDepth = useCallback(
    (bd: BitDepthOption) => {
      setBitDepthState(bd);
      engine.setBitDepth(bd);
      if (asioStatus === 'connected') {
        asioBridgeRef.current?.updateStreamParams(sampleRate, bufferSize, selectedAsioDriverId || undefined, bd, asioChannelMode);
      }
      const label = bd === '32f' ? '32-bit IEEE Float' : bd === '24bit' ? '24-bit PCM' : '16-bit PCM';
      pushEvent('DspConfigured', `Audio precision set to ${label}`, 'info');
    },
    [asioChannelMode, asioStatus, bufferSize, engine, pushEvent, sampleRate, selectedAsioDriverId]
  );

  const setFftSize = useCallback(
    (size: number) => {
      setFftSizeState(size);
      engine.setFftSize(size);
    },
    [engine]
  );

  const updateDspConfig = useCallback(
    (patch: Partial<DspConfig>) => {
      if (patch.phaseCancelEnabled === true) {
        setShowInvertedOverlay(true);
      }
      setDspConfig((prev) => {
        const next = { ...DEFAULT_DSP_CONFIG, ...prev, ...patch };
        syncEngineDsp(next, bypassDsp);
        if (
          playbackRef.current &&
          (typeof patch.masterVolume === 'number' || typeof patch.monitorDim === 'boolean')
        ) {
          const { ctx, gain } = playbackRef.current;
          const dimMult = next.monitorDim ? 0.1 : 1.0;
          gain.gain.setValueAtTime(
            Math.max(0, Math.min(1.5, (next.masterVolume ?? 1.0) * dimMult)),
            ctx.currentTime
          );
        }
        return next;
      });
    },
    [bypassDsp, syncEngineDsp]
  );

  const togglePhaseInvert = useCallback(() => {
    setDspConfig((prev) => {
      const next = { ...prev, phaseInvert: !prev.phaseInvert };
      syncEngineDsp(next, bypassDsp);
      pushEvent(
        'DspConfigured',
        next.phaseInvert ? 'Input polarity inverted (ø 180°)' : 'Input polarity normal (0°)',
        'info'
      );
      return next;
    });
  }, [bypassDsp, pushEvent, syncEngineDsp]);

  const setChannelLayout = useCallback(
    (layout: ChannelLayoutMode) => {
      setDspConfig((prev) => {
        const next = { ...prev, channelLayout: layout };
        syncEngineDsp(next, bypassDsp);
        return next;
      });
      pushEvent('DspConfigured', `Channel routing set to ${layout.toUpperCase()}`, 'info');
    },
    [bypassDsp, pushEvent, syncEngineDsp]
  );

  const setMasterVolume = useCallback(
    (vol: number) => {
      const clamped = Math.max(0, Math.min(1.5, vol));
      updateDspConfig({ masterVolume: clamped });
    },
    [updateDspConfig]
  );

  const toggleBypassDsp = useCallback(() => {
    setBypassDsp((prev) => {
      const next = !prev;
      syncEngineDsp(dspConfig, next);
      return next;
    });
  }, [dspConfig, syncEngineDsp]);

  const toggleMonitor = useCallback(() => {
    setMonitorEnabled((prev) => {
      const next = !prev;
      engine.setMonitorEnabled(next);
      return next;
    });
  }, [engine]);

  const presets = useMemo<DspPreset[]>(() => mergeBuiltInAndUserPresets(userPresets), [userPresets]);

  const activePreset = useMemo<DspPreset | null>(
    () => presets.find((p) => p.id === activePresetId) ?? null,
    [activePresetId, presets]
  );

  const isPresetModified = useMemo(
    () => (activePreset ? !isDspConfigMatchingPreset(dspConfig, activePreset) : false),
    [activePreset, dspConfig]
  );

  const loadPreset = useCallback(
    (presetId: string): boolean => {
      const target = presets.find((p) => p.id === presetId);
      if (!target) return false;
      setBypassDsp(false);
      setDspConfig((prev) => {
        const next = applyPresetToDspConfig(prev, target);
        engine.setDspConfig(next);
        return next;
      });
      setActivePresetId(target.id);
      saveActivePresetId(target.id);
      pushEvent(
        'PresetLoaded',
        `Loaded profile "${target.name}" (NR ${target.noiseReduction.deepFilterEnabled ? `${Math.round(target.noiseReduction.deepFilterStrength * 100)}%` : 'Off'} · HPF ${target.eq.hpfCutoffHz}Hz · EQ ${target.eq.eqLowGainDb}/${target.eq.eqMidGainDb}/${target.eq.eqHighGainDb} dB)`,
        'info'
      );
      return true;
    },
    [engine, presets, pushEvent]
  );

  const savePreset = useCallback(
    async (
      name: string,
      description = ''
    ): Promise<{ ok: boolean; preset?: DspPreset; error?: string }> => {
      const res = buildUserPreset(name, description, dspConfig, presets);
      if (!res.ok) {
        return res;
      }
      setUserPresets((prev) => {
        const filtered = prev.filter((p) => p.id !== res.preset.id);
        return [res.preset, ...filtered];
      });
      setActivePresetId(res.preset.id);
      saveActivePresetId(res.preset.id);
      await savePresetToDb(res.preset);
      pushEvent(
        'PresetSaved',
        `${res.replaced ? 'Updated' : 'Saved'} profile "${res.preset.name}"`,
        'success'
      );
      return { ok: true, preset: res.preset };
    },
    [dspConfig, presets, pushEvent]
  );

  const deletePreset = useCallback(
    async (presetId: string): Promise<void> => {
      const target = userPresets.find((p) => p.id === presetId);
      if (!target) return;
      setUserPresets((prev) => prev.filter((p) => p.id !== presetId));
      if (activePresetId === presetId) {
        const fallbackId = BUILT_IN_PRESETS[0].id;
        setActivePresetId(fallbackId);
        saveActivePresetId(fallbackId);
      }
      await deletePresetFromDb(presetId);
      pushEvent('PresetDeleted', `Deleted user profile "${target.name}"`, 'warning');
    },
    [activePresetId, pushEvent, userPresets]
  );

  const resetDspDefaults = useCallback(() => {
    setBypassDsp(false);
    setDspConfig(DEFAULT_DSP_CONFIG);
    engine.setDspConfig(DEFAULT_DSP_CONFIG);
    setActivePresetId(BUILT_IN_PRESETS[0].id);
    saveActivePresetId(BUILT_IN_PRESETS[0].id);
  }, [engine]);

  const startRecording = useCallback(() => {
    if (snapshot.inputKind === 'none') {
      setLastError('Turn Console ON (connect microphone) in the top bar or Recording mode before capturing.');
      return;
    }
    setLastError(null);
    engine.setRawRecordingOnly(activePage === 'recording');
    engine.startRecording();
    setElapsedSec(0);
    setRecordingState('RECORDING');
    pushEvent(
      'RecordingStarted',
      activePage === 'recording'
        ? `Raw .WAV capture started (${snapshot.actualSampleRate} Hz · Zero DSP Restoration)`
        : `Capture started (${snapshot.actualSampleRate} Hz · ${recordingFormat})`,
      'success'
    );
  }, [activePage, engine, pushEvent, recordingFormat, snapshot.actualSampleRate, snapshot.inputKind]);

  const pauseRecording = useCallback(() => {
    if (recordingState === 'RECORDING') {
      engine.pauseRecording(true);
      setRecordingState('PAUSED');
      pushEvent('RecordingPaused', 'Capture paused', 'warning');
    } else if (recordingState === 'PAUSED') {
      engine.pauseRecording(false);
      setRecordingState('RECORDING');
      pushEvent('RecordingStarted', 'Capture resumed', 'info');
    }
  }, [engine, pushEvent, recordingState]);

  const stopRecording = useCallback(() => {
    if (recordingState === 'IDLE') return;
    const {
      rawSamples,
      rawSamplesRight,
      processedSamples,
      processedSamplesRight,
      hasProcessedTrack,
      durationSec,
      sampleRate: sr,
    } = engine.stopRecording();
    setRecordingState('IDLE');
    setElapsedSec(0);

    if (rawSamples.length === 0) {
      pushEvent('RecordingStopped', 'Recording stopped with 0 captured samples', 'warning');
      return;
    }

    const stats = measurePeakAndRmsDb(hasProcessedTrack ? processedSamples : rawSamples);
    const takeTitle = takeNameInput.trim() || `Take ${String(sessions.length + 1).padStart(2, '0')}`;

    const newSession: RecordingSession = {
      id: `sess-${Date.now()}`,
      name: takeTitle,
      createdAt: new Date().toISOString(),
      durationSec,
      sampleRate: sr,
      bufferSize,
      driverName: 'Web Audio API (AudioWorklet)',
      deviceName: snapshot.activeLabel,
      channelLayout: dspConfig.channelLayout,
      format: 'WAV',
      hasRawTrack: true,
      hasProcessedTrack,
      dspConfig: { ...dspConfig },
      dspProfileName: hasProcessedTrack && dspConfig.deepFilterEnabled ? 'Spectral ERB + Wiener DSP' : 'RAW Unprocessed',
      quality: { ...engine.snapshot.quality },
      peakDb: Number(stats.peakDb.toFixed(1)),
      rmsDb: Number(stats.rmsDb.toFixed(1)),
      rawSamples,
      rawSamplesRight,
      processedSamples,
      processedSamplesRight,
      originalRawSamples: new Float32Array(rawSamples),
      originalRawSamplesRight: rawSamplesRight ? new Float32Array(rawSamplesRight) : undefined,
    };

    setSessions((prev) => [newSession, ...prev]);
    setSelectedSessionId(newSession.id);
    saveSessionToDb(newSession);
    setTakeNameInput('');
    pushEvent(
      'RecordingStopped',
      `Saved "${takeTitle}" (${durationSec}s · ${hasProcessedTrack ? 'RAW + Processed' : 'Pure RAW .WAV'})`,
      'success'
    );
  }, [
    bufferSize,
    dspConfig,
    engine,
    pushEvent,
    recordingState,
    sessions.length,
    snapshot.activeLabel,
    takeNameInput,
  ]);

  const stopPlayback = useCallback(() => {
    if (playbackRef.current) {
      window.clearInterval(playbackRef.current.rafTimer);
      try {
        playbackRef.current.source.stop();
        playbackRef.current.ctx.close().catch(() => {});
      } catch {
        // ignore
      }
      playbackRef.current = null;
    }
    engine.detachPlaybackAnalyser();
    setPlayingSessionId(null);
    setPlayheadSec(0);
  }, [engine]);

  const toggleConsolePower = useCallback(async () => {
    if (consoleEnabled || snapshot.inputKind !== 'none') {
      stopPlayback();
      disconnectInput();
      setConsoleEnabled(false);
    } else {
      await connectMicrophone();
    }
  }, [connectMicrophone, consoleEnabled, disconnectInput, snapshot.inputKind, stopPlayback]);

  const updateSessionInStore = useCallback((updated: RecordingSession) => {
    setSessions((prev) => prev.map((s) => (s.id === updated.id ? updated : s)));
    saveSessionToDb(updated);
  }, []);

  const deleteSession = useCallback(
    (id: string) => {
      if (playingSessionId?.startsWith(`${id}:`)) {
        stopPlayback();
      }
      setSessions((prev) => {
        const next = prev.filter((s) => s.id !== id);
        if (selectedSessionId === id) {
          setSelectedSessionId(next[0]?.id ?? null);
        }
        return next;
      });
      deleteSessionFromDb(id);
    },
    [playingSessionId, selectedSessionId, stopPlayback]
  );

  const renameSession = useCallback(
    (id: string, name: string) => {
      const clean = name.trim();
      if (!clean) return;
      const target = sessions.find((s) => s.id === id);
      if (!target) return;
      updateSessionInStore({ ...target, name: clean, editedAt: new Date().toISOString() });
    },
    [sessions, updateSessionInStore]
  );

  const trimSession = useCallback(
    (id: string, startSec: number, endSec: number) => {
      const target = sessions.find((s) => s.id === id);
      if (!target || !target.rawSamples) return;
      stopPlayback();
      const trimRaw = trimAudioBuffers(target.rawSamples, target.rawSamplesRight, target.sampleRate, startSec, endSec);
      const procBaseL = target.processedSamples ?? target.rawSamples;
      const procBaseR = target.processedSamplesRight ?? target.rawSamplesRight;
      const trimProc = trimAudioBuffers(procBaseL, procBaseR, target.sampleRate, startSec, endSec);
      const stats = measurePeakAndRmsDb(trimRaw.left);
      const updated: RecordingSession = {
        ...target,
        editedAt: new Date().toISOString(),
        durationSec: trimRaw.durationSec,
        rawSamples: trimRaw.left,
        rawSamplesRight: trimRaw.right,
        processedSamples: trimProc.left,
        processedSamplesRight: trimProc.right,
        peakDb: Number(stats.peakDb.toFixed(1)),
        rmsDb: Number(stats.rmsDb.toFixed(1)),
        quality: computeRealQualityMetrics(trimRaw.left, 1e-5, 0, 0),
        originalRawSamples: target.originalRawSamples ?? new Float32Array(target.rawSamples),
        originalRawSamplesRight:
          target.originalRawSamplesRight ?? (target.rawSamplesRight ? new Float32Array(target.rawSamplesRight) : undefined),
      };
      updateSessionInStore(updated);
      pushEvent('DspConfigured', `Trimmed "${target.name}" to ${trimRaw.durationSec.toFixed(2)}s`, 'success');
    },
    [pushEvent, sessions, stopPlayback, updateSessionInStore]
  );

  const normalizeSession = useCallback(
    (id: string, targetPeakDb = -1.0) => {
      const target = sessions.find((s) => s.id === id);
      if (!target || !target.rawSamples) return;
      stopPlayback();
      const normRaw = normalizeAudioBuffers(target.rawSamples, target.rawSamplesRight, targetPeakDb);
      const normProc = target.processedSamples
        ? normalizeAudioBuffers(target.processedSamples, target.processedSamplesRight, targetPeakDb)
        : normRaw;
      const stats = measurePeakAndRmsDb(normRaw.left);
      const updated: RecordingSession = {
        ...target,
        editedAt: new Date().toISOString(),
        rawSamples: normRaw.left,
        rawSamplesRight: normRaw.right,
        processedSamples: normProc.left,
        processedSamplesRight: normProc.right,
        peakDb: Number(stats.peakDb.toFixed(1)),
        rmsDb: Number(stats.rmsDb.toFixed(1)),
        quality: computeRealQualityMetrics(normRaw.left, 1e-5, 0, 0),
        originalRawSamples: target.originalRawSamples ?? new Float32Array(target.rawSamples),
        originalRawSamplesRight:
          target.originalRawSamplesRight ?? (target.rawSamplesRight ? new Float32Array(target.rawSamplesRight) : undefined),
      };
      updateSessionInStore(updated);
      pushEvent('DspConfigured', `Normalized "${target.name}" peak to ${targetPeakDb.toFixed(1)} dBFS`, 'success');
    },
    [pushEvent, sessions, stopPlayback, updateSessionInStore]
  );

  const fadeSession = useCallback(
    (id: string, fadeInSec: number, fadeOutSec: number) => {
      const target = sessions.find((s) => s.id === id);
      if (!target || !target.rawSamples) return;
      stopPlayback();
      const fRaw = applyFadeBuffers(target.rawSamples, target.rawSamplesRight, target.sampleRate, fadeInSec, fadeOutSec);
      const fProc = target.processedSamples
        ? applyFadeBuffers(target.processedSamples, target.processedSamplesRight, target.sampleRate, fadeInSec, fadeOutSec)
        : fRaw;
      const stats = measurePeakAndRmsDb(fRaw.left);
      const updated: RecordingSession = {
        ...target,
        editedAt: new Date().toISOString(),
        rawSamples: fRaw.left,
        rawSamplesRight: fRaw.right,
        processedSamples: fProc.left,
        processedSamplesRight: fProc.right,
        peakDb: Number(stats.peakDb.toFixed(1)),
        rmsDb: Number(stats.rmsDb.toFixed(1)),
        originalRawSamples: target.originalRawSamples ?? new Float32Array(target.rawSamples),
        originalRawSamplesRight:
          target.originalRawSamplesRight ?? (target.rawSamplesRight ? new Float32Array(target.rawSamplesRight) : undefined),
      };
      updateSessionInStore(updated);
      pushEvent('DspConfigured', `Applied ${fadeInSec.toFixed(2)}s In / ${fadeOutSec.toFixed(2)}s Out fade on "${target.name}"`, 'success');
    },
    [pushEvent, sessions, stopPlayback, updateSessionInStore]
  );

  const gainSession = useCallback(
    (id: string, gainDb: number) => {
      const target = sessions.find((s) => s.id === id);
      if (!target || !target.rawSamples) return;
      stopPlayback();
      const gRaw = applyLinearGainBuffers(target.rawSamples, target.rawSamplesRight, gainDb);
      const gProc = target.processedSamples
        ? applyLinearGainBuffers(target.processedSamples, target.processedSamplesRight, gainDb)
        : gRaw;
      const stats = measurePeakAndRmsDb(gRaw.left);
      const updated: RecordingSession = {
        ...target,
        editedAt: new Date().toISOString(),
        rawSamples: gRaw.left,
        rawSamplesRight: gRaw.right,
        processedSamples: gProc.left,
        processedSamplesRight: gProc.right,
        peakDb: Number(stats.peakDb.toFixed(1)),
        rmsDb: Number(stats.rmsDb.toFixed(1)),
        originalRawSamples: target.originalRawSamples ?? new Float32Array(target.rawSamples),
        originalRawSamplesRight:
          target.originalRawSamplesRight ?? (target.rawSamplesRight ? new Float32Array(target.rawSamplesRight) : undefined),
      };
      updateSessionInStore(updated);
      pushEvent('DspConfigured', `Applied ${gainDb >= 0 ? '+' : ''}${gainDb.toFixed(1)} dB gain to "${target.name}"`, 'success');
    },
    [pushEvent, sessions, stopPlayback, updateSessionInStore]
  );

  const reverseSession = useCallback(
    (id: string) => {
      const target = sessions.find((s) => s.id === id);
      if (!target || !target.rawSamples) return;
      stopPlayback();
      const rRaw = reverseAudioBuffers(target.rawSamples, target.rawSamplesRight);
      const rProc = target.processedSamples
        ? reverseAudioBuffers(target.processedSamples, target.processedSamplesRight)
        : rRaw;
      const updated: RecordingSession = {
        ...target,
        editedAt: new Date().toISOString(),
        rawSamples: rRaw.left,
        rawSamplesRight: rRaw.right,
        processedSamples: rProc.left,
        processedSamplesRight: rProc.right,
        originalRawSamples: target.originalRawSamples ?? new Float32Array(target.rawSamples),
        originalRawSamplesRight:
          target.originalRawSamplesRight ?? (target.rawSamplesRight ? new Float32Array(target.rawSamplesRight) : undefined),
      };
      updateSessionInStore(updated);
      pushEvent('DspConfigured', `Reversed audio buffer for "${target.name}"`, 'info');
    },
    [pushEvent, sessions, stopPlayback, updateSessionInStore]
  );

  const applyDspToSession = useCallback(
    (id: string) => {
      const target = sessions.find((s) => s.id === id);
      if (!target || !target.rawSamples) return;
      stopPlayback();
      const effectiveCfg = bypassDsp
        ? {
            ...dspConfig,
            phaseCancelEnabled: false,
            hpfEnabled: false,
            gateEnabled: false,
            deepFilterEnabled: false,
            rnnoiseEnabled: false,
            eqEnabled: false,
            deEsserEnabled: false,
            compEnabled: false,
            agcEnabled: false,
            limiterEnabled: false,
          }
        : dspConfig;

      const rendered = renderOfflineDspChain(
        target.rawSamples,
        target.rawSamplesRight,
        target.sampleRate,
        effectiveCfg
      );
      const updated: RecordingSession = {
        ...target,
        editedAt: new Date().toISOString(),
        hasProcessedTrack: true,
        channelLayout: effectiveCfg.channelLayout,
        dspConfig: { ...effectiveCfg },
        dspProfileName: effectiveCfg.deepFilterEnabled ? '10-Stage SSL + Spectral NR' : 'SSL Channel Strip',
        processedSamples: rendered.left,
        processedSamplesRight: rendered.right,
        peakDb: rendered.peakDb,
        rmsDb: rendered.rmsDb,
        quality: rendered.quality,
        originalRawSamples: target.originalRawSamples ?? new Float32Array(target.rawSamples),
        originalRawSamplesRight:
          target.originalRawSamplesRight ?? (target.rawSamplesRight ? new Float32Array(target.rawSamplesRight) : undefined),
      };
      updateSessionInStore(updated);
      pushEvent(
        'DspConfigured',
        `Applied DSP chain to "${target.name}" (Peak ${rendered.peakDb.toFixed(1)} dBFS · GR -${rendered.maxGainReductionDb.toFixed(1)} dB)`,
        'success'
      );
    },
    [bypassDsp, dspConfig, pushEvent, sessions, stopPlayback, updateSessionInStore]
  );

  const revertSessionToOriginal = useCallback(
    (id: string) => {
      const target = sessions.find((s) => s.id === id);
      if (!target || !target.originalRawSamples) return;
      stopPlayback();
      const origL = new Float32Array(target.originalRawSamples);
      const origR = target.originalRawSamplesRight ? new Float32Array(target.originalRawSamplesRight) : undefined;
      const stats = measurePeakAndRmsDb(origL);
      const updated: RecordingSession = {
        ...target,
        editedAt: undefined,
        durationSec: Number((origL.length / Math.max(8000, target.sampleRate)).toFixed(2)),
        hasProcessedTrack: false,
        dspProfileName: target.isImported ? 'RAW Imported' : 'RAW Unprocessed',
        rawSamples: origL,
        rawSamplesRight: origR,
        processedSamples: new Float32Array(origL),
        processedSamplesRight: origR ? new Float32Array(origR) : undefined,
        peakDb: Number(stats.peakDb.toFixed(1)),
        rmsDb: Number(stats.rmsDb.toFixed(1)),
        quality: computeRealQualityMetrics(origL, 1e-5, 0, 0),
      };
      updateSessionInStore(updated);
      pushEvent('DspConfigured', `Reverted "${target.name}" to original raw recording`, 'info');
    },
    [pushEvent, sessions, stopPlayback, updateSessionInStore]
  );

  const playSessionTrack = useCallback(
    (
      session: RecordingSession,
      track: 'raw' | 'processed',
      options?: { startSec?: number; endSec?: number; useLiveDsp?: boolean }
    ) => {
      stopPlayback();
      let samples = track === 'raw' ? session.rawSamples : session.processedSamples ?? session.rawSamples;
      let rightSamples =
        track === 'raw' ? session.rawSamplesRight : session.processedSamplesRight ?? session.rawSamplesRight;
      if (!samples || samples.length === 0) return;

      const startSec = Math.max(0, options?.startSec ?? 0);
      const endSec = Math.min(session.durationSec, options?.endSec ?? session.durationSec);
      if (startSec > 0.01 || endSec < session.durationSec - 0.01) {
        const sliced = trimAudioBuffers(samples, rightSamples, session.sampleRate, startSec, endSec);
        samples = sliced.left;
        rightSamples = sliced.right;
      }

      if (options?.useLiveDsp && !bypassDsp) {
        const rendered = renderOfflineDspChain(samples, rightSamples, session.sampleRate, dspConfig);
        samples = rendered.left;
        rightSamples = rendered.right;
      }

      try {
        const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        let ctx: AudioContext;
        try {
          ctx = new Ctx({ sampleRate: session.sampleRate, latencyHint: 'playback' });
        } catch {
          ctx = new Ctx({ latencyHint: 'playback' });
        }
        if (selectedSinkId && typeof (ctx as AudioContext & { setSinkId?: (id: string) => Promise<void> }).setSinkId === 'function') {
          (ctx as AudioContext & { setSinkId: (id: string) => Promise<void> }).setSinkId(selectedSinkId).catch(() => {});
        }
        const useStereo = Boolean(rightSamples && rightSamples.length === samples.length);
        const audioBuf = ctx.createBuffer(useStereo ? 2 : 1, samples.length, session.sampleRate);
        audioBuf.getChannelData(0).set(samples);
        if (useStereo && rightSamples) {
          audioBuf.getChannelData(1).set(rightSamples);
        }

        const source = ctx.createBufferSource();
        source.buffer = audioBuf;

        const analyser = ctx.createAnalyser();
        analyser.fftSize = 2048;
        analyser.smoothingTimeConstant = 0.72;

        const gain = ctx.createGain();
        const dimMult = dspConfig.monitorDim ? 0.1 : 1.0;
        gain.gain.value = Math.max(0, Math.min(1.5, (dspConfig.masterVolume ?? 1.0) * dimMult));

        source.connect(analyser);
        analyser.connect(gain);
        gain.connect(ctx.destination);

        engine.attachPlaybackAnalyser(ctx, analyser, gain);
        const playLeft = samples;
        const playRight = useStereo ? rightSamples : undefined;
        const playSr = session.sampleRate;
        const clipDur = playLeft.length / playSr;
        setPlaybackDurationSec(clipDur);
        setPlayheadSec(startSec);
        const startedAtMs = performance.now();

        const rafTimer = window.setInterval(() => {
          const elapsed = (performance.now() - startedAtMs) / 1000;
          const curSec = Math.min(clipDur, elapsed);
          setPlayheadSec(startSec + curSec);
          const sampleIdx = Math.min(Math.max(0, playLeft.length - 512), Math.floor(curSec * playSr));
          const sliceLen = Math.min(512, playLeft.length - sampleIdx);
          if (sliceLen > 0) {
            const sliceL = playLeft.subarray(sampleIdx, sampleIdx + sliceLen);
            const sliceR = playRight ? playRight.subarray(sampleIdx, sampleIdx + sliceLen) : undefined;
            engine.pushPlaybackVisualFrame(sliceL, sliceR, playSr);
          }
        }, 42);

        source.onended = () => {
          window.clearInterval(rafTimer);
          engine.detachPlaybackAnalyser();
          setPlayingSessionId(null);
          setPlayheadSec(0);
          ctx.close().catch(() => {});
          playbackRef.current = null;
        };
        if (ctx.state === 'suspended') {
          ctx.resume().catch(() => {});
        }
        source.start();
        playbackRef.current = { ctx, source, gain, rafTimer };
        setPlayingSessionId(`${session.id}:${track}`);
      } catch {
        engine.detachPlaybackAnalyser();
        setPlayingSessionId(null);
        setPlayheadSec(0);
      }
    },
    [bypassDsp, dspConfig, engine, selectedSinkId, stopPlayback]
  );

  const runExport = useCallback(
    async (
      sessionId: string,
      format: ExportFormat,
      track: 'RAW' | 'PROCESSED',
      exportBitDepth: BitDepthOption
    ) => {
      const session = sessions.find((s) => s.id === sessionId);
      if (!session) return;

      const samples = track === 'RAW' ? session.rawSamples : session.processedSamples;
      const rightSamples = track === 'RAW' ? session.rawSamplesRight : session.processedSamplesRight;
      if (!samples || samples.length === 0) {
        setLastError('Selected session contains no PCM audio samples to export.');
        return;
      }

      const useStereo = Boolean(rightSamples && rightSamples.length === samples.length && session.channelLayout === 'stereo');
      pushEvent('ExportStarted', `Encoding "${session.name}" as ${format} (${track} · ${exportBitDepth}${useStereo ? ' · Stereo' : ' · Mono'})`, 'info');

      try {
        const safeSlug = session.name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
        let blob: Blob;
        let ext: string;

        if (format === 'WAV') {
          const bytes = encodeWav(samples, session.sampleRate, exportBitDepth, useStereo ? rightSamples : undefined);
          blob = new Blob([new Uint8Array(bytes)], { type: 'audio/wav' });
          ext = 'wav';
        } else if (format === 'FLAC') {
          const bytes = encodeFlacVerbatim(samples, session.sampleRate, useStereo ? rightSamples : undefined);
          blob = new Blob([new Uint8Array(bytes)], { type: 'audio/flac' });
          ext = 'flac';
        } else {
          const opus = await encodeOpusWebm(samples, session.sampleRate, opusBitrateKbps, useStereo ? rightSamples : undefined);
          blob = opus.blob;
          ext = opus.ext;
        }

        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `${safeSlug}-${track.toLowerCase()}.${ext}`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);

        const job: ExportJob = {
          id: `exp-${Date.now()}`,
          sessionId: session.id,
          sessionName: session.name,
          format,
          track,
          bitDepth: exportBitDepth,
          status: 'COMPLETED',
          createdAt: new Date().toISOString(),
          fileSizeKb:
            Math.max(1, Math.round(blob.size / 1024)) ||
            estimateExportSizeKb(session.durationSec, session.sampleRate, format, exportBitDepth, opusBitrateKbps, useStereo ? 2 : 1),
        };
        setExportJobs((prev) => [job, ...prev]);
        pushEvent('ExportCompleted', `Exported ${a.download} (${job.fileSizeKb} KB)`, 'success');
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Export failed';
        setLastError(msg);
        pushEvent('EngineError', msg, 'error');
      }
    },
    [opusBitrateKbps, pushEvent, sessions]
  );

  const dspProfiles = useMemo<DspProfileInfo[]>(
    () =>
      DSP_PROFILES.map((p) => ({
        ...p,
        sampleRate: snapshot.actualSampleRate,
        frameSizeSamples: bufferSize,
        active: p.id === 'spectral-erb-wiener' ? dspConfig.deepFilterEnabled && !bypassDsp : dspConfig.rnnoiseEnabled && !bypassDsp,
      })),
    [bufferSize, bypassDsp, dspConfig.deepFilterEnabled, dspConfig.rnnoiseEnabled, snapshot.actualSampleRate]
  );

  const globalState: GlobalEngineState = lastError
    ? 'ERROR'
    : recordingState === 'RECORDING'
      ? 'RECORDING'
      : recordingState === 'PAUSED'
        ? 'PAUSED'
        : snapshot.inputKind === 'none'
          ? 'STANDBY'
          : 'READY';

  const value = useMemo<StudioContextValue>(
    () => ({
      activePage,
      setActivePage,
      consoleEnabled,
      toggleConsolePower,
      cpuMode,
      setCpuMode,
      monitorFaderDb,
      setMonitorFaderDb,
      themeMode,
      setThemeMode,
      resolvedTheme,
      aboutOpen,
      setAboutOpen,
      engine,
      snapshot,
      globalState,
      lastError,
      clearError,
      driverMode,
      setDriverMode,
      asioBridgeUrl,
      setAsioBridgeUrl,
      asioStatus,
      asioMessage,
      asioDrivers,
      asioCapabilities,
      selectedAsioDriverId,
      setSelectedAsioDriverId,
      asioChannelMode,
      setAsioChannelMode,
      asioAutoReconnect,
      setAsioAutoReconnect,
      rescanAsioDrivers,
      connectAsioBridge,
      disconnectAsioBridge,
      openAsioControlPanel,
      rawCaptureMode,
      setRawCaptureMode,
      resetClipCounter,
      captureNoisePrint,
      clearNoisePrint,
      devices,
      outputDevices,
      selectedDeviceId,
      setSelectedDeviceId,
      selectedSinkId,
      setSelectedSinkId,
      supportsSinkSelection,
      refreshDevices,
      connectMicrophone,
      loadAudioFile,
      importAudioToRepository,
      disconnectInput,
      sampleRate,
      setSampleRate,
      bufferSize,
      setBufferSize,
      bitDepth,
      setBitDepth,
      opusBitrateKbps,
      setOpusBitrateKbps,
      lowRamMode,
      setLowRamMode,
      optimizeRam,
      lastRamReport,
      recordingState,
      recordingFormat,
      setRecordingFormat,
      monitorEnabled,
      toggleMonitor,
      bypassDsp,
      toggleBypassDsp,
      elapsedSec,
      takeNameInput,
      setTakeNameInput,
      startRecording,
      pauseRecording,
      stopRecording,
      waveformZoom,
      setWaveformZoom,
      timeScaleMs,
      setTimeScaleMs,
      peakHoldEnabled,
      setPeakHoldEnabled,
      fftSize,
      setFftSize,
      colormap,
      setColormap,
      showRawOverlay,
      setShowRawOverlay,
      showInvertedOverlay,
      setShowInvertedOverlay,
      dspConfig,
      updateDspConfig,
      togglePhaseInvert,
      setChannelLayout,
      setMasterVolume,
      resetDspDefaults,
      dspProfiles,
      presets,
      activePresetId,
      activePreset,
      isPresetModified,
      savePreset,
      loadPreset,
      deletePreset,
      sessions,
      selectedSessionId,
      setSelectedSessionId,
      deleteSession,
      renameSession,
      auditionLiveDsp,
      setAuditionLiveDsp,
      playheadSec,
      playbackDurationSec,
      playSessionTrack,
      playingSessionId,
      stopPlayback,
      trimSession,
      normalizeSession,
      fadeSession,
      gainSession,
      reverseSession,
      applyDspToSession,
      revertSessionToOriginal,
      events,
      exportJobs,
      runExport,
    }),
    [
      aboutOpen,
      activePage,
      activePreset,
      activePresetId,
      applyDspToSession,
      asioAutoReconnect,
      asioBridgeUrl,
      asioCapabilities,
      asioChannelMode,
      asioDrivers,
      asioMessage,
      asioStatus,
      auditionLiveDsp,
      bitDepth,
      bufferSize,
      bypassDsp,
      captureNoisePrint,
      clearError,
      clearNoisePrint,
      colormap,
      connectAsioBridge,
      connectMicrophone,
      consoleEnabled,
      cpuMode,
      deletePreset,
      deleteSession,
      devices,
      disconnectAsioBridge,
      disconnectInput,
      driverMode,
      dspConfig,
      dspProfiles,
      elapsedSec,
      engine,
      events,
      exportJobs,
      fadeSession,
      fftSize,
      gainSession,
      globalState,
      importAudioToRepository,
      isPresetModified,
      lastError,
      lastRamReport,
      loadAudioFile,
      loadPreset,
      lowRamMode,
      monitorEnabled,
      monitorFaderDb,
      normalizeSession,
      openAsioControlPanel,
      optimizeRam,
      opusBitrateKbps,
      outputDevices,
      pauseRecording,
      peakHoldEnabled,
      playSessionTrack,
      playbackDurationSec,
      playheadSec,
      playingSessionId,
      presets,
      rawCaptureMode,
      recordingFormat,
      recordingState,
      refreshDevices,
      renameSession,
      rescanAsioDrivers,
      resetClipCounter,
      resetDspDefaults,
      resolvedTheme,
      revertSessionToOriginal,
      reverseSession,
      runExport,
      sampleRate,
      savePreset,
      selectedAsioDriverId,
      selectedDeviceId,
      selectedSessionId,
      selectedSinkId,
      sessions,
      setActivePage,
      setAsioChannelMode,
      setBitDepth,
      setBufferSize,
      setChannelLayout,
      setCpuMode,
      setDriverMode,
      setFftSize,
      setLowRamMode,
      setMasterVolume,
      setMonitorFaderDb,
      setRawCaptureMode,
      setSampleRate,
      setSelectedAsioDriverId,
      setSelectedSinkId,
      showInvertedOverlay,
      showRawOverlay,
      snapshot,
      startRecording,
      stopPlayback,
      stopRecording,
      supportsSinkSelection,
      takeNameInput,
      themeMode,
      timeScaleMs,
      toggleBypassDsp,
      toggleConsolePower,
      toggleMonitor,
      togglePhaseInvert,
      trimSession,
      updateDspConfig,
      waveformZoom,
    ]
  );

  return <StudioContext.Provider value={value}>{children}</StudioContext.Provider>;
}

export function useStudio(): StudioContextValue {
  const ctx = useContext(StudioContext);
  if (!ctx) {
    throw new Error('useStudio must be used inside StudioProvider');
  }
  return ctx;
}
