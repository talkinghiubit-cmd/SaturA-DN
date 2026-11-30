import { useRef } from 'react';
import { Volume2, VolumeX } from 'lucide-react';

interface ConsoleVerticalFaderProps {
  faderDb: number;
  onFaderChange: (db: number) => void;
  monitorEnabled: boolean;
  onToggleMonitor: () => void;
  inputLeftDb: number;
  inputRightDb: number;
  inputLeftPeakDb: number;
  inputRightPeakDb: number;
  isStereo: boolean;
  onResetPeaks: () => void;
}

const LED_SEGMENTS = 26;
const MIN_METER_DB = -60;
const MAX_METER_DB = 0;

// Hardware-like SSL / AVID vertical fader law: +12 dB down to -60 dB (-∞)
const FADER_MIN_DB = -60;
const FADER_MAX_DB = 12;

function dbToNormalizedFader(db: number): number {
  const clamped = Math.max(FADER_MIN_DB, Math.min(FADER_MAX_DB, db));
  // Expand upper region (+12 to -20) for console resolution, compress -20 to -60
  if (clamped >= -20) {
    return 0.35 + ((clamped + 20) / 32) * 0.65;
  }
  return ((clamped - FADER_MIN_DB) / 40) * 0.35;
}

function normalizedToFaderDb(norm: number): number {
  const n = Math.max(0, Math.min(1, norm));
  if (n >= 0.35) {
    const raw = -20 + ((n - 0.35) / 0.65) * 32;
    return Math.round(raw * 2) / 2;
  }
  const raw = FADER_MIN_DB + (n / 0.35) * 40;
  return Math.round(raw);
}

function formatFaderDb(db: number): string {
  if (db <= -59.5) return '-∞ dB';
  return `${db > 0 ? '+' : ''}${db.toFixed(1)} dB`;
}

function dbToLitSegments(db: number): number {
  const clamped = Math.max(MIN_METER_DB, Math.min(MAX_METER_DB, db));
  return Math.round(((clamped - MIN_METER_DB) / (MAX_METER_DB - MIN_METER_DB)) * LED_SEGMENTS);
}

function VerticalMeterBar({
  label,
  valueDb,
  peakDb,
}: {
  label: string;
  valueDb: number;
  peakDb: number;
}) {
  const lit = dbToLitSegments(valueDb);
  const peakSeg = Math.min(LED_SEGMENTS - 1, Math.max(0, dbToLitSegments(peakDb) - 1));

  return (
    <div className="hw-meter-col">
      <div className="hw-meter-well" role="meter" aria-label={`${label} Level`} aria-valuemin={-60} aria-valuemax={0} aria-valuenow={Math.round(valueDb)}>
        {Array.from({ length: LED_SEGMENTS }, (_, idx) => {
          const isLit = idx < lit;
          const isPeak = idx === peakSeg && peakDb > -58;
          let cls = 'hw-meter-seg';
          if (isLit || isPeak) {
            if (idx >= LED_SEGMENTS - 3) cls += ' is-red';
            else if (idx >= LED_SEGMENTS - 8) cls += ' is-amber';
            else cls += ' is-green';
            if (isPeak && !isLit) cls += ' is-peak-hold';
          }
          return <div key={idx} className={cls} />;
        })}
      </div>
      <span className="hw-meter-label font-mono-tech">{label}</span>
      <span className="hw-meter-num font-mono-tech">
        {valueDb <= -59 ? '-∞' : valueDb.toFixed(1)}
      </span>
    </div>
  );
}

