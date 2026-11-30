import React, { useCallback, useRef } from 'react';
import {
  PREAMP_GAIN_MAX_DB,
  PREAMP_GAIN_MIN_DB,
  PREAMP_GAIN_STEP_DB,
  clampPreampGainDb,
  dragDeltaToGainDb,
  gainDbToAngleDeg,
  getClipLedStatus,
  stepPreampGainDb,
} from '../dsp/gainKnob';
import { useStudio } from '../stores/studioStore';

const TICK_ANGLES = [-135, -108, -81, -54, -27, 0, 27, 54, 81, 108, 135];

function polarToCartesian(cx: number, cy: number, radius: number, angleDeg: number) {
  const rad = ((angleDeg - 90) * Math.PI) / 180;
  return {
    x: cx + radius * Math.cos(rad),
    y: cy + radius * Math.sin(rad),
  };
}

function describeArc(cx: number, cy: number, radius: number, startAngle: number, endAngle: number): string {
  const minA = Math.min(startAngle, endAngle);
  const maxA = Math.max(startAngle, endAngle);
  if (maxA - minA < 0.5) return '';
  const start = polarToCartesian(cx, cy, radius, maxA);
  const end = polarToCartesian(cx, cy, radius, minA);
  const largeArc = maxA - minA <= 180 ? '0' : '1';
  return `M ${start.x.toFixed(2)} ${start.y.toFixed(2)} A ${radius} ${radius} 0 ${largeArc} 0 ${end.x.toFixed(2)} ${end.y.toFixed(2)}`;
}

