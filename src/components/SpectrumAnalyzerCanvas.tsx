import { useEffect, useRef } from 'react';
import { computeCombinedFilterCurveDb } from '../dsp/pipeline';
import { useStudio } from '../stores/studioStore';

const MIN_HZ = 20;
const MAX_HZ = 20000;
const LOG_MIN = Math.log10(MIN_HZ);
const LOG_MAX = Math.log10(MAX_HZ);
const FREQ_MARKERS = [30, 60, 120, 250, 500, 1000, 2000, 4000, 8000, 16000];
const DB_MARKERS = [-12, -24, -48, -72];

function freqToX(freqHz: number, width: number): number {
  const clamped = Math.max(MIN_HZ, Math.min(MAX_HZ, freqHz));
  return ((Math.log10(clamped) - LOG_MIN) / (LOG_MAX - LOG_MIN)) * width;
}

function xToFreq(x: number, width: number): number {
  const ratio = Math.max(0, Math.min(1, x / Math.max(1, width)));
  return Math.pow(10, LOG_MIN + ratio * (LOG_MAX - LOG_MIN));
}

function dbToY(db: number, height: number): number {
  const clamped = Math.max(-96, Math.min(0, db));
  return ((0 - clamped) / 96) * height;
}

function eqDbToY(eqDb: number, height: number): number {
  // Center 0 dB filter reference at 38% height so boosts & cuts sit cleanly over the RTA trace
  const center = height * 0.38;
  const pxPerDb = (height * 0.32) / 18;
  return Math.max(6, Math.min(height - 6, center - eqDb * pxPerDb));
}

