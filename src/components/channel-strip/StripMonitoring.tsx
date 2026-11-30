import { SlidersHorizontal, Volume2, VolumeX } from 'lucide-react';
import { useStudio } from '../../stores/studioStore';
import type { VadState } from '../../types/audio';
import { ChannelStripSpectrum } from '../ChannelStripSpectrum';
import { MeterColumn } from '../SslMeters';
import { VuArcDial } from '../VuMeterConsole';

const VAD_STATES: { id: VadState; activeClass: string }[] = [
  { id: 'SILENCE', activeClass: 'is-silence' },
  { id: 'SPEECH', activeClass: 'is-speech' },
  { id: 'NOISE', activeClass: 'is-noise' },
  { id: 'OVERLOAD', activeClass: 'is-overload' },
];

export function StripMonitoring() {
  const { snapshot, dspConfig, updateDspConfig, setMasterVolume, monitorEnabled, toggleMonitor, engine } = useStudio();
  const { meters, vad } = snapshot;

  const masterPct = Math.round((dspConfig.masterVolume ?? 1.0) * 100);
  const masterDb =
    masterPct <= 0
      ? '-∞ dB'
      : `${20 * Math.log10(dspConfig.masterVolume) >= 0 ? '+' : ''}${(20 * Math.log10(dspConfig.masterVolume)).toFixed(1)} dB`;
  const confidencePct = Math.round(vad.confidence * 100);

  return (
    <article className="console-panel channel-strip" aria-label="Channel Strip 03 Monitoring and Master Output">
      <div className="panel-header strip-header">
        <div style={{ display: 'inline-flex', alignItems: 'center', gap: 7, minWidth: 0 }}>
          <span className="strip-stage-index font-mono-tech">03</span>
          <SlidersHorizontal size={14} style={{ color: 'var(--md-sys-color-success)', flexShrink: 0 }} aria-hidden="true" />
          <h3 className="panel-title">Monitoring &amp; Master</h3>
        </div>
        <button
          type="button"
          aria-label="Reset VU Peak Hold"
          onClick={() => engine.resetPeakHold()}
          className="transport-btn"
          style={{ height: 22, padding: '0 7px', fontSize: 10 }}
        >
          CLR PK
        </button>
      </div>

      {/* Stage 3A: Dual Analog VU Meters (300ms RMS + Peak Hold) */}
      <section className="strip-section" aria-label="Master VU Meter and Output Volume">
        <div className="strip-section-head">
          <h4 className="strip-section-title">300ms Analog VU Meters</h4>
          <span className="panel-meta font-mono-tech">0 VU = -18 dBFS</span>
        </div>
        <div className="rack-grid-2">
          <VuArcDial label="Input VU" vuDb={meters.inputVuDb} peakDb={meters.inputPeakDb} testId="vu-meter-input" />
          <VuArcDial label="Output VU" vuDb={meters.outputVuDb} peakDb={meters.outputPeakDb} testId="vu-meter-output" />
        </div>
      </section>

      {/* Stage 3B: Precision dBFS LED Bars & VAD Telemetry */}
      <section className="strip-section" aria-label="SSL Preamp and Audio Meters">
        <div className="strip-section-head">
          <h4 className="strip-section-title">dBFS Meters &amp; Voice Activity</h4>
          <span className="font-mono-tech" style={{ fontSize: 10.5, fontWeight: 700, color: 'var(--md-sys-color-accent)' }}>
            VAD {confidencePct}% · {vad.state}
          </span>
        </div>

        <div className="monitoring-meters-vad-row">
          <div className="ssl-meters-row" style={{ flex: '1 1 165px', minWidth: 0 }}>
            <div className="ssl-meter-scale font-mono-tech">
              <span>0</span>
              <span>-6</span>
              <span>-12</span>
              <span>-18</span>
              <span>-30</span>
              <span>-48</span>
              <span>-60</span>
            </div>
            <MeterColumn label="Input" valueDb={meters.inputDb} peakDb={meters.inputPeakDb} />
            <MeterColumn label="Output" valueDb={meters.outputDb} peakDb={meters.outputPeakDb} />
            <MeterColumn label="NR dB" valueDb={meters.noiseReductionDb} isReduction />
          </div>

          <div
            aria-label="Voice Activity Detection"
            style={{
              flex: '1 1 138px',
              minWidth: 0,
              display: 'flex',
              flexDirection: 'column',
              justifyContent: 'space-between',
              gap: 8,
              paddingLeft: 10,
              borderLeft: '1px solid var(--md-sys-color-outline)',
            }}
          >
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 10.5, marginBottom: 4 }}>
                <span className="rack-field-label">Confidence</span>
                <span className="font-mono-tech" style={{ fontWeight: 600 }}>{confidencePct}%</span>
              </div>
              <div
                role="progressbar"
                aria-label="VAD confidence level"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={confidencePct}
                className="console-progress-track"
              >
                <div className="console-progress-fill" style={{ width: `${confidencePct}%` }} />
              </div>
            </div>

            <div className="vad-semaphore-2x2" role="status" aria-label={`VAD state ${vad.state}`}>
              {VAD_STATES.map((item) => {
                const active = vad.state === item.id;
                return (
                  <div
                    key={item.id}
                    className={`vad-lamp ${active ? item.activeClass : ''}`}
                    style={{ padding: '6px 4px' }}
                  >
                    <span className="vad-lamp-bulb" aria-hidden="true" />
                    <span className="font-mono-tech">{item.id}</span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </section>

      {/* Stage 3C: Real-Time AnalyserNode Channel Spectrum (PRE / POST) */}
      <section className="strip-section" aria-label="Channel Strip Spectrum Analyzer">
        <ChannelStripSpectrum />
      </section>

      {/* Stage 3D: Wet / Dry Parallel Blend & Master Monitor Output Fader */}
      <section className="strip-section" aria-label="Master Output Stage" style={{ flex: 1, justifyContent: 'space-between' }}>
        <div className="strip-section-head">
          <h4 className="strip-section-title">Output Blend &amp; Master Fader</h4>
          <span className="font-mono-tech" style={{ fontSize: 10, color: 'var(--md-sys-color-on-surface-variant)' }}>
            {monitorEnabled ? 'LIVE MON' : 'MUTED'}
          </span>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div className="rack-readout-box" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 5, padding: '7px 9px' }}>
            <div className="tool-slider-head">
              <span>Wet / Dry DSP Parallel Blend</span>
              <span className="font-mono-tech" style={{ color: 'var(--md-sys-color-accent)', fontWeight: 700 }}>
                {Math.round(dspConfig.wetDryMix * 100)}%
              </span>
            </div>
            <input
              type="range"
              aria-label="Dashboard Wet Dry Mix"
              min={0}
              max={100}
              step={5}
              value={Math.round(dspConfig.wetDryMix * 100)}
              onChange={(e) => updateDspConfig({ wetDryMix: Number(e.target.value) / 100 })}
              style={{ width: '100%', accentColor: 'var(--md-sys-color-accent)' }}
            />
          </div>

          <div className="rack-readout-box" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 6, padding: '8px 9px' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6, flexWrap: 'wrap' }}>
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  aria-label="Master Monitor Mute Toggle"
                  aria-pressed={monitorEnabled}
                  onClick={toggleMonitor}
                  className={`transport-btn ${monitorEnabled ? 'is-active' : ''}`}
                  style={{ height: 24, padding: '0 7px', fontSize: 10 }}
                >
                  {monitorEnabled ? <Volume2 size={12} aria-hidden="true" /> : <VolumeX size={12} aria-hidden="true" />}
                  <span>{monitorEnabled ? 'MON ON' : 'MON OFF'}</span>
                </button>
                <button
                  type="button"
                  aria-label="Control Room Dim Minus 20 dB"
                  aria-pressed={dspConfig.monitorDim}
                  onClick={() => updateDspConfig({ monitorDim: !dspConfig.monitorDim })}
                  className={`transport-btn ${dspConfig.monitorDim ? 'is-warning' : ''}`}
                  style={{ height: 24, padding: '0 7px', fontSize: 10 }}
                  title="Attenuate control room monitor output by -20 dB without changing recording level"
                >
                  DIM -20dB
                </button>
                <button
                  type="button"
                  aria-label="Monitor Mono Sum Check"
                  aria-pressed={dspConfig.monitorMono}
                  onClick={() => updateDspConfig({ monitorMono: !dspConfig.monitorMono })}
                  className={`transport-btn ${dspConfig.monitorMono ? 'is-active' : ''}`}
                  style={{ height: 24, padding: '0 7px', fontSize: 10 }}
                  title="Check mono phase compatibility on monitor speakers only"
                >
                  MONO CHK
                </button>
              </div>

              <span
                className="font-mono-tech"
                data-testid="master-volume-value"
                style={{
                  fontSize: 11,
                  fontWeight: 700,
                  color: dspConfig.monitorDim
                    ? 'var(--md-sys-color-warning)'
                    : masterPct > 100
                      ? 'var(--md-sys-color-warning)'
                      : 'var(--md-sys-color-primary)',
                }}
              >
                {masterPct}% ({masterDb})
              </span>
            </div>

            <input
              type="range"
              aria-label="Master Volume"
              min={0}
              max={150}
              step={1}
              value={masterPct}
              onChange={(e) => setMasterVolume(Number(e.target.value) / 100)}
              style={{ width: '100%', accentColor: 'var(--md-sys-color-primary)' }}
            />

            <div
              className="font-mono-tech"
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 8,
                fontSize: 10,
                color: 'var(--md-sys-color-on-surface-variant)',
              }}
            >
              <span>
                LUFS{' '}
                <strong style={{ color: 'var(--md-sys-color-accent)' }}>
                  {meters.momentaryLufs > -69 ? meters.momentaryLufs.toFixed(1) : '--'}
                </strong>
              </span>
              <span>
                TP{' '}
                <strong style={{ color: meters.truePeakDb > -0.3 ? 'var(--md-sys-color-error)' : 'var(--md-sys-color-on-surface)' }}>
                  {meters.truePeakDb > -59 ? `${meters.truePeakDb.toFixed(1)} dBTP` : '--'}
                </strong>
              </span>
              <span>
                CORR{' '}
                <strong style={{ color: meters.phaseCorrelation < 0 ? 'var(--md-sys-color-error)' : 'var(--md-sys-color-success)' }}>
                  {meters.phaseCorrelation >= 0 ? '+' : ''}
                  {meters.phaseCorrelation.toFixed(2)}
                </strong>
              </span>
            </div>
          </div>
        </div>
      </section>
    </article>
  );
}
