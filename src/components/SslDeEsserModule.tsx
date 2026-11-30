import { SlidersHorizontal } from 'lucide-react';
import {
  DEESSER_MAX_FREQ_HZ,
  DEESSER_MAX_REDUCTION_DB,
  DEESSER_MAX_THRESH_DB,
  DEESSER_MIN_FREQ_HZ,
  DEESSER_MIN_THRESH_DB,
  DEESSER_STEP_FREQ_HZ,
  DEESSER_STEP_THRESH_DB,
  clampDeEsserFreqHz,
  clampDeEsserThresholdDb,
} from '../dsp/deEsser';
import { useStudio } from '../stores/studioStore';
import { RotaryKnob } from './RotaryKnob';

const SIBILANCE_BAND_TARGETS = [
  { label: 'Male 5.5k', freqHz: 5500 },
  { label: 'Neutral 6.5k', freqHz: 6500 },
  { label: 'Female 7.8k', freqHz: 7800 },
  { label: 'Air 9.5k', freqHz: 9500 },
];

function formatKhz(hz: number): string {
  return `${(hz / 1000).toFixed(1)} kHz`;
}

export function SslDeEsserModule({ embedded = false }: { embedded?: boolean }) {
  const { dspConfig, updateDspConfig, bypassDsp, snapshot } = useStudio();
  const { meters } = snapshot;

  const active = Boolean(dspConfig.deEsserEnabled) && !bypassDsp;
  const grDb = active ? meters.deEsserGainReductionDb : 0;
  const scDb = active ? meters.deEsserSidechainDb : -96;
  const isTaming = active && grDb > 0.3;

  const scPct = Math.max(0, Math.min(100, ((scDb + 60) / 60) * 100));
  const threshPct = Math.max(0, Math.min(100, ((dspConfig.deEsserThresholdDb + 60) / 60) * 100));
  const grPct = Math.max(0, Math.min(100, (grDb / DEESSER_MAX_REDUCTION_DB) * 100));

  const content = (
    <>
      <div className={embedded ? 'strip-section-head' : 'panel-header'} style={embedded ? undefined : { padding: '8px 12px', flexWrap: 'wrap', gap: '6px 10px' }}>
        <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
          <SlidersHorizontal size={13} style={{ color: '#FFB300', flexShrink: 0 }} aria-hidden="true" />
          <h4 className={embedded ? 'strip-section-title' : 'panel-title'} style={{ whiteSpace: 'nowrap' }}>
            SSL Sibilance De-Esser
          </h4>
          <span className="panel-meta font-mono-tech" style={{ whiteSpace: 'nowrap' }}>
            3–12 kHz
          </span>
        </div>

        <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
          <span
            className="font-mono-tech"
            data-testid="deesser-status"
            style={{
              fontSize: 10,
              fontWeight: 700,
              color: !active
                ? 'var(--md-sys-color-on-surface-variant)'
                : isTaming
                  ? 'var(--md-sys-color-warning)'
                  : 'var(--md-sys-color-success)',
            }}
          >
            {!active ? 'BYPASS' : isTaming ? 'TAMING' : 'READY'}
          </span>

          <button
            type="button"
            role="switch"
            aria-label="Toggle SSL De-Esser"
            aria-checked={active}
            disabled={bypassDsp}
            onClick={() => updateDspConfig({ deEsserEnabled: !dspConfig.deEsserEnabled })}
            className={`transport-btn ${active ? 'is-warning' : ''}`}
            style={{ height: 22, padding: '0 8px', fontSize: 10 }}
          >
            {active ? 'DE-ESS IN' : 'BYP'}
          </button>
        </div>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 8, padding: embedded ? 0 : '10px 12px' }}>
        <div className="knob-bank knob-bank-2" style={{ padding: '8px 10px' }}>
          <RotaryKnob
            label="Sibilance Freq"
            ariaLabel="SSL De-Esser Frequency Hz"
            min={DEESSER_MIN_FREQ_HZ}
            max={DEESSER_MAX_FREQ_HZ}
            step={DEESSER_STEP_FREQ_HZ}
            defaultValue={6500}
            size={44}
            value={dspConfig.deEsserFreqHz}
            disabled={bypassDsp}
            onChange={(v) =>
              updateDspConfig({
                deEsserFreqHz: clampDeEsserFreqHz(v),
                deEsserEnabled: true,
              })
            }
            formatValue={formatKhz}
            accentColor="#7fcfff"
          />
          <RotaryKnob
            label="Threshold"
            ariaLabel="SSL De-Esser Threshold dBFS"
            min={DEESSER_MIN_THRESH_DB}
            max={DEESSER_MAX_THRESH_DB}
            step={DEESSER_STEP_THRESH_DB}
            defaultValue={-24}
            size={44}
            value={dspConfig.deEsserThresholdDb}
            disabled={bypassDsp}
            onChange={(v) =>
              updateDspConfig({
                deEsserThresholdDb: clampDeEsserThresholdDb(v),
                deEsserEnabled: true,
              })
            }
            formatValue={(v) => `${Math.round(v)} dB`}
            accentColor="#ffb300"
          />
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 4 }}>
          {SIBILANCE_BAND_TARGETS.map((preset) => {
            const isSelected = Math.abs(dspConfig.deEsserFreqHz - preset.freqHz) < 50;
            return (
              <button
                key={preset.freqHz}
                type="button"
                aria-label={`Set De-Esser Target ${preset.label}`}
                aria-pressed={isSelected}
                disabled={bypassDsp}
                onClick={() =>
                  updateDspConfig({
                    deEsserFreqHz: preset.freqHz,
                    deEsserEnabled: true,
                  })
                }
                className={`transport-btn ${isSelected ? 'is-active' : ''}`}
                style={{ height: 24, padding: '0 4px', fontSize: 10, justifyContent: 'center' }}
              >
                {preset.label}
              </button>
            );
          })}
        </div>

        <div className="rack-grid-2">
          <div
            className="rack-readout-box"
            style={{ flexDirection: 'column', alignItems: 'stretch', gap: 4, padding: '6px 8px' }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: 10 }}>
              <span className="rack-field-label">Sidechain ({formatKhz(dspConfig.deEsserFreqHz)})</span>
              <span
                className="font-mono-tech"
                data-testid="deesser-sidechain-value"
                style={{
                  fontWeight: 700,
                  color:
                    !active || scDb <= -60
                      ? 'var(--md-sys-color-on-surface-variant)'
                      : scDb >= dspConfig.deEsserThresholdDb
                        ? 'var(--md-sys-color-warning)'
                        : 'var(--md-sys-color-accent)',
                }}
              >
                {scDb <= -90 || !active ? '--' : `${scDb.toFixed(1)} dB`}
              </span>
            </div>
            <div
              style={{
                position: 'relative',
                height: 6,
                borderRadius: 3,
                background: '#0b0c0d',
                border: '1px solid #26282c',
                overflow: 'hidden',
              }}
            >
              <div
                style={{
                  width: `${scPct}%`,
                  height: '100%',
                  background:
                    scDb >= dspConfig.deEsserThresholdDb
                      ? 'linear-gradient(90deg, #00c853 0%, #ffb300 70%, #f44336 100%)'
                      : 'linear-gradient(90deg, #00c853 0%, #7fcfff 100%)',
                  transition: 'width 60ms linear',
                }}
              />
              <div
                aria-hidden="true"
                style={{
                  position: 'absolute',
                  top: 0,
                  bottom: 0,
                  left: `${threshPct}%`,
                  width: 2,
                  background: '#ffb300',
                  transform: 'translateX(-1px)',
                }}
              />
            </div>
          </div>

          <div
            className="rack-readout-box"
            style={{ flexDirection: 'column', alignItems: 'stretch', gap: 4, padding: '6px 8px' }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: 10 }}>
              <span className="rack-field-label">Sibilance GR</span>
              <span
                className="font-mono-tech"
                data-testid="deesser-gr-value"
                style={{
                  fontWeight: 700,
                  color: grDb > 0.3 ? 'var(--md-sys-color-warning)' : 'var(--md-sys-color-on-surface-variant)',
                }}
              >
                -{grDb.toFixed(1)} dB
              </span>
            </div>
            <div
              style={{
                height: 6,
                borderRadius: 3,
                background: '#0b0c0d',
                border: '1px solid #26282c',
                overflow: 'hidden',
              }}
            >
              <div
                style={{
                  width: `${grPct}%`,
                  height: '100%',
                  background: grDb > 10 ? 'var(--md-sys-color-error)' : 'var(--md-sys-color-warning)',
                  transition: 'width 60ms linear',
                }}
              />
            </div>
          </div>
        </div>
      </div>
    </>
  );

  if (embedded) {
    return (
      <section className="strip-section" aria-label="SSL Sibilance De-Esser">
        {content}
      </section>
    );
  }

  return (
    <article className="console-panel" aria-label="SSL Sibilance De-Esser">
      {content}
    </article>
  );
}
