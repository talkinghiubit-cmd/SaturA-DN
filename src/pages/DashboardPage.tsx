import { DashboardToolsDeck } from '../components/DashboardToolsDeck';
import { DeepFilterPanel } from '../components/DeepFilterPanel';
import { RecordingBar } from '../components/RecordingBar';
import { SpectrogramCanvas } from '../components/SpectrogramCanvas';
import { SslMeters } from '../components/SslMeters';
import { VadIndicator } from '../components/VadIndicator';
import { WaveformCanvas } from '../components/WaveformCanvas';
import { useStudio } from '../stores/studioStore';

export function DashboardPage() {
  const {
    dspConfig,
    updateDspConfig,
    bypassDsp,
    presets,
    activePresetId,
    isPresetModified,
    loadPreset,
    setActivePage,
  } = useStudio();

  const stages = [
    {
      key: 'phaseCancelEnabled' as const,
      label: dspConfig.phaseCancelMode === 'noise-print' ? 'Phase INV (Print)' : 'Phase INV',
      active: dspConfig.phaseCancelEnabled,
    },
    { key: 'hpfEnabled' as const, label: `HPF ${dspConfig.hpfCutoffHz}Hz`, active: dspConfig.hpfEnabled },
    { key: 'vadEnabled' as const, label: 'VAD Gate', active: dspConfig.vadEnabled },
    { key: 'deepFilterEnabled' as const, label: 'Spectral NR', active: dspConfig.deepFilterEnabled },
    { key: 'rnnoiseEnabled' as const, label: 'RNNoise', active: dspConfig.rnnoiseEnabled },
    { key: 'eqEnabled' as const, label: '3-Band EQ', active: dspConfig.eqEnabled },
    { key: 'agcEnabled' as const, label: `AGC ${dspConfig.agcTargetLufs} LUFS`, active: dspConfig.agcEnabled },
    { key: 'limiterEnabled' as const, label: `Limiter ${dspConfig.limiterCeilingDb}dB`, active: dspConfig.limiterEnabled },
  ];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12, flex: 1, minHeight: 0 }}>
      <RecordingBar />

      {/* DSP Pipeline Stage Strip + Preset Switcher */}
      <section
        aria-label="DSP Pipeline Chain"
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: 8,
          padding: '8px 14px',
          borderRadius: 8,
          border: '1px solid var(--md-sys-color-outline)',
          background: 'var(--md-sys-color-surface)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <span style={{ fontSize: 11, fontWeight: 600, letterSpacing: '0.07em', textTransform: 'uppercase', color: 'var(--md-sys-color-on-surface-variant)' }}>
            DSP Chain
          </span>
          <select
            aria-label="Active DSP Preset"
            value={activePresetId ?? ''}
            onChange={(e) => {
              if (e.target.value) loadPreset(e.target.value);
            }}
            className="console-select"
            style={{ width: 172, height: 26, fontSize: 11, padding: '0 8px' }}
          >
            {presets.map((p) => (
              <option key={p.id} value={p.id}>
                {p.category === 'user' ? `★ ${p.name}` : p.name}
              </option>
            ))}
          </select>
          {isPresetModified && (
            <span
              className="font-mono-tech"
              style={{ fontSize: 10, fontWeight: 600, color: 'var(--md-sys-color-warning)' }}
            >
              MODIFIED
            </span>
          )}
          <button
            type="button"
            onClick={() => setActivePage('settings')}
            className="transport-btn"
            style={{ height: 26, padding: '0 8px', fontSize: 11 }}
          >
            Presets
          </button>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 5 }}>
          {stages.map((stage, idx) => (
            <div key={stage.key} style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
              <button
                type="button"
                aria-pressed={stage.active && !bypassDsp}
                disabled={bypassDsp}
                onClick={() => updateDspConfig({ [stage.key]: !stage.active })}
                className={`transport-btn ${stage.active && !bypassDsp ? 'is-active' : ''}`}
                style={{ height: 26, padding: '0 9px', fontSize: 11 }}
              >
                {stage.label}
              </button>
              {idx < stages.length - 1 && (
                <span aria-hidden="true" style={{ fontSize: 11, color: 'var(--md-sys-color-on-surface-variant)' }}>
                  →
                </span>
              )}
            </div>
          ))}
        </div>
      </section>

      {/* Main Console Grid: Center (Waveform 60% + Spectrogram) | Right (DSP Status, VAD, Audio Meters) */}
      <div className="dashboard-grid">
        <div className="center-column">
          <WaveformCanvas />
          <SpectrogramCanvas />
        </div>

        <div className="right-column">
          <DeepFilterPanel />
          <VadIndicator />
          <SslMeters />
        </div>
      </div>

      {/* Expanded Studio Quality, RTA/EQ Transfer & Channel Strip Tools */}
      <DashboardToolsDeck />
    </div>
  );
}
