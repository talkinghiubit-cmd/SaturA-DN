import { useEffect, useRef, useState } from 'react';
import { useStudio } from '../stores/studioStore';
import type { ColormapType } from '../types/audio';

const VERTEX_SHADER_SRC = `
attribute vec2 a_pos;
varying vec2 v_uv;
void main() {
  v_uv = a_pos * 0.5 + 0.5;
  gl_Position = vec4(a_pos, 0.0, 1.0);
}
`;

const FRAGMENT_SHADER_SRC = `
precision mediump float;
uniform sampler2D u_tex;
uniform int u_colormap;
uniform float u_scroll;
uniform float u_floor_bias;
varying vec2 v_uv;

vec3 colormapInferno(float v) {
  vec3 c0 = vec3(0.05, 0.05, 0.09);
  vec3 c1 = vec3(0.45, 0.11, 0.45);
  vec3 c2 = vec3(0.91, 0.42, 0.20);
  vec3 c3 = vec3(0.99, 0.94, 0.65);
  if (v < 0.33) return mix(c0, c1, v / 0.33);
  if (v < 0.68) return mix(c1, c2, (v - 0.33) / 0.35);
  return mix(c2, c3, (v - 0.68) / 0.32);
}

vec3 colormapSslAmber(float v) {
  return vec3(0.07 + v * 0.93, 0.07 + pow(v, 1.35) * 0.66, 0.08 + pow(v, 2.4) * 0.16);
}

vec3 colormapArctic(float v) {
  return vec3(0.05 + pow(v, 2.0) * 0.70, 0.07 + v * 0.76, 0.11 + pow(v, 0.72) * 0.88);
}

vec3 colormapViridis(float v) {
  return vec3(0.14 + pow(v, 1.7) * 0.84, 0.08 + v * 0.80, 0.30 + sin(v * 3.14159) * 0.45);
}

void main() {
  float x = fract(v_uv.x + u_scroll);
  float raw = texture2D(u_tex, vec2(x, v_uv.y)).r;
  float val = clamp((raw - u_floor_bias) / max(0.25, 1.0 - u_floor_bias), 0.0, 1.0);
  vec3 color = colormapInferno(val);
  if (u_colormap == 1) color = colormapSslAmber(val);
  else if (u_colormap == 2) color = colormapArctic(val);
  else if (u_colormap == 3) color = colormapViridis(val);
  gl_FragColor = vec4(color, 1.0);
}
`;

function mapColor2d(norm: number, colormap: ColormapType): [number, number, number] {
  const v = Math.max(0, Math.min(1, norm));
  if (colormap === 'ssl-amber') {
    return [Math.round(18 + v * 237), Math.round(18 + Math.pow(v, 1.35) * 168), Math.round(20 + Math.pow(v, 2.5) * 40)];
  }
  if (colormap === 'arctic') {
    return [Math.round(12 + Math.pow(v, 2.1) * 180), Math.round(18 + v * 195), Math.round(28 + Math.pow(v, 0.7) * 225)];
  }
  if (colormap === 'viridis') {
    return [Math.round(35 + Math.pow(v, 1.7) * 215), Math.round(20 + v * 205), Math.round(75 + Math.sin(v * Math.PI) * 115)];
  }
  if (v < 0.33) {
    const t = v / 0.33;
    return [Math.round(13 + t * 88), Math.round(14 + t * 10), Math.round(24 + t * 96)];
  }
  if (v < 0.68) {
    const t = (v - 0.33) / 0.35;
    return [Math.round(101 + t * 130), Math.round(24 + t * 82), Math.round(120 - t * 68)];
  }
  const t = (v - 0.68) / 0.32;
  return [Math.round(231 + t * 24), Math.round(106 + t * 138), Math.round(52 + t * 128)];
}

