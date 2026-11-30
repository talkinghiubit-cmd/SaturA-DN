import type { DspConfig, DspPreset, EqProfileSettings, NoiseReductionProfileSettings } from '../types/audio';

export const DEFAULT_DSP_CONFIG: DspConfig = {
  inputGainDb: 0,
  digitalTrimDb: 0,
  phaseInvert: false,
  channelLayout: 'stereo',
  stereoWidthPct: 100,
  stereoPan: 0,
  phaseCancelEnabled: false,
  phaseCancelMode: 'adaptive',
  phaseCancelMix: 1.0,
  phaseCancelShiftSamples: 0,
  hpfEnabled: true,
  hpfCutoffHz: 85,
  hpfSlopeDb: 12,
  gateEnabled: false,
  gateThresholdDb: -48,
  gateReleaseMs: 140,
  vadEnabled: true,
  vadThreshold: 0.42,
  deepFilterEnabled: true,
  deepFilterStrength: 0.6,
  rnnoiseEnabled: false,
  eqEnabled: true,
  eqLowGainDb: 0,
  eqMidGainDb: 0,
  eqMidFreqHz: 1800,
  eqMidQ: 1.0,
  eqHighGainDb: 0,
  deEsserEnabled: true,
  deEsserFreqHz: 6500,
  deEsserThresholdDb: -24,
  compEnabled: true,
  compThresholdDb: -18,
  compRatio: 4.0,
  compAttackMs: 10,
  compReleaseMs: 120,
  compMakeupDb: 0,
  compKneeDb: 4,
  agcEnabled: false,
  agcTargetLufs: -16,
  limiterEnabled: true,
  limiterCeilingDb: -1.0,
  wetDryMix: 1.0,
  monitorGain: 1.0,
  masterVolume: 1.0,
  monitorDim: false,
  monitorMono: false,
};

export const BUILT_IN_PRESETS: DspPreset[] = [
  {
    id: 'preset-broadcast-neutral',
    name: 'Broadcast Neutral',
    description: 'Balanced 85 Hz high-pass with flat 3-band EQ and transparent 60% spectral suppression.',
    category: 'built-in',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    noiseReduction: {
      vadEnabled: true,
      vadThreshold: 0.42,
      deepFilterEnabled: true,
      deepFilterStrength: 0.6,
      rnnoiseEnabled: false,
    },
    eq: {
      hpfEnabled: true,
      hpfCutoffHz: 85,
      eqEnabled: true,
      eqLowGainDb: 0,
      eqMidGainDb: 0,
      eqHighGainDb: 0,
    },
  },
  {
    id: 'preset-podcast-presence',
    name: 'Podcast Presence',
    description: 'Tightens sub-90 Hz rumble, engages RNNoise gate, and lifts 1.8 kHz vocal clarity.',
    category: 'built-in',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    noiseReduction: {
      vadEnabled: true,
      vadThreshold: 0.45,
      deepFilterEnabled: true,
      deepFilterStrength: 0.75,
      rnnoiseEnabled: true,
    },
    eq: {
      hpfEnabled: true,
      hpfCutoffHz: 90,
      eqEnabled: true,
      eqLowGainDb: -1.5,
      eqMidGainDb: 2.5,
      eqHighGainDb: 2.0,
    },
  },
  {
    id: 'preset-noisy-room-rescue',
    name: 'Noisy Room Rescue',
    description: 'Aggressive 95% suppression + RNNoise gate with 110 Hz rumble cut and low-end trim.',
    category: 'built-in',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    noiseReduction: {
      vadEnabled: true,
      vadThreshold: 0.52,
      deepFilterEnabled: true,
      deepFilterStrength: 0.95,
      rnnoiseEnabled: true,
    },
    eq: {
      hpfEnabled: true,
      hpfCutoffHz: 110,
      eqEnabled: true,
      eqLowGainDb: -3.0,
      eqMidGainDb: 1.5,
      eqHighGainDb: -1.0,
    },
  },
  {
    id: 'preset-warm-radio',
    name: 'Warm Radio Voice',
    description: 'Gentle 60% suppression preserving natural room decay with warm 120 Hz body and 8 kHz air.',
    category: 'built-in',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    noiseReduction: {
      vadEnabled: true,
      vadThreshold: 0.36,
      deepFilterEnabled: true,
      deepFilterStrength: 0.6,
      rnnoiseEnabled: false,
    },
    eq: {
      hpfEnabled: true,
      hpfCutoffHz: 75,
      eqEnabled: true,
      eqLowGainDb: 2.0,
      eqMidGainDb: 1.0,
      eqHighGainDb: 1.5,
    },
  },
];

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function round1(v: number): number {
  return Math.round(v * 10) / 10;
}

function round2(v: number): number {
  return Math.round(v * 100) / 100;
}

