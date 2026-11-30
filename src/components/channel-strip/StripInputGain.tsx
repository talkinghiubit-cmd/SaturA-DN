import { Activity, AudioWaveform, RotateCcw, Sliders } from 'lucide-react';
import {
  DIGITAL_TRIM_MAX_DB,
  DIGITAL_TRIM_MIN_DB,
  DIGITAL_TRIM_STEP_DB,
  clampDigitalTrimDb,
  dbToLinearGain,
} from '../../dsp/gainKnob';
import {
  STEREO_PAN_MAX,
  STEREO_PAN_MIN,
  STEREO_WIDTH_MAX_PCT,
  STEREO_WIDTH_MIN_PCT,
  clampStereoPan,
  clampStereoWidthPct,
} from '../../dsp/stereoImaging';
import { useStudio } from '../../stores/studioStore';
import type { ChannelLayoutMode } from '../../types/audio';
import { PreampGainModule } from '../PreampGainModule';
import { RotaryKnob } from '../RotaryKnob';

function formatSignedDb(val: number): string {
  const rounded = Math.round(val * 10) / 10;
  return `${rounded > 0 ? '+' : ''}${rounded.toFixed(1)} dB`;
}

const CHANNEL_MODES: Array<{ id: ChannelLayoutMode; label: string; desc: string }> = [
  { id: 'stereo', label: 'Stereo', desc: 'Dual-channel stereo capture & balanced monitor' },
  { id: 'mono-sum', label: 'Mono L+R', desc: 'Sum L+R to mono (-6 dB calibrated)' },
  { id: 'mono-left', label: 'Mono Ch1', desc: 'Isolate Left / Input 1 as true mono' },
  { id: 'mono-right', label: 'Mono Ch2', desc: 'Isolate Right / Input 2 as true mono' },
];