export function SpectrogramCanvas() {
  const { engine, fftSize, setFftSize, colormap, setColormap, snapshot } = useStudio();
  const sampleRate = snapshot.actualSampleRate;
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const lastFrameRef = useRef(-1);
  const [renderBackend, setRenderBackend] = useState<'WebGL' | 'Canvas2D'>('WebGL');
  const [floorDb, setFloorDb] = useState<-90 | -80 | -70 | -60>(-80);
  const [hoverFreqLabel, setHoverFreqLabel] = useState<string | null>(null);
  const colormapRef = useRef<ColormapType>(colormap);
  colormapRef.current = colormap;
  const floorDbRef = useRef(floorDb);
  floorDbRef.current = floorDb;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const TEX_W = 256;
    const TEX_H = 128;
    const columnBuffer = new Uint8Array(TEX_H);
    let writeCol = 0;

    const fillColumnFromMags = (mags: Float32Array) => {
      const bins = mags.length;
      const nyquist = sampleRate / 2;
      const logMin = Math.log10(20);
      const logMax = Math.log10(Math.min(20000, nyquist));

      for (let y = 0; y < TEX_H; y++) {
        const normLow = Math.max(0, (y - 0.5) / (TEX_H - 1));
        const normHigh = Math.min(1, (y + 0.5) / (TEX_H - 1));
        const freqLow = Math.pow(10, logMin + normLow * (logMax - logMin));
        const freqHigh = Math.pow(10, logMin + normHigh * (logMax - logMin));
        const binLow = Math.min(bins - 1, Math.max(0, Math.floor((freqLow / nyquist) * bins)));
        const binHigh = Math.min(bins - 1, Math.max(binLow, Math.ceil((freqHigh / nyquist) * bins)));

        let peakDb = -96;
        for (let b = binLow; b <= binHigh; b++) {
          const val = mags[b];
          if (val > peakDb) peakDb = val;
        }
        // Encode full -96..-6 dBFS range in texture so shader u_floor_bias adjusts live without re-rendering past columns
        const norm = Math.max(0, Math.min(1, (peakDb + 96) / 90));
        columnBuffer[y] = Math.round(norm * 255);
      }
    };

    // Try WebGL shader-accelerated spectrogram first, fallback to Canvas2D cleanly
    const gl = canvas.getContext('webgl', { antialias: false, preserveDrawingBuffer: true });
    let rafId = 0;

    if (gl) {
      setRenderBackend('WebGL');
      const compileShader = (type: number, src: string) => {
        const s = gl.createShader(type);
        if (!s) return null;
        gl.shaderSource(s, src);
        gl.compileShader(s);
        return gl.getShaderParameter(s, gl.COMPILE_STATUS) ? s : null;
      };
      const vs = compileShader(gl.VERTEX_SHADER, VERTEX_SHADER_SRC);
      const fs = compileShader(gl.FRAGMENT_SHADER, FRAGMENT_SHADER_SRC);
      const prog = gl.createProgram();
      if (vs && fs && prog) {
        gl.attachShader(prog, vs);
        gl.attachShader(prog, fs);
        gl.linkProgram(prog);
        gl.useProgram(prog);

        const quad = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, quad);
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
        const aPos = gl.getAttribLocation(prog, 'a_pos');
        gl.enableVertexAttribArray(aPos);
        gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);

        const tex = gl.createTexture();
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.LUMINANCE, TEX_W, TEX_H, 0, gl.LUMINANCE, gl.UNSIGNED_BYTE, new Uint8Array(TEX_W * TEX_H));

        const uTex = gl.getUniformLocation(prog, 'u_tex');
        const uColormap = gl.getUniformLocation(prog, 'u_colormap');
        const uScroll = gl.getUniformLocation(prog, 'u_scroll');
        const uFloorBias = gl.getUniformLocation(prog, 'u_floor_bias');
        gl.uniform1i(uTex, 0);

        const drawGl = () => {
          const rect = canvas.getBoundingClientRect();
          const w = Math.max(300, Math.floor(rect.width));
          const h = Math.max(120, Math.floor(rect.height));
          if (canvas.width !== w || canvas.height !== h) {
            canvas.width = w;
            canvas.height = h;
            gl.viewport(0, 0, w, h);
          }

          const queuedFrames = engine.getFftFramesSince(lastFrameRef.current);
          if (queuedFrames.length > 0) {
            gl.activeTexture(gl.TEXTURE0);
            gl.bindTexture(gl.TEXTURE_2D, tex);
            gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
            for (const frame of queuedFrames) {
              fillColumnFromMags(frame.mags);
              gl.texSubImage2D(gl.TEXTURE_2D, 0, writeCol, 0, 1, TEX_H, gl.LUMINANCE, gl.UNSIGNED_BYTE, columnBuffer);
              writeCol = (writeCol + 1) % TEX_W;
              lastFrameRef.current = frame.counter;
            }
          } else if (engine.fftFrameCounter !== lastFrameRef.current) {
            lastFrameRef.current = engine.fftFrameCounter;
            if (engine.snapshot.inputKind === 'none') {
              gl.activeTexture(gl.TEXTURE0);
              gl.bindTexture(gl.TEXTURE_2D, tex);
              gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
              gl.texImage2D(gl.TEXTURE_2D, 0, gl.LUMINANCE, TEX_W, TEX_H, 0, gl.LUMINANCE, gl.UNSIGNED_BYTE, new Uint8Array(TEX_W * TEX_H));
              writeCol = 0;
            }
          }

          const cmapId =
            colormapRef.current === 'ssl-amber'
              ? 1
              : colormapRef.current === 'arctic'
                ? 2
                : colormapRef.current === 'viridis'
                  ? 3
                  : 0;
          const floorBias = Math.max(0, Math.min(0.45, (floorDbRef.current + 96) / 90));
          gl.uniform1i(uColormap, cmapId);
          gl.uniform1f(uScroll, writeCol / TEX_W);
          gl.uniform1f(uFloorBias, floorBias);
          gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
          rafId = window.requestAnimationFrame(drawGl);
        };

        rafId = window.requestAnimationFrame(drawGl);
        return () => window.cancelAnimationFrame(rafId);
      }
    }

    // Canvas2D fallback
    setRenderBackend('Canvas2D');
    const draw2d = () => {
      const rect = canvas.getBoundingClientRect();
      const width = Math.max(300, Math.floor(rect.width));
      const height = Math.max(120, Math.floor(rect.height));
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width;
        canvas.height = height;
        const init = canvas.getContext('2d');
        if (init) {
          init.fillStyle = '#0B0C0D';
          init.fillRect(0, 0, width, height);
        }
      }
      const ctx = canvas.getContext('2d');
      const queuedFrames = engine.getFftFramesSince(lastFrameRef.current);
      if (ctx && queuedFrames.length > 0) {
        const shift = 2;
        for (const frame of queuedFrames) {
          lastFrameRef.current = frame.counter;
          ctx.drawImage(canvas, shift, 0, width - shift, height, 0, 0, width - shift, height);
          fillColumnFromMags(frame.mags);
          const floorBias = Math.max(0, Math.min(0.45, (floorDbRef.current + 96) / 90));
          for (let y = 0; y < height; y++) {
            const texY = Math.min(TEX_H - 1, Math.max(0, Math.round((1 - y / Math.max(1, height - 1)) * (TEX_H - 1))));
            const rawNorm = columnBuffer[texY] / 255;
            const norm = Math.max(0, Math.min(1, (rawNorm - floorBias) / Math.max(0.25, 1 - floorBias)));
            const [r, g, b] = mapColor2d(norm, colormapRef.current);
            ctx.fillStyle = `rgb(${r},${g},${b})`;
            ctx.fillRect(width - shift, y, shift, 1);
          }
        }
      }
      rafId = window.requestAnimationFrame(draw2d);
    };
    rafId = window.requestAnimationFrame(draw2d);
    return () => window.cancelAnimationFrame(rafId);
  }, [engine, sampleRate]);

  return (
    <section aria-label="Real-Time Logarithmic Spectrogram" className="console-panel spectrogram-panel">
      <div className="panel-header" style={{ padding: '7px 10px', gap: '6px 8px', flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <h2 className="panel-title">Spectrogram</h2>
          <span className="panel-meta font-mono-tech" style={{ fontSize: 10.5 }}>
            20 Hz – 20 kHz Log · {renderBackend}
          </span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 10.5, color: 'var(--md-sys-color-on-surface-variant)' }}>
            <span>Floor</span>
            <select
              aria-label="Spectrogram Floor dB"
              value={floorDb}
              onChange={(e) => setFloorDb(Number(e.target.value) as -90 | -80 | -70 | -60)}
              className="console-select font-mono-tech"
              style={{ width: 64, height: 24, fontSize: 10, padding: '0 4px' }}
            >
              <option value={-90}>-90dB</option>
              <option value={-80}>-80dB</option>
              <option value={-70}>-70dB</option>
              <option value={-60}>-60dB</option>
            </select>
          </label>

          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 10.5, color: 'var(--md-sys-color-on-surface-variant)' }}>
            <span>FFT</span>
            <select
              aria-label="Spectrogram FFT size"
              value={fftSize}
              onChange={(e) => setFftSize(Number(e.target.value))}
              className="console-select font-mono-tech"
              style={{ width: 64, height: 24, fontSize: 10, padding: '0 4px' }}
            >
              <option value={512}>512</option>
              <option value={1024}>1024</option>
              <option value={2048}>2048</option>
              <option value={4096}>4096</option>
            </select>
          </label>

          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 10.5, color: 'var(--md-sys-color-on-surface-variant)' }}>
            <span>Map</span>
            <select
              aria-label="Spectrogram Colormap"
              value={colormap}
              onChange={(e) => setColormap(e.target.value as ColormapType)}
              className="console-select"
              style={{ width: 84, height: 24, fontSize: 10, padding: '0 4px' }}
            >
              <option value="inferno">Inferno</option>
              <option value="ssl-amber">SSL Amber</option>
              <option value="arctic">Arctic</option>
              <option value="viridis">Viridis</option>
            </select>
          </label>
        </div>
      </div>

      <div className="spectrogram-well" style={{ position: 'relative' }}>
        <div className="freq-axis font-mono-tech">
          <span>20k</span>
          <span>5k</span>
          <span>1k</span>
          <span>250</span>
          <span>20Hz</span>
        </div>
        <canvas
          ref={canvasRef}
          data-testid="spectrogram-canvas"
          style={{ flex: 1, height: '100%', display: 'block', cursor: 'crosshair' }}
          onMouseMove={(e) => {
            const rect = e.currentTarget.getBoundingClientRect();
            const ratioY = Math.max(0, Math.min(1, 1 - (e.clientY - rect.top) / Math.max(1, rect.height)));
            const logMin = Math.log10(20);
            const logMax = Math.log10(Math.min(20000, sampleRate / 2));
            const hz = Math.pow(10, logMin + ratioY * (logMax - logMin));
            setHoverFreqLabel(hz >= 1000 ? `${(hz / 1000).toFixed(2)} kHz` : `${Math.round(hz)} Hz`);
          }}
          onMouseLeave={() => setHoverFreqLabel(null)}
        />
        {hoverFreqLabel && (
          <div
            className="font-mono-tech"
            style={{
              position: 'absolute',
              top: 6,
              right: 8,
              padding: '2px 7px',
              borderRadius: 4,
              border: '1px solid rgba(168, 199, 250, 0.4)',
              background: 'rgba(11, 12, 13, 0.88)',
              color: '#E6E8EB',
              fontSize: 10,
              pointerEvents: 'none',
            }}
          >
            {hoverFreqLabel}
          </div>
        )}
      </div>
    </section>
  );
}