export function extractPresetSettings(config: DspConfig): {
  noiseReduction: NoiseReductionProfileSettings;
  eq: EqProfileSettings;
} {
  return {
    noiseReduction: {
      vadEnabled: Boolean(config.vadEnabled),
      vadThreshold: round2(clamp(config.vadThreshold, 0.05, 0.95)),
      deepFilterEnabled: Boolean(config.deepFilterEnabled),
      deepFilterStrength: round2(clamp(config.deepFilterStrength, 0, 1)),
      rnnoiseEnabled: Boolean(config.rnnoiseEnabled),
    },
    eq: {
      hpfEnabled: Boolean(config.hpfEnabled),
      hpfCutoffHz: Math.round(clamp(config.hpfCutoffHz, 20, 300)),
      eqEnabled: Boolean(config.eqEnabled),
      eqLowGainDb: round1(clamp(config.eqLowGainDb, -12, 12)),
      eqMidGainDb: round1(clamp(config.eqMidGainDb, -12, 12)),
      eqHighGainDb: round1(clamp(config.eqHighGainDb, -12, 12)),
    },
  };
}

export function applyPresetToDspConfig(current: DspConfig, preset: DspPreset): DspConfig {
  return {
    ...current,
    vadEnabled: preset.noiseReduction.vadEnabled,
    vadThreshold: clamp(preset.noiseReduction.vadThreshold, 0.05, 0.95),
    deepFilterEnabled: preset.noiseReduction.deepFilterEnabled,
    deepFilterStrength: clamp(preset.noiseReduction.deepFilterStrength, 0, 1),
    rnnoiseEnabled: preset.noiseReduction.rnnoiseEnabled,
    hpfEnabled: preset.eq.hpfEnabled,
    hpfCutoffHz: clamp(preset.eq.hpfCutoffHz, 20, 300),
    eqEnabled: preset.eq.eqEnabled,
    eqLowGainDb: clamp(preset.eq.eqLowGainDb, -12, 12),
    eqMidGainDb: clamp(preset.eq.eqMidGainDb, -12, 12),
    eqHighGainDb: clamp(preset.eq.eqHighGainDb, -12, 12),
  };
}

export function isDspConfigMatchingPreset(config: DspConfig, preset: DspPreset | null | undefined): boolean {
  if (!preset) return false;
  const nr = preset.noiseReduction;
  const eq = preset.eq;
  return (
    config.vadEnabled === nr.vadEnabled &&
    Math.abs(config.vadThreshold - nr.vadThreshold) < 0.005 &&
    config.deepFilterEnabled === nr.deepFilterEnabled &&
    Math.abs(config.deepFilterStrength - nr.deepFilterStrength) < 0.005 &&
    config.rnnoiseEnabled === nr.rnnoiseEnabled &&
    config.hpfEnabled === eq.hpfEnabled &&
    Math.abs(config.hpfCutoffHz - eq.hpfCutoffHz) < 0.5 &&
    config.eqEnabled === eq.eqEnabled &&
    Math.abs(config.eqLowGainDb - eq.eqLowGainDb) < 0.05 &&
    Math.abs(config.eqMidGainDb - eq.eqMidGainDb) < 0.05 &&
    Math.abs(config.eqHighGainDb - eq.eqHighGainDb) < 0.05
  );
}

export function buildUserPreset(
  rawName: string,
  rawDescription: string,
  config: DspConfig,
  existingPresets: DspPreset[],
  nowIso = new Date().toISOString()
): { ok: true; preset: DspPreset; replaced: boolean } | { ok: false; error: string } {
  const name = rawName.trim().slice(0, 48);
  if (!name) {
    return { ok: false, error: 'Preset name is required.' };
  }

  const lower = name.toLowerCase();
  const builtInCollision = existingPresets.find(
    (p) => p.category === 'built-in' && p.name.trim().toLowerCase() === lower
  );
  if (builtInCollision) {
    return { ok: false, error: `"${builtInCollision.name}" is a built-in factory profile. Choose a custom name.` };
  }

  const existingUser = existingPresets.find(
    (p) => p.category === 'user' && p.name.trim().toLowerCase() === lower
  );
  const { noiseReduction, eq } = extractPresetSettings(config);
  const description =
    rawDescription.trim().slice(0, 140) ||
    `NR ${noiseReduction.deepFilterEnabled ? `${Math.round(noiseReduction.deepFilterStrength * 100)}%` : 'Off'} · HPF ${eq.hpfCutoffHz}Hz · EQ ${eq.eqLowGainDb >= 0 ? '+' : ''}${eq.eqLowGainDb}/${eq.eqMidGainDb >= 0 ? '+' : ''}${eq.eqMidGainDb}/${eq.eqHighGainDb >= 0 ? '+' : ''}${eq.eqHighGainDb} dB`;

  if (existingUser) {
    return {
      ok: true,
      replaced: true,
      preset: {
        ...existingUser,
        name,
        description,
        updatedAt: nowIso,
        noiseReduction,
        eq,
      },
    };
  }

  return {
    ok: true,
    replaced: false,
    preset: {
      id: `preset-user-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name,
      description,
      category: 'user',
      createdAt: nowIso,
      updatedAt: nowIso,
      noiseReduction,
      eq,
    },
  };
}

export function mergeBuiltInAndUserPresets(userPresets: DspPreset[]): DspPreset[] {
  const cleanUser = userPresets
    .filter((p) => p && p.category === 'user' && p.id && p.name)
    .sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1));
  return [...cleanUser, ...BUILT_IN_PRESETS];
}