export function StripInputGain() {
  const {
    dspConfig,
    updateDspConfig,
    togglePhaseInvert,
    setChannelLayout,
    bypassDsp,
    snapshot,
    captureNoisePrint,
    clearNoisePrint,
    showInvertedOverlay,
    setShowInvertedOverlay,
  } = useStudio();

  const { preamp } = snapshot;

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
    <article className="console-panel channel-strip" aria-label="Channel Strip 01 Input, Gain and EQ">
      <div className="panel-header strip-header">
        <div style={{ display: 'inline-flex', alignItems: 'center', gap: 7, minWidth: 0 }}>
          <span className="strip-stage-index font-mono-tech">01</span>
          <AudioWaveform size={14} style={{ color: 'var(--md-sys-color-accent)', flexShrink: 0 }} aria-hidden="true" />
          <h3 className="panel-title">Input, Gain &amp; EQ</h3>
        </div>
        <button
          type="button"
          aria-label="Toggle Phase Invert"
          aria-pressed={dspConfig.phaseInvert}
          onClick={togglePhaseInvert}
          className={`transport-btn ${dspConfig.phaseInvert ? 'is-invert' : ''}`}
          style={{ height: 24, padding: '0 9px', fontSize: 10.5, fontWeight: 700 }}
          title="Flip input signal polarity 180° (ø) for phase troubleshooting"
        >
          <span aria-hidden="true" style={{ fontSize: 12 }}>ø</span>
          <span>{dspConfig.phaseInvert ? 'PHASE INV' : 'Phase ø'}</span>
        </button>
      </div>

      {/* Stage 1A: Input Routing & Unified Gain Staging (Preamp + ±24dB Digital Trim) */}
      <section className="strip-section" aria-label="Main Input Channel Strip">
        <div className="strip-section-head">
          <span className="strip-section-title">Input Routing &amp; Gain Stage</span>
          <span className="font-mono-tech" data-testid="channel-layout-status" style={{ fontSize: 10, color: 'var(--md-sys-color-primary)' }}>
            {dspConfig.channelLayout === 'stereo' ? '2CH STEREO' : '1CH MONO'}
          </span>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 4 }}>
          {CHANNEL_MODES.map((m) => (
            <button
              key={m.id}
              type="button"
              aria-label={`Channel Mode ${m.label}`}
              aria-pressed={dspConfig.channelLayout === m.id}
              title={m.desc}
              onClick={() => setChannelLayout(m.id)}
              className={`transport-btn ${dspConfig.channelLayout === m.id ? 'is-active' : ''}`}
              style={{ height: 26, padding: '0 4px', fontSize: 10, justifyContent: 'center' }}
            >
              {m.label}
            </button>
          ))}
        </div>

        <div className="gain-stage-grid" aria-label="Digital Input Trim Gain Stage">
          <div className="gain-preamp-cell">
            <PreampGainModule embedded />
          </div>

          <div className="gain-trim-cell">
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 4 }}>
              <span style={{ fontSize: 10.5, fontWeight: 600 }}>Digital Trim</span>
              <span
                className="font-mono-tech"
                data-testid="digital-trim-value"
                style={{
                  fontSize: 10.5,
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

            <div style={{ display: 'flex', justifyContent: 'center' }}>
              <RotaryKnob
                label="Pre-Dyn Trim"
                ariaLabel="Channel Strip Digital Trim Gain dB"
                min={DIGITAL_TRIM_MIN_DB}
                max={DIGITAL_TRIM_MAX_DB}
                step={DIGITAL_TRIM_STEP_DB}
                defaultValue={0}
                bipolar
                size={46}
                value={dspConfig.digitalTrimDb}
                onChange={(v) => updateDspConfig({ digitalTrimDb: clampDigitalTrimDb(v) })}
                formatValue={formatSignedDb}
                accentColor={
                  dspConfig.digitalTrimDb > 12
                    ? '#f44336'
                    : dspConfig.digitalTrimDb > 0.05
                      ? '#ffb300'
                      : '#7fcfff'
                }
              />
            </div>

            <input
              type="range"
              aria-label="Channel Strip Digital Trim Slider dB"
              min={DIGITAL_TRIM_MIN_DB * 10}
              max={DIGITAL_TRIM_MAX_DB * 10}
              step={5}
              value={Math.round(dspConfig.digitalTrimDb * 10)}
              onChange={(e) => updateDspConfig({ digitalTrimDb: clampDigitalTrimDb(Number(e.target.value) / 10) })}
              style={{ width: '100%', accentColor: 'var(--md-sys-color-accent)' }}
            />

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 4 }}>
              <button
                type="button"
                aria-label="Trim -6 dB Step"
                onClick={() => updateDspConfig({ digitalTrimDb: clampDigitalTrimDb(dspConfig.digitalTrimDb - 6) })}
                className="transport-btn"
                style={{ height: 22, padding: '0 4px', fontSize: 10, justifyContent: 'center' }}
              >
                -6dB
              </button>
              <button
                type="button"
                aria-label="Reset Digital Trim Unity 0 dB"
                disabled={Math.abs(dspConfig.digitalTrimDb) < 0.05}
                onClick={() => updateDspConfig({ digitalTrimDb: 0 })}
                className="transport-btn"
                style={{ height: 22, padding: '0 4px', fontSize: 10, justifyContent: 'center' }}
              >
                0 dB
              </button>
              <button
                type="button"
                aria-label="Trim +6 dB Step"
                onClick={() => updateDspConfig({ digitalTrimDb: clampDigitalTrimDb(dspConfig.digitalTrimDb + 6) })}
                className="transport-btn"
                style={{ height: 22, padding: '0 4px', fontSize: 10, justifyContent: 'center' }}
              >
                +6dB
              </button>
            </div>
          </div>
        </div>

        {/* Stereo Imaging Matrix (Width 0-150% & Constant-Power Pan) */}
        <div
          className="rack-readout-box"
          style={{ flexDirection: 'column', alignItems: 'stretch', gap: 6, padding: '7px 9px' }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
            <span className="strip-section-title" style={{ fontSize: 10 }}>
              Stereo M/S Image
            </span>
            <button
              type="button"
              aria-label="Reset Stereo Width and Pan"
              disabled={dspConfig.stereoWidthPct === 100 && dspConfig.stereoPan === 0}
              onClick={() => updateDspConfig({ stereoWidthPct: 100, stereoPan: 0 })}
              className="transport-btn"
              style={{ height: 20, padding: '0 6px', fontSize: 9.5 }}
            >
              100% / C
            </button>
          </div>
          <div className="rack-grid-2">
            <div className="tool-slider-row">
              <div className="tool-slider-head">
                <span>Width</span>
                <span className="font-mono-tech" data-testid="stereo-width-value">
                  {dspConfig.stereoWidthPct}%
                </span>
              </div>
              <input
                type="range"
                aria-label="Stereo Width Percent"
                min={STEREO_WIDTH_MIN_PCT}
                max={STEREO_WIDTH_MAX_PCT}
                step={5}
                value={dspConfig.stereoWidthPct}
                onChange={(e) => updateDspConfig({ stereoWidthPct: clampStereoWidthPct(Number(e.target.value)) })}
                style={{ accentColor: 'var(--md-sys-color-accent)' }}
              />
            </div>

            <div className="tool-slider-row">
              <div className="tool-slider-head">
                <span>Balance</span>
                <span className="font-mono-tech" data-testid="stereo-pan-value">
                  {dspConfig.stereoPan === 0
                    ? 'C'
                    : dspConfig.stereoPan < 0
                      ? `L${Math.abs(dspConfig.stereoPan)}`
                      : `R${dspConfig.stereoPan}`}
                </span>
              </div>
              <input
                type="range"
                aria-label="Stereo Balance Pan"
                min={STEREO_PAN_MIN}
                max={STEREO_PAN_MAX}
                step={5}
                value={dspConfig.stereoPan}
                onChange={(e) => updateDspConfig({ stereoPan: clampStereoPan(Number(e.target.value)) })}
                style={{ accentColor: 'var(--md-sys-color-primary)' }}
              />
            </div>
          </div>
        </div>
      </section>

      {/* Stage 1B: High-Pass Filter & 3-Band Parametric EQ */}
      <section className="strip-section" aria-label="Channel Strip Pre-Gain and 3-Band EQ">
        <div className="strip-section-head">
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <Sliders size={13} style={{ color: 'var(--md-sys-color-primary)' }} aria-hidden="true" />
            <h4 className="strip-section-title">HPF &amp; 3-Band EQ</h4>
          </div>
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
            <button
              type="button"
              aria-label="Toggle Dashboard HPF"
              aria-pressed={dspConfig.hpfEnabled}
              onClick={() => updateDspConfig({ hpfEnabled: !dspConfig.hpfEnabled })}
              className={`transport-btn ${dspConfig.hpfEnabled && !bypassDsp ? 'is-active' : ''}`}
              style={{ height: 22, padding: '0 7px', fontSize: 10 }}
            >
              HPF
            </button>
            <button
              type="button"
              aria-label="Toggle HPF Slope 12 or 24 dB per octave"
              aria-pressed={dspConfig.hpfSlopeDb === 24}
              onClick={() => updateDspConfig({ hpfSlopeDb: dspConfig.hpfSlopeDb === 24 ? 12 : 24, hpfEnabled: true })}
              className={`transport-btn font-mono-tech ${dspConfig.hpfSlopeDb === 24 && dspConfig.hpfEnabled && !bypassDsp ? 'is-active' : ''}`}
              style={{ height: 22, padding: '0 6px', fontSize: 10 }}
              title="Switch High-Pass slope between 2nd-order (12 dB/oct) and 4th-order Butterworth (24 dB/oct)"
            >
              {dspConfig.hpfSlopeDb}dB
            </button>
            <button
              type="button"
              aria-label="Toggle Dashboard 3-Band EQ"
              aria-pressed={dspConfig.eqEnabled}
              onClick={() => updateDspConfig({ eqEnabled: !dspConfig.eqEnabled })}
              className={`transport-btn ${dspConfig.eqEnabled && !bypassDsp ? 'is-active' : ''}`}
              style={{ height: 22, padding: '0 7px', fontSize: 10 }}
            >
              EQ
            </button>
            <button
              type="button"
              aria-label="Flatten EQ and Trim"
              onClick={handleFlatEq}
              className="transport-btn"
              style={{ height: 22, padding: '0 7px', fontSize: 10 }}
            >
              <RotateCcw size={10} aria-hidden="true" />
              <span>Flat</span>
            </button>
          </div>
        </div>

        <div className="knob-bank knob-bank-4">
          <RotaryKnob
            label="HPF Cut"
            ariaLabel="Dashboard HPF Cutoff Hz"
            min={40}
            max={200}
            step={5}
            defaultValue={85}
            size={42}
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
            size={42}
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
            defaultValue={0}
            bipolar
            size={42}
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
            defaultValue={0}
            bipolar
            size={42}
            value={dspConfig.eqHighGainDb}
            onChange={(v) => updateDspConfig({ eqHighGainDb: v, eqEnabled: true })}
            formatValue={formatSignedDb}
            accentColor="#a8c7fa"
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
      </section>

      {/* Stage 1C: On-Demand Phase-Inverted Background Cancellation (-1.0x) */}
      <section className="strip-section" aria-label="On-Demand Phase-Inverted Background Cancellation" style={{ flex: 1 }}>
        <div className="strip-section-head">
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <Activity size={13} style={{ color: '#E07CFF' }} aria-hidden="true" />
            <h4 className="strip-section-title">Phase Cancel (-1.0x)</h4>
          </div>
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
            <button
              type="button"
              aria-label="Capture Noise Print"
              onClick={captureNoisePrint}
              className={`transport-btn ${preamp.noisePrintCapturing ? 'is-warning' : preamp.noisePrintReady ? 'is-active' : ''}`}
              style={{ height: 22, padding: '0 7px', fontSize: 10 }}
            >
              {preamp.noisePrintCapturing
                ? `${Math.round(preamp.noisePrintProgress * 100)}%`
                : preamp.noisePrintReady
                  ? 'Recapture'
                  : 'Capture'}
            </button>
            {preamp.noisePrintReady && (
              <button
                type="button"
                aria-label="Clear Noise Print"
                onClick={clearNoisePrint}
                className="transport-btn"
                style={{ height: 22, padding: '0 6px', fontSize: 10 }}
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
              style={{ height: 22, padding: '0 8px', fontSize: 10 }}
            >
              {dspConfig.phaseCancelEnabled && !bypassDsp ? 'ON' : 'OFF'}
            </button>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6, flexWrap: 'wrap' }}>
          <div style={{ display: 'inline-flex', gap: 4 }}>
            <button
              type="button"
              aria-label="Adaptive Phase Cancel Mode"
              aria-pressed={dspConfig.phaseCancelMode === 'adaptive'}
              onClick={() => updateDspConfig({ phaseCancelMode: 'adaptive' })}
              className={`transport-btn ${dspConfig.phaseCancelMode === 'adaptive' ? 'is-active' : ''}`}
              style={{ height: 23, padding: '0 8px', fontSize: 10 }}
            >
              Adaptive
            </button>
            <button
              type="button"
              aria-label="Noise Print Phase Cancel Mode"
              aria-pressed={dspConfig.phaseCancelMode === 'noise-print'}
              onClick={() => updateDspConfig({ phaseCancelMode: 'noise-print' })}
              className={`transport-btn ${dspConfig.phaseCancelMode === 'noise-print' ? 'is-invert' : ''}`}
              style={{ height: 23, padding: '0 8px', fontSize: 10 }}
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
            style={{ height: 23, padding: '0 7px', fontSize: 10 }}
          >
            {showInvertedOverlay ? 'INV Trace ON' : 'INV Trace'}
          </button>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'auto minmax(0, 1fr)', gap: 10, alignItems: 'center' }}>
          <div className="knob-bank knob-bank-2" style={{ padding: '6px 8px' }}>
            <RotaryKnob
              label="Mix"
              ariaLabel="Phase Cancel Mix"
              min={0}
              max={150}
              step={5}
              defaultValue={100}
              size={38}
              value={Math.round(dspConfig.phaseCancelMix * 100)}
              onChange={(v) => updateDspConfig({ phaseCancelMix: v / 100 })}
              formatValue={(v) => `${Math.round(v)}%`}
              accentColor="#e07cff"
            />
            <RotaryKnob
              label="Trim"
              ariaLabel="Phase Alignment Shift Samples"
              min={-8}
              max={8}
              step={1}
              defaultValue={0}
              bipolar
              size={38}
              value={dspConfig.phaseCancelShiftSamples}
              onChange={(v) => updateDspConfig({ phaseCancelShiftSamples: Math.round(v) })}
              formatValue={(v) => `${v > 0 ? '+' : ''}${Math.round(v)} smp`}
              accentColor="#7fcfff"
            />
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <div className="rack-readout-box" style={{ padding: '5px 8px' }}>
              <span className="rack-field-label">Cancel Depth</span>
              <span
                className="font-mono-tech"
                data-testid="phase-cancel-depth-value"
                style={{
                  fontSize: 11,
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
            <div className="rack-readout-box" style={{ padding: '5px 8px' }}>
              <span className="rack-field-label">Print Buffer</span>
              <span
                className="font-mono-tech"
                data-testid="phase-print-status"
                style={{
                  fontSize: 11,
                  fontWeight: 600,
                  color: preamp.noisePrintReady ? 'var(--md-sys-color-success)' : 'var(--md-sys-color-on-surface-variant)',
                }}
              >
                {preamp.noisePrintCapturing ? 'CAPTURING' : preamp.noisePrintReady ? 'READY 1024' : 'EMPTY'}
              </span>
            </div>
          </div>
        </div>
      </section>
    </article>
  );
}