export function PreampGainModule({ embedded = false }: { embedded?: boolean }) {
  const { dspConfig, updateDspConfig, snapshot, resetClipCounter } = useStudio();
  const gainDb = dspConfig.inputGainDb;
  const { preamp, inputKind } = snapshot;

  const hasInput = inputKind !== 'none';
  const ledStatus = getClipLedStatus(hasInput, preamp.peakDb, preamp.clipActive, preamp.clipLatched);
  const angleDeg = gainDbToAngleDeg(gainDb);

  const dragRef = useRef<{
    pointerId: number;
    startY: number;
    startX: number;
    startDb: number;
  } | null>(null);

  const commitGain = useCallback(
    (nextDb: number) => {
      const clamped = clampPreampGainDb(nextDb);
      if (clamped !== gainDb) {
        updateDspConfig({ inputGainDb: clamped });
      }
    },
    [gainDb, updateDspConfig]
  );

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.currentTarget.focus();
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = {
      pointerId: e.pointerId,
      startY: e.clientY,
      startX: e.clientX,
      startDb: gainDb,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    const nextDb = dragDeltaToGainDb(
      drag.startDb,
      e.clientY - drag.startY,
      e.clientX - drag.startX,
      e.shiftKey
    );
    commitGain(nextDb);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (drag && drag.pointerId === e.pointerId) {
      dragRef.current = null;
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    }
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    e.preventDefault();
    const dir = e.deltaY < 0 ? 1 : -1;
    const step = e.shiftKey ? 0.1 : PREAMP_GAIN_STEP_DB;
    commitGain(stepPreampGainDb(gainDb, dir, step));
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const step = e.shiftKey ? 0.1 : PREAMP_GAIN_STEP_DB;
    if (e.key === 'ArrowUp' || e.key === 'ArrowRight') {
      e.preventDefault();
      commitGain(stepPreampGainDb(gainDb, 1, step));
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') {
      e.preventDefault();
      commitGain(stepPreampGainDb(gainDb, -1, step));
    } else if (e.key === 'PageUp') {
      e.preventDefault();
      commitGain(stepPreampGainDb(gainDb, 4, PREAMP_GAIN_STEP_DB));
    } else if (e.key === 'PageDown') {
      e.preventDefault();
      commitGain(stepPreampGainDb(gainDb, -4, PREAMP_GAIN_STEP_DB));
    } else if (e.key === 'Home') {
      e.preventDefault();
      commitGain(0);
    }
  };

  const formattedGain = `${gainDb >= 0 ? '+' : ''}${gainDb.toFixed(1)} dB`;
  const peakText =
    hasInput && preamp.peakDb !== null
      ? `${preamp.peakDb > 0 ? '+' : ''}${preamp.peakDb.toFixed(1)}`
      : '--.-';

  const ledLabel =
    ledStatus === 'clip'
      ? 'CLIP'
      : ledStatus === 'hot'
        ? 'HOT'
        : ledStatus === 'signal'
          ? 'SIG'
          : 'IDLE';

  const activeArcPath = describeArc(34, 34, 27, 0, angleDeg);
  const trackArcPath = describeArc(34, 34, 27, -135, 135);
  const indicatorEnd = polarToCartesian(34, 34, 15, angleDeg);
  const indicatorStart = polarToCartesian(34, 34, 5, angleDeg);

  return (
    <div
      className={`preamp-strip ${embedded ? 'is-embedded' : ''}`}
      aria-label="Preamp Input Trim and Clip Indicator"
    >
      <div className="preamp-strip-title">PREAMP</div>

      <button
        type="button"
        onClick={resetClipCounter}
        className={`preamp-clip-led is-${ledStatus}`}
        aria-label={`Preamp Clip Indicator LED: ${ledLabel}${preamp.clipLatched ? ' latched, click to clear' : ''}`}
        title={
          preamp.clipLatched
            ? `${preamp.clipSamples} pre-DSP clipped samples detected — click to clear latch`
            : `Pre-DSP peak ${peakText} dBFS`
        }
      >
        <span className="preamp-clip-bulb" aria-hidden="true" />
        <span className="font-mono-tech">{ledLabel}</span>
      </button>

      <div
        role="slider"
        tabIndex={0}
        aria-label="Preamp Input Gain"
        aria-valuemin={PREAMP_GAIN_MIN_DB}
        aria-valuemax={PREAMP_GAIN_MAX_DB}
        aria-valuenow={gainDb}
        aria-valuetext={formattedGain}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onWheel={handleWheel}
        onKeyDown={handleKeyDown}
        onDoubleClick={() => commitGain(0)}
        title="Drag vertically or scroll to adjust Preamp Gain (-12 to +12 dB). Double-click for 0.0 dB."
        className="preamp-knob-control"
      >
        <svg width="68" height="68" viewBox="0 0 68 68" aria-hidden="true" className="preamp-knob-svg">
          <defs>
            <radialGradient id="sslKnobCapGrad" cx="38%" cy="32%" r="68%">
              <stop offset="0%" stopColor="#464b53" />
              <stop offset="65%" stopColor="#26292e" />
              <stop offset="100%" stopColor="#17191c" />
            </radialGradient>
          </defs>

          {TICK_ANGLES.map((tickA) => {
            const inner = polarToCartesian(34, 34, 29.5, tickA);
            const outer = polarToCartesian(34, 34, 32.5, tickA);
            const isUnity = tickA === 0;
            return (
              <line
                key={tickA}
                x1={inner.x}
                y1={inner.y}
                x2={outer.x}
                y2={outer.y}
                stroke={isUnity ? '#a8c7fa' : '#555b64'}
                strokeWidth={isUnity ? 1.8 : 1.1}
                strokeLinecap="round"
              />
            );
          })}

          {trackArcPath && (
            <path
              d={trackArcPath}
              fill="none"
              stroke="#24272c"
              strokeWidth="2.8"
              strokeLinecap="round"
            />
          )}

          {activeArcPath && (
            <path
              d={activeArcPath}
              fill="none"
              stroke={
                ledStatus === 'clip'
                  ? '#f44336'
                  : gainDb > 6
                    ? '#ffb300'
                    : gainDb < 0
                      ? '#7fcfff'
                      : '#a8c7fa'
              }
              strokeWidth="2.8"
              strokeLinecap="round"
            />
          )}

          <circle
            cx="34"
            cy="34"
            r="20.5"
            fill="url(#sslKnobCapGrad)"
            stroke="#59606b"
            strokeWidth="1.2"
          />
          <circle
            cx="34"
            cy="34"
            r="16.5"
            fill="none"
            stroke="rgba(255,255,255,0.06)"
            strokeWidth="0.9"
          />

          <line
            x1={indicatorStart.x}
            y1={indicatorStart.y}
            x2={indicatorEnd.x}
            y2={indicatorEnd.y}
            stroke={ledStatus === 'clip' ? '#ff7961' : '#e8eaed'}
            strokeWidth="2.3"
            strokeLinecap="round"
          />
        </svg>
      </div>

      <div className="preamp-readouts font-mono-tech">
        <span
          className="preamp-gain-value"
          style={{
            color:
              ledStatus === 'clip'
                ? 'var(--md-sys-color-error)'
                : gainDb > 6
                  ? 'var(--md-sys-color-warning)'
                  : 'var(--md-sys-color-primary)',
          }}
        >
          {formattedGain}
        </span>
        <span className="preamp-peak-value">PK {peakText}</span>
      </div>

      <button
        type="button"
        onClick={() => commitGain(0)}
        disabled={Math.abs(gainDb) < 0.05}
        className="preamp-unity-btn font-mono-tech"
      >
        0 dB
      </button>
    </div>
  );
}
