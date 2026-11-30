import { useEffect, useRef, useState } from 'react';
import { useStudio } from '../stores/studioStore';

export function PhaseScopeCanvas() {
  const { engine, snapshot, resolvedTheme, playingSessionId } = useStudio();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [persistTrail, setPersistTrail] = useState(true);
  const [scopeMode, setScopeMode] = useState<'goniometer' | 'xy'>('goniometer');

  const isActive = snapshot.inputKind !== 'none' || playingSessionId !== null;
  const corr = snapshot.meters.phaseCorrelation;
  const lufs = snapshot.meters.momentaryLufs;
  const truePeak = snapshot.meters.truePeakDb;

  useEffect(() => {
    let rafId = 0;

    const render = () => {
      const canvas = canvasRef.current;
      if (canvas) {
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const rect = canvas.getBoundingClientRect();
        const width = Math.max(180, Math.floor(rect.width));
        const height = Math.max(120, Math.floor(rect.height));

        if (canvas.width !== Math.floor(width * dpr) || canvas.height !== Math.floor(height * dpr)) {
          canvas.width = Math.floor(width * dpr);
          canvas.height = Math.floor(height * dpr);
        }

        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.save();
          ctx.scale(dpr, dpr);

          const bgHex = resolvedTheme === 'dark' ? '#0B0C0D' : '#111317';
          if (persistTrail) {
            ctx.fillStyle = resolvedTheme === 'dark' ? 'rgba(11, 12, 13, 0.34)' : 'rgba(17, 19, 23, 0.34)';
            ctx.fillRect(0, 0, width, height);
          } else {
            ctx.fillStyle = bgHex;
            ctx.fillRect(0, 0, width, height);
          }

          const cx = width / 2;
          const cy = height / 2;
          const radius = Math.min(width, height) * 0.44;

          // Circular dB graticule & axes
          ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
          ctx.lineWidth = 1;
          for (const scale of [0.5, 1.0]) {
            ctx.beginPath();
            ctx.arc(cx, cy, radius * scale, 0, Math.PI * 2);
            ctx.stroke();
          }

          ctx.strokeStyle = 'rgba(168, 199, 250, 0.14)';
          ctx.beginPath();
          if (scopeMode === 'goniometer') {
            // Vertical M (L+R) & horizontal S (L-R) + 45 deg L/R axes
            ctx.moveTo(cx, cy - radius);
            ctx.lineTo(cx, cy + radius);
            ctx.moveTo(cx - radius, cy);
            ctx.lineTo(cx + radius, cy);
            const diag = radius * Math.SQRT1_2;
            ctx.moveTo(cx - diag, cy + diag);
            ctx.lineTo(cx + diag, cy - diag);
            ctx.moveTo(cx - diag, cy - diag);
            ctx.lineTo(cx + diag, cy + diag);
          } else {
            ctx.moveTo(cx, cy - radius);
            ctx.lineTo(cx, cy + radius);
            ctx.moveTo(cx - radius, cy);
            ctx.lineTo(cx + radius, cy);
          }
          ctx.stroke();

          // Axis labels
          ctx.fillStyle = '#9AA0A6';
          ctx.font = '9px "IBM Plex Mono", monospace';
          if (scopeMode === 'goniometer') {
            ctx.fillText('+M', cx + 3, cy - radius + 9);
            ctx.fillText('L', cx - radius * 0.72 - 8, cy - radius * 0.72 + 4);
            ctx.fillText('R', cx + radius * 0.72 + 2, cy - radius * 0.72 + 4);
            ctx.fillText('S', cx + radius - 8, cy - 3);
          } else {
            ctx.fillText('+R', cx + 3, cy - radius + 9);
            ctx.fillText('+L', cx + radius - 14, cy - 3);
          }

          if (isActive) {
            const sampleLen = 384;
            const left = engine.readOrderedHistory(engine.waveformHistoryProcL, sampleLen);
            const right = engine.readOrderedHistory(engine.waveformHistoryProcR, sampleLen);

            ctx.strokeStyle = corr < 0 ? 'rgba(244, 67, 54, 0.88)' : 'rgba(127, 207, 255, 0.82)';
            ctx.lineWidth = 1.25;
            ctx.beginPath();

            for (let i = 0; i < sampleLen; i++) {
              const l = left[i];
              const r = right[i];
              let px = 0;
              let py = 0;
              if (scopeMode === 'goniometer') {
                // Standard broadcast goniometer: M = (L+R)/sqrt(2) vertical, S = (L-R)/sqrt(2) horizontal
                const sVal = (l - r) * Math.SQRT1_2;
                const mVal = (l + r) * Math.SQRT1_2;
                px = cx - sVal * radius * 0.85;
                py = cy - mVal * radius * 0.85;
              } else {
                px = cx + l * radius * 0.92;
                py = cy - r * radius * 0.92;
              }
              if (i === 0) ctx.moveTo(px, py);
              else ctx.lineTo(px, py);
            }
            ctx.stroke();

            // Phosphor head dot on newest sample
            const lastL = left[sampleLen - 1] ?? 0;
            const lastR = right[sampleLen - 1] ?? 0;
            const hx =
              scopeMode === 'goniometer'
                ? cx - (lastL - lastR) * Math.SQRT1_2 * radius * 0.85
                : cx + lastL * radius * 0.92;
            const hy =
              scopeMode === 'goniometer'
                ? cy - (lastL + lastR) * Math.SQRT1_2 * radius * 0.85
                : cy - lastR * radius * 0.92;
            ctx.fillStyle = corr < 0 ? '#FFB300' : '#00C853';
            ctx.beginPath();
            ctx.arc(hx, hy, 2.2, 0, Math.PI * 2);
            ctx.fill();
          }

          ctx.restore();
        }
      }
      rafId = window.requestAnimationFrame(render);
    };

    rafId = window.requestAnimationFrame(render);
    return () => window.cancelAnimationFrame(rafId);
  }, [corr, engine, isActive, persistTrail, resolvedTheme, scopeMode]);

  const corrPct = Math.max(0, Math.min(100, ((corr + 1) / 2) * 100));
  const corrColor = !isActive
    ? 'var(--md-sys-color-on-surface-variant)'
    : corr < 0
      ? 'var(--md-sys-color-error)'
      : corr < 0.25
        ? 'var(--md-sys-color-warning)'
        : 'var(--md-sys-color-success)';

  return (
    <section aria-label="Stereo Phase Scope and Loudness" className="console-panel phase-scope-panel">
      <div className="panel-header" style={{ padding: '7px 10px', gap: '6px 8px', flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
          <h2 className="panel-title">Phase Scope</h2>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
          <button
            type="button"
            aria-label="Toggle Scope Geometry Mode"
            onClick={() => setScopeMode((m) => (m === 'goniometer' ? 'xy' : 'goniometer'))}
            className="transport-btn"
            style={{ height: 24, padding: '0 6px', fontSize: 10 }}
          >
            {scopeMode === 'goniometer' ? 'M/S' : 'X/Y'}
          </button>
          <button
            type="button"
            aria-label="Toggle Scope Persistence"
            aria-pressed={persistTrail}
            onClick={() => setPersistTrail((p) => !p)}
            className={`transport-btn ${persistTrail ? 'is-active' : ''}`}
            style={{ height: 24, padding: '0 6px', fontSize: 10 }}
          >
            Persist
          </button>
        </div>
      </div>

      <div className="canvas-well" style={{ minHeight: 112 }}>
        <canvas
          ref={canvasRef}
          data-testid="phase-scope-canvas"
          style={{ width: '100%', height: '100%', display: 'block' }}
        />
        {!isActive && (
          <div
            className="font-mono-tech"
            style={{
              position: 'absolute',
              inset: 0,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              pointerEvents: 'none',
              fontSize: 10.5,
              color: '#9AA0A6',
            }}
          >
            IDLE
          </div>
        )}
      </div>

      <div
        className="font-mono-tech"
        style={{
          padding: '6px 10px',
          borderTop: '1px solid var(--md-sys-color-outline)',
          background: 'var(--md-sys-color-surface-container-low)',
          display: 'flex',
          flexDirection: 'column',
          gap: 4,
          fontSize: 10,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
          <span style={{ color: 'var(--md-sys-color-on-surface-variant)' }}>CORR</span>
          <div
            style={{
              position: 'relative',
              flex: 1,
              height: 6,
              borderRadius: 3,
              background: '#0b0c0d',
              border: '1px solid #2b2e33',
              overflow: 'hidden',
            }}
          >
            <div
              aria-hidden="true"
              style={{
                position: 'absolute',
                left: '50%',
                top: 0,
                bottom: 0,
                width: 1,
                background: 'rgba(255,255,255,0.28)',
              }}
            />
            <div
              style={{
                position: 'absolute',
                top: 0,
                bottom: 0,
                left: corr >= 0 ? '50%' : `${corrPct}%`,
                width: `${Math.abs(corr) * 50}%`,
                background: corr < 0 ? '#f44336' : corr < 0.25 ? '#ffb300' : '#00c853',
                transition: 'all 70ms linear',
              }}
            />
          </div>
          <span data-testid="phase-correlation-value" style={{ fontWeight: 700, color: corrColor, minWidth: 38, textAlign: 'right' }}>
            {isActive ? `${corr >= 0 ? '+' : ''}${corr.toFixed(2)}` : '--'}
          </span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
          <span style={{ color: 'var(--md-sys-color-on-surface-variant)' }}>
            LUFS{' '}
            <strong data-testid="phase-lufs-value" style={{ color: 'var(--md-sys-color-accent)' }}>
              {isActive && lufs > -69 ? `${lufs.toFixed(1)}` : '--'}
            </strong>
          </span>
          <span style={{ color: 'var(--md-sys-color-on-surface-variant)' }}>
            TP{' '}
            <strong style={{ color: truePeak > -0.3 && isActive ? 'var(--md-sys-color-error)' : 'var(--md-sys-color-on-surface)' }}>
              {isActive && truePeak > -59 ? `${truePeak.toFixed(1)} dBTP` : '--'}
            </strong>
          </span>
        </div>
      </div>
    </section>
  );
}
