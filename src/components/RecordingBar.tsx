import { Circle, Headphones, Pause, ShieldOff, Square } from 'lucide-react';
import { useStudio } from '../stores/studioStore';
import type { ExportFormat } from '../types/audio';

function formatElapsed(sec: number): string {
  const mins = Math.floor(sec / 60);
  const rem = sec % 60;
  return `${String(mins).padStart(2, '0')}:${rem.toFixed(1).padStart(4, '0')}`;
}

export function RecordingBar() {
  const {
    recordingState,
    globalState,
    lastError,
    snapshot,
    dspConfig,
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
  } = useStudio();

  const isRec = recordingState === 'RECORDING';
  const isPaused = recordingState === 'PAUSED';
  const isActive = isRec || isPaused;
  const hasInput = snapshot.inputKind !== 'none';
  const layoutLabel =
    dspConfig.channelLayout === 'stereo'
      ? 'STEREO'
      : dspConfig.channelLayout === 'mono-sum'
        ? 'MONO L+R'
        : dspConfig.channelLayout === 'mono-left'
          ? 'MONO L'
          : 'MONO R';

  return (
    <section aria-label="Recording Transport Controls" className="transport-bar">
      <div className="transport-controls">
        <button
          type="button"
          onClick={startRecording}
          disabled={isActive || !hasInput}
          title={!hasInput ? 'Connect microphone or load an audio file first' : 'Start dual-track recording'}
          className={`transport-btn ${isRec ? 'is-record-active' : 'is-record'}`}
        >
          <Circle size={12} fill="currentColor" aria-hidden="true" />
          <span>Record</span>
        </button>

        <button
          type="button"
          onClick={pauseRecording}
          disabled={!isActive}
          className={`transport-btn ${isPaused ? 'is-warning' : ''}`}
        >
          <Pause size={13} aria-hidden="true" />
          <span>{isPaused ? 'Resume' : 'Pause'}</span>
        </button>

        <button
          type="button"
          onClick={stopRecording}
          disabled={!isActive}
          className="transport-btn"
        >
          <Square size={12} fill="currentColor" aria-hidden="true" />
          <span>Stop</span>
        </button>

        <button
          type="button"
          aria-pressed={monitorEnabled}
          onClick={toggleMonitor}
          className={`transport-btn ${monitorEnabled ? 'is-active' : ''}`}
        >
          <Headphones size={13} aria-hidden="true" />
          <span>Monitor</span>
        </button>

        <button
          type="button"
          aria-pressed={bypassDsp}
          onClick={toggleBypassDsp}
          className={`transport-btn ${bypassDsp ? 'is-warning' : ''}`}
        >
          <ShieldOff size={13} aria-hidden="true" />
          <span>Bypass DSP</span>
        </button>

        <input
          type="text"
          aria-label="Take name"
          placeholder="Take name (optional)"
          value={takeNameInput}
          onChange={(e) => setTakeNameInput(e.target.value)}
          className="console-input"
          style={{ width: 160, height: 34 }}
        />

        {lastError && (
          <span role="alert" style={{ fontSize: 12, color: 'var(--md-sys-color-error)' }}>
            {lastError}
          </span>
        )}
      </div>

      <div className="transport-readouts font-mono-tech">
        <div>
          <span className="telemetry-label" style={{ marginRight: 6 }}>Route</span>
          <span className="telemetry-value" style={{ color: 'var(--md-sys-color-accent)' }}>
            {layoutLabel}
            {dspConfig.phaseInvert ? ' · ø180°' : ''}
          </span>
        </div>

        <div>
          <span className="telemetry-label" style={{ marginRight: 6 }}>Duration</span>
          <span className="telemetry-value" data-testid="recording-duration">
            {formatElapsed(elapsedSec)}
          </span>
        </div>

        <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          <span className="telemetry-label">Format</span>
          <select
            aria-label="Recording Format"
            value={recordingFormat}
            onChange={(e) => setRecordingFormat(e.target.value as ExportFormat)}
            className="console-select font-mono-tech"
            style={{ width: 76, height: 28, fontSize: 11 }}
          >
            <option value="WAV">WAV</option>
            <option value="FLAC">FLAC</option>
            <option value="OPUS">OPUS</option>
          </select>
        </label>

        <div>
          <span className="telemetry-label" style={{ marginRight: 6 }}>Status</span>
          <span
            className="telemetry-value"
            style={{
              color:
                globalState === 'RECORDING' || globalState === 'ERROR'
                  ? 'var(--md-sys-color-error)'
                  : globalState === 'PAUSED'
                    ? 'var(--md-sys-color-warning)'
                    : globalState === 'STANDBY'
                      ? 'var(--md-sys-color-on-surface-variant)'
                      : 'var(--md-sys-color-success)',
            }}
          >
            {globalState}
          </span>
        </div>
      </div>
    </section>
  );
}