export function SpectrumAnalyzerCanvas() {
  const { engine, dspConfig, bypassDsp, resolvedTheme, snapshot } = useStudio();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const sampleRate = snapshot.actualSampleRate || 48000;

  useEffect(() => {
    let rafId = 0;

    const render = () => {
      const canvas = canvasRef.current;
      if (canvas) {
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const rect = canvas.getBoundingClientRect();
        const width = Math.max(280, Math.floor(rect.width));
        const height = Math.max(150, Math.floor(rect.height));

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

          // dBFS horizontal graticule
          ctx.strokeStyle = 'rgba(255, 255, 255, 0.065)';
          ctx.lineWidth = 1;
          for (const db of DB_MARKERS) {
            const y = dbToY(db, height);
            ctx.beginPath();
            ctx.moveTo(0, y);
            ctx.lineTo(width, y);
            ctx.stroke();
          }

          // Logarithmic frequency vertical lines
          for (const f of FREQ_MARKERS) {
            const x = freqToX(f, width);
            ctx.beginPath();
            ctx.moveTo(x, 0);
            ctx.lineTo(x, height);
            ctx.stroke();
          }

          // 0 dB EQ reference line
          const eqZeroY = eqDbToY(0, height);
          ctx.strokeStyle = 'rgba(168, 199, 250, 0.16)';
          ctx.setLineDash([4, 4]);
          ctx.beginPath();
          ctx.moveTo(0, eqZeroY);
          ctx.lineTo(width, eqZeroY);
          ctx.stroke();
          ctx.setLineDash([]);

          // Live FFT Raw & Processed spectra (strictly real FFT bins from StudioAudioEngine)
          const rawBins = engine.latestFftRaw;
          const procBins = engine.latestFftProc;
          const binCount = procBins.length;
          const nyquist = sampleRate / 2;

          if (binCount > 2) {
            // Raw pre-DSP input spectrum
            ctx.strokeStyle = 'rgba(255, 179, 0, 0.45)';
            ctx.lineWidth = 1.2;
            ctx.beginPath();
            for (let x = 0; x < width; x += 2) {
              const freq = xToFreq(x, width);
              const fNext = xToFreq(x + 2, width);
              const b0 = Math.max(0, Math.min(binCount - 1, Math.floor((freq / nyquist) * binCount)));
              const b1 = Math.max(b0, Math.min(binCount - 1, Math.ceil((fNext / nyquist) * binCount)));
              let peakDb = -96;
              for (let b = b0; b <= b1; b++) {
                if (rawBins[b] > peakDb) peakDb = rawBins[b];
              }
              const y = dbToY(peakDb, height);
              if (x === 0) ctx.moveTo(x, y);
              else ctx.lineTo(x, y);
            }
            ctx.stroke();

            // Processed output spectrum fill + stroke
            ctx.beginPath();
            for (let x = 0; x < width; x += 2) {
              const freq = xToFreq(x, width);
              const fNext = xToFreq(x + 2, width);
              const b0 = Math.max(0, Math.min(binCount - 1, Math.floor((freq / nyquist) * binCount)));
              const b1 = Math.max(b0, Math.min(binCount - 1, Math.ceil((fNext / nyquist) * binCount)));
              let peakDb = -96;
              for (let b = b0; b <= b1; b++) {
                if (procBins[b] > peakDb) peakDb = procBins[b];
              }
              const y = dbToY(peakDb, height);
              if (x === 0) ctx.moveTo(x, y);
              else ctx.lineTo(x, y);
            }
            ctx.strokeStyle = '#7FCFFF';
            ctx.lineWidth = 1.6;
            ctx.stroke();

            ctx.lineTo(width, height);
            ctx.lineTo(0, height);
            ctx.closePath();
            ctx.fillStyle = 'rgba(127, 207, 255, 0.14)';
            ctx.fill();
          }

          // Exact mathematical transfer curve (Pre-Gain + HPF + 3-Band EQ)
          const curvePoints = 128;
          const freqs: number[] = [];
          for (let i = 0; i < curvePoints; i++) {
            freqs.push(xToFreq((i / (curvePoints - 1)) * width, width));
          }
          const activeCurveConfig = bypassDsp
            ? {
                inputGainDb: 0,
                hpfEnabled: false,
                hpfCutoffHz: dspConfig.hpfCutoffHz,
                eqEnabled: false,
                eqLowGainDb: 0,
                eqMidGainDb: 0,
                eqHighGainDb: 0,
              }
            : dspConfig;
          const curveDb = computeCombinedFilterCurveDb(freqs, activeCurveConfig, sampleRate);

          ctx.strokeStyle = bypassDsp ? 'rgba(154, 160, 166, 0.6)' : '#00C853';
          ctx.lineWidth = 2;
          ctx.beginPath();
          for (let i = 0; i < curvePoints; i++) {
            const x = (i / (curvePoints - 1)) * width;
            const y = eqDbToY(curveDb[i], height);
            if (i === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
          ctx.stroke();

          // Labels
          ctx.fillStyle = '#9AA0A6';
          ctx.font = '10px "IBM Plex Mono", monospace';
          for (const db of DB_MARKERS) {
            const y = dbToY(db, height);
            ctx.fillText(`${db} dB`, 6, Math.min(height - 14, y - 3));
          }
          for (const f of FREQ_MARKERS) {
            const x = freqToX(f, width);
            const label = f >= 1000 ? `${f / 1000}k` : `${f}`;
            if (x < width - 22) {
              ctx.fillText(label, x + 3, height - 5);
            }
          }

          ctx.restore();
        }
      }
      rafId = window.requestAnimationFrame(render);
    };

    rafId = window.requestAnimationFrame(render);
    return () => window.cancelAnimationFrame(rafId);
  }, [bypassDsp, dspConfig, engine, resolvedTheme, sampleRate]);

  return (
    <section aria-label="Real-Time Spectrum and EQ Transfer Analyzer" className="console-panel">
      <div className="panel-header" style={{ padding: '8px 12px', gap: 8 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
          <h2 className="panel-title">Spectrum &amp; EQ Transfer Analyzer</h2>
          <span className="panel-meta font-mono-tech">
            20 Hz – 20 kHz · FFT {engine.fftSize} · {(sampleRate / 1000).toFixed(1)} kHz
          </span>
        </div>
        <div
          className="font-mono-tech"
          style={{ display: 'flex', alignItems: 'center', gap: 12, fontSize: 10, color: 'var(--md-sys-color-on-surface-variant)' }}
        >
          <span style={{ color: '#FFB300' }}>━ RAW FFT</span>
          <span style={{ color: '#7FCFFF' }}>━ PROC FFT</span>
          <span style={{ color: bypassDsp ? '#9AA0A6' : '#00C853' }}>━ EQ+HPF CURVE</span>
        </div>
      </div>

      <div className="canvas-well" style={{ flex: 'none', height: 196, minHeight: 196 }}>
        <canvas
          ref={canvasRef}
          data-testid="spectrum-eq-canvas"
          style={{ width: '100%', height: '100%', display: 'block' }}
        />
      </div>
    </section>
  );
}
