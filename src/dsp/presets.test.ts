import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BUILT_IN_PRESETS,
  DEFAULT_DSP_CONFIG,
  applyPresetToDspConfig,
  buildUserPreset,
  extractPresetSettings,
  isDspConfigMatchingPreset,
  mergeBuiltInAndUserPresets,
} from './presets';

test('BUILT_IN_PRESETS contain valid noise reduction and EQ profiles', () => {
  assert.ok(BUILT_IN_PRESETS.length >= 4);
  for (const preset of BUILT_IN_PRESETS) {
    assert.equal(preset.category, 'built-in');
    assert.ok(preset.noiseReduction.deepFilterStrength >= 0 && preset.noiseReduction.deepFilterStrength <= 1);
    assert.ok(preset.eq.hpfCutoffHz >= 20 && preset.eq.hpfCutoffHz <= 300);
    assert.ok(preset.eq.eqLowGainDb >= -12 && preset.eq.eqLowGainDb <= 12);
    assert.ok(preset.eq.eqMidGainDb >= -12 && preset.eq.eqMidGainDb <= 12);
    assert.ok(preset.eq.eqHighGainDb >= -12 && preset.eq.eqHighGainDb <= 12);
  }
});

test('buildUserPreset validates names, blocks built-in overwrite, and updates duplicate user presets', () => {
  const emptyRes = buildUserPreset('   ', '', DEFAULT_DSP_CONFIG, BUILT_IN_PRESETS);
  assert.equal(emptyRes.ok, false);

  const builtInCollision = buildUserPreset('podcast presence', '', DEFAULT_DSP_CONFIG, BUILT_IN_PRESETS);
  assert.equal(builtInCollision.ok, false);

  const customConfig = {
    ...DEFAULT_DSP_CONFIG,
    deepFilterStrength: 0.72,
    rnnoiseEnabled: true,
    hpfCutoffHz: 105,
    eqLowGainDb: -2.5,
    eqMidGainDb: 3.0,
    eqHighGainDb: 1.5,
  };

  const created = buildUserPreset('  Studio Vocal Crisp  ', 'Cardioid condenser setup', customConfig, BUILT_IN_PRESETS, '2026-11-28T10:00:00.000Z');
  assert.equal(created.ok, true);
  if (!created.ok) return;
  assert.equal(created.replaced, false);
  assert.equal(created.preset.name, 'Studio Vocal Crisp');
  assert.equal(created.preset.category, 'user');
  assert.equal(created.preset.noiseReduction.deepFilterStrength, 0.72);
  assert.equal(created.preset.noiseReduction.rnnoiseEnabled, true);
  assert.equal(created.preset.eq.hpfCutoffHz, 105);
  assert.equal(created.preset.eq.eqMidGainDb, 3.0);

  const merged = mergeBuiltInAndUserPresets([created.preset]);
  assert.equal(merged[0].id, created.preset.id);

  const updatedConfig = { ...customConfig, eqHighGainDb: 4.5 };
  const replaced = buildUserPreset('studio vocal crisp', '', updatedConfig, merged, '2026-11-28T11:00:00.000Z');
  assert.equal(replaced.ok, true);
  if (!replaced.ok) return;
  assert.equal(replaced.replaced, true);
  assert.equal(replaced.preset.id, created.preset.id);
  assert.equal(replaced.preset.eq.eqHighGainDb, 4.5);
});

test('applyPresetToDspConfig applies NR and EQ settings while preserving AGC and Limiter dynamics', () => {
  const current = {
    ...DEFAULT_DSP_CONFIG,
    agcTargetLufs: -14,
    limiterCeilingDb: -0.5,
  };
  const rescue = BUILT_IN_PRESETS.find((p) => p.id === 'preset-noisy-room-rescue')!;
  const applied = applyPresetToDspConfig(current, rescue);

  assert.equal(applied.deepFilterStrength, 0.95);
  assert.equal(applied.rnnoiseEnabled, true);
  assert.equal(applied.hpfCutoffHz, 110);
  assert.equal(applied.eqLowGainDb, -3.0);
  assert.equal(applied.eqMidGainDb, 1.5);
  assert.equal(applied.eqHighGainDb, -1.0);
  // Dynamics preserved
  assert.equal(applied.agcTargetLufs, -14);
  assert.equal(applied.limiterCeilingDb, -0.5);

  assert.equal(isDspConfigMatchingPreset(applied, rescue), true);
  assert.equal(isDspConfigMatchingPreset({ ...applied, eqMidGainDb: 2.0 }, rescue), false);

  const extracted = extractPresetSettings({ ...applied, eqLowGainDb: 99, hpfCutoffHz: 5 });
  assert.equal(extracted.eq.eqLowGainDb, 12);
  assert.equal(extracted.eq.hpfCutoffHz, 20);
});
