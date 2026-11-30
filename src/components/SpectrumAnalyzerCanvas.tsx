import { useEffect, useRef, useState } from 'react';
import { computeCombinedFilterCurveDb } from '../dsp/pipeline';
import { useStudio } from '../stores/studioStore';

const MIN_HZ = 20;
const MAX_HZ = 20000;
const LOG_MIN = Math.log10(MIN_HZ);
const LOG_MAX = Math.log10(MAX_HZ);
const FREQ_MARKERS = [30, 60, 120, 250, 500, 1000, 2000, 4000, 8000, 16000];

// ISO 30-band 1/3-octave center frequencies
const RTA_BANDS_HZ = [
  25, 31.5, 40, 50, 63, 80, 100, 125, 160, 200,
  250, 315, 400, 500, 630, 800, 1000, 1250, 1600, 2000,
  2500, 3150, 4000, 5000, 6300, 8000, 10000, 12500, 16000, 20000,
];

function freqToX(freqHz: number, width: number): number {
  const clamped = Math.max(MIN_HZ, Math.min(MAX_HZ, freqHz));
  return ((Math.log10(clamped) - LOG_MIN) / (LOG_MAX - LOG_MIN)) * width;
}

function xToFreq(x: number, width: number): number {
  const ratio = Math.max(0, Math.min(1, x / Math.max(1, width)));
  return Math.pow(10, LOG_MIN + ratio * (LOG_MAX - LOG_MIN));
}

function dbToY(db: number, height: number, floorDb: number): number {
  const clamped = Math.max(floorDb, Math.min(0, db));
  return ((0 - clamped) / Math.abs(floorDb)) * height;
}

function yToDb(y: number, height: number, floorDb: number): number {
  const ratio = Math.max(0, Math.min(1, y / Math.max(1, height)));
  return -ratio * Math.abs(floorDb);
}

function eqDbToY(eqDb: number, height: number): number {
  const center = height * 0.38;
  const pxPerDb = (height * 0.32) / 18;
  return Math.max(6, Math.min(height - 6, center - eqDb * pxPerDb));
}

