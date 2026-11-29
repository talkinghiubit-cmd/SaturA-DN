import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  encodeFlacVerbatim,
  encodeOpusWebm,
  encodeWav,
  estimateExportSizeKb,
} from '../dsp/exporter';
import { measurePeakAndRmsDb } from '../dsp/pipeline';
import {
  BUILT_IN_PRESETS,
  DEFAULT_DSP_CONFIG,
  applyPresetToDspConfig,
  buildUserPreset,
  isDspConfigMatchingPreset,
  mergeBuiltInAndUserPresets,
} from '../dsp/presets';
import { StudioAudioEngine, type EngineSnapshot } from '../services/audioEngine';
import { AsioBridgeClient, DEFAULT_ASIO_BRIDGE_URL } from '../services/asioBridge';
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
  AsioChannelMode,
  AsioDriverInfo,
  AudioDriverMode,
  AudioInputDeviceInfo,
  BitDepthOption,
  ColormapType,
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
  themeMode: ThemeMode;
  setThemeMode: (mode: ThemeMode) => void;
  resolvedTheme: 'dark' | 'light';
  aboutOpen: boolean;
  setAboutOpen: (open: boolean) => void;
  engine: StudioAudioEngine;
  snapshot: EngineSnapshot;
  globalState: GlobalEngineState;
  lastError: string | null;

  // Real Audio Input Devices, Driver Backend & File Input
  driverMode: AudioDriverMode;
  setDriverMode: (mode: AudioDriverMode) => void;
  asioBridgeUrl: string;
  setAsioBridgeUrl: (url: string) => void;
  asioStatus: AsioBridgeStatus;
  asioMessage: string;
  asioDrivers: AsioDriverInfo[];
  selectedAsioDriverId: string;
  setSelectedAsioDriverId: (driverId: string) => void;
  asioChannelMode: AsioChannelMode;
  setAsioChannelMode: (mode: AsioChannelMode) => void;
  asioAutoReconnect: boolean;
  setAsioAutoReconnect: (enabled: boolean) => void;
  rescanAsioDrivers: () => void;
  connectAsioBridge: () => Promise<void>;
  disconnectAsioBridge: () => void;
  rawCaptureMode: boolean;
  setRawCaptureMode: (enabled: boolean) => void;
  resetClipCounter: () => void;
  captureNoisePrint: () => void;
  clearNoisePrint: () => void;
  devices: AudioInputDeviceInfo[];
  selectedDeviceId: string;
  setSelectedDeviceId: (id: string) => void;
  refreshDevices: () => Promise<void>;
  connectMicrophone: () => Promise<void>;
  loadAudioFile: (file: File) => Promise<void>;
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
  resetDspDefaults: () => void;
  dspProfiles: DspProfileInfo[];
  presets: DspPreset[];
  activePresetId: string | null;
  activePreset: DspPreset | null;
  isPresetModified: boolean;
  savePreset: (name: string, description?: string) => Promise<{ ok: boolean; preset?: DspPreset; error?: string }>;
  loadPreset: (presetId: string) => boolean;
  deletePreset: (presetId: string) => Promise<void>;

  // Sessions, Events, Exports
  sessions: RecordingSession[];
  deleteSession: (id: string) => void;
  playSessionTrack: (session: RecordingSession, track: 'raw' | 'processed') => void;
  playingSessionId: string | null;
  stopPlayback: () => void;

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
  const [activePage, setActivePage] = useState<NavPage>('dashboard');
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
  const [asioMessage, setAsioMessage] = useState<string>(
    'Requires a local Steinberg ASIO 2.3.4 bridge daemon or Tauri desktop host.'
  );
  const [asioDrivers, setAsioDrivers] = useState<AsioDriverInfo[]>([]);
  const [selectedAsioDriverId, setSelectedAsioDriverIdState] = useState<string>('');
  const [asioChannelMode, setAsioChannelModeState] = useState<AsioChannelMode>('ch1');
  const [asioAutoReconnect, setAsioAutoReconnect] = useState<boolean>(true);
  const [rawCaptureMode, setRawCaptureModeState] = useState<boolean>(true);
  const [devices, setDevices] = useState<AudioInputDeviceInfo[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>('');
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
  const [events, setEvents] = useState<InternalEvent[]>([]);
  const [exportJobs, setExportJobs] = useState<ExportJob[]>([]);

  const [playingSessionId, setPlayingSessionId] = useState<string | null>(null);
  const playbackRef = useRef<{ ctx: AudioContext; source: AudioBufferSourceNode } | null>(null);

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

  // Enumerate real hardware audio input devices
  const refreshDevices = useCallback(async () => {
    const list = await engine.enumerateInputDevices();
    setDevices(list);
    if (list.length > 0 && !selectedDeviceId) {
      setSelectedDeviceId(list[0].deviceId);
    }
  }, [engine, selectedDeviceId]);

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
          deepFilterEnabled: false,
          rnnoiseEnabled: false,
          eqEnabled: false,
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
      setSnapshot({
        ...engine.snapshot,
        meters: { ...engine.snapshot.meters },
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
  }, [engine, recordingState]);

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
      }
      pushEvent(
        'DspConfigured',
        mode === 'asio'
          ? 'Driver backend switched to Steinberg ASIO 2.3.4 (Local Native Bridge)'
          : 'Driver backend switched to Web Audio API · Float32',
        'info'
      );
    },
    [engine, pushEvent]
  );

  const connectAsioBridge = useCallback(async () => {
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
            pushEvent('EngineError', message, 'warning');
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
            `Discovered ${discovered.length} Steinberg ASIO 2.3.4 driver${discovered.length === 1 ? '' : 's'}`,
            'info'
          );
        },
        onPcmFrame: (samples, hostInfo) => {
          engine.ingestExternalAsioFrame(
            samples,
            hostInfo?.driverName || 'Steinberg ASIO 2.3.4',
            hostInfo?.latencyMs,
            hostInfo?.sampleRate
          );
        },
      });
    }
    engine.disconnectInput();
    await asioBridgeRef.current.connect(
      asioBridgeUrl,
      sampleRate,
      bufferSize,
      selectedAsioDriverId || undefined,
      bitDepth,
      asioChannelMode
    );
  }, [asioBridgeUrl, asioChannelMode, bitDepth, bufferSize, engine, pushEvent, sampleRate, selectedAsioDriverId]);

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
        if (s.processedSamples) sessionCacheBytes += s.processedSamples.byteLength;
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

  const connectMicrophone = useCallback(async () => {
    setLastError(null);
    asioBridgeRef.current?.disconnect(true);
    const res = await engine.connectMicrophone(selectedDeviceId || undefined);
    setDevices(res.devices);
    if (!res.ok) {
      setLastError(res.error ?? 'Failed to open audio input');
    } else if (res.devices.length > 0 && !selectedDeviceId) {
      setSelectedDeviceId(res.devices[0].deviceId);
    }
  }, [engine, selectedDeviceId]);

  const loadAudioFile = useCallback(
    async (file: File) => {
      setLastError(null);
      asioBridgeRef.current?.disconnect(true);
      // Enable monitoring automatically when streaming an audio file so user hears real output
      engine.setMonitorEnabled(true);
      setMonitorEnabled(true);
      const res = await engine.playAudioFile(file);
      if (!res.ok) {
        setLastError(res.error ?? 'Failed to decode audio file');
      }
    },
    [engine]
  );

  const disconnectInput = useCallback(() => {
    asioBridgeRef.current?.disconnect(true);
    if (recordingState !== 'IDLE') {
      engine.stopRecording();
      setRecordingState('IDLE');
      setElapsedSec(0);
    }
    engine.disconnectInput();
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
        const next = { ...prev, ...patch };
        syncEngineDsp(next, bypassDsp);
        return next;
      });
    },
    [bypassDsp, syncEngineDsp]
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
      setLastError('Connect a microphone or load an audio file before recording.');
      return;
    }
    setLastError(null);
    engine.startRecording();
    setElapsedSec(0);
    setRecordingState('RECORDING');
    pushEvent(
      'RecordingStarted',
      `Dual-track capture started (${snapshot.actualSampleRate} Hz · ${recordingFormat})`,
      'success'
    );
  }, [engine, pushEvent, recordingFormat, snapshot.actualSampleRate, snapshot.inputKind]);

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
    const { rawSamples, processedSamples, durationSec, sampleRate: sr } = engine.stopRecording();
    setRecordingState('IDLE');
    setElapsedSec(0);

    if (rawSamples.length === 0) {
      pushEvent('RecordingStopped', 'Recording stopped with 0 captured samples', 'warning');
      return;
    }

    const stats = measurePeakAndRmsDb(processedSamples);
    const takeTitle = takeNameInput.trim() || `Take ${String(sessions.length + 1).padStart(2, '0')}`;

    const newSession: RecordingSession = {
      id: `sess-${Date.now()}`,
      name: takeTitle,
      createdAt: new Date().toISOString(),
      durationSec,
      sampleRate: sr,
      bufferSize,
      driverName: snapshot.inputKind === 'asio' ? 'Steinberg ASIO 2.3.4 (Native Bridge)' : 'Web Audio API (MediaDevices)',
      deviceName: snapshot.activeLabel,
      format: recordingFormat,
      hasRawTrack: true,
      hasProcessedTrack: true,
      dspConfig: { ...dspConfig },
      dspProfileName: dspConfig.deepFilterEnabled ? 'Spectral ERB + Wiener DSP' : 'Bypassed',
      quality: { ...engine.snapshot.quality },
      peakDb: Number(stats.peakDb.toFixed(1)),
      rmsDb: Number(stats.rmsDb.toFixed(1)),
      rawSamples,
      processedSamples,
    };

    setSessions((prev) => [newSession, ...prev]);
    saveSessionToDb(newSession);
    setTakeNameInput('');
    pushEvent('RecordingStopped', `Saved "${takeTitle}" (${durationSec}s · RAW + Processed)`, 'success');
  }, [
    bufferSize,
    dspConfig,
    engine,
    pushEvent,
    recordingFormat,
    recordingState,
    sessions.length,
    snapshot.activeLabel,
    snapshot.inputKind,
    takeNameInput,
  ]);

  const deleteSession = useCallback((id: string) => {
    setSessions((prev) => prev.filter((s) => s.id !== id));
    deleteSessionFromDb(id);
  }, []);

  const stopPlayback = useCallback(() => {
    if (playbackRef.current) {
      try {
        playbackRef.current.source.stop();
        playbackRef.current.ctx.close().catch(() => {});
      } catch {
        // ignore
      }
      playbackRef.current = null;
    }
    setPlayingSessionId(null);
  }, []);

  const playSessionTrack = useCallback(
    (session: RecordingSession, track: 'raw' | 'processed') => {
      stopPlayback();
      const samples = track === 'raw' ? session.rawSamples : session.processedSamples;
      if (!samples || samples.length === 0) return;

      try {
        const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        const ctx = new Ctx({ sampleRate: session.sampleRate });
        const audioBuf = ctx.createBuffer(1, samples.length, session.sampleRate);
        audioBuf.getChannelData(0).set(samples);
        const source = ctx.createBufferSource();
        source.buffer = audioBuf;
        source.connect(ctx.destination);
        source.onended = () => {
          setPlayingSessionId(null);
          ctx.close().catch(() => {});
          playbackRef.current = null;
        };
        source.start();
        playbackRef.current = { ctx, source };
        setPlayingSessionId(`${session.id}:${track}`);
      } catch {
        setPlayingSessionId(null);
      }
    },
    [stopPlayback]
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
      if (!samples || samples.length === 0) {
        setLastError('Selected session contains no PCM audio samples to export.');
        return;
      }

      pushEvent('ExportStarted', `Encoding "${session.name}" as ${format} (${track} · ${exportBitDepth})`, 'info');

      try {
        const safeSlug = session.name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
        let blob: Blob;
        let ext: string;

        if (format === 'WAV') {
          const bytes = encodeWav(samples, session.sampleRate, exportBitDepth);
          blob = new Blob([new Uint8Array(bytes)], { type: 'audio/wav' });
          ext = 'wav';
        } else if (format === 'FLAC') {
          const bytes = encodeFlacVerbatim(samples, session.sampleRate);
          blob = new Blob([new Uint8Array(bytes)], { type: 'audio/flac' });
          ext = 'flac';
        } else {
          const opus = await encodeOpusWebm(samples, session.sampleRate, opusBitrateKbps);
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
            estimateExportSizeKb(session.durationSec, session.sampleRate, format, exportBitDepth, opusBitrateKbps),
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
      themeMode,
      setThemeMode,
      resolvedTheme,
      aboutOpen,
      setAboutOpen,
      engine,
      snapshot,
      globalState,
      lastError,
      driverMode,
      setDriverMode,
      asioBridgeUrl,
      setAsioBridgeUrl,
      asioStatus,
      asioMessage,
      asioDrivers,
      selectedAsioDriverId,
      setSelectedAsioDriverId,
      asioChannelMode,
      setAsioChannelMode,
      asioAutoReconnect,
      setAsioAutoReconnect,
      rescanAsioDrivers,
      connectAsioBridge,
      disconnectAsioBridge,
      rawCaptureMode,
      setRawCaptureMode,
      resetClipCounter,
      captureNoisePrint,
      clearNoisePrint,
      devices,
      selectedDeviceId,
      setSelectedDeviceId,
      refreshDevices,
      connectMicrophone,
      loadAudioFile,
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
      deleteSession,
      playSessionTrack,
      playingSessionId,
      stopPlayback,
      events,
      exportJobs,
      runExport,
    }),
    [
      aboutOpen,
      activePage,
      activePreset,
      activePresetId,
      asioAutoReconnect,
      asioBridgeUrl,
      asioChannelMode,
      asioDrivers,
      asioMessage,
      asioStatus,
      bitDepth,
      bufferSize,
      bypassDsp,
      captureNoisePrint,
      clearNoisePrint,
      colormap,
      connectAsioBridge,
      connectMicrophone,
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
      fftSize,
      globalState,
      isPresetModified,
      lastError,
      lastRamReport,
      loadAudioFile,
      loadPreset,
      lowRamMode,
      monitorEnabled,
      optimizeRam,
      opusBitrateKbps,
      pauseRecording,
      peakHoldEnabled,
      playSessionTrack,
      playingSessionId,
      presets,
      rawCaptureMode,
      recordingFormat,
      recordingState,
      refreshDevices,
      rescanAsioDrivers,
      resetClipCounter,
      resetDspDefaults,
      resolvedTheme,
      runExport,
      sampleRate,
      savePreset,
      selectedAsioDriverId,
      selectedDeviceId,
      sessions,
      setAsioChannelMode,
      setBitDepth,
      setBufferSize,
      setDriverMode,
      setFftSize,
      setLowRamMode,
      setRawCaptureMode,
      setSampleRate,
      setSelectedAsioDriverId,
      showInvertedOverlay,
      showRawOverlay,
      snapshot,
      startRecording,
      stopPlayback,
      stopRecording,
      takeNameInput,
      themeMode,
      timeScaleMs,
      toggleBypassDsp,
      toggleMonitor,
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
