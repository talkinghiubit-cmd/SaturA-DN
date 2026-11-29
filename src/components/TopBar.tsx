import { Info, Settings } from 'lucide-react';
import { useStudio } from '../stores/studioStore';
import type { ThemeMode } from '../types/audio';

export function TopBar() {
  const {
    themeMode,
    setThemeMode,
    setActivePage,
    setAboutOpen,
    globalState,
    bufferSize,
    snapshot,
  } = useStudio();

  const stateColor =
    globalState === 'RECORDING' || globalState === 'ERROR'
      ? 'var(--md-sys-color-error)'
      : globalState === 'PAUSED'
        ? 'var(--md-sys-color-warning)'
        : globalState === 'STANDBY'
          ? 'var(--md-sys-color-on-surface-variant)'
          : 'var(--md-sys-color-success)';

  return (
    <header className="saturn-topbar">
      <button
        type="button"
        onClick={() => setActivePage('dashboard')}
        className="topbar-brand"
      >
        <svg
          width="22"
          height="22"
          viewBox="0 0 24 24"
          fill="none"
          aria-hidden="true"
          style={{ color: 'var(--md-sys-color-primary)', flexShrink: 0 }}
        >
          <circle cx="12" cy="12" r="6" stroke="currentColor" strokeWidth="1.75" />
          <ellipse cx="12" cy="12" rx="10.5" ry="3.8" transform="rotate(-22 12 12)" stroke="#7FCFFF" strokeWidth="1.5" />
          <circle cx="12" cy="12" r="2" fill="currentColor" />
        </svg>
        <span>Saturn Pro Audio</span>
      </button>

      <div className="topbar-status-strip font-mono-tech" aria-label="Global system status">
        <span style={{ color: stateColor, fontWeight: 600 }}>{globalState}</span>
        <span aria-hidden="true">·</span>
        <span>{snapshot.activeLabel}</span>
        <span aria-hidden="true">·</span>
        <span>
          {(snapshot.actualSampleRate / 1000).toFixed(1)} kHz · {snapshot.bitDepth}
        </span>
        <span aria-hidden="true">·</span>
        <span>
          {bufferSize} smp ({snapshot.telemetry.latencyMs > 0 ? `${snapshot.telemetry.latencyMs.toFixed(1)} ms` : '--'})
        </span>
      </div>

      <div className="topbar-actions">
        <div
          className={`rec-indicator font-mono-tech ${globalState === 'RECORDING' ? 'is-active' : ''}`}
          aria-label={`Recording indicator ${globalState === 'RECORDING' ? 'active' : 'standby'}`}
        >
          <span className="rec-led" aria-hidden="true" />
          <span>REC</span>
        </div>

        <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12 }}>
          <span className="sr-only">Theme mode</span>
          <select
            aria-label="Theme selector"
            value={themeMode}
            onChange={(e) => setThemeMode(e.target.value as ThemeMode)}
            className="console-select"
            style={{ width: 96, height: 32 }}
          >
            <option value="dark">Dark</option>
            <option value="light">Light</option>
            <option value="system">System</option>
          </select>
        </label>

        <md-outlined-button
          onClick={() => setActivePage('settings')}
          aria-label="Configuration"
          style={{ height: 32 }}
        >
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <Settings size={14} aria-hidden="true" />
            <span>Config</span>
          </span>
        </md-outlined-button>

        <md-filled-tonal-button
          onClick={() => setAboutOpen(true)}
          aria-label="About Saturn Pro Audio"
          style={{ height: 32 }}
        >
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <Info size={14} aria-hidden="true" />
            <span>About</span>
          </span>
        </md-filled-tonal-button>
      </div>
    </header>
  );
}
