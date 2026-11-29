import { useEffect, useRef } from 'react';
import { RotateCcw, ZoomIn, ZoomOut } from 'lucide-react';
import { useStudio } from '../stores/studioStore';

export function WaveformCanvas() {
  const {
    engine,
    waveformZoom,
    setWaveformZoom,
    timeScaleMs,
    setTimeScaleMs,
    peakHoldEnabled,
    setPeakHoldEnabled,
    showRawOverlay,
    setShowRawOverlay,
    showInvertedOverlay,
    setShowInvertedOverlay,
    dspConfig,
    resolvedTheme,
    snapshot,
  } = useStudio();

  const sampleRate = snapshot.actualSampleRate;
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const peakHoldEnvelopeRef = useRef<Float32Array>(new Float32Array(1024));

  useEffect(() => {
    let rafId = 0;
    const render = () => {
      const canvas = canvasRef.current;
      if (canvas) {
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const rect = canvas.getBoundingClientRect();
        const width = Math.max(300, Math.floor(rect.width));
        const height = Math.max(160, Math.floor(rect.height));

        if (canvas.width !== Math.floor(width * dpr) || canvas.height !== Math.floor(height * dpr)) {
          canvas.width = Math.floor(width * dpr);
          canvas.height = Math.floor(height * dpr);
        }

        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.save();
          ctx.scale(dpr, dpr);

          // Studio oscilloscope background
          ctx.fillStyle = resolvedTheme === 'dark' ? '#0B0C0D' : '#111317';
          ctx.fillRect(0, 0, width, height);

          // Horizontal dBFS graticule
          const gridLines = [-0.75, -0.5, -0.25, 0, 0.25, 0.5, 0.75];
          ctx.strokeStyle = 'rgba(255, 255, 255, 0.065)';
          ctx.lineWidth = 1;
          for (const g of gridLines) {
            const y = height / 2 - g * (height * 0.43);
            ctx.beginPath();
            ctx.moveTo(0, y);
            ctx.lineTo(width, y);
            ctx.stroke();
          }

          // Vertical time divisions (10 divisions across screen)
          const divisions = 10;
          const vStep = width / divisions;
          for (let d = 1; d < divisions; d++) {
            const x = d * vStep;
            ctx.beginPath();
            ctx.moveTo(x, 0);
            ctx.lineTo(x, height);
            ctx.stroke();
          }

          // Center 0-crossing axis
          ctx.strokeStyle = 'rgba(168, 199, 250, 0.28)';
          ctx.beginPath();
          ctx.moveTo(0, height / 2);
          ctx.lineTo(width, height / 2);
          ctx.stroke();

          // Calculate visible samples based on timeScaleMs * 10 divs / zoom
          const totalWindowMs = (timeScaleMs * 10) / waveformZoom;
          const maxSamples = Math.max(256, engine.waveformHistoryProc.length);
          const windowSamples = Math.max(256, Math.min(maxSamples, Math.floor((totalWindowMs / 1000) * sampleRate)));
          const raw = engine.readOrderedHistory(engine.waveformHistoryRaw, windowSamples);
          const proc = engine.readOrderedHistory(engine.waveformHistoryProc, windowSamples);

          // Optional RAW input trace
          if (showRawOverlay) {
            ctx.strokeStyle = 'rgba(255, 179, 0, 0.36)';
            ctx.lineWidth = 1.2;
            ctx.beginPath();
            for (let x = 0; x < width; x++) {
              const idx = Math.floor((x / width) * raw.length);
              const y = height / 2 - raw[idx] * (height * 0.43);
              if (x === 0) ctx.moveTo(x, y);
              else ctx.lineTo(x, y);
            }
            ctx.stroke();
          }

          // Optional Phase-Inverted cancellation wave trace (on-demand)
          if (showInvertedOverlay) {
            const inv = engine.readOrderedHistory(engine.waveformHistoryInverted, windowSamples);
            ctx.strokeStyle = dspConfig.phaseCancelEnabled
              ? 'rgba(224, 124, 255, 0.85)'
              : 'rgba(224, 124, 255, 0.32)';
            ctx.lineWidth = 1.3;
            ctx.beginPath();
            for (let x = 0; x < width; x++) {
              const idx = Math.floor((x / width) * inv.length);
              const y = height / 2 - inv[idx] * (height * 0.43);
              if (x === 0) ctx.moveTo(x, y);
              else ctx.lineTo(x, y);
            }
            ctx.stroke();
          }

          // RMS envelope fill
          const rmsBins = 96;
          const samplesPerBin = Math.max(1, Math.floor(proc.length / rmsBins));
          ctx.fillStyle = 'rgba(127, 207, 255, 0.14)';
          ctx.beginPath();
          for (let b = 0; b < rmsBins; b++) {
            let sum = 0;
            const start = b * samplesPerBin;
            for (let k = 0; k < samplesPerBin; k++) {
              const s = proc[start + k] ?? 0;
              sum += s * s;
            }
            const rms = Math.sqrt(sum / samplesPerBin);
            const x = (b / (rmsBins - 1)) * width;
            const yTop = height / 2 - rms * (height * 0.43);
            if (b === 0) ctx.moveTo(x, yTop);
            else ctx.lineTo(x, yTop);
          }
          for (let b = rmsBins - 1; b >= 0; b--) {
            let sum = 0;
            const start = b * samplesPerBin;
            for (let k = 0; k < samplesPerBin; k++) {
              const s = proc[start + k] ?? 0;
              sum += s * s;
            }
            const rms = Math.sqrt(sum / samplesPerBin);
            const x = (b / (rmsBins - 1)) * width;
            const yBot = height / 2 + rms * (height * 0.43);
            ctx.lineTo(x, yBot);
          }
          ctx.closePath();
          ctx.fill();

          // Peak Hold trace
          if (peakHoldEnabled) {
            const env = peakHoldEnvelopeRef.current;
            const step = env.length / width;
            ctx.strokeStyle = 'rgba(168, 199, 250, 0.42)';
            ctx.lineWidth = 1;
            ctx.beginPath();
            for (let x = 0; x < width; x++) {
              const sampleIdx = Math.floor((x / width) * proc.length);
              const envIdx = Math.min(env.length - 1, Math.floor(x * step));
              const absVal = Math.abs(proc[sampleIdx]);
              if (absVal > env[envIdx]) env[envIdx] = absVal;
              else env[envIdx] *= 0.992;
              const y = height / 2 - env[envIdx] * (height * 0.43);
              if (x === 0) ctx.moveTo(x, y);
              else ctx.lineTo(x, y);
            }
            ctx.stroke();
          }

          // Primary Oscilloscope Processed Trace
          ctx.strokeStyle = '#A8C7FA';
          ctx.lineWidth = 1.75;
          ctx.beginPath();
          for (let x = 0; x < width; x++) {
            const idx = Math.floor((x / width) * proc.length);
            const y = height / 2 - proc[idx] * (height * 0.43);
            if (x === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
          ctx.stroke();

          // Amplitude + Time scale annotations
          ctx.fillStyle = '#9AA0A6';
          ctx.font = '10px "IBM Plex Mono", monospace';
          ctx.fillText('0 dBFS', 8, 14);
          ctx.fillText('-6 dB', 8, height * 0.28);
          ctx.fillText('0.0', 8, height / 2 - 4);
          ctx.fillText('-6 dB', 8, height * 0.74);

          for (let d = 1; d < divisions; d += 2) {
            const msLabel = `${Math.round((d * timeScaleMs) / waveformZoom)}ms`;
            ctx.fillText(msLabel, d * vStep + 4, height - 6);
          }

          ctx.restore();
        }
      }
      rafId = window.requestAnimationFrame(render);
    };

    rafId = window.requestAnimationFrame(render);
    return () => window.cancelAnimationFrame(rafId);
  }, [
    dspConfig.phaseCancelEnabled,
    engine,
    peakHoldEnabled,
    resolvedTheme,
    sampleRate,
    showInvertedOverlay,
    showRawOverlay,
    timeScaleMs,
    waveformZoom,
  ]);

  const handleResetPeaks = () => {
    peakHoldEnvelopeRef.current.fill(0);
    engine.resetPeakHold();
  };

  return (
    <section aria-label="Live Waveform Monitor" className="console-panel waveform-panel">
      <div className="panel-header" style={{ padding: '8px 12px', gap: 8 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
          <h2 className="panel-title">Waveform</h2>
          <span className="panel-meta font-mono-tech" style={{ whiteSpace: 'nowrap' }}>
            RMS {snapshot.meters.outputDb.toFixed(1)} · Peak {snapshot.meters.outputPeakDb.toFixed(1)} dBFS
          </span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
          <select
            aria-label="Waveform time scale"
            value={timeScaleMs}
            onChange={(e) => setTimeScaleMs(Number(e.target.value))}
            className="console-select font-mono-tech"
            style={{ width: 92, height: 26, fontSize: 11, padding: '0 6px' }}
          >
            <option value={5}>5ms/div</option>
            <option value={10}>10ms/div</option>
            <option value={20}>20ms/div</option>
            <option value={50}>50ms/div</option>
          </select>

          <button
            type="button"
            onClick={() => setShowRawOverlay(!showRawOverlay)}
            className={`transport-btn ${showRawOverlay ? 'is-warning' : ''}`}
            style={{ height: 26, padding: '0 8px', fontSize: 11 }}
          >
            RAW
          </button>

          <button
            type="button"
            aria-label="Toggle Inverted Noise Wave Overlay"
            aria-pressed={showInvertedOverlay}
            onClick={() => setShowInvertedOverlay(!showInvertedOverlay)}
            className={`transport-btn ${showInvertedOverlay ? 'is-invert' : ''}`}
            style={{ height: 26, padding: '0 8px', fontSize: 11 }}
            title="Show/hide phase-inverted background cancellation waveform (-1.0x)"
          >
            INV
          </button>

          <button
            type="button"
            onClick={() => setPeakHoldEnabled(!peakHoldEnabled)}
            className={`transport-btn ${peakHoldEnabled ? 'is-active' : ''}`}
            style={{ height: 26, padding: '0 8px', fontSize: 11 }}
          >
            Peak Hold
          </button>

          <button
            type="button"
            onClick={handleResetPeaks}
            aria-label="Reset Peak Hold"
            className="transport-btn"
            style={{ height: 26, padding: '0 8px', fontSize: 11 }}
          >
            <RotateCcw size={11} />
            <span>Reset</span>
          </button>

          <div
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 3,
              height: 26,
              padding: '0 5px',
              border: '1px solid var(--md-sys-color-outline)',
              borderRadius: 6,
              background: 'var(--md-sys-color-surface-container)',
            }}
          >
            <button
              type="button"
              aria-label="Zoom out waveform"
              onClick={() => setWaveformZoom(Math.max(0.5, Number((waveformZoom - 0.5).toFixed(1))))}
              style={{ border: 0, background: 'transparent', color: 'inherit', cursor: 'pointer', display: 'flex' }}
            >
              <ZoomOut size={13} />
            </button>
            <span className="font-mono-tech" style={{ fontSize: 11, width: 34, textAlign: 'center' }}>
              {waveformZoom.toFixed(1)}x
            </span>
            <button
              type="button"
              aria-label="Zoom in waveform"
              onClick={() => setWaveformZoom(Math.min(4.0, Number((waveformZoom + 0.5).toFixed(1))))}
              style={{ border: 0, background: 'transparent', color: 'inherit', cursor: 'pointer', display: 'flex' }}
            >
              <ZoomIn size={13} />
            </button>
          </div>
        </div>
      </div>

      <div className="canvas-well">
        <canvas
          ref={canvasRef}
          data-testid="live-waveform-canvas"
          style={{ width: '100%', height: '100%', display: 'block' }}
        />
        {snapshot.inputKind === 'none' && (
          <div
            style={{
              position: 'absolute',
              inset: 0,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              pointerEvents: 'none',
            }}
          >
            <div
              style={{
                padding: '7px 14px',
                borderRadius: 6,
                border: '1px solid rgba(168, 199, 250, 0.2)',
                background: resolvedTheme === 'light' ? 'rgba(241, 243, 244, 0.92)' : 'rgba(14, 15, 17, 0.92)',
                fontSize: 12,
                color: resolvedTheme === 'light' ? '#444746' : '#C4C7C5',
              }}
            >
              Standby · Connect Microphone or Load Audio File in Devices to capture live audio
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
