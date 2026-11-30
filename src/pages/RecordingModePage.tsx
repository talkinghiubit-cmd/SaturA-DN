import { useEffect, useRef } from 'react';
import { ArrowRight, Download, Mic, RotateCcw } from 'lucide-react';
import { ConsoleVerticalFader } from '../components/ConsoleVerticalFader';
import { DIGITAL_TRIM_MAX_DB, DIGITAL_TRIM_MIN_DB, DIGITAL_TRIM_STEP_DB, clampDigitalTrimDb, dbToLinearGain } from '../dsp/gainKnob';
import { useStudio } from '../stores/studioStore';

function formatSignedDb(val: number): string {
  const rounded = Math.round(val * 10) / 10;
  return `${rounded > 0 ? '+' : ''}${rounded.toFixed(1)} dB`;
}

function RawCaptureScope() {
  const { engine, snapshot, resolvedTheme, consoleEnabled } = useStudio();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    let rafId = 0;
    const render = () => {
      const canvas = canvasRef.current;
      if (canvas) {
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const rect = canvas.getBoundingClientRect();
        const width = Math.max(280, Math.floor(rect.width));
        const height = Math.max(150, Math.floor(rect.height));

        if (canvas.width !== Math.floor(width * dpr) || canvas.height !== Math.floor(height * dpr)) {
          canvas.width = Math.floor(width * dpr);
          canvas.height = Math.floor(height * dpr);
        }

        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.save();
          ctx.scale(dpr, dpr);

          ctx.fillStyle = resolvedTheme === 'dark' ? '#0B0C0D' : '#111317';
          ctx.fillRect(0, 0, width, height);

          ctx.strokeStyle = 'rgba(255, 255, 255, 0.06)';
          ctx.lineWidth = 1;
          for (const g of [-0.75, -0.5, -0.25, 0.25, 0.5, 0.75]) {
            const y = height / 2 - g * (height * 0.44);
            ctx.beginPath();
            ctx.moveTo(0, y);
            ctx.lineTo(width, y);
            ctx.stroke();
          }

          ctx.strokeStyle = 'rgba(168, 199, 250, 0.25)';
          ctx.beginPath();
          ctx.moveTo(0, height / 2);
          ctx.lineTo(width, height / 2);
          ctx.stroke();

          if (snapshot.inputKind !== 'none') {
            const windowSamples = Math.min(2048, engine.waveformHistoryRaw.length);
            const raw = engine.readOrderedHistory(engine.waveformHistoryRaw, windowSamples);

            ctx.strokeStyle = '#00C853';
            ctx.lineWidth = 1.65;
            ctx.beginPath();
            for (let x = 0; x < width; x++) {
              const idx = Math.floor((x / width) * raw.length);
              const y = height / 2 - raw[idx] * (height * 0.44);
              if (x === 0) ctx.moveTo(x, y);
              else ctx.lineTo(x, y);
            }
            ctx.stroke();
          }

          ctx.fillStyle = '#9AA0A6';
          ctx.font = '10px "IBM Plex Mono", monospace';
          ctx.fillText('0 dBFS', 8, 14);
          ctx.fillText('0.0', 8, height / 2 - 4);
          ctx.fillText('RAW PASS-THROUGH', width - 118, 14);

          ctx.restore();
        }
      }
      rafId = window.requestAnimationFrame(render);
    };

    rafId = window.requestAnimationFrame(render);
    return () => window.cancelAnimationFrame(rafId);
  }, [consoleEnabled, engine, resolvedTheme, snapshot.inputKind]);

  return (
    <div className="canvas-well" style={{ minHeight: 196, borderRadius: 6, overflow: 'hidden', border: '1px solid var(--md-sys-color-outline)' }}>
      <canvas ref={canvasRef} data-testid="raw-capture-scope" style={{ width: '100%', height: '100%', display: 'block' }} />
      {snapshot.inputKind === 'none' && (
        <div
          style={{
            position: 'absolute',
            inset: 0,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '0 14px',
            pointerEvents: 'none',
          }}
        >
          <div
            style={{
              padding: '7px 14px',
              borderRadius: 6,
              border: '1px solid rgba(168, 199, 250, 0.25)',
              background: 'rgba(14, 15, 17, 0.9)',
              fontSize: 12,
              textAlign: 'center',
              color: '#C4C7C5',
            }}
          >
            Console Standby · Turn Console ON in the top bar to arm microphone for raw .WAV capture
          </div>
        </div>
      )}
    </div>
  );
}