export function ConsoleVerticalFader({
  faderDb,
  onFaderChange,
  monitorEnabled,
  onToggleMonitor,
  inputLeftDb,
  inputRightDb,
  inputLeftPeakDb,
  inputRightPeakDb,
  isStereo,
  onResetPeaks,
}: ConsoleVerticalFaderProps) {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const faderNorm = dbToNormalizedFader(faderDb);

  const updateFromClientY = (clientY: number) => {
    const el = trackRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const usableH = Math.max(1, rect.height - 28);
    const relY = clientY - (rect.top + 14);
    const norm = 1 - Math.max(0, Math.min(1, relY / usableH));
    onFaderChange(normalizedToFaderDb(norm));
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    updateFromClientY(e.clientY);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.buttons & 1) === 0) return;
    updateFromClientY(e.clientY);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'ArrowUp' || e.key === 'ArrowRight') {
      e.preventDefault();
      onFaderChange(Math.min(FADER_MAX_DB, faderDb + 1));
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') {
      e.preventDefault();
      onFaderChange(Math.max(FADER_MIN_DB, faderDb - 1));
    } else if (e.key === 'Home') {
      e.preventDefault();
      onFaderChange(0);
    } else if (e.key === 'End') {
      e.preventDefault();
      onFaderChange(FADER_MIN_DB);
    }
  };

  const faderTicks = [
    { label: '+12', db: 12 },
    { label: '+6', db: 6 },
    { label: '0', db: 0 },
    { label: '-5', db: -5 },
    { label: '-10', db: -10 },
    { label: '-20', db: -20 },
    { label: '-40', db: -40 },
    { label: '-∞', db: -60 },
  ];

  const meterTicks = ['0', '-6', '-12', '-18', '-30', '-48', '-60'];

  return (
    <aside className="console-panel hw-channel-strip" aria-label="SSL Vertical Channel Fader and Meter">
      <div className="panel-header" style={{ padding: '9px 12px' }}>
        <div>
          <h2 className="panel-title">CH 01 · RAW Fader</h2>
          <span className="panel-meta font-mono-tech">Pre-Fader .WAV Capture</span>
        </div>
        <button
          type="button"
          onClick={onResetPeaks}
          className="transport-btn font-mono-tech"
          style={{ height: 24, padding: '0 7px', fontSize: 10 }}
        >
          CLR PK
        </button>
      </div>

      {/* Monitor Switch + Readout */}
      <div className="hw-strip-top-controls">
        <button
          type="button"
          aria-label="Toggle Monitor Output"
          aria-pressed={monitorEnabled}
          onClick={onToggleMonitor}
          data-testid="recording-monitor-toggle"
          className={`transport-btn ${monitorEnabled ? 'is-active' : ''}`}
          style={{ flex: 1, height: 32, justifyContent: 'center', fontSize: 11.5 }}
        >
          {monitorEnabled ? <Volume2 size={14} aria-hidden="true" /> : <VolumeX size={14} aria-hidden="true" />}
          <span>{monitorEnabled ? 'MONITOR ON' : 'MONITOR OFF'}</span>
        </button>
      </div>

      {/* Side-by-Side Vertical Meter & Vertical SSL/AVID Fader */}
      <div className="hw-fader-meter-bay">
        {/* Calibrated dBFS Vertical LED Meter */}
        <div className="hw-meter-bay" aria-label="Vertical Peak and RMS Meter">
          <div className="hw-scale-col font-mono-tech" aria-hidden="true">
            {meterTicks.map((t) => (
              <span key={t}>{t}</span>
            ))}
          </div>
          <VerticalMeterBar
            label={isStereo ? 'L' : 'IN'}
            valueDb={inputLeftDb}
            peakDb={inputLeftPeakDb}
          />
          {isStereo && (
            <VerticalMeterBar
              label="R"
              valueDb={inputRightDb}
              peakDb={inputRightPeakDb}
            />
          )}
        </div>

        {/* Authentic Hardware Vertical Channel Fader */}
        <div className="hw-fader-bay">
          <div className="hw-fader-scale font-mono-tech" aria-hidden="true">
            {faderTicks.map((t) => (
              <span
                key={t.label}
                style={{
                  top: `${(1 - dbToNormalizedFader(t.db)) * 100}%`,
                  color: t.db === 0 ? 'var(--md-sys-color-primary)' : undefined,
                  fontWeight: t.db === 0 ? 700 : 500,
                }}
              >
                {t.label}
              </span>
            ))}
          </div>

          <div
            ref={trackRef}
            role="slider"
            tabIndex={0}
            aria-label="Vertical Console Monitor Fader dB"
            aria-valuemin={FADER_MIN_DB}
            aria-valuemax={FADER_MAX_DB}
            aria-valuenow={faderDb}
            aria-valuetext={formatFaderDb(faderDb)}
            data-testid="recording-vertical-fader"
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onKeyDown={handleKeyDown}
            onDoubleClick={() => onFaderChange(0)}
            className="hw-fader-track"
          >
            {/* 0 dB unity reference tick */}
            <div
              className="hw-fader-unity-line"
              style={{ top: `${14 + (1 - dbToNormalizedFader(0)) * 260}px` }}
            />
            <div className="hw-fader-slot" />
            <div
              className="hw-fader-cap"
              style={{
                top: `calc(${(1 - faderNorm) * 100}% * 0.89 + 2px)`,
              }}
            >
              <div className="hw-fader-cap-line" />
            </div>
          </div>
        </div>
      </div>

      {/* Bottom Fader Readout & Unity / Mute Buttons */}
      <div className="hw-fader-footer">
        <div className="rack-readout-box" style={{ padding: '6px 10px' }}>
          <span className="rack-field-label">Fader Level</span>
          <span
            data-testid="fader-db-readout"
            className="font-mono-tech"
            style={{
              fontWeight: 700,
              color: faderDb > 0 ? 'var(--md-sys-color-warning)' : faderDb <= -59.5 ? 'var(--md-sys-color-error)' : 'var(--md-sys-color-primary)',
            }}
          >
            {formatFaderDb(faderDb)}
          </span>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
          <button
            type="button"
            onClick={() => onFaderChange(0)}
            className={`transport-btn font-mono-tech ${Math.abs(faderDb) < 0.25 ? 'is-active' : ''}`}
            style={{ height: 28, justifyContent: 'center', fontSize: 11 }}
          >
            0 dB Unity
          </button>
          <button
            type="button"
            onClick={() => onFaderChange(faderDb <= -59.5 ? 0 : -60)}
            className={`transport-btn font-mono-tech ${faderDb <= -59.5 ? 'is-record-active' : ''}`}
            style={{ height: 28, justifyContent: 'center', fontSize: 11 }}
          >
            {faderDb <= -59.5 ? 'MUTED' : 'MUTE'}
          </button>
        </div>
      </div>
    </aside>
  );
}
