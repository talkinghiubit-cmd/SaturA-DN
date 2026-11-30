import { ShieldCheck } from 'lucide-react';
import { useStudio } from '../stores/studioStore';
import { SpectrumAnalyzerCanvas } from './SpectrumAnalyzerCanvas';
import { StripDynamics } from './channel-strip/StripDynamics';
import { StripInputGain } from './channel-strip/StripInputGain';
import { StripMonitoring } from './channel-strip/StripMonitoring';

function bitDepthBits(bd: '32f' | '24bit' | '16bit'): number {
  return bd === '32f' ? 32 : bd === '24bit' ? 24 : 16;
}

export function DashboardToolsDeck() {
  const { snapshot, resetClipCounter, rawCaptureMode, bitDepth } = useStudio();

  const { quality } = snapshot;
  const pcmBitrateKbps = Math.round((snapshot.actualSampleRate * bitDepthBits(bitDepth)) / 1000);

  return (
    <section
      aria-label="Vertical Analog Channel Strip Console and Diagnostics"
      style={{ display: 'flex', flexDirection: 'column', gap: 12 }}
    >
      {/* 3-Column Vertical Channel Strip Console: 01 Gain & EQ | 02 Dynamics | 03 Monitoring & Master */}
      <div className="channel-strip-rack">
        <StripInputGain />
        <StripDynamics />
        <StripMonitoring />
      </div>

      {/* Full-Width Horizontal Audio Quality & Integrity Telemetry Strip */}
      <article className="console-panel" aria-label="Audio Quality and Signal Integrity">
        <div className="panel-header" style={{ padding: '8px 12px', flexWrap: 'wrap', gap: 8 }}>
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}>
            <ShieldCheck size={14} style={{ color: 'var(--md-sys-color-success)' }} aria-hidden="true" />
            <h3 className="panel-title">Audio Quality &amp; Integrity</h3>
          </div>
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <span className="font-mono-tech" style={{ fontSize: 11, fontWeight: 600, color: 'var(--md-sys-color-primary)' }}>
              {bitDepth} · {(snapshot.actualSampleRate / 1000).toFixed(1)} kHz · {pcmBitrateKbps} kbps · {rawCaptureMode ? 'RAW' : 'OS FX'}
            </span>
            <button
              type="button"
              onClick={resetClipCounter}
              aria-label="Reset Clip Counter"
              className="transport-btn"
              style={{ height: 24, padding: '0 8px', fontSize: 10 }}
            >
              Reset Clips
            </button>
          </div>
        </div>

        <div className="console-panel-padded quality-strip-grid" style={{ padding: '10px 12px' }}>
          <div className="rack-readout-box" style={{ padding: '7px 9px' }}>
            <span className="rack-field-label">SNR</span>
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
            <span className="rack-field-label">Floor</span>
            <span className="font-mono-tech" style={{ fontWeight: 600 }}>
              {quality.noiseFloorDb !== null ? `${quality.noiseFloorDb.toFixed(1)} dBFS` : '--'}
            </span>
          </div>

          <div className="rack-readout-box" style={{ padding: '7px 9px' }}>
            <span className="rack-field-label">Crest</span>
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
            <span className="rack-field-label">Clipped / GR</span>
            <span
              className="font-mono-tech"
              data-testid="quality-clips-value"
              style={{
                fontWeight: 600,
                color: quality.clippedSamples > 0 ? 'var(--md-sys-color-error)' : 'var(--md-sys-color-success)',
              }}
            >
              {quality.clippedSamples} · {quality.gainReductionDb.toFixed(1)}dB
            </span>
          </div>
        </div>
      </article>

      <SpectrumAnalyzerCanvas />
    </section>
  );
}