export function SpectrumAnalyzerCanvas() {
  const { engine, dspConfig, bypassDsp, resolvedTheme, snapshot } = useStudio();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const sampleRate = snapshot.actualSampleRate || 48000;

  const [displayMode, setDisplayMode] = useState<'fft' | 'rta'>('fft');
  const [peakHold, setPeakHold] = useState(true);
  const [showRaw, setShowRaw] = useState(true);
  const [showProc, setShowProc] = useState(true);
  const [showEqCurve, setShowEqCurve] = useState(true);
  const [floorDb, setFloorDb] = useState<-96 | -60>(-96);

  const hoverRef = useRef<{ x: number; y: number; active: boolean }>({ x: 0, y: 0, active: false });
  const rtaPeakHoldRef = useRef<Float32Array>(new Float32Array(RTA_BANDS_HZ.length).fill(-96));
  const fftPeakHoldRef = useRef<Float32Array>(new Float32Array(512).fill(-96));

  const resetPeaks = () => {
    rtaPeakHoldRef.current.fill(-96);
    fftPeakHoldRef.current.fill(-96);
  };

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

          const dbMarkers = floorDb === -96 ? [-12, -24, -48, -72] : [-10, -20, -30, -45];
          ctx.strokeStyle = 'rgba(255, 255, 255, 0.065)';
          ctx.lineWidth = 1;
          for (const db of dbMarkers) {
            const y = dbToY(db, height, floorDb);
            ctx.beginPath();
            ctx.moveTo(0, y);
            ctx.lineTo(width, y);
            ctx.stroke();
          }

          for (const f of FREQ_MARKERS) {
            const x = freqToX(f, width);
            ctx.beginPath();
            ctx.moveTo(x, 0);
            ctx.lineTo(x, height);
            ctx.stroke();
          }

          // 0 dB EQ reference line
          if (showEqCurve) {
            const eqZeroY = eqDbToY(0, height);
            ctx.strokeStyle = 'rgba(168, 199, 250, 0.16)';
            ctx.setLineDash([4, 4]);
            ctx.beginPath();
            ctx.moveTo(0, eqZeroY);
            ctx.lineTo(width, eqZeroY);
            ctx.stroke();
            ctx.setLineDash([]);
          }

          const rawBins = engine.latestFftRaw;
          const procBins = engine.latestFftProc;
          const binCount = procBins.length;
          const nyquist = sampleRate / 2;

          if (binCount > 2) {
            if (displayMode === 'rta') {
              // 1/3-Octave Pro RTA Bars
              const factor = Math.pow(2, 1 / 6);
              const barHold = rtaPeakHoldRef.current;

              for (let i = 0; i < RTA_BANDS_HZ.length; i++) {
                const fc = RTA_BANDS_HZ[i];
                const fLow = fc / factor;
                const fHigh = fc * factor;
                const x0 = freqToX(Math.max(MIN_HZ, fLow), width);
                const x1 = freqToX(Math.min(MAX_HZ, fHigh), width);
                const bw = Math.max(3, x1 - x0 - 2);
                const bx = x0 + 1;

                const b0 = Math.max(0, Math.min(binCount - 1, Math.floor((fLow / nyquist) * binCount)));
                const b1 = Math.max(b0, Math.min(binCount - 1, Math.ceil((fHigh / nyquist) * binCount)));

                let procMax = -96;
                let rawMax = -96;
                for (let b = b0; b <= b1; b++) {
                  if (procBins[b] > procMax) procMax = procBins[b];
                  if (rawBins[b] > rawMax) rawMax = rawBins[b];
                }

                if (peakHold) {
                  if (procMax >= barHold[i]) barHold[i] = procMax;
                  else barHold[i] = Math.max(-96, barHold[i] - 0.4);
                }

                if (showRaw) {
                  const rawY = dbToY(rawMax, height, floorDb);
                  const rawH = Math.max(0, height - rawY);
                  if (rawH > 1) {
                    ctx.fillStyle = 'rgba(255, 179, 0, 0.22)';
                    ctx.fillRect(bx, rawY, bw, rawH);
                  }
                }

                if (showProc) {
                  const y = dbToY(procMax, height, floorDb);
                  const barH = Math.max(0, height - y);
                  if (barH > 1) {
                    ctx.fillStyle = procMax > -6 ? '#F44336' : procMax > -18 ? '#FFB300' : 'rgba(127, 207, 255, 0.78)';
                    ctx.fillRect(bx, y, bw, barH);
                  }
                }

                if (peakHold && barHold[i] > floorDb + 1) {
                  const py = dbToY(barHold[i], height, floorDb);
                  ctx.fillStyle = '#E6E8EB';
                  ctx.fillRect(bx, Math.max(2, py - 1.5), bw, 1.5);
                }
              }
            } else {
              // Continuous High-Res FFT Line Mode
              if (showRaw) {
                ctx.strokeStyle = 'rgba(255, 179, 0, 0.48)';
                ctx.lineWidth = 1.25;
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
                  const y = dbToY(peakDb, height, floorDb);
                  if (x === 0) ctx.moveTo(x, y);
                  else ctx.lineTo(x, y);
                }
                ctx.stroke();
              }

              if (showProc) {
                const fftHold = fftPeakHoldRef.current;
                const steps = Math.ceil(width / 2);
                ctx.beginPath();
                for (let s = 0; s < steps; s++) {
                  const x = s * 2;
                  const freq = xToFreq(x, width);
                  const fNext = xToFreq(x + 2, width);
                  const b0 = Math.max(0, Math.min(binCount - 1, Math.floor((freq / nyquist) * binCount)));
                  const b1 = Math.max(b0, Math.min(binCount - 1, Math.ceil((fNext / nyquist) * binCount)));
                  let peakDb = -96;
                  for (let b = b0; b <= b1; b++) {
                    if (procBins[b] > peakDb) peakDb = procBins[b];
                  }
                  const hIdx = Math.min(fftHold.length - 1, s);
                  if (peakHold) {
                    if (peakDb >= fftHold[hIdx]) fftHold[hIdx] = peakDb;
                    else fftHold[hIdx] = Math.max(-96, fftHold[hIdx] - 0.35);
                  }
                  const y = dbToY(peakDb, height, floorDb);
                  if (s === 0) ctx.moveTo(x, y);
                  else ctx.lineTo(x, y);
                }
                ctx.strokeStyle = '#7FCFFF';
                ctx.lineWidth = 1.65;
                ctx.stroke();

                ctx.lineTo(width, height);
                ctx.lineTo(0, height);
                ctx.closePath();
                ctx.fillStyle = 'rgba(127, 207, 255, 0.14)';
                ctx.fill();

                if (peakHold) {
                  ctx.strokeStyle = 'rgba(230, 232, 235, 0.42)';
                  ctx.lineWidth = 1;
                  ctx.beginPath();
                  for (let s = 0; s < steps; s++) {
                    const x = s * 2;
                    const hIdx = Math.min(fftHold.length - 1, s);
                    const y = dbToY(fftHold[hIdx], height, floorDb);
                    if (s === 0) ctx.moveTo(x, y);
                    else ctx.lineTo(x, y);
                  }
                  ctx.stroke();
                }
              }
            }
          }

          // Exact mathematical transfer curve (Pre-Gain + HPF + 3-Band EQ)
          const activeCurveConfig = bypassDsp
            ? {
                inputGainDb: 0,
                digitalTrimDb: 0,
                hpfEnabled: false,
                hpfCutoffHz: dspConfig.hpfCutoffHz,
                hpfSlopeDb: dspConfig.hpfSlopeDb,
                eqEnabled: false,
                eqLowGainDb: 0,
                eqMidGainDb: 0,
                eqHighGainDb: 0,
              }
            : dspConfig;

          if (showEqCurve) {
            const curvePoints = 140;
            const freqs: number[] = [];
            for (let i = 0; i < curvePoints; i++) {
              freqs.push(xToFreq((i / (curvePoints - 1)) * width, width));
            }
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
          }

          // Labels
          ctx.fillStyle = '#9AA0A6';
          ctx.font = '10px "IBM Plex Mono", monospace';
          for (const db of dbMarkers) {
            const y = dbToY(db, height, floorDb);
            ctx.fillText(`${db} dB`, 6, Math.min(height - 14, y - 3));
          }
          for (const f of FREQ_MARKERS) {
            const x = freqToX(f, width);
            const label = f >= 1000 ? `${f / 1000}k` : `${f}`;
            if (x < width - 22) {
              ctx.fillText(label, x + 3, height - 5);
            }
          }

          // Interactive cursor crosshair + live Hz / dBFS / EQ readout
          if (hoverRef.current.active) {
            const hx = Math.max(0, Math.min(width, hoverRef.current.x));
            const hy = Math.max(0, Math.min(height, hoverRef.current.y));
            const cursorFreq = xToFreq(hx, width);
            const cursorDb = yToDb(hy, height, floorDb);
            const eqAtCursor = computeCombinedFilterCurveDb([cursorFreq], activeCurveConfig, sampleRate)[0];

            ctx.strokeStyle = 'rgba(230, 232, 235, 0.35)';
            ctx.setLineDash([3, 3]);
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.moveTo(hx, 0);
            ctx.lineTo(hx, height);
            ctx.moveTo(0, hy);
            ctx.lineTo(width, hy);
            ctx.stroke();
            ctx.setLineDash([]);

            const freqLabel = cursorFreq >= 1000 ? `${(cursorFreq / 1000).toFixed(2)} kHz` : `${Math.round(cursorFreq)} Hz`;
            const readout = `${freqLabel} · ${cursorDb.toFixed(1)} dBFS · EQ ${eqAtCursor >= 0 ? '+' : ''}${eqAtCursor.toFixed(1)} dB`;
            ctx.font = '10px "IBM Plex Mono", monospace';
            const tw = ctx.measureText(readout).width + 14;
            const bx = hx + tw + 12 < width ? hx + 8 : Math.max(6, hx - tw - 8);
            const by = hy > 28 ? hy - 24 : hy + 8;

            ctx.fillStyle = 'rgba(11, 12, 13, 0.9)';
            ctx.strokeStyle = 'rgba(168, 199, 250, 0.45)';
            ctx.lineWidth = 1;
            ctx.fillRect(bx, by, tw, 20);
            ctx.strokeRect(bx, by, tw, 20);
            ctx.fillStyle = '#E6E8EB';
            ctx.fillText(readout, bx + 7, by + 13);
          }

          ctx.restore();
        }
      }
      rafId = window.requestAnimationFrame(render);
    };

    rafId = window.requestAnimationFrame(render);
    return () => window.cancelAnimationFrame(rafId);
  }, [bypassDsp, displayMode, dspConfig, engine, floorDb, peakHold, resolvedTheme, sampleRate, showEqCurve, showProc, showRaw]);

  return (
    <section aria-label="Real-Time Spectrum and EQ Transfer Analyzer" className="console-panel">
      <div className="panel-header" style={{ padding: '8px 12px', gap: 8, flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0, flexWrap: 'wrap' }}>
          <h2 className="panel-title">Spectrum &amp; EQ Transfer Analyzer</h2>
          <span className="panel-meta font-mono-tech">
            20 Hz – 20 kHz · FFT {engine.fftSize} · {(sampleRate / 1000).toFixed(1)} kHz
          </span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexWrap: 'wrap' }}>
          <button
            type="button"
            aria-label="FFT Line Mode"
            aria-pressed={displayMode === 'fft'}
            onClick={() => setDisplayMode('fft')}
            className={`transport-btn ${displayMode === 'fft' ? 'is-active' : ''}`}
            style={{ height: 23, padding: '0 7px', fontSize: 10 }}
          >
            FFT Line
          </button>
          <button
            type="button"
            aria-label="1/3 Octave RTA Mode"
            aria-pressed={displayMode === 'rta'}
            onClick={() => setDisplayMode('rta')}
            className={`transport-btn ${displayMode === 'rta' ? 'is-active' : ''}`}
            style={{ height: 23, padding: '0 7px', fontSize: 10 }}
          >
            1/3-Oct RTA
          </button>

          <button
            type="button"
            aria-label="Toggle Spectrum Peak Hold"
            aria-pressed={peakHold}
            onClick={() => setPeakHold((v) => !v)}
            className={`transport-btn ${peakHold ? 'is-active' : ''}`}
            style={{ height: 23, padding: '0 7px', fontSize: 10 }}
          >
            PK Hold
          </button>
          <button
            type="button"
            aria-label="Clear Spectrum Peaks"
            onClick={resetPeaks}
            className="transport-btn"
            style={{ height: 23, padding: '0 7px', fontSize: 10 }}
          >
            CLR
          </button>

          <button
            type="button"
            aria-label="Toggle Spectrum Range"
            onClick={() => setFloorDb((f) => (f === -96 ? -60 : -96))}
            className="transport-btn font-mono-tech"
            style={{ height: 23, padding: '0 7px', fontSize: 10 }}
          >
            {floorDb} dB
          </button>

          <button
            type="button"
            aria-pressed={showRaw}
            onClick={() => setShowRaw((v) => !v)}
            className={`transport-btn ${showRaw ? 'is-warning' : ''}`}
            style={{ height: 23, padding: '0 7px', fontSize: 10 }}
          >
            RAW
          </button>
          <button
            type="button"
            aria-pressed={showProc}
            onClick={() => setShowProc((v) => !v)}
            className={`transport-btn ${showProc ? 'is-active' : ''}`}
            style={{ height: 23, padding: '0 7px', fontSize: 10 }}
          >
            PROC
          </button>
          <button
            type="button"
            aria-pressed={showEqCurve}
            onClick={() => setShowEqCurve((v) => !v)}
            className={`transport-btn ${showEqCurve ? 'is-active' : ''}`}
            style={{ height: 23, padding: '0 7px', fontSize: 10 }}
          >
            EQ Curve
          </button>
        </div>
      </div>

      <div className="canvas-well" style={{ flex: 'none', height: 204, minHeight: 204 }}>
        <canvas
          ref={canvasRef}
          data-testid="spectrum-eq-canvas"
          style={{ width: '100%', height: '100%', display: 'block', cursor: 'crosshair' }}
          onMouseMove={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            hoverRef.current = { x: e.clientX - r.left, y: e.clientY - r.top, active: true };
          }}
          onMouseLeave={() => {
            hoverRef.current.active = false;
          }}
        />
      </div>
    </section>
  );
}
