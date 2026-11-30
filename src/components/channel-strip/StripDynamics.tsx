import { Gauge, Waves } from 'lucide-react';
import { useStudio } from '../../stores/studioStore';
import { RotaryKnob } from '../RotaryKnob';
import { SslDeEsserModule } from '../SslDeEsserModule';

export function StripDynamics() {
  const { dspConfig, updateDspConfig, bypassDsp, snapshot } = useStudio();
  const { meters } = snapshot;

  const gateOpen = meters.gateState === 'OPEN';
  const gateHold = meters.gateState === 'HOLD';

  return (
    <article className="console-panel channel-strip" aria-label="Channel Strip 02 Dynamics Engine">
      <div className="panel-header strip-header">
        <div style={{ display: 'inline-flex', alignItems: 'center', gap: 7, minWidth: 0 }}>
          <span className="strip-stage-index font-mono-tech">02</span>
          <Gauge size={14} style={{ color: '#FFB300', flexShrink: 0 }} aria-hidden="true" />
          <h3 className="panel-title">Dynamics Engine</h3>
        </div>
        <span className="panel-meta font-mono-tech">Gate → De-Ess → Comp</span>
      </div>

      {/* Stage 2A: Dynamic Noise Gate & Spectral NR */}
      <section className="strip-section" aria-label="Dynamic Noise Gate and Noise Reduction">
        <div className="strip-section-head">
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <Waves size={13} style={{ color: 'var(--md-sys-color-accent)' }} aria-hidden="true" />
            <h4 className="strip-section-title">Noise Gate &amp; NR</h4>
          </div>
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
            <span
              className="font-mono-tech"
              data-testid="noise-gate-state"
              style={{
                fontSize: 10,
                fontWeight: 700,
                color:
                  !dspConfig.gateEnabled || bypassDsp
                    ? 'var(--md-sys-color-on-surface-variant)'
                    : gateOpen
                      ? 'var(--md-sys-color-success)'
                      : gateHold
                        ? 'var(--md-sys-color-warning)'
                        : 'var(--md-sys-color-error)',
              }}
            >
              {!dspConfig.gateEnabled || bypassDsp ? 'BYPASS' : meters.gateState}
            </span>
            <button
              type="button"
              role="switch"
              aria-label="Toggle Dynamic Noise Gate"
              aria-checked={dspConfig.gateEnabled && !bypassDsp}
              disabled={bypassDsp}
              onClick={() => updateDspConfig({ gateEnabled: !dspConfig.gateEnabled })}
              className={`transport-btn ${dspConfig.gateEnabled && !bypassDsp ? 'is-active' : ''}`}
              style={{ height: 22, padding: '0 7px', fontSize: 10 }}
            >
              {dspConfig.gateEnabled && !bypassDsp ? 'GATE ON' : 'OFF'}
            </button>
            <button
              type="button"
              aria-label="Toggle Dashboard RNNoise Gate"
              aria-pressed={dspConfig.rnnoiseEnabled}
              onClick={() => updateDspConfig({ rnnoiseEnabled: !dspConfig.rnnoiseEnabled })}
              className={`transport-btn ${dspConfig.rnnoiseEnabled && !bypassDsp ? 'is-active' : ''}`}
              style={{ height: 22, padding: '0 6px', fontSize: 10 }}
            >
              RNNoise
            </button>
          </div>
        </div>

        <div className="knob-bank knob-bank-3">
          <RotaryKnob
            label="Gate Thresh"
            ariaLabel="Noise Gate Threshold dBFS"
            min={-80}
            max={-10}
            step={1}
            defaultValue={-48}
            size={42}
            value={dspConfig.gateThresholdDb}
            disabled={bypassDsp}
            onChange={(v) => updateDspConfig({ gateThresholdDb: Math.round(v), gateEnabled: true })}
            formatValue={(v) => `${Math.round(v)} dB`}
            accentColor="#00c853"
          />
          <RotaryKnob
            label="Gate Release"
            ariaLabel="Noise Gate Release ms"
            min={20}
            max={800}
            step={10}
            defaultValue={140}
            size={42}
            value={dspConfig.gateReleaseMs}
            disabled={bypassDsp}
            onChange={(v) => updateDspConfig({ gateReleaseMs: Math.round(v), gateEnabled: true })}
            formatValue={(v) => `${Math.round(v)} ms`}
            accentColor="#7fcfff"
          />
          <RotaryKnob
            label="NR Depth"
            ariaLabel="Dashboard Spectral NR Depth"
            min={0}
            max={100}
            step={5}
            defaultValue={60}
            size={42}
            value={Math.round(dspConfig.deepFilterStrength * 100)}
            disabled={bypassDsp}
            onChange={(v) => updateDspConfig({ deepFilterStrength: v / 100, deepFilterEnabled: true })}
            formatValue={(v) => `${Math.round(v)}%`}
            accentColor="#a8c7fa"
          />
        </div>

        <div className="rack-readout-box" style={{ padding: '5px 8px' }}>
          <span className="rack-field-label">Gate Atten</span>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flex: 1, maxWidth: 190 }}>
            <div style={{ flex: 1, height: 6, borderRadius: 3, background: '#0b0c0d', overflow: 'hidden' }}>
              <div
                style={{
                  width: `${Math.min(100, (meters.gateAttenuationDb / 80) * 100)}%`,
                  height: '100%',
                  background: meters.gateAttenuationDb > 6 ? 'var(--md-sys-color-warning)' : 'var(--md-sys-color-success)',
                  transition: 'width 80ms linear',
                }}
              />
            </div>
            <span className="font-mono-tech" style={{ fontSize: 10.5, fontWeight: 600, minWidth: 52, textAlign: 'right' }}>
              -{meters.gateAttenuationDb.toFixed(1)} dB
            </span>
          </div>
        </div>

        <div className="tool-slider-row">
          <div className="tool-slider-head">
            <span>VAD Speech Threshold</span>
            <span className="font-mono-tech">{Math.round(dspConfig.vadThreshold * 100)}%</span>
          </div>
          <input
            type="range"
            aria-label="Dashboard VAD Threshold"
            min={15}
            max={85}
            value={Math.round(dspConfig.vadThreshold * 100)}
            onChange={(e) => updateDspConfig({ vadThreshold: Number(e.target.value) / 100, vadEnabled: true })}
            style={{ accentColor: 'var(--md-sys-color-primary)' }}
          />
        </div>
      </section>

      {/* Stage 2B: SSL Sibilance De-Esser */}
      <SslDeEsserModule embedded />

      {/* Stage 2C: SSL Dynamics Compressor, AGC & Master Ceiling Limiter */}
      <section className="strip-section" aria-label="SSL Dynamics Compressor" style={{ flex: 1 }}>
        <div className="strip-section-head">
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <Gauge size={13} style={{ color: '#FFB300' }} aria-hidden="true" />
            <h4 className="strip-section-title">SSL Compressor &amp; Limiter</h4>
          </div>
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
            <button
              type="button"
              role="switch"
              aria-label="Toggle SSL Compressor"
              aria-checked={dspConfig.compEnabled && !bypassDsp}
              disabled={bypassDsp}
              onClick={() => updateDspConfig({ compEnabled: !dspConfig.compEnabled })}
              className={`transport-btn ${dspConfig.compEnabled && !bypassDsp ? 'is-warning' : ''}`}
              style={{ height: 22, padding: '0 7px', fontSize: 10 }}
            >
              {dspConfig.compEnabled && !bypassDsp ? 'COMP IN' : 'BYP'}
            </button>
            <button
              type="button"
              aria-label="Toggle Dashboard AGC"
              aria-pressed={dspConfig.agcEnabled}
              onClick={() => updateDspConfig({ agcEnabled: !dspConfig.agcEnabled })}
              className={`transport-btn ${dspConfig.agcEnabled && !bypassDsp ? 'is-active' : ''}`}
              style={{ height: 22, padding: '0 6px', fontSize: 10 }}
            >
              AGC
            </button>
            <button
              type="button"
              aria-label="Toggle Dashboard Limiter"
              aria-pressed={dspConfig.limiterEnabled}
              onClick={() => updateDspConfig({ limiterEnabled: !dspConfig.limiterEnabled })}
              className={`transport-btn ${dspConfig.limiterEnabled && !bypassDsp ? 'is-active' : ''}`}
              style={{ height: 22, padding: '0 6px', fontSize: 10 }}
            >
              LIMIT
            </button>
          </div>
        </div>

        <div className="knob-bank knob-bank-4">
          <RotaryKnob
            label="Threshold"
            ariaLabel="SSL Compressor Threshold dBFS"
            min={-40}
            max={0}
            step={1}
            defaultValue={-18}
            size={42}
            value={dspConfig.compThresholdDb}
            disabled={bypassDsp}
            onChange={(v) => updateDspConfig({ compThresholdDb: Math.round(v), compEnabled: true })}
            formatValue={(v) => `${Math.round(v)} dB`}
            accentColor="#ffb300"
          />
          <RotaryKnob
            label="Ratio"
            ariaLabel="SSL Compressor Ratio"
            min={1.5}
            max={20}
            step={0.5}
            defaultValue={4.0}
            size={42}
            value={dspConfig.compRatio}
            disabled={bypassDsp}
            onChange={(v) => updateDspConfig({ compRatio: Number(v.toFixed(1)), compEnabled: true })}
            formatValue={(v) => `${v.toFixed(1)}:1`}
            accentColor="#a8c7fa"
          />
          <RotaryKnob
            label="Attack"
            ariaLabel="SSL Compressor Attack ms"
            min={0.5}
            max={80}
            step={0.5}
            defaultValue={10}
            size={42}
            value={dspConfig.compAttackMs}
            disabled={bypassDsp}
            onChange={(v) => updateDspConfig({ compAttackMs: Number(v.toFixed(1)), compEnabled: true })}
            formatValue={(v) => `${v.toFixed(1)} ms`}
            accentColor="#7fcfff"
          />
          <RotaryKnob
            label="Release"
            ariaLabel="SSL Compressor Release ms"
            min={30}
            max={600}
            step={10}
            defaultValue={120}
            size={42}
            value={dspConfig.compReleaseMs}
            disabled={bypassDsp}
            onChange={(v) => updateDspConfig({ compReleaseMs: Math.round(v), compEnabled: true })}
            formatValue={(v) => `${Math.round(v)} ms`}
            accentColor="#00c853"
          />
        </div>

        <div className="rack-readout-box" style={{ padding: '5px 8px' }}>
          <span className="rack-field-label">Gain Reduction (GR)</span>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flex: 1, maxWidth: 190 }}>
            <div style={{ flex: 1, height: 6, borderRadius: 3, background: '#0b0c0d', overflow: 'hidden' }}>
              <div
                style={{
                  width: `${Math.min(100, (meters.compGainReductionDb / 24) * 100)}%`,
                  height: '100%',
                  background: meters.compGainReductionDb > 10 ? 'var(--md-sys-color-error)' : 'var(--md-sys-color-warning)',
                  transition: 'width 60ms linear',
                }}
              />
            </div>
            <span
              className="font-mono-tech"
              data-testid="comp-gr-value"
              style={{
                fontSize: 10.5,
                fontWeight: 700,
                minWidth: 52,
                textAlign: 'right',
                color: meters.compGainReductionDb > 0.3 ? 'var(--md-sys-color-warning)' : 'var(--md-sys-color-on-surface-variant)',
              }}
            >
              -{meters.compGainReductionDb.toFixed(1)} dB
            </span>
          </div>
        </div>

        <div className="rack-grid-2">
          <div className="tool-slider-row">
            <div className="tool-slider-head">
              <span>Makeup Gain</span>
              <span className="font-mono-tech" data-testid="comp-makeup-value">
                +{dspConfig.compMakeupDb.toFixed(1)} dB
              </span>
            </div>
            <input
              type="range"
              aria-label="SSL Compressor Makeup Gain dB"
              min={0}
              max={180}
              step={5}
              value={Math.round(dspConfig.compMakeupDb * 10)}
              disabled={bypassDsp}
              onChange={(e) => updateDspConfig({ compMakeupDb: Number(e.target.value) / 10, compEnabled: true })}
              style={{ accentColor: 'var(--md-sys-color-accent)' }}
            />
          </div>

          <div className="tool-slider-row">
            <div className="tool-slider-head">
              <span>Knee</span>
              <span className="font-mono-tech">{dspConfig.compKneeDb === 0 ? 'Hard' : `${dspConfig.compKneeDb} dB`}</span>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 4 }}>
              {([0, 4, 8] as const).map((k) => (
                <button
                  key={k}
                  type="button"
                  aria-label={`Compressor Knee ${k === 0 ? 'Hard 0 dB' : `${k} dB`}`}
                  aria-pressed={dspConfig.compKneeDb === k}
                  disabled={bypassDsp}
                  onClick={() => updateDspConfig({ compKneeDb: k, compEnabled: true })}
                  className={`transport-btn ${dspConfig.compKneeDb === k ? 'is-active' : ''}`}
                  style={{ height: 22, padding: '0 4px', fontSize: 9.5, justifyContent: 'center' }}
                >
                  {k === 0 ? 'Hard' : `${k}dB`}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="rack-grid-2">
          <div className="tool-slider-row">
            <div className="tool-slider-head">
              <span>AGC Target</span>
              <span className="font-mono-tech">{dspConfig.agcTargetLufs} LUFS</span>
            </div>
            <input
              type="range"
              aria-label="Dashboard AGC Target LUFS"
              min={-24}
              max={-10}
              step={1}
              value={dspConfig.agcTargetLufs}
              onChange={(e) => updateDspConfig({ agcTargetLufs: Number(e.target.value), agcEnabled: true })}
              style={{ accentColor: 'var(--md-sys-color-primary)' }}
            />
          </div>

          <div className="tool-slider-row">
            <div className="tool-slider-head">
              <span>Limiter Ceiling</span>
              <span className="font-mono-tech">{dspConfig.limiterCeilingDb.toFixed(1)} dBTP</span>
            </div>
            <input
              type="range"
              aria-label="Dashboard Limiter Ceiling dBTP"
              min={-60}
              max={-1}
              step={1}
              value={Math.round(dspConfig.limiterCeilingDb * 10)}
              onChange={(e) => updateDspConfig({ limiterCeilingDb: Number(e.target.value) / 10, limiterEnabled: true })}
              style={{ accentColor: 'var(--md-sys-color-warning)' }}
            />
          </div>
        </div>
      </section>
    </article>
  );
}
