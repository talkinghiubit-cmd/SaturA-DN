import { Activity, RotateCcw, ShieldCheck, Sliders, Waves } from 'lucide-react';
import { useStudio } from '../stores/studioStore';
import { RotaryKnob } from './RotaryKnob';
import { SpectrumAnalyzerCanvas } from './SpectrumAnalyzerCanvas';

function formatSignedDb(val: number): string {
  const rounded = Math.round(val * 10) / 10;
  return `${rounded > 0 ? '+' : ''}${rounded.toFixed(1)} dB`;
}

function bitDepthBits(bd: '32f' | '24bit' | '16bit'): number {
  return bd === '32f' ? 32 : bd === '24bit' ? 24 : 16;
}

export function DashboardToolsDeck() {
  const {
    dspConfig,
    updateDspConfig,
    bypassDsp,
    snapshot,
    resetClipCounter,
    captureNoisePrint,
    clearNoisePrint,
    rawCaptureMode,
    driverMode,
    bitDepth,
    showInvertedOverlay,
    setShowInvertedOverlay,
  } = useStudio();

  const { quality, preamp } = snapshot;
  const pcmBitrateKbps = Math.round((snapshot.actualSampleRate * bitDepthBits(bitDepth)) / 1000);

  const handleFlatEq = () => {
    updateDspConfig({
      inputGainDb: 0,
      eqLowGainDb: 0,
      eqMidGainDb: 0,
      eqMidFreqHz: 1800,
      eqMidQ: 1.0,
      eqHighGainDb: 0,
    });
  };

  return (
    <section
      aria-label="Dashboard Studio Quality and DSP Tools"
      style={{ display: 'flex', flexDirection: 'column', gap: 12 }}
    >
      <SpectrumAnalyzerCanvas />

      <div className="tools-deck-grid">
        {/* Module 1: On-Demand Phase-Inverted Background Cancellation */}
        <article className="console-panel" aria-label="On-Demand Phase-Inverted Background Cancellation">
          <div className="panel-header" style={{ padding: '8px 12px' }}>
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}>
              <Activity size={14} style={{ color: '#E07CFF' }} aria-hidden="true" />
              <h3 className="panel-title">On-Demand Phase Cancel (-1.0x)</h3>
            </div>
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <button
                type="button"
                aria-label="Capture Noise Print"
                onClick={captureNoisePrint}
                className={`transport-btn ${preamp.noisePrintCapturing ? 'is-warning' : preamp.noisePrintReady ? 'is-active' : ''}`}
                style={{ height: 24, padding: '0 8px', fontSize: 10 }}
              >
                {preamp.noisePrintCapturing
                  ? `Sampling ${Math.round(preamp.noisePrintProgress * 100)}%`
                  : preamp.noisePrintReady
                    ? 'Recapture'
                    : 'Capture Print'}
              </button>
              {preamp.noisePrintReady && (
                <button
                  type="button"
                  aria-label="Clear Noise Print"
                  onClick={clearNoisePrint}
                  className="transport-btn"
                  style={{ height: 24, padding: '0 7px', fontSize: 10 }}
                >
                  Clear
                </button>
              )}
              <button
                type="button"
                role="switch"
                aria-label="Toggle Phase Cancel"
                aria-checked={dspConfig.phaseCancelEnabled && !bypassDsp}
                disabled={bypassDsp}
                onClick={() => updateDspConfig({ phaseCancelEnabled: !dspConfig.phaseCancelEnabled })}
                className={`transport-btn ${dspConfig.phaseCancelEnabled && !bypassDsp ? 'is-invert' : ''}`}
                style={{ height: 24, padding: '0 9px', fontSize: 10 }}
              >
                {dspConfig.phaseCancelEnabled && !bypassDsp ? 'CANCEL ON' : 'OFF'}
              </button>
            </div>
          </div>

          <div className="console-panel-padded" style={{ gap: 10, padding: '10px 12px' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
              <div style={{ display: 'inline-flex', gap: 6 }}>
                <button
                  type="button"
                  aria-label="Adaptive Phase Cancel Mode"
                  aria-pressed={dspConfig.phaseCancelMode === 'adaptive'}
                  onClick={() => updateDspConfig({ phaseCancelMode: 'adaptive' })}
                  className={`transport-btn ${dspConfig.phaseCancelMode === 'adaptive' ? 'is-active' : ''}`}
                  style={{ height: 26, padding: '0 9px', fontSize: 11 }}
                >
                  Adaptive
                </button>
                <button
                  type="button"
                  aria-label="Noise Print Phase Cancel Mode"
                  aria-pressed={dspConfig.phaseCancelMode === 'noise-print'}
                  onClick={() => updateDspConfig({ phaseCancelMode: 'noise-print' })}
                  className={`transport-btn ${dspConfig.phaseCancelMode === 'noise-print' ? 'is-invert' : ''}`}
                  style={{ height: 26, padding: '0 9px', fontSize: 11 }}
                >
                  Noise Print
                </button>
              </div>

              <button
                type="button"
                aria-label="Scope Inverted Trace"
                aria-pressed={showInvertedOverlay}
                onClick={() => setShowInvertedOverlay(!showInvertedOverlay)}
                className={`transport-btn ${showInvertedOverlay ? 'is-invert' : ''}`}
                style={{ height: 26, padding: '0 8px', fontSize: 10 }}
              >
                {showInvertedOverlay ? 'INV Scope ON' : 'Show INV Trace'}
              </button>
            </div>

            <div className="knob-bank knob-bank-2">
              <RotaryKnob
                label="Cancel Mix"
                ariaLabel="Phase Cancel Mix"
                min={0}
                max={150}
                step={5}
                defaultValue={100}
                value={Math.round(dspConfig.phaseCancelMix * 100)}
                onChange={(v) => updateDspConfig({ phaseCancelMix: v / 100 })}
                formatValue={(v) => `${Math.round(v)}%`}
                accentColor="#e07cff"
              />
              <RotaryKnob
                label="Phase Trim"
                ariaLabel="Phase Alignment Shift Samples"
                min={-8}
                max={8}
                step={1}
                defaultValue={0}
                bipolar
                value={dspConfig.phaseCancelShiftSamples}
                onChange={(v) => updateDspConfig({ phaseCancelShiftSamples: Math.round(v) })}
                formatValue={(v) => `${v > 0 ? '+' : ''}${Math.round(v)} smp`}
                accentColor="#7fcfff"
              />
            </div>

            <div className="rack-grid-2">
              <div className="rack-readout-box" style={{ padding: '6px 9px' }}>
                <span className="rack-field-label">Cancel Depth</span>
                <span
                  className="font-mono-tech"
                  data-testid="phase-cancel-depth-value"
                  style={{
                    fontWeight: 600,
                    color:
                      dspConfig.phaseCancelEnabled && snapshot.meters.phaseCancelDb > 0.2
                        ? '#e07cff'
                        : 'var(--md-sys-color-on-surface-variant)',
                  }}
                >
                  {dspConfig.phaseCancelEnabled && !bypassDsp ? `-${snapshot.meters.phaseCancelDb.toFixed(1)} dB` : 'STANDBY'}
                </span>
              </div>

              <div className="rack-readout-box" style={{ padding: '6px 9px' }}>
                <span className="rack-field-label">Print Buffer</span>
                <span
                  className="font-mono-tech"
                  data-testid="phase-print-status"
                  style={{
                    fontWeight: 600,
                    color: preamp.noisePrintReady ? 'var(--md-sys-color-success)' : 'var(--md-sys-color-on-surface-variant)',
                  }}
                >
                  {preamp.noisePrintCapturing ? 'CAPTURING' : preamp.noisePrintReady ? 'READY 1024' : 'EMPTY'}
                </span>
              </div>
            </div>
          </div>
        </article>

        {/* Module 2: Input Trim & Parametric 3-Band Voice EQ */}
        <article className="console-panel" aria-label="Channel Strip Pre-Gain and 3-Band EQ">
          <div className="panel-header" style={{ padding: '8px 12px' }}>
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}>
              <Sliders size={14} style={{ color: 'var(--md-sys-color-primary)' }} aria-hidden="true" />
              <h3 className="panel-title">Input Trim &amp; 3-Band Voice EQ</h3>
            </div>
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <button
                type="button"
                aria-label="Toggle Dashboard HPF"
                aria-pressed={dspConfig.hpfEnabled}
                onClick={() => updateDspConfig({ hpfEnabled: !dspConfig.hpfEnabled })}
                className={`transport-btn ${dspConfig.hpfEnabled && !bypassDsp ? 'is-active' : ''}`}
                style={{ height: 24, padding: '0 7px', fontSize: 10 }}
              >
                HPF
              </button>
              <button
                type="button"
                aria-label="Toggle Dashboard 3-Band EQ"
                aria-pressed={dspConfig.eqEnabled}
                onClick={() => updateDspConfig({ eqEnabled: !dspConfig.eqEnabled })}
                className={`transport-btn ${dspConfig.eqEnabled && !bypassDsp ? 'is-active' : ''}`}
                style={{ height: 24, padding: '0 7px', fontSize: 10 }}
              >
                EQ
              </button>
              <button
                type="button"
                aria-label="Flatten EQ and Trim"
                onClick={handleFlatEq}
                className="transport-btn"
                style={{ height: 24, padding: '0 7px', fontSize: 10 }}
              >
                <RotateCcw size={10} aria-hidden="true" />
                <span>Flat</span>
              </button>
            </div>
          </div>

          <div className="console-panel-padded" style={{ gap: 10, padding: '10px 12px' }}>
            <div className="knob-bank knob-bank-4">
              <RotaryKnob
                label="HPF Cut"
                ariaLabel="Dashboard HPF Cutoff Hz"
                min={40}
                max={200}
                step={5}
                defaultValue={85}
                value={dspConfig.hpfCutoffHz}
                onChange={(v) => updateDspConfig({ hpfCutoffHz: Math.round(v), hpfEnabled: true })}
                formatValue={(v) => `${Math.round(v)} Hz`}
                accentColor="#7fcfff"
              />
              <RotaryKnob
                label="Low 120Hz"
                ariaLabel="Dashboard EQ Low Gain dB"
                min={-12}
                max={12}
                step={0.5}
                defaultValue={0}
                bipolar
                value={dspConfig.eqLowGainDb}
                onChange={(v) => updateDspConfig({ eqLowGainDb: v, eqEnabled: true })}
                formatValue={formatSignedDb}
                accentColor="#a8c7fa"
              />
              <RotaryKnob
                label="Mid Sweep"
                ariaLabel="Dashboard EQ Mid Gain dB"
                min={-12}
                max={12}
                step={0.5}
                defaultValue={1.5}
                bipolar
                value={dspConfig.eqMidGainDb}
                onChange={(v) => updateDspConfig({ eqMidGainDb: v, eqEnabled: true })}
                formatValue={formatSignedDb}
                accentColor="#a8c7fa"
              />
              <RotaryKnob
                label="High 8kHz"
                ariaLabel="Dashboard EQ High Gain dB"
                min={-12}
                max={12}
                step={0.5}
                defaultValue={1.0}
                bipolar
                value={dspConfig.eqHighGainDb}
                onChange={(v) => updateDspConfig({ eqHighGainDb: v, eqEnabled: true })}
                formatValue={formatSignedDb}
                accentColor="#a8c7fa"
              />
            </div>

            <div className="tool-slider-row">
              <div className="tool-slider-head">
                <span>Pre-Gain Trim</span>
                <span className="font-mono-tech">{formatSignedDb(dspConfig.inputGainDb)}</span>
              </div>
              <input
                type="range"
                aria-label="Dashboard Pre-Gain Trim dB"
                min={-120}
                max={120}
                step={5}
                value={Math.round(dspConfig.inputGainDb * 10)}
                onChange={(e) => updateDspConfig({ inputGainDb: Number(e.target.value) / 10 })}
                style={{ accentColor: 'var(--md-sys-color-accent)' }}
              />
            </div>

            <div className="rack-grid-2">
              <div className="tool-slider-row">
                <div className="tool-slider-head">
                  <span>Mid Freq</span>
                  <span className="font-mono-tech">{Math.round(dspConfig.eqMidFreqHz)} Hz</span>
                </div>
                <input
                  type="range"
                  aria-label="Dashboard EQ Mid Frequency Hz"
                  min={400}
                  max={4000}
                  step={50}
                  value={Math.round(dspConfig.eqMidFreqHz)}
                  onChange={(e) => updateDspConfig({ eqMidFreqHz: Number(e.target.value), eqEnabled: true })}
                  style={{ accentColor: 'var(--md-sys-color-primary)' }}
                />
              </div>

              <div className="tool-slider-row">
                <div className="tool-slider-head">
                  <span>Mid Q</span>
                  <span className="font-mono-tech">{dspConfig.eqMidQ.toFixed(2)}</span>
                </div>
                <input
                  type="range"
                  aria-label="Dashboard EQ Mid Q"
                  min={50}
                  max={300}
                  step={10}
                  value={Math.round(dspConfig.eqMidQ * 100)}
                  onChange={(e) => updateDspConfig({ eqMidQ: Number(e.target.value) / 100, eqEnabled: true })}
                  style={{ accentColor: 'var(--md-sys-color-primary)' }}
                />
              </div>
            </div>
          </div>
        </article>

        {/* Module 3: Noise Reduction & Console Dynamics */}
        <article className="console-panel" aria-label="Noise Reduction and Broadcast Dynamics">
          <div className="panel-header" style={{ padding: '8px 12px' }}>
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}>
              <Waves size={14} style={{ color: 'var(--md-sys-color-accent)' }} aria-hidden="true" />
              <h3 className="panel-title">Noise Reduction &amp; Dynamics</h3>
            </div>
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
              <button
                type="button"
                aria-label="Toggle Dashboard RNNoise Gate"
                aria-pressed={dspConfig.rnnoiseEnabled}
                onClick={() => updateDspConfig({ rnnoiseEnabled: !dspConfig.rnnoiseEnabled })}
                className={`transport-btn ${dspConfig.rnnoiseEnabled && !bypassDsp ? 'is-active' : ''}`}
                style={{ height: 24, padding: '0 7px', fontSize: 10 }}
              >
                RNNoise
              </button>
              <button
                type="button"
                aria-label="Toggle Dashboard AGC"
                aria-pressed={dspConfig.agcEnabled}
                onClick={() => updateDspConfig({ agcEnabled: !dspConfig.agcEnabled })}
                className={`transport-btn ${dspConfig.agcEnabled && !bypassDsp ? 'is-active' : ''}`}
                style={{ height: 24, padding: '0 7px', fontSize: 10 }}
              >
                AGC
              </button>
              <button
                type="button"
                aria-label="Toggle Dashboard Limiter"
                aria-pressed={dspConfig.limiterEnabled}
                onClick={() => updateDspConfig({ limiterEnabled: !dspConfig.limiterEnabled })}
                className={`transport-btn ${dspConfig.limiterEnabled && !bypassDsp ? 'is-active' : ''}`}
                style={{ height: 24, padding: '0 7px', fontSize: 10 }}
              >
                LIMIT
              </button>
            </div>
          </div>

          <div className="console-panel-padded" style={{ gap: 10, padding: '10px 12px' }}>
            <div className="knob-bank knob-bank-3">
              <RotaryKnob
                label="NR Depth"
                ariaLabel="Dashboard Spectral NR Depth"
                min={0}
                max={100}
                step={5}
                defaultValue={78}
                value={Math.round(dspConfig.deepFilterStrength * 100)}
                onChange={(v) => updateDspConfig({ deepFilterStrength: v / 100, deepFilterEnabled: true })}
                formatValue={(v) => `${Math.round(v)}%`}
                accentColor="#7fcfff"
              />
              <RotaryKnob
                label="AGC LUFS"
                ariaLabel="Dashboard AGC Target LUFS"
                min={-24}
                max={-10}
                step={1}
                defaultValue={-16}
                value={dspConfig.agcTargetLufs}
                onChange={(v) => updateDspConfig({ agcTargetLufs: Math.round(v), agcEnabled: true })}
                formatValue={(v) => `${Math.round(v)}`}
                accentColor="#a8c7fa"
              />
              <RotaryKnob
                label="Ceiling"
                ariaLabel="Dashboard Limiter Ceiling dBTP"
                min={-6}
                max={-0.1}
                step={0.1}
                defaultValue={-1.0}
                value={dspConfig.limiterCeilingDb}
                onChange={(v) => updateDspConfig({ limiterCeilingDb: v, limiterEnabled: true })}
                formatValue={(v) => `${v.toFixed(1)} dB`}
                accentColor="#ffb300"
              />
            </div>

            <div className="tool-slider-row">
              <div className="tool-slider-head">
                <span>VAD Gate Sensitivity</span>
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

            <div className="rack-grid-2">
              <div className="tool-slider-row">
                <div className="tool-slider-head">
                  <span>Wet/Dry DSP Mix</span>
                  <span className="font-mono-tech">{Math.round(dspConfig.wetDryMix * 100)}%</span>
                </div>
                <input
                  type="range"
                  aria-label="Dashboard Wet Dry Mix"
                  min={0}
                  max={100}
                  step={5}
                  value={Math.round(dspConfig.wetDryMix * 100)}
                  onChange={(e) => updateDspConfig({ wetDryMix: Number(e.target.value) / 100 })}
                  style={{ accentColor: 'var(--md-sys-color-accent)' }}
                />
              </div>

              <div className="tool-slider-row">
                <div className="tool-slider-head">
                  <span>Monitor Out</span>
                  <span className="font-mono-tech">{Math.round(dspConfig.monitorGain * 100)}%</span>
                </div>
                <input
                  type="range"
                  aria-label="Dashboard Monitor Gain"
                  min={0}
                  max={150}
                  step={5}
                  value={Math.round(dspConfig.monitorGain * 100)}
                  onChange={(e) => updateDspConfig({ monitorGain: Number(e.target.value) / 100 })}
                  style={{ accentColor: 'var(--md-sys-color-primary)' }}
                />
              </div>
            </div>
          </div>
        </article>

        {/* Module 4: Audio Quality & Signal Integrity */}
        <article className="console-panel" aria-label="Audio Quality and Signal Integrity">
          <div className="panel-header" style={{ padding: '8px 12px' }}>
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}>
              <ShieldCheck size={14} style={{ color: 'var(--md-sys-color-success)' }} aria-hidden="true" />
              <h3 className="panel-title">Audio Quality &amp; Integrity</h3>
            </div>
            <button
              type="button"
              onClick={resetClipCounter}
              aria-label="Reset Clip Counter"
              className="transport-btn"
              style={{ height: 24, padding: '0 7px', fontSize: 10 }}
            >
              Reset Clips
            </button>
          </div>

          <div className="console-panel-padded" style={{ gap: 8, padding: '10px 12px' }}>
            <div className="rack-grid-2">
              <div className="rack-readout-box" style={{ padding: '7px 9px' }}>
                <span className="rack-field-label">Signal-to-Noise</span>
                <span
                  className="font-mono-tech"
                  data-testid="quality-snr-value"
                  style={{ fontWeight: 600, color: quality.snrDb !== null ? 'var(--md-sys-color-success)' : 'var(--md-sys-color-on-surface-variant)' }}
                >
                  {quality.snrDb !== null ? `${quality.snrDb.toFixed(1)} dB` : '--'}
                </span>
              </div>

              <div className="rack-readout-box" style={{ padding: '7px 9px' }}>
                <span className="rack-field-label">Headroom</span>
                <span
                  className="font-mono-tech"
                  data-testid="quality-headroom-value"
                  style={{
                    fontWeight: 600,
                    color:
                      quality.headroomDb === null
                        ? 'var(--md-sys-color-on-surface-variant)'
                        : quality.headroomDb < 1.0
                          ? 'var(--md-sys-color-warning)'
                          : 'var(--md-sys-color-accent)',
                  }}
                >
                  {quality.headroomDb !== null ? `${quality.headroomDb.toFixed(1)} dB` : '--'}
                </span>
              </div>

              <div className="rack-readout-box" style={{ padding: '7px 9px' }}>
                <span className="rack-field-label">Noise Floor</span>
                <span className="font-mono-tech" style={{ fontWeight: 600 }}>
                  {quality.noiseFloorDb !== null ? `${quality.noiseFloorDb.toFixed(1)} dBFS` : '--'}
                </span>
              </div>

              <div className="rack-readout-box" style={{ padding: '7px 9px' }}>
                <span className="rack-field-label">Crest Factor</span>
                <span className="font-mono-tech" style={{ fontWeight: 600 }}>
                  {quality.crestFactorDb !== null ? `${quality.crestFactorDb.toFixed(1)} dB` : '--'}
                </span>
              </div>

              <div className="rack-readout-box" style={{ padding: '7px 9px' }}>
                <span className="rack-field-label">DC Offset</span>
                <span
                  className="font-mono-tech"
                  data-testid="quality-dc-value"
                  style={{
                    fontWeight: 600,
                    color:
                      quality.dcOffsetPct !== null && quality.dcOffsetPct > 1.0
                        ? 'var(--md-sys-color-warning)'
                        : 'var(--md-sys-color-on-surface)',
                  }}
                >
                  {quality.dcOffsetPct !== null ? `${quality.dcOffsetPct.toFixed(2)}%` : '--'}
                </span>
              </div>

              <div className="rack-readout-box" style={{ padding: '7px 9px' }}>
                <span className="rack-field-label">Clipped Smp</span>
                <span
                  className="font-mono-tech"
                  data-testid="quality-clips-value"
                  style={{
                    fontWeight: 600,
                    color: quality.clippedSamples > 0 ? 'var(--md-sys-color-error)' : 'var(--md-sys-color-success)',
                  }}
                >
                  {quality.clippedSamples}
                </span>
              </div>
            </div>

            <div className="rack-readout-box" style={{ padding: '7px 9px' }}>
              <span className="rack-field-label">Limiter Gain Reduction</span>
              <span
                className="font-mono-tech"
                style={{ fontWeight: 600, color: quality.gainReductionDb > 0.5 ? 'var(--md-sys-color-warning)' : 'var(--md-sys-color-on-surface)' }}
              >
                {quality.gainReductionDb.toFixed(1)} dB
              </span>
            </div>

            <div className="rack-readout-box" style={{ padding: '7px 9px' }}>
              <span className="rack-field-label">Capture Stream</span>
              <span className="font-mono-tech" style={{ fontSize: 11, fontWeight: 600, color: 'var(--md-sys-color-primary)' }}>
                {bitDepth} · {(snapshot.actualSampleRate / 1000).toFixed(1)} kHz · {pcmBitrateKbps} kbps · {driverMode === 'asio' ? 'ASIO' : rawCaptureMode ? 'RAW' : 'OS FX'}
              </span>
            </div>
          </div>
        </article>
      </div>
    </section>
  );
}
