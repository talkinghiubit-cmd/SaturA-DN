import { formatBytesCompact } from '../dsp/memoryOptimizer';
import { useStudio } from '../stores/studioStore';

export function TelemetryPage() {
  const { snapshot, events, engine, lowRamMode, setLowRamMode, optimizeRam, lastRamReport } = useStudio();
  const { telemetry, quality } = snapshot;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div className="cards-grid-3">
        <section className="console-panel console-panel-padded" aria-label="Audio Timing Telemetry">
          <h2 className="panel-title">Web Audio &amp; Ring Buffer</h2>
          <div className="rack-readout-box font-mono-tech">
            <span className="rack-field-label">AudioContext Latency</span>
            <span style={{ color: 'var(--md-sys-color-accent)', fontWeight: 600 }}>
              {telemetry.latencyMs > 0 ? `${telemetry.latencyMs.toFixed(2)} ms` : '--'}
            </span>
          </div>
          <div className="rack-readout-box font-mono-tech">
            <span className="rack-field-label">Ring Buffer Fill</span>
            <span>{telemetry.bufferFillPercent}%</span>
          </div>
          <div className="rack-readout-box font-mono-tech">
            <span className="rack-field-label">XRuns (Over / Under)</span>
            <span>
              {engine.ringBuffer.overruns} / {engine.ringBuffer.underruns}
            </span>
          </div>
        </section>

        <section className="console-panel console-panel-padded" aria-label="Compute Resource Telemetry">
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
            <h2 className="panel-title">DSP Thread &amp; Memory</h2>
            <button
              type="button"
              aria-label="Telemetry Optimize RAM"
              onClick={() => optimizeRam()}
              className="transport-btn is-active"
              style={{ height: 26, padding: '0 9px', fontSize: 11 }}
            >
              Optimize RAM
            </button>
          </div>
          <div className="rack-readout-box font-mono-tech">
            <span className="rack-field-label">DSP Load / Block</span>
            <span>
              {telemetry.cpuPercent.toFixed(1)}% · {telemetry.inferenceTimeMs.toFixed(2)} ms
            </span>
          </div>
          <div className="rack-readout-box font-mono-tech">
            <span className="rack-field-label">Engine Pool / JS Heap</span>
            <span>
              {formatBytesCompact(snapshot.engineFootprintBytes)} /{' '}
              {telemetry.ramMb !== null ? `${telemetry.ramMb} MB` : 'N/A'}
            </span>
          </div>
          <div className="rack-readout-box font-mono-tech">
            <span className="rack-field-label">Low-RAM Buffer Mode</span>
            <button
              type="button"
              role="switch"
              aria-checked={lowRamMode}
              aria-label="Telemetry Low-RAM Mode Toggle"
              onClick={() => setLowRamMode(!lowRamMode)}
              className={`transport-btn ${lowRamMode ? 'is-active' : ''}`}
              style={{ height: 24, padding: '0 8px', fontSize: 10 }}
            >
              {lowRamMode ? 'COMPACT' : 'STANDARD'}
            </button>
          </div>
          {lastRamReport && (
            <div style={{ fontSize: 11, color: 'var(--md-sys-color-success)' }} className="font-mono-tech">
              Reclaimed {lastRamReport.freedKb} KB ({formatBytesCompact(lastRamReport.beforeBytes)} →{' '}
              {formatBytesCompact(lastRamReport.afterBytes)})
            </div>
          )}
        </section>

        <section className="console-panel console-panel-padded" aria-label="Measured Signal Quality">
          <h2 className="panel-title">Measured Signal Metrics</h2>
          <div className="rack-readout-box font-mono-tech">
            <span className="rack-field-label">Measured SNR</span>
            <span style={{ color: quality.snrDb !== null ? 'var(--md-sys-color-success)' : 'var(--md-sys-color-on-surface-variant)' }}>
              {quality.snrDb !== null ? `${quality.snrDb.toFixed(1)} dB` : '--'}
            </span>
          </div>
          <div className="rack-readout-box font-mono-tech">
            <span className="rack-field-label">Noise Floor</span>
            <span>{quality.noiseFloorDb !== null ? `${quality.noiseFloorDb.toFixed(1)} dBFS` : '--'}</span>
          </div>
          <div className="rack-readout-box font-mono-tech">
            <span className="rack-field-label">Crest / Inv Cancel</span>
            <span>
              {quality.crestFactorDb !== null ? `${quality.crestFactorDb.toFixed(1)} dB` : '--'} /{' '}
              {snapshot.meters.phaseCancelDb > 0.2 ? `-${snapshot.meters.phaseCancelDb.toFixed(1)} dB` : 'OFF'}
            </span>
          </div>
        </section>
      </div>

      <section className="console-panel" aria-label="Internal Audio Event Bus">
        <div className="panel-header">
          <h2 className="panel-title">Internal Event Bus</h2>
          <span className="panel-meta font-mono-tech">{events.length} events</span>
        </div>

        {events.length === 0 ? (
          <div style={{ padding: 24, textAlign: 'center', fontSize: 13, color: 'var(--md-sys-color-on-surface-variant)' }}>
            No audio events recorded yet. Connect a microphone or load an audio file to observe live engine events.
          </div>
        ) : (
          <div style={{ overflowX: 'auto', maxHeight: 360 }}>
            <table className="console-table">
              <thead>
                <tr>
                  <th>Timestamp</th>
                  <th>Event</th>
                  <th>Detail</th>
                </tr>
              </thead>
              <tbody>
                {events.map((ev) => (
                  <tr key={ev.id}>
                    <td className="font-mono-tech" style={{ fontSize: 11, color: 'var(--md-sys-color-on-surface-variant)', whiteSpace: 'nowrap' }}>
                      {new Date(ev.timestamp).toLocaleTimeString()}
                    </td>
                    <td
                      className="font-mono-tech"
                      style={{
                        fontSize: 12,
                        fontWeight: 600,
                        color:
                          ev.severity === 'error'
                            ? 'var(--md-sys-color-error)'
                            : ev.severity === 'warning'
                              ? 'var(--md-sys-color-warning)'
                              : ev.severity === 'success'
                                ? 'var(--md-sys-color-success)'
                                : 'var(--md-sys-color-primary)',
                      }}
                    >
                      {ev.type}
                    </td>
                    <td style={{ fontSize: 12 }}>{ev.detail}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
