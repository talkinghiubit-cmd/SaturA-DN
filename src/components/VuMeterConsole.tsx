import { Volume2, VolumeX } from 'lucide-react';
import { useStudio } from '../stores/studioStore';

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function dbToVuScale(db: number): number {
  // Reference 0 VU = -18 dBFS (Broadcast EBU/SMPTE alignment)
  return clamp(db + 18, -20, 3);
}

function vuToAngleDeg(vu: number): number {
  // -20 VU -> -44 deg, 0 VU -> +16 deg, +3 VU -> +44 deg
  const norm = clamp((vu + 20) / 23, 0, 1);
  return -44 + norm * 88;
}

export function VuArcDial({
  label,
  vuDb,
  peakDb,
  testId,
}: {
  label: string;
  vuDb: number;
  peakDb: number;
  testId: string;
}) {
  const vuVal = dbToVuScale(vuDb);
  const peakVuVal = dbToVuScale(peakDb);
  const needleDeg = vuToAngleDeg(vuVal);
  const peakDeg = vuToAngleDeg(peakVuVal);
  const isOver = peakDb >= -1.0 || vuVal > 0;

  const pivotX = 80;
  const pivotY = 76;
  const needleLen = 54;
  const rad = ((needleDeg - 90) * Math.PI) / 180;
  const tipX = pivotX + Math.cos(rad) * needleLen;
  const tipY = pivotY + Math.sin(rad) * needleLen;

  const peakRad = ((peakDeg - 90) * Math.PI) / 180;
  const peakX1 = pivotX + Math.cos(peakRad) * 44;
  const peakY1 = pivotY + Math.sin(peakRad) * 44;
  const peakX2 = pivotX + Math.cos(peakRad) * 56;
  const peakY2 = pivotY + Math.sin(peakRad) * 56;

  return (
    <div
      className="rack-readout-box"
      style={{
        flexDirection: 'column',
        alignItems: 'stretch',
        gap: 4,
        padding: '6px 8px',
        background: '#111317',
        borderColor: isOver ? 'rgba(244, 67, 54, 0.55)' : 'var(--md-sys-color-outline)',
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <span style={{ fontSize: 10, fontWeight: 700, letterSpacing: '0.07em', textTransform: 'uppercase', color: '#9AA0A6' }}>
          {label}
        </span>
        <span
          className="font-mono-tech"
          style={{
            fontSize: 10,
            fontWeight: 700,
            color: isOver ? '#F44336' : '#FFB300',
            whiteSpace: 'nowrap',
          }}
        >
          {vuVal >= 0 ? `+${vuVal.toFixed(1)}` : vuVal.toFixed(1)} VU
        </span>
      </div>

      <svg
        viewBox="0 0 160 82"
        width="100%"
        height="50"
        role="img"
        aria-label={`${label} VU Meter`}
        data-testid={testId}
        style={{ display: 'block', overflow: 'visible' }}
      >
        {/* Illuminated warm console meter scale */}
        <rect x="4" y="4" width="152" height="74" rx="6" fill="#0B0C0D" stroke="#2B2E33" strokeWidth="1" />
        {/* Safe arc (-20 to 0 VU) */}
        <path
          d="M 28 58 A 56 56 0 0 1 114 26"
          fill="none"
          stroke="#A8C7FA"
          strokeOpacity="0.65"
          strokeWidth="3"
          strokeLinecap="round"
        />
        {/* Red overload zone (0 to +3 VU) */}
        <path
          d="M 114 26 A 56 56 0 0 1 134 38"
          fill="none"
          stroke="#F44336"
          strokeWidth="3.5"
          strokeLinecap="round"
        />

        {/* Tick labels */}
        <text x="20" y="64" fill="#9AA0A6" fontSize="7" fontFamily="'IBM Plex Mono', monospace">-20</text>
        <text x="48" y="34" fill="#9AA0A6" fontSize="7" fontFamily="'IBM Plex Mono', monospace">-7</text>
        <text x="78" y="22" fill="#9AA0A6" fontSize="7" fontFamily="'IBM Plex Mono', monospace">-3</text>
        <text x="108" y="21" fill="#FFB300" fontSize="7" fontWeight="700" fontFamily="'IBM Plex Mono', monospace">0</text>
        <text x="132" y="34" fill="#F44336" fontSize="7" fontWeight="700" fontFamily="'IBM Plex Mono', monospace">+3</text>

        {/* Peak marker */}
        {peakDb > -59 && (
          <line
            x1={peakX1}
            y1={peakY1}
            x2={peakX2}
            y2={peakY2}
            stroke="#FFB300"
            strokeWidth="2"
            strokeLinecap="round"
          />
        )}

        {/* VU Needle */}
        <line
          x1={pivotX}
          y1={pivotY}
          x2={tipX}
          y2={tipY}
          stroke={isOver ? '#F44336' : '#E6E8EB'}
          strokeWidth="2"
          strokeLinecap="round"
        />
        <circle cx={pivotX} cy={pivotY} r="4.5" fill="#2E3134" stroke="#9AA0A6" strokeWidth="1" />
      </svg>

      <div
        className="font-mono-tech"
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          gap: 4,
          fontSize: 9.5,
          whiteSpace: 'nowrap',
          color: '#C4C7C5',
        }}
      >
        <span>AVG {vuDb.toFixed(1)}</span>
        <span style={{ color: peakDb > -3 ? '#F44336' : '#7FCFFF' }}>PK {peakDb.toFixed(1)} dB</span>
      </div>
    </div>
  );
}

export function VuMeterConsole() {
  const { snapshot, dspConfig, setMasterVolume, monitorEnabled, toggleMonitor, engine } = useStudio();
  const { meters } = snapshot;
  const masterPct = Math.round((dspConfig.masterVolume ?? 1.0) * 100);
  const masterDb =
    masterPct <= 0 ? '-∞ dB' : `${20 * Math.log10(dspConfig.masterVolume) >= 0 ? '+' : ''}${(20 * Math.log10(dspConfig.masterVolume)).toFixed(1)} dB`;

  return (
    <section aria-label="Master VU Meter and Output Volume" className="console-panel">
      <div className="panel-header" style={{ padding: '7px 12px' }}>
        <div>
          <h2 className="panel-title">VU Meter &amp; Master</h2>
          <span className="panel-meta font-mono-tech">300ms VU RMS + Peak Hold</span>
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

      <div style={{ padding: '7px 10px', display: 'flex', flexDirection: 'column', gap: 6 }}>
        <div className="rack-grid-2">
          <VuArcDial
            label="Input VU"
            vuDb={meters.inputVuDb}
            peakDb={meters.inputPeakDb}
            testId="vu-meter-input"
          />
          <VuArcDial
            label="Output VU"
            vuDb={meters.outputVuDb}
            peakDb={meters.outputPeakDb}
            testId="vu-meter-output"
          />
        </div>

        <div
          className="rack-readout-box"
          style={{
            flexDirection: 'column',
            alignItems: 'stretch',
            gap: 4,
            padding: '5px 9px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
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
              <span style={{ fontSize: 11, fontWeight: 600 }}>Master Volume</span>
            </div>

            <span
              className="font-mono-tech"
              data-testid="master-volume-value"
              style={{ fontSize: 11, fontWeight: 700, color: masterPct > 100 ? 'var(--md-sys-color-warning)' : 'var(--md-sys-color-primary)' }}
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
        </div>
      </div>
    </section>
  );
}
