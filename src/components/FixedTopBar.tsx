import {
  Cpu,
  FileAudio,
  Info,
  Mic,
  Moon,
  Pause,
  Play,
  Power,
  Settings,
  Square,
  Sun,
} from 'lucide-react';
import { useStudio } from '../stores/studioStore';
import type { NavPage } from '../types/audio';

function formatTimer(sec: number): string {
  const mins = Math.floor(sec / 60);
  const rem = sec % 60;
  return `${String(mins).padStart(2, '0')}:${rem.toFixed(1).padStart(4, '0')}`;
}

const MODES: Array<{ id: NavPage; label: string; icon: React.ComponentType<{ size?: number }> }> = [
  { id: 'settings', label: 'Settings', icon: Settings },
  { id: 'recording', label: 'Recording', icon: Mic },
  { id: 'editing', label: 'Playback & Editing', icon: FileAudio },
];

export function FixedTopBar() {
  const {
    activePage,
    setActivePage,
    consoleEnabled,
    toggleConsolePower,
    cpuMode,
    setCpuMode,
    optimizeRam,
    snapshot,
    recordingState,
    elapsedSec,
    startRecording,
    pauseRecording,
    stopRecording,
    sessions,
    selectedSessionId,
    playingSessionId,
    playSessionTrack,
    stopPlayback,
    auditionLiveDsp,
    resolvedTheme,
    setThemeMode,
    setAboutOpen,
  } = useStudio();

  const isRec = recordingState === 'RECORDING';
  const isPaused = recordingState === 'PAUSED';
  const isPlaying = playingSessionId !== null;
  const activeSession = sessions.find((s) => s.id === selectedSessionId) ?? sessions[0] ?? null;

  const handleGlobalPlay = () => {
    if (isPlaying) {
      stopPlayback();
      return;
    }
    if (!activeSession) {
      setActivePage('editing');
      return;
    }
    playSessionTrack(activeSession, activeSession.hasProcessedTrack ? 'processed' : 'raw', {
      useLiveDsp: activePage === 'editing' ? auditionLiveDsp : false,
    });
  };

  const handleGlobalRecord = async () => {
    if (isRec) {
      stopRecording();
      return;
    }
    if (!consoleEnabled && snapshot.inputKind === 'none') {
      await toggleConsolePower();
    }
    startRecording();
  };

  return (
    <header className="proear-topbar" role="banner" aria-label="Pro-Ear Saturn Edition Fixed Console Bar">
      {/* Zone 1: Brand + 3-Mode Switcher */}
      <div className="topbar-zone topbar-zone-left">
        <button
          type="button"
          onClick={() => setAboutOpen(true)}
          className="topbar-brand"
          aria-label="About Pro-Ear Saturn Edition v1.0.1"
        >
          <svg width="24" height="24" viewBox="0 0 28 28" aria-hidden="true">
            <circle cx="14" cy="14" r="6.2" fill="var(--md-sys-color-primary)" />
            <ellipse
              cx="14"
              cy="14"
              rx="12.2"
              ry="4.2"
              transform="rotate(-24 14 14)"
              fill="none"
              stroke="var(--md-sys-color-accent)"
              strokeWidth="1.9"
            />
          </svg>
          <span className="brand-title-wrap">
            <span className="brand-name">Pro-Ear Saturn Edition</span>
            <span className="brand-version font-mono-tech">v1.0.1</span>
          </span>
        </button>

        <nav className="mode-switcher" aria-label="Console Modes">
          {MODES.map((m) => {
            const Icon = m.icon;
            const active = activePage === m.id;
            return (
              <button
                key={m.id}
                type="button"
                aria-current={active ? 'page' : undefined}
                onClick={() => setActivePage(m.id)}
                className={`mode-tab-btn ${active ? 'is-active' : ''}`}
              >
                <Icon size={14} aria-hidden="true" />
                <span>{m.label}</span>
              </button>
            );
          })}
        </nav>
      </div>

      {/* Zone 2: Persistent Transport Controls */}
      <div className="topbar-zone topbar-zone-center" role="group" aria-label="Master Transport Controls">
        <div className="transport-strip">
          <button
            type="button"
            aria-label={isRec ? 'Stop Recording' : 'Record'}
            onClick={handleGlobalRecord}
            className={`transport-btn ${isRec ? 'is-record-active' : 'is-record'}`}
            style={{ height: 28, padding: '0 8px', fontSize: 11 }}
          >
            <span
              aria-hidden="true"
              style={{
                width: 7,
                height: 7,
                borderRadius: '50%',
                background: isRec ? '#fff' : 'currentColor',
                display: 'inline-block',
              }}
            />
            <span>{isRec ? 'REC' : 'Record'}</span>
          </button>

          <button
            type="button"
            aria-label={isPaused ? 'Resume Recording' : 'Pause Recording'}
            disabled={recordingState === 'IDLE'}
            onClick={pauseRecording}
            className={`transport-btn ${isPaused ? 'is-warning' : ''}`}
            style={{ height: 28, padding: '0 7px', fontSize: 11 }}
          >
            <Pause size={11} aria-hidden="true" />
            <span>{isPaused ? 'Resume' : 'Pause'}</span>
          </button>

          <button
            type="button"
            aria-label="Stop Transport"
            disabled={recordingState === 'IDLE' && !isPlaying}
            onClick={() => {
              if (recordingState !== 'IDLE') stopRecording();
              if (isPlaying) stopPlayback();
            }}
            className="transport-btn"
            style={{ height: 28, padding: '0 7px', fontSize: 11 }}
          >
            <Square size={10} aria-hidden="true" />
            <span>Stop</span>
          </button>

          <button
            type="button"
            aria-label={isPlaying ? 'Stop Playback' : 'Play Selected Take'}
            disabled={!activeSession && !isPlaying}
            onClick={handleGlobalPlay}
            className={`transport-btn ${isPlaying ? 'is-active' : ''}`}
            style={{ height: 28, padding: '0 8px', fontSize: 11 }}
          >
            {isPlaying ? <Square size={10} aria-hidden="true" /> : <Play size={11} aria-hidden="true" />}
            <span>{isPlaying ? 'Playing' : 'Play'}</span>
          </button>

          <div className="transport-clock font-mono-tech" aria-label="Transport Timer">
            <span>{formatTimer(elapsedSec)}</span>
            <span
              style={{
                fontSize: 9.5,
                fontWeight: 700,
                color: isRec
                  ? 'var(--md-sys-color-error)'
                  : isPaused
                    ? 'var(--md-sys-color-warning)'
                    : isPlaying
                      ? 'var(--md-sys-color-success)'
                      : 'var(--md-sys-color-on-surface-variant)',
              }}
            >
              {isRec ? 'REC' : isPaused ? 'PAUSE' : isPlaying ? 'PLAY' : consoleEnabled ? 'ARMED' : 'IDLE'}
            </span>
          </div>
        </div>
      </div>

      {/* Zone 3: CPU Usage Controls & Master Console ON/OFF */}
      <div className="topbar-zone topbar-zone-right">
        <div className="cpu-control-cluster" role="group" aria-label="CPU Usage Controls">
          <div className="cpu-readout font-mono-tech" title="Audio thread processing load">
            <Cpu size={12} style={{ color: snapshot.telemetry.cpuPercent > 65 ? 'var(--md-sys-color-warning)' : 'var(--md-sys-color-accent)' }} aria-hidden="true" />
            <span>CPU {snapshot.telemetry.cpuPercent.toFixed(1)}%</span>
          </div>
          <button
            type="button"
            aria-label="Toggle CPU Power Mode"
            aria-pressed={cpuMode === 'eco'}
            onClick={() => setCpuMode(cpuMode === 'eco' ? 'performance' : 'eco')}
            className={`transport-btn font-mono-tech ${cpuMode === 'eco' ? 'is-active' : ''}`}
            style={{ height: 26, padding: '0 7px', fontSize: 10 }}
            title="Switch between High-Performance and Eco CPU / Compact Buffer Pool"
          >
            {cpuMode === 'eco' ? 'ECO' : 'HI-PERF'}
          </button>
          <button
            type="button"
            aria-label="Optimize RAM & Buffers"
            onClick={() => optimizeRam()}
            className="transport-btn font-mono-tech"
            style={{ height: 26, padding: '0 6px', fontSize: 10 }}
            title="Compact audio ring buffers and reclaim unused memory"
          >
            OPT
          </button>
        </div>

        <button
          type="button"
          aria-label={`Switch to ${resolvedTheme === 'dark' ? 'light' : 'dark'} theme`}
          onClick={() => setThemeMode(resolvedTheme === 'dark' ? 'light' : 'dark')}
          className="transport-btn"
          style={{ width: 28, height: 28, padding: 0, justifyContent: 'center' }}
          title="Toggle Dark / Light theme"
        >
          {resolvedTheme === 'dark' ? <Sun size={13} /> : <Moon size={13} />}
        </button>

        <button
          type="button"
          aria-label="About Pro-Ear Saturn Edition"
          onClick={() => setAboutOpen(true)}
          className="transport-btn"
          style={{ width: 28, height: 28, padding: 0, justifyContent: 'center' }}
          title="About Pro-Ear Saturn Edition v1.0.1"
        >
          <Info size={13} />
        </button>

        <button
          type="button"
          aria-label="Console Master Power"
          aria-pressed={consoleEnabled}
          onClick={toggleConsolePower}
          data-testid="console-power-btn"
          className={`console-power-btn ${consoleEnabled ? 'is-on' : 'is-off'}`}
        >
          <Power size={13} aria-hidden="true" />
          <span>{consoleEnabled ? 'Console ON' : 'Console OFF'}</span>
        </button>
      </div>
    </header>
  );
}
