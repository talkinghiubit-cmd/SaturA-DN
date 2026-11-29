import { useStudio } from '../stores/studioStore';

export function DeepFilterPanel() {
  const { snapshot, dspConfig, updateDspConfig, bypassDsp } = useStudio();
  const { deepFilter } = snapshot;

  const statusColor =
    deepFilter.loadStatus === 'Error'
      ? 'var(--md-sys-color-error)'
      : deepFilter.loadStatus === 'Bypassed'
        ? 'var(--md-sys-color-warning)'
        : deepFilter.loadStatus === 'Standby'
          ? 'var(--md-sys-color-on-surface-variant)'
          : 'var(--md-sys-color-success)';

  return (
    <section aria-label="DSP Noise Suppression Status" className="console-panel">
      <div className="panel-header">
        <h2 className="panel-title">Noise Suppression</h2>
        <span className="font-mono-tech" style={{ fontSize: 11, fontWeight: 600, color: statusColor }}>
          {deepFilter.loadStatus}
        </span>
      </div>

      <div className="console-panel-padded" style={{ gap: 10 }}>
        <div className="rack-readout-box">
          <span className="rack-field-label">Engine</span>
          <span className="font-mono-tech" style={{ fontSize: 11, fontWeight: 600 }}>
            {deepFilter.loadedModelName}
          </span>
        </div>

        <div className="rack-grid-2">
          <div className="rack-readout-box">
            <span className="rack-field-label">Process</span>
            <span className="font-mono-tech" style={{ fontWeight: 600, color: 'var(--md-sys-color-accent)' }}>
              {deepFilter.inferenceTimeMs.toFixed(2)} ms
            </span>
          </div>
          <div className="rack-readout-box">
            <span className="rack-field-label">Rate</span>
            <span className="font-mono-tech" style={{ fontWeight: 600 }}>
              {bypassDsp ? 0 : deepFilter.fps} fps
            </span>
          </div>
        </div>

        <div className="rack-readout-box">
          <span className="rack-field-label">Ring Queue</span>
          <span className="font-mono-tech" style={{ fontWeight: 600 }}>
            {deepFilter.frameQueueDepth} / {deepFilter.maxQueueCapacity} frames
          </span>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11 }}>
            <label htmlFor="df-strength-range" className="rack-field-label">
              Attenuation
            </label>
            <span className="font-mono-tech" style={{ color: 'var(--md-sys-color-primary)' }}>
              {Math.round(dspConfig.deepFilterStrength * 100)}%
            </span>
          </div>
          <input
            id="df-strength-range"
            aria-label="Noise Suppression Attenuation Strength"
            type="range"
            min={0}
            max={100}
            value={Math.round(dspConfig.deepFilterStrength * 100)}
            disabled={bypassDsp}
            onChange={(e) => updateDspConfig({ deepFilterStrength: Number(e.target.value) / 100 })}
            style={{ width: '100%', accentColor: 'var(--md-sys-color-primary)' }}
          />
        </div>

        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', paddingTop: 2 }}>
          <span style={{ fontSize: 12, color: 'var(--md-sys-color-on-surface-variant)' }}>
            RNNoise Gate Stage
          </span>
          <button
            type="button"
            role="switch"
            aria-checked={dspConfig.rnnoiseEnabled}
            aria-label="Toggle RNNoise Gate Stage"
            onClick={() => updateDspConfig({ rnnoiseEnabled: !dspConfig.rnnoiseEnabled })}
            className={`transport-btn ${dspConfig.rnnoiseEnabled ? 'is-active' : ''}`}
            style={{ height: 26, padding: '0 10px', fontSize: 11 }}
          >
            {dspConfig.rnnoiseEnabled ? 'ON' : 'OFF'}
          </button>
        </div>
      </div>
    </section>
  );
}