export function RecordingModePage() {
  const {
    snapshot,
    consoleEnabled,
    toggleConsolePower,
    dspConfig,
    updateDspConfig,
    togglePhaseInvert,
    resetClipCounter,
    takeNameInput,
    setTakeNameInput,
    bitDepth,
    recordingState,
    startRecording,
    stopRecording,
    monitorEnabled,
    toggleMonitor,
    monitorFaderDb,
    setMonitorFaderDb,
    engine,
    sessions,
    setSelectedSessionId,
    setActivePage,
    runExport,
    lastError,
    clearError,
  } = useStudio();

  const { preamp, meters } = snapshot;
  const isStereo = dspConfig.channelLayout === 'stereo';
  const recentRawTakes = sessions.slice(0, 3);
  const clipLevel = preamp.clipLatched || preamp.clipActive ? 'is-clip' : (preamp.peakDb ?? -60) > -6 ? 'is-hot' : snapshot.inputKind !== 'none' ? 'is-signal' : '';

  return (
    <div className="mode-page-container">
      {lastError && (
        <div
          role="alert"
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 10,
            padding: '9px 14px',
            borderRadius: 8,
            border: '1px solid rgba(244, 67, 54, 0.5)',
            background: 'rgba(244, 67, 54, 0.12)',
            color: 'var(--md-sys-color-error)',
            fontSize: 12,
          }}
        >
          <span>{lastError}</span>
          <button type="button" onClick={clearError} className="transport-btn" style={{ height: 24, padding: '0 8px', fontSize: 11 }}>
            Dismiss
          </button>
        </div>
      )}

      <div className="recording-studio-grid">
        {/* Left / Center: Zero-Restoration Raw Capture Deck */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12, minWidth: 0 }}>
          {/* Capture Header & Quick Take Arming */}
          <section className="console-panel" aria-label="Raw WAV Recording Deck">
            <div className="panel-header" style={{ flexWrap: 'wrap', gap: 8 }}>
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                <Mic size={15} style={{ color: recordingState === 'RECORDING' ? 'var(--md-sys-color-error)' : 'var(--md-sys-color-success)' }} aria-hidden="true" />
                <div>
                  <h1 className="panel-title">Raw Direct .WAV Capture</h1>
                  <span className="panel-meta font-mono-tech">
                    {(snapshot.actualSampleRate / 1000).toFixed(1)} kHz · {bitDepth === '32f' ? '32f Float' : bitDepth === '24bit' ? '24-bit' : '16-bit'} .WAV · No Live DSP Restoration
                  </span>
                </div>
              </div>

              <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <span className="font-mono-tech" style={{ fontSize: 11, color: 'var(--md-sys-color-on-surface-variant)' }}>
                  {snapshot.activeLabel}
                </span>
                {!consoleEnabled && (
                  <button
                    type="button"
                    onClick={toggleConsolePower}
                    className="transport-btn is-primary"
                    style={{ height: 28, padding: '0 11px', fontSize: 11 }}
                  >
                    Arm Input (Console ON)
                  </button>
                )}
              </div>
            </div>

            <div className="console-panel-padded" style={{ gap: 12 }}>
              <RawCaptureScope />

              {/* Take Name & Direct Record Action */}
              <div className="raw-take-row">
                <div style={{ flex: 1, minWidth: 180 }}>
                  <label htmlFor="raw-take-name" className="rack-field-label" style={{ display: 'block', marginBottom: 4 }}>
                    Take Name (saved directly as uncompressed .WAV)
                  </label>
                  <input
                    id="raw-take-name"
                    type="text"
                    placeholder={`Take ${String(sessions.length + 1).padStart(2, '0')}`}
                    value={takeNameInput}
                    onChange={(e) => setTakeNameInput(e.target.value)}
                    className="console-input"
                  />
                </div>

                <button
                  type="button"
                  onClick={() => (recordingState === 'RECORDING' ? stopRecording() : startRecording())}
                  className={`transport-btn ${recordingState === 'RECORDING' ? 'is-record-active' : 'is-record'}`}
                  style={{ height: 36, padding: '0 18px', fontSize: 12.5, alignSelf: 'end' }}
                >
                  {recordingState === 'RECORDING' ? 'Stop & Save RAW .WAV' : 'Start Raw .WAV Record'}
                </button>
              </div>
            </div>
          </section>

          {/* Basic Hardware Tools: Input Trim, Polarity ø, Clip Guard */}
          <section className="console-panel" aria-label="Basic Input Trim Controls">
            <div className="panel-header">
              <div>
                <h2 className="panel-title">Input Trim &amp; Polarity</h2>
                <span className="panel-meta">Essential clean gain staging before raw disk capture</span>
              </div>

              <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <button
                  type="button"
                  aria-label="Toggle Phase Invert"
                  aria-pressed={dspConfig.phaseInvert}
                  onClick={togglePhaseInvert}
                  className={`transport-btn ${dspConfig.phaseInvert ? 'is-invert' : ''}`}
                  style={{ height: 26, padding: '0 10px', fontSize: 11 }}
                >
                  ø {dspConfig.phaseInvert ? 'INVERTED' : 'Normal'}
                </button>

                <button
                  type="button"
                  aria-label="Reset Input Clip Indicator"
                  onClick={resetClipCounter}
                  className={`preamp-clip-led ${clipLevel}`}
                  style={{ width: 'auto', height: 26, padding: '0 10px' }}
                  title="Click to reset clip latch"
                >
                  <span className="preamp-clip-bulb" aria-hidden="true" />
                  <span className="font-mono-tech">{preamp.clipLatched ? 'CLIP' : 'SAFE'}</span>
                </button>
              </div>
            </div>

            <div className="console-panel-padded" style={{ gap: 10 }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
                <span style={{ fontSize: 12.5, fontWeight: 600 }}>Input Trim Gain (-24 to +24 dB)</span>
                <span
                  data-testid="recording-trim-value"
                  className="font-mono-tech"
                  style={{
                    fontSize: 13,
                    fontWeight: 700,
                    color:
                      dspConfig.digitalTrimDb > 12
                        ? 'var(--md-sys-color-error)'
                        : Math.abs(dspConfig.digitalTrimDb) >= 0.05
                          ? 'var(--md-sys-color-warning)'
                          : 'var(--md-sys-color-primary)',
                  }}
                >
                  {formatSignedDb(dspConfig.digitalTrimDb)} ({dbToLinearGain(dspConfig.digitalTrimDb).toFixed(2)}x)
                </span>
              </div>

              <input
                type="range"
                aria-label="Recording Input Trim dB"
                min={DIGITAL_TRIM_MIN_DB * 10}
                max={DIGITAL_TRIM_MAX_DB * 10}
                step={DIGITAL_TRIM_STEP_DB * 10}
                value={Math.round(dspConfig.digitalTrimDb * 10)}
                onChange={(e) => updateDspConfig({ digitalTrimDb: clampDigitalTrimDb(Number(e.target.value) / 10) })}
                style={{ width: '100%', accentColor: 'var(--md-sys-color-primary)' }}
              />

              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                <div style={{ display: 'inline-flex', gap: 6 }}>
                  {[-12, -6, 0, 6, 12].map((stepDb) => (
                    <button
                      key={stepDb}
                      type="button"
                      onClick={() => updateDspConfig({ digitalTrimDb: stepDb })}
                      className={`transport-btn font-mono-tech ${Math.abs(dspConfig.digitalTrimDb - stepDb) < 0.1 ? 'is-active' : ''}`}
                      style={{ height: 26, padding: '0 9px', fontSize: 11 }}
                    >
                      {stepDb === 0 ? (
                        <>
                          <RotateCcw size={11} aria-hidden="true" />
                          <span>0 dB</span>
                        </>
                      ) : (
                        `${stepDb > 0 ? '+' : ''}${stepDb} dB`
                      )}
                    </button>
                  ))}
                </div>

                <span className="font-mono-tech" style={{ fontSize: 11, color: 'var(--md-sys-color-on-surface-variant)' }}>
                  RMS {meters.inputDb.toFixed(1)} dBFS · PK {meters.inputPeakDb.toFixed(1)} dBFS
                </span>
              </div>
            </div>
          </section>

          {/* Recent Raw Captures Strip */}
          {recentRawTakes.length > 0 && (
            <section className="console-panel" aria-label="Recent Raw WAV Takes">
              <div className="panel-header" style={{ padding: '8px 14px' }}>
                <h2 className="panel-title">Recent Captures</h2>
                <button
                  type="button"
                  onClick={() => setActivePage('editing')}
                  className="transport-btn is-active"
                  style={{ height: 26, padding: '0 10px', fontSize: 11 }}
                >
                  <span>Open Playback &amp; Editing</span>
                  <ArrowRight size={12} aria-hidden="true" />
                </button>
              </div>
              <div style={{ padding: '8px 14px', display: 'flex', flexDirection: 'column', gap: 6 }}>
                {recentRawTakes.map((s) => (
                  <div key={s.id} className="rack-readout-box" style={{ padding: '6px 10px' }}>
                    <div style={{ minWidth: 0 }}>
                      <strong style={{ fontSize: 12.5 }}>{s.name}</strong>
                      <span className="font-mono-tech" style={{ marginLeft: 10, fontSize: 11, color: 'var(--md-sys-color-on-surface-variant)' }}>
                        {s.durationSec.toFixed(2)}s · {(s.sampleRate / 1000).toFixed(1)} kHz · {s.peakDb.toFixed(1)} dBFS
                      </span>
                    </div>
                    <div style={{ display: 'inline-flex', gap: 6 }}>
                      <button
                        type="button"
                        onClick={() => runExport(s.id, 'WAV', 'RAW', bitDepth)}
                        className="transport-btn"
                        style={{ height: 26, padding: '0 9px', fontSize: 11 }}
                      >
                        <Download size={11} aria-hidden="true" />
                        <span>.WAV</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedSessionId(s.id);
                          setActivePage('editing');
                        }}
                        className="transport-btn is-active"
                        style={{ height: 26, padding: '0 9px', fontSize: 11 }}
                      >
                        Edit
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>

        {/* Right Hardware Console Strip: Vertical Stereo/Mono Meter + Vertical SSL/AVID Fader */}
        <ConsoleVerticalFader
          faderDb={monitorFaderDb}
          onFaderChange={setMonitorFaderDb}
          monitorEnabled={monitorEnabled}
          onToggleMonitor={toggleMonitor}
          inputLeftDb={meters.inputLeftDb ?? meters.inputDb}
          inputRightDb={meters.inputRightDb ?? meters.inputDb}
          inputLeftPeakDb={meters.inputLeftPeakDb ?? meters.inputPeakDb}
          inputRightPeakDb={meters.inputRightPeakDb ?? meters.inputPeakDb}
          isStereo={isStereo}
          onResetPeaks={() => engine.resetPeakHold()}
        />
      </div>
    </div>
  );
}
