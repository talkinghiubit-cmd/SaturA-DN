import { useEffect, useRef, useState } from 'react';
import { useStudio } from '../stores/studioStore';

const BAR_COUNT = 36;
const MIN_HZ = 40;
const MAX_HZ = 20000;
const LOG_MIN = Math.log10(MIN_HZ);
const LOG_MAX = Math.log10(MAX_HZ);

export function ChannelStripSpectrum() {
  const { engine, snapshot, playingSessionId, resolvedTheme } = useStudio();
  const [tap, setTap] = useState<'output' | 'input'>('output');
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const peakHoldRef = useRef<Float32Array>(new Float32Array(BAR_COUNT).fill(-96));
  const fftScratchRef = useRef<Float32Array>(new Float32Array(1024).fill(-96));

  const sampleRate = snapshot.actualSampleRate || 48000;
  const isSignalActive = snapshot.inputKind !== 'none' || playingSessionId !== null;

  useEffect(() => {
    let rafId = 0;

    const render = () => {
      const canvas = canvasRef.current;
      if (canvas) {
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const rect = canvas.getBoundingClientRect();
        const width = Math.max(220, Math.floor(rect.width));
        const height = Math.max(88, Math.floor(rect.height));

        if (canvas.width !== Math.floor(width * dpr) || canvas.height !== Math.floor(height * dpr)) {
          canvas.width = Math.floor(width * dpr);
          canvas.height = Math.floor(height * dpr);
        }

        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.save();
          ctx.scale(dpr, dpr);

          ctx.fillStyle = resolvedTheme === 'dark' ? '#0B0C0D' : '#111317';
          ctx.fillRect(0, 0, width, height);

          // Horizontal dBFS grid
          ctx.strokeStyle = 'rgba(255, 255, 255, 0.06)';
          ctx.lineWidth = 1;
          for (const db of [-12, -24, -48, -72]) {
            const y = ((0 - db) / 96) * height;
            ctx.beginPath();
            ctx.moveTo(0, y);
            ctx.lineTo(width, y);
            ctx.stroke();
          }

          // Prefer real Web Audio API AnalyserNode spectrum; fall back to engine DSP FFT bins when ASIO/idle
          const scratch = fftScratchRef.current;
          const usedAnalyser = engine.readWebAudioAnalyserSpectrum(tap, scratch);
          const bins = usedAnalyser
            ? scratch
            : tap === 'input'
              ? engine.latestFftRaw
              : engine.latestFftProc;

          const binCount = bins.length;
          const nyquist = sampleRate / 2;
          const barGap = 2;
          const barW = Math.max(2, (width - barGap * (BAR_COUNT + 1)) / BAR_COUNT);
          const peakHold = peakHoldRef.current;

          for (let i = 0; i < BAR_COUNT; i++) {
            const f0 = Math.pow(10, LOG_MIN + (i / BAR_COUNT) * (LOG_MAX - LOG_MIN));
            const f1 = Math.pow(10, LOG_MIN + ((i + 1) / BAR_COUNT) * (LOG_MAX - LOG_MIN));
            const b0 = Math.max(0, Math.min(binCount - 1, Math.floor((f0 / nyquist) * binCount)));
            const b1 = Math.max(b0, Math.min(binCount - 1, Math.ceil((f1 / nyquist) * binCount)));

            let maxDb = -96;
            if (isSignalActive) {
              for (let b = b0; b <= b1; b++) {
                if (bins[b] > maxDb) maxDb = bins[b];
              }
            }

            if (maxDb >= peakHold[i]) {
              peakHold[i] = maxDb;
            } else {
              peakHold[i] = Math.max(-96, peakHold[i] - 0.65);
            }

            const norm = Math.max(0, Math.min(1, (maxDb + 96) / 96));
            const peakNorm = Math.max(0, Math.min(1, (peakHold[i] + 96) / 96));
            const barH = norm * (height - 14);
            const x = barGap + i * (barW + barGap);
            const y = height - 12 - barH;

            if (barH > 0.5) {
              if (maxDb > -6) ctx.fillStyle = '#F44336';
              else if (maxDb > -18) ctx.fillStyle = '#FFB300';
              else ctx.fillStyle = tap === 'input' ? '#A8C7FA' : '#7FCFFF';
              ctx.fillRect(x, y, barW, barH);
            }

            const peakY = height - 12 - peakNorm * (height - 14);
            if (peakNorm > 0.02) {
              ctx.fillStyle = 'rgba(230, 232, 235, 0.75)';
              ctx.fillRect(x, Math.max(2, peakY - 1.5), barW, 1.5);
            }
          }

          ctx.fillStyle = '#9AA0A6';
          ctx.font = '9px "IBM Plex Mono", monospace';
          ctx.fillText('40Hz', 4, height - 3);
          ctx.fillText('250', width * 0.28, height - 3);
          ctx.fillText('1k', width * 0.52, height - 3);
          ctx.fillText('4k', width * 0.74, height - 3);
          ctx.fillText('20k', width - 22, height - 3);

          ctx.restore();
        }
      }
      rafId = window.requestAnimationFrame(render);
    };

    rafId = window.requestAnimationFrame(render);
    return () => window.cancelAnimationFrame(rafId);
  }, [engine, isSignalActive, resolvedTheme, sampleRate, tap]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
        <span className="rack-field-label" style={{ textTransform: 'uppercase', letterSpacing: '0.06em', fontSize: 10 }}>
          AnalyserNode Spectrum (FFT 2048)
        </span>
        <div style={{ display: 'inline-flex', gap: 4 }}>
          <button
            type="button"
            aria-label="Channel Strip Spectrum Input Tap"
            aria-pressed={tap === 'input'}
            onClick={() => setTap('input')}
            className={`transport-btn ${tap === 'input' ? 'is-active' : ''}`}
            style={{ height: 20, padding: '0 6px', fontSize: 9 }}
          >
            PRE
          </button>
          <button
            type="button"
            aria-label="Channel Strip Spectrum Output Tap"
            aria-pressed={tap === 'output'}
            onClick={() => setTap('output')}
            className={`transport-btn ${tap === 'output' ? 'is-active' : ''}`}
            style={{ height: 20, padding: '0 6px', fontSize: 9 }}
          >
            POST
          </button>
        </div>
      </div>

      <div
        className="canvas-well"
        style={{
          flex: 'none',
          height: 98,
          minHeight: 98,
          borderRadius: 6,
          overflow: 'hidden',
          border: '1px solid var(--md-sys-color-outline)',
        }}
      >
        <canvas
          ref={canvasRef}
          data-testid="channel-strip-spectrum-canvas"
          style={{ width: '100%', height: '100%', display: 'block' }}
        />
      </div>
    </div>
  );
}
