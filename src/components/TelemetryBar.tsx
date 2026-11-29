import { formatBytesCompact } from '../dsp/memoryOptimizer';
import { useStudio } from '../stores/studioStore';

export function TelemetryBar() {
  const { snapshot, optimizeRam, lastRamReport, lowRamMode } = useStudio();
  const { telemetry, quality } = snapshot;

  return (
    <footer className="saturn-telemetry-bar" aria-label="System Telemetry and Audio Quality">
      <div className="telemetry-group font-mono-tech">
        <div className="telemetry-metric">
          <span className="telemetry-label">DSP CPU</span>
          <span className="telemetry-value">{telemetry.cpuPercent.toFixed(1)}%</span>
        </div>
        <div className="telemetry-metric">
          <span className="telemetry-label">JS Heap</span>
          <span className="telemetry-value">
            {telemetry.ramMb !== null ? `${telemetry.ramMb} MB` : '--'}
          </span>
        </div>
        <div className="telemetry-metric">
          <span className="telemetry-label">Pool</span>
          <span className="telemetry-value" data-testid="telemetry-pool-kb">
            {formatBytesCompact(snapshot.engineFootprintBytes)}
          </span>
        </div>
        <div className="telemetry-metric">
          <span className="telemetry-label">Latency</span>
          <span className="telemetry-value" style={{ color: 'var(--md-sys-color-accent)' }}>
            {telemetry.latencyMs > 0 ? `${telemetry.latencyMs.toFixed(2)} ms` : '--'}
          </span>
        </div>
        <div className="telemetry-metric">
          <span className="telemetry-label">XRuns</span>
          <span
            className="telemetry-value"
            style={{ color: telemetry.xruns > 0 ? 'var(--md-sys-color-error)' : 'var(--md-sys-color-success)' }}
          >
            {telemetry.xruns}
          </span>
        </div>
        <div className="telemetry-metric">
          <span className="telemetry-label">Buffer Fill</span>
          <span className="telemetry-value">{telemetry.bufferFillPercent}%</span>
        </div>
      </div>

      <div className="telemetry-group font-mono-tech">
        <div className="telemetry-metric">
          <span className="telemetry-label">SNR</span>
          <span
            className="telemetry-value"
            style={{ color: quality.snrDb !== null ? 'var(--md-sys-color-success)' : 'var(--md-sys-color-on-surface-variant)' }}
          >
            {quality.snrDb !== null ? `${quality.snrDb.toFixed(1)} dB` : '--'}
          </span>
        </div>
        <div className="telemetry-metric">
          <span className="telemetry-label">Noise Floor</span>
          <span className="telemetry-value">
            {quality.noiseFloorDb !== null ? `${quality.noiseFloorDb.toFixed(1)} dBFS` : '--'}
          </span>
        </div>
        <div className="telemetry-metric">
          <span className="telemetry-label">INV</span>
          <span
            className="telemetry-value"
            style={{ color: snapshot.meters.phaseCancelDb > 0.2 ? '#e07cff' : 'var(--md-sys-color-on-surface-variant)' }}
          >
            {snapshot.meters.phaseCancelDb > 0.2 ? `-${snapshot.meters.phaseCancelDb.toFixed(1)} dB` : 'OFF'}
          </span>
        </div>
        <button
          type="button"
          aria-label="Optimize RAM"
          onClick={() => optimizeRam()}
          className={`telemetry-opt-btn font-mono-tech ${lowRamMode ? 'is-active' : ''}`}
          title={
            lastRamReport
              ? `Last compaction freed ${lastRamReport.freedKb} KB (Pool ${Math.round(lastRamReport.afterBytes / 1024)} KB)`
              : 'Flush FFT/telemetry caches and compact audio buffers'
          }
        >
          {lastRamReport && lastRamReport.freedKb > 0
            ? `Optimize RAM (-${lastRamReport.freedKb} KB)`
            : 'Optimize RAM'}
        </button>
      </div>
    </footer>
  );
}
