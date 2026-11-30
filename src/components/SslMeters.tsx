import { useStudio } from '../stores/studioStore';
import { PreampGainModule } from './PreampGainModule';

function dbToPercent(db: number, minDb = -60, maxDb = 0): number {
  return Math.max(0, Math.min(100, ((db - minDb) / (maxDb - minDb)) * 100));
}

export function MeterColumn({
  label,
  valueDb,
  peakDb,
  isReduction = false,
}: {
  label: string;
  valueDb: number;
  peakDb?: number;
  isReduction?: boolean;
}) {
  const fillPct = isReduction
    ? Math.max(0, Math.min(100, (valueDb / 30) * 100))
    : dbToPercent(valueDb);
  const peakPct = peakDb !== undefined ? dbToPercent(peakDb) : null;

  const segments = 20;
  const activeSegments = Math.round((fillPct / 100) * segments);
  const peakSegment = peakPct !== null ? Math.round((peakPct / 100) * segments) : -1;

  return (
    <div className="ssl-meter-col">
      <div style={{ fontSize: 10, fontWeight: 500, color: 'var(--md-sys-color-on-surface-variant)', whiteSpace: 'nowrap' }}>
        {label}
      </div>

      <div className="ssl-meter-well">
        {Array.from({ length: segments }).map((_, idx) => {
          const lit = idx < activeSegments;
          const isPeak = idx === peakSegment && peakSegment > 0;
          let segClass = 'ssl-meter-seg';
          if (isReduction) {
            if (lit) segClass += idx > 13 ? ' is-nr' : ' is-nr-low';
          } else if (lit || isPeak) {
            if (idx >= 17) segClass += ' is-red';
            else if (idx >= 13) segClass += ' is-yellow';
            else segClass += ' is-green';
          }
          return <div key={idx} className={segClass} />;
        })}
      </div>

      <div className="font-mono-tech" style={{ fontSize: 10, color: 'var(--md-sys-color-on-surface)', whiteSpace: 'nowrap' }}>
        {isReduction ? `-${valueDb.toFixed(1)}` : `${valueDb.toFixed(1)}`}
      </div>
    </div>
  );
}

export function SslMeters() {
  const { snapshot } = useStudio();
  const { meters } = snapshot;

  return (
    <section aria-label="SSL Preamp and Audio Meters" className="console-panel">
      <div className="panel-header" style={{ padding: '8px 14px' }}>
        <h2 className="panel-title">Preamp & Audio Meters</h2>
        <span className="panel-meta font-mono-tech">PRE · dBFS</span>
      </div>

      <div style={{ padding: '10px 12px' }}>
        <div className="ssl-meters-row">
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
          <PreampGainModule />
        </div>
      </div>
    </section>
  );
}

