import React, { useCallback, useId, useRef } from 'react';

interface RotaryKnobProps {
  label: string;
  ariaLabel?: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  defaultValue: number;
  onChange: (next: number) => void;
  formatValue?: (value: number) => string;
  accentColor?: string;
  bipolar?: boolean;
  size?: number;
  disabled?: boolean;
}

const TICK_ANGLES = [-135, -101, -67.5, -34, 0, 34, 67.5, 101, 135];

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

function snapValue(val: number, min: number, max: number, step: number): number {
  const clamped = Math.min(max, Math.max(min, val));
  const steps = Math.round((clamped - min) / step);
  const snapped = min + steps * step;
  return Math.min(max, Math.max(min, Number(snapped.toFixed(4))));
}

export function RotaryKnob({
  label,
  ariaLabel,
  value,
  min,
  max,
  step = 1,
  defaultValue,
  onChange,
  formatValue,
  accentColor = '#a8c7fa',
  bipolar = false,
  size = 54,
  disabled = false,
}: RotaryKnobProps) {
  const gradId = useId().replace(/:/g, '');
  const dragRef = useRef<{
    pointerId: number;
    startY: number;
    startX: number;
    startVal: number;
  } | null>(null);

  const range = Math.max(1e-6, max - min);
  const norm = Math.min(1, Math.max(0, (value - min) / range));
  const angleDeg = -135 + norm * 270;
  const zeroNorm = Math.min(1, Math.max(0, (0 - min) / range));
  const zeroAngleDeg = bipolar ? -135 + zeroNorm * 270 : -135;

  const commit = useCallback(
    (next: number, customStep?: number) => {
      if (disabled) return;
      const snapped = snapValue(next, min, max, customStep ?? step);
      if (snapped !== value) {
        onChange(snapped);
      }
    },
    [disabled, max, min, onChange, step, value]
  );

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (disabled || e.button !== 0) return;
    e.preventDefault();
    e.currentTarget.focus();
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = {
      pointerId: e.pointerId,
      startY: e.clientY,
      startX: e.clientX,
      startVal: value,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId || disabled) return;
    const dy = drag.startY - e.clientY;
    const dx = e.clientX - drag.startX;
    const deltaPx = dy + dx * 0.35;
    const sensitivity = e.shiftKey ? 440 : 140;
    const fineStep = e.shiftKey ? Math.min(step, range / 200) : step;
    const next = drag.startVal + (deltaPx / sensitivity) * range;
    commit(next, fineStep);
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
    if (disabled) return;
    e.preventDefault();
    const dir = e.deltaY < 0 ? 1 : -1;
    const delta = (e.shiftKey ? step * 0.5 : step) * dir;
    commit(value + delta, e.shiftKey ? step * 0.5 : step);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (disabled) return;
    const inc = e.shiftKey ? step * 0.5 : step;
    if (e.key === 'ArrowUp' || e.key === 'ArrowRight') {
      e.preventDefault();
      commit(value + inc, inc);
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') {
      e.preventDefault();
      commit(value - inc, inc);
    } else if (e.key === 'PageUp') {
      e.preventDefault();
      commit(value + step * 4);
    } else if (e.key === 'PageDown') {
      e.preventDefault();
      commit(value - step * 4);
    } else if (e.key === 'Home') {
      e.preventDefault();
      commit(defaultValue);
    }
  };

  const displayText = formatValue ? formatValue(value) : String(value);
  const cx = 30;
  const cy = 30;
  const trackArcPath = describeArc(cx, cy, 24, -135, 135);
  const activeArcPath = describeArc(cx, cy, 24, zeroAngleDeg, angleDeg);
  const indicatorStart = polarToCartesian(cx, cy, 5, angleDeg);
  const indicatorEnd = polarToCartesian(cx, cy, 13.5, angleDeg);

  return (
    <div className={`rotary-knob-cell ${disabled ? 'is-disabled' : ''}`}>
      <span className="rotary-knob-label">{label}</span>
      <div
        role="slider"
        tabIndex={disabled ? -1 : 0}
        aria-label={ariaLabel ?? label}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={value}
        aria-valuetext={displayText}
        aria-disabled={disabled}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onWheel={handleWheel}
        onKeyDown={handleKeyDown}
        onDoubleClick={() => commit(defaultValue)}
        title={`${label}: ${displayText} (Drag or scroll to adjust, double-click to reset)`}
        className="rotary-knob-control"
        style={{ width: size, height: size }}
      >
        <svg width={size} height={size} viewBox="0 0 60 60" aria-hidden="true" style={{ display: 'block' }}>
          <defs>
            <radialGradient id={`knobGrad-${gradId}`} cx="36%" cy="30%" r="70%">
              <stop offset="0%" stopColor="#494f58" />
              <stop offset="65%" stopColor="#25282d" />
              <stop offset="100%" stopColor="#16181b" />
            </radialGradient>
          </defs>

          {TICK_ANGLES.map((tickA) => {
            const inner = polarToCartesian(cx, cy, 26.2, tickA);
            const outer = polarToCartesian(cx, cy, 28.8, tickA);
            const isCenter = bipolar && Math.abs(tickA) < 1;
            return (
              <line
                key={tickA}
                x1={inner.x}
                y1={inner.y}
                x2={outer.x}
                y2={outer.y}
                stroke={isCenter ? accentColor : '#4f555e'}
                strokeWidth={isCenter ? 1.7 : 1.0}
                strokeLinecap="round"
              />
            );
          })}

          {trackArcPath && (
            <path d={trackArcPath} fill="none" stroke="#24272c" strokeWidth="2.6" strokeLinecap="round" />
          )}
          {activeArcPath && (
            <path d={activeArcPath} fill="none" stroke={accentColor} strokeWidth="2.6" strokeLinecap="round" />
          )}

          <circle cx={cx} cy={cy} r="17.5" fill={`url(#knobGrad-${gradId})`} stroke="#585f6a" strokeWidth="1.1" />
          <circle cx={cx} cy={cy} r="14" fill="none" stroke="rgba(255,255,255,0.06)" strokeWidth="0.8" />
          <line
            x1={indicatorStart.x}
            y1={indicatorStart.y}
            x2={indicatorEnd.x}
            y2={indicatorEnd.y}
            stroke="#e8eaed"
            strokeWidth="2.1"
            strokeLinecap="round"
          />
        </svg>
      </div>
      <span className="rotary-knob-readout font-mono-tech" style={{ color: accentColor }}>
        {displayText}
      </span>
    </div>
  );
}
