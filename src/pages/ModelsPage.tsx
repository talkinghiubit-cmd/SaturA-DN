import { useStudio } from '../stores/studioStore';

export function ModelsPage() {
  const { dspProfiles, dspConfig, updateDspConfig, snapshot } = useStudio();

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <section className="console-panel" aria-label="DSP Audio Processors">
        <div className="panel-header">
          <div>
            <h2 className="panel-title">Real-Time Browser DSP Engine</h2>
            <span className="panel-meta">Active Float32 processors running inside Web Audio processing callbacks</span>
          </div>
          <span className="font-mono-tech" style={{ fontSize: 12, color: 'var(--md-sys-color-primary)' }}>
            {snapshot.deepFilter.loadStatus}
          </span>
        </div>

        <div className="cards-grid-2" style={{ padding: 14 }}>
          {dspProfiles.map((proc) => (
            <article
              key={proc.id}
              className="console-panel console-panel-padded"
              style={{
                borderColor: proc.active ? 'rgba(168, 199, 250, 0.5)' : 'var(--md-sys-color-outline)',
                background: 'var(--md-sys-color-surface-container-low)',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
                <div>
                  <h3 style={{ margin: 0, fontSize: 14, fontWeight: 600 }}>{proc.name}</h3>
                  <div style={{ fontSize: 12, color: 'var(--md-sys-color-on-surface-variant)', marginTop: 4 }}>
                    {proc.description}
                  </div>
                </div>
                <span
                  className="font-mono-tech"
                  style={{
                    fontSize: 11,
                    fontWeight: 600,
                    color: proc.active ? 'var(--md-sys-color-success)' : 'var(--md-sys-color-on-surface-variant)',
                  }}
                >
                  {proc.active ? 'Active' : 'Bypassed'}
                </span>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 12 }} className="font-mono-tech">
                <div className="rack-readout-box">
                  <span className="rack-field-label">Implementation</span>
                  <span>{proc.algorithm}</span>
                </div>
                <div className="rack-readout-box">
                  <span className="rack-field-label">Frame / Rate</span>
                  <span>{proc.frameSizeSamples} smp @ {(proc.sampleRate / 1000).toFixed(1)} kHz</span>
                </div>
                <div className="rack-readout-box">
                  <span className="rack-field-label">Measured Block Time</span>
                  <span>{snapshot.telemetry.inferenceTimeMs.toFixed(2)} ms</span>
                </div>
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 'auto' }}>
                {proc.id === 'spectral-erb-wiener' ? (
                  <md-outlined-button
                    onClick={() => updateDspConfig({ deepFilterEnabled: !dspConfig.deepFilterEnabled })}
                  >
                    {dspConfig.deepFilterEnabled ? 'Bypass Processor' : 'Enable Processor'}
                  </md-outlined-button>
                ) : (
                  <md-outlined-button
                    onClick={() => updateDspConfig({ rnnoiseEnabled: !dspConfig.rnnoiseEnabled })}
                  >
                    {dspConfig.rnnoiseEnabled ? 'Disable Stage' : 'Enable Stage'}
                  </md-outlined-button>
                )}
              </div>
            </article>
          ))}
        </div>
      </section>
    </div>
  );
}
