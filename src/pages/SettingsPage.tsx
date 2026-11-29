import { useState } from 'react';
import { Check, Cpu, HardDrive, RefreshCw, RotateCcw, Save, SlidersHorizontal, Trash2 } from 'lucide-react';
import { formatBytesCompact } from '../dsp/memoryOptimizer';
import { calculateLatencyMs } from '../dsp/pipeline';
import { useStudio } from '../stores/studioStore';
import type { AsioChannelMode, AudioDriverMode, BitDepthOption, ThemeMode } from '../types/audio';

function formatDb(val: number): string {
  const rounded = Math.round(val * 10) / 10;
  return `${rounded > 0 ? '+' : ''}${rounded.toFixed(1)} dB`;
}

export function SettingsPage() {
  const {
    driverMode,
    setDriverMode,
    asioBridgeUrl,
    setAsioBridgeUrl,
    asioStatus,
    asioMessage,
    asioDrivers,
    selectedAsioDriverId,
    setSelectedAsioDriverId,
    asioChannelMode,
    setAsioChannelMode,
    asioAutoReconnect,
    setAsioAutoReconnect,
    rescanAsioDrivers,
    connectAsioBridge,
    disconnectAsioBridge,
    rawCaptureMode,
    setRawCaptureMode,
    sampleRate,
    setSampleRate,
    bufferSize,
    setBufferSize,
    bitDepth,
    setBitDepth,
    opusBitrateKbps,
    setOpusBitrateKbps,
    lowRamMode,
    setLowRamMode,
    optimizeRam,
    lastRamReport,
    snapshot,
    dspConfig,
    updateDspConfig,
    resetDspDefaults,
    themeMode,
    setThemeMode,
    presets,
    activePresetId,
    activePreset,
    isPresetModified,
    savePreset,
    loadPreset,
    deletePreset,
  } = useStudio();

  const bitDepthBits = bitDepth === '32f' ? 32 : bitDepth === '24bit' ? 24 : 16;
  const pcmBitrateKbps = Math.round((snapshot.actualSampleRate * bitDepthBits) / 1000);

  const [presetName, setPresetName] = useState('');
  const [presetNotes, setPresetNotes] = useState('');
  const [presetFeedback, setPresetFeedback] = useState<{ kind: 'error' | 'success'; message: string } | null>(null);

  const handleSavePreset = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await savePreset(presetName, presetNotes);
    if (!res.ok) {
      setPresetFeedback({ kind: 'error', message: res.error ?? 'Unable to save preset.' });
      return;
    }
    setPresetFeedback({
      kind: 'success',
      message: `Saved preset "${res.preset?.name}" with current Noise Reduction and EQ settings.`,
    });
    setPresetName('');
    setPresetNotes('');
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      {/* Hardware & Low-Latency ASIO Driver Integration */}
      <section className="console-panel" aria-label="Hardware and ASIO Driver Integration">
        <div className="panel-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Cpu size={15} style={{ color: 'var(--md-sys-color-accent)' }} aria-hidden="true" />
            <div>
              <h2 className="panel-title">Hardware &amp; ASIO Driver Integration</h2>
              <span className="panel-meta">
                Select between available ASIO drivers, low-latency buffer sizes, and raw capture routing
              </span>
            </div>
          </div>
          <span
            className="font-mono-tech"
            data-testid="settings-asio-status"
            style={{
              fontSize: 11,
              fontWeight: 600,
              color:
                asioStatus === 'connected'
                  ? 'var(--md-sys-color-success)'
                  : asioStatus === 'unavailable'
                    ? 'var(--md-sys-color-warning)'
                    : asioStatus === 'connecting'
                      ? 'var(--md-sys-color-accent)'
                      : 'var(--md-sys-color-on-surface-variant)',
            }}
          >
            ASIO {asioStatus.toUpperCase()}
          </span>
        </div>

        <div className="console-panel-padded" style={{ gap: 12 }}>
          <div className="cards-grid-2">
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <label htmlFor="settings-driver-backend" className="rack-field-label">
                Audio Driver Backend
              </label>
              <select
                id="settings-driver-backend"
                aria-label="Settings Audio Driver Backend"
                value={driverMode}
                onChange={(e) => setDriverMode(e.target.value as AudioDriverMode)}
                className="console-select font-mono-tech"
              >
                <option value="web-audio">Web Audio API · Float32 (Browser)</option>
                <option value="asio">Steinberg ASIO 2.3.4 (Native Bridge)</option>
              </select>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <label htmlFor="settings-asio-driver-select" className="rack-field-label">
                Available ASIO Drivers ({asioDrivers.length})
              </label>
              <select
                id="settings-asio-driver-select"
                aria-label="Available ASIO Drivers"
                value={selectedAsioDriverId}
                disabled={asioDrivers.length === 0}
                onChange={(e) => setSelectedAsioDriverId(e.target.value)}
                className="console-select font-mono-tech"
              >
                {asioDrivers.length === 0 ? (
                  <option value="">No ASIO drivers detected — connect local ASIO host</option>
                ) : (
                  asioDrivers.map((drv) => (
                    <option key={drv.id} value={drv.id}>
                      {drv.name}
                      {drv.channelCount ? ` (${drv.channelCount}ch)` : ''}
                      {drv.preferredBufferSize ? ` · ${drv.preferredBufferSize} smp` : ''}
                    </option>
                  ))
                )}
              </select>
            </div>
          </div>

          <div className="cards-grid-3">
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <label htmlFor="settings-asio-channel" className="rack-field-label">
                ASIO Channel Routing
              </label>
              <select
                id="settings-asio-channel"
                aria-label="Settings ASIO Channel Routing"
                value={asioChannelMode}
                onChange={(e) => setAsioChannelMode(e.target.value as AsioChannelMode)}
                className="console-select font-mono-tech"
              >
                <option value="ch1">ASIO Input 1 (Mono)</option>
                <option value="ch2">ASIO Input 2 (Mono)</option>
                <option value="sum12">ASIO Input 1+2 (Mono Sum)</option>
              </select>
            </div>

            <div className="rack-readout-box" style={{ alignSelf: 'end', height: 34 }}>
              <span style={{ fontSize: 12, fontWeight: 600 }}>Auto-Reconnect ASIO</span>
              <button
                type="button"
                role="switch"
                aria-checked={asioAutoReconnect}
                aria-label="Settings ASIO Auto Reconnect"
                onClick={() => setAsioAutoReconnect(!asioAutoReconnect)}
                className={`transport-btn ${asioAutoReconnect ? 'is-active' : ''}`}
                style={{ height: 24, padding: '0 9px', fontSize: 10 }}
              >
                {asioAutoReconnect ? 'ON' : 'OFF'}
              </button>
            </div>

            <button
              type="button"
              onClick={rescanAsioDrivers}
              aria-label="Settings Rescan ASIO Drivers"
              className="transport-btn"
              style={{ alignSelf: 'end', height: 34, justifyContent: 'center' }}
            >
              <RefreshCw size={13} aria-hidden="true" />
              <span>Rescan ASIO Bus</span>
            </button>
          </div>

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'minmax(220px, 1.4fr) auto',
              gap: 8,
              alignItems: 'end',
            }}
          >
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <label htmlFor="settings-asio-endpoint" className="rack-field-label">
                Local ASIO Host / Tauri IPC Endpoint
              </label>
              <input
                id="settings-asio-endpoint"
                type="text"
                aria-label="Settings ASIO Bridge Endpoint"
                value={asioBridgeUrl}
                onChange={(e) => setAsioBridgeUrl(e.target.value)}
                className="console-input font-mono-tech"
              />
            </div>

            {asioStatus === 'connected' ? (
              <button
                type="button"
                onClick={disconnectAsioBridge}
                className="transport-btn is-warning"
                style={{ height: 34, padding: '0 14px' }}
              >
                Disconnect ASIO
              </button>
            ) : (
              <button
                type="button"
                onClick={connectAsioBridge}
                disabled={asioStatus === 'connecting'}
                className="transport-btn is-active"
                style={{ height: 34, padding: '0 14px' }}
              >
                <RefreshCw size={13} aria-hidden="true" />
                <span>{asioStatus === 'connecting' ? 'Scanning ASIO...' : 'Scan & Connect ASIO'}</span>
              </button>
            )}
          </div>

          <div
            role={asioStatus === 'unavailable' ? 'status' : undefined}
            className="rack-readout-box"
            style={{
              justifyContent: 'space-between',
              borderColor:
                asioStatus === 'unavailable'
                  ? 'rgba(255, 179, 0, 0.45)'
                  : asioStatus === 'connected'
                    ? 'rgba(0, 200, 83, 0.45)'
                    : 'var(--md-sys-color-outline)',
            }}
          >
            <span
              style={{
                fontSize: 12,
                color:
                  asioStatus === 'unavailable'
                    ? 'var(--md-sys-color-warning)'
                    : asioStatus === 'connected'
                      ? 'var(--md-sys-color-success)'
                      : 'var(--md-sys-color-on-surface-variant)',
              }}
            >
              {asioMessage}
            </span>
            <span className="font-mono-tech" style={{ fontSize: 11, color: 'var(--md-sys-color-accent)', flexShrink: 0 }}>
              Target Buffer: {calculateLatencyMs(bufferSize, sampleRate).toFixed(2)} ms · {pcmBitrateKbps} kbps PCM
            </span>
          </div>

          <div className="cards-grid-3">
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <label htmlFor="settings-sample-rate" className="rack-field-label">
                Hardware Sample Rate
              </label>
              <select
                id="settings-sample-rate"
                aria-label="Settings Sample Rate"
                value={sampleRate}
                onChange={(e) => setSampleRate(Number(e.target.value))}
                className="console-select font-mono-tech"
              >
                <option value={44100}>44.1 kHz (CD)</option>
                <option value={48000}>48.0 kHz (Broadcast)</option>
                <option value={88200}>88.2 kHz (2x Mastering)</option>
                <option value={96000}>96.0 kHz (Hi-Res Studio)</option>
                <option value={176400}>176.4 kHz (4x DXD)</option>
                <option value={192000}>192.0 kHz (Ultra HD)</option>
              </select>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <label htmlFor="settings-buffer-size" className="rack-field-label">
                Low-Latency Buffer Size
              </label>
              <select
                id="settings-buffer-size"
                aria-label="Settings Buffer Size"
                value={bufferSize}
                onChange={(e) => setBufferSize(Number(e.target.value))}
                className="console-select font-mono-tech"
              >
                {[32, 64, 128, 256, 512, 1024, 2048].map((bs) => (
                  <option key={bs} value={bs}>
                    {bs} smp ({calculateLatencyMs(bs, sampleRate).toFixed(2)} ms)
                  </option>
                ))}
              </select>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <label htmlFor="settings-bit-depth" className="rack-field-label">
                Audio Precision / Bit Depth
              </label>
              <select
                id="settings-bit-depth"
                aria-label="Settings Bit Depth"
                value={bitDepth}
                onChange={(e) => setBitDepth(e.target.value as BitDepthOption)}
                className="console-select font-mono-tech"
              >
                <option value="32f">32-bit IEEE Float (Zero-Clip DSP)</option>
                <option value="24bit">24-bit Studio Integer PCM</option>
                <option value="16bit">16-bit Standard PCM</option>
              </select>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <label htmlFor="settings-opus-bitrate" className="rack-field-label">
                Opus Stream / Export Bitrate
              </label>
              <select
                id="settings-opus-bitrate"
                aria-label="Settings Opus Bitrate"
                value={opusBitrateKbps}
                onChange={(e) => setOpusBitrateKbps(Number(e.target.value))}
                className="console-select font-mono-tech"
              >
                {[64, 96, 128, 192, 256, 320].map((kbps) => (
                  <option key={kbps} value={kbps}>
                    {kbps} kbps Opus
                  </option>
                ))}
              </select>
            </div>

            <div className="rack-readout-box" style={{ alignSelf: 'end', height: 34 }}>
              <span className="rack-field-label">PCM Stream Rate</span>
              <span className="font-mono-tech" style={{ fontWeight: 600, color: 'var(--md-sys-color-primary)' }}>
                {pcmBitrateKbps} kbps
              </span>
            </div>

            <div className="rack-readout-box" style={{ alignSelf: 'end', height: 34 }}>
              <span style={{ fontSize: 12, fontWeight: 600 }}>Raw Capture (AEC OFF)</span>
              <button
                type="button"
                role="switch"
                aria-checked={rawCaptureMode}
                aria-label="Settings Raw Capture Toggle"
                onClick={() => setRawCaptureMode(!rawCaptureMode)}
                className={`transport-btn ${rawCaptureMode ? 'is-active' : ''}`}
                style={{ height: 24, padding: '0 9px', fontSize: 10 }}
              >
                {rawCaptureMode ? 'RAW' : 'OS FX'}
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* RAM & Engine Memory Optimization */}
      <section className="console-panel" aria-label="RAM and Engine Memory Optimization">
        <div className="panel-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <HardDrive size={15} style={{ color: 'var(--md-sys-color-primary)' }} aria-hidden="true" />
            <div>
              <h2 className="panel-title">RAM &amp; Engine Buffer Optimization</h2>
              <span className="panel-meta">
                Compact waveform/FFT ring pools, prune dormant caches, and switch to Low-RAM mode
              </span>
            </div>
          </div>
          <button
            type="button"
            aria-label="Settings Optimize RAM Now"
            onClick={() => optimizeRam()}
            className="transport-btn is-active"
            style={{ height: 30, padding: '0 12px', fontSize: 11 }}
          >
            Optimize RAM Now
          </button>
        </div>

        <div className="console-panel-padded" style={{ gap: 10 }}>
          <div className="cards-grid-3">
            <div className="rack-readout-box">
              <span className="rack-field-label">Engine Buffer Pool</span>
              <span className="font-mono-tech" style={{ fontWeight: 600, color: 'var(--md-sys-color-accent)' }}>
                {formatBytesCompact(snapshot.engineFootprintBytes)}
              </span>
            </div>

            <div className="rack-readout-box">
              <span className="rack-field-label">Browser JS Heap</span>
              <span className="font-mono-tech" style={{ fontWeight: 600 }}>
                {snapshot.telemetry.ramMb !== null ? `${snapshot.telemetry.ramMb} MB` : 'N/A'}
              </span>
            </div>

            <div className="rack-readout-box">
              <span style={{ fontSize: 12, fontWeight: 600 }}>Low-RAM Buffer Pool</span>
              <button
                type="button"
                role="switch"
                aria-checked={lowRamMode}
                aria-label="Settings Low-RAM Mode Toggle"
                onClick={() => setLowRamMode(!lowRamMode)}
                className={`transport-btn ${lowRamMode ? 'is-active' : ''}`}
                style={{ height: 24, padding: '0 9px', fontSize: 10 }}
              >
                {lowRamMode ? 'COMPACT' : 'STANDARD'}
              </button>
            </div>
          </div>

          {lastRamReport && (
            <div
              role="status"
              className="rack-readout-box font-mono-tech"
              style={{
                borderColor: 'rgba(0, 200, 83, 0.45)',
                color: 'var(--md-sys-color-success)',
                fontSize: 11,
              }}
            >
              <span>
                Last optimization: Before {formatBytesCompact(lastRamReport.beforeBytes)} → After{' '}
                {formatBytesCompact(lastRamReport.afterBytes)} · Reclaimed {lastRamReport.freedKb} KB (
                {lastRamReport.lowRamMode ? 'Compact Pool' : 'Standard Pool'})
              </span>
              <span>
                Heap: {lastRamReport.heapAfterMb !== null ? `${lastRamReport.heapAfterMb} MB` : 'N/A'}
              </span>
            </div>
          )}
        </div>
      </section>

      {/* Preset Profiles Section */}
      <section className="console-panel" aria-label="Noise Reduction and EQ Preset Profiles">
        <div className="panel-header">
          <div>
            <h2 className="panel-title">Noise Reduction &amp; EQ Preset Profiles</h2>
            <span className="panel-meta">
              Save and recall noise suppression, high-pass filter, and 3-band EQ configurations
            </span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            {activePreset && (
              <span className="font-mono-tech" style={{ fontSize: 11, color: isPresetModified ? 'var(--md-sys-color-warning)' : 'var(--md-sys-color-primary)' }}>
                {activePreset.name}{isPresetModified ? ' (Modified)' : ''}
              </span>
            )}
            <md-outlined-button onClick={resetDspDefaults}>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <RotateCcw size={13} aria-hidden="true" />
                <span>Reset Defaults</span>
              </span>
            </md-outlined-button>
          </div>
        </div>

        <div className="console-panel-padded" style={{ gap: 12 }}>
          <form
            onSubmit={handleSavePreset}
            style={{
              display: 'grid',
              gridTemplateColumns: 'minmax(180px, 1fr) minmax(220px, 1.4fr) auto',
              gap: 8,
              alignItems: 'end',
            }}
          >
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <label htmlFor="preset-name-input" className="rack-field-label">
                Preset Name
              </label>
              <input
                id="preset-name-input"
                type="text"
                maxLength={48}
                placeholder="e.g. Studio Vocal Crisp"
                value={presetName}
                onChange={(e) => {
                  setPresetName(e.target.value);
                  if (presetFeedback) setPresetFeedback(null);
                }}
                className="console-input"
              />
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <label htmlFor="preset-notes-input" className="rack-field-label">
                Profile Notes (optional)
              </label>
              <input
                id="preset-notes-input"
                type="text"
                maxLength={140}
                placeholder="e.g. Dynamic mic, low-cut 95 Hz, +2 dB presence"
                value={presetNotes}
                onChange={(e) => setPresetNotes(e.target.value)}
                className="console-input"
              />
            </div>

            <button
              type="submit"
              className="transport-btn is-active"
              style={{ height: 34, padding: '0 14px' }}
            >
              <Save size={13} aria-hidden="true" />
              <span>Save Preset</span>
            </button>
          </form>

          {presetFeedback && (
            <div
              role={presetFeedback.kind === 'error' ? 'alert' : 'status'}
              style={{
                padding: '8px 12px',
                borderRadius: 6,
                fontSize: 12,
                border: `1px solid ${presetFeedback.kind === 'error' ? 'var(--md-sys-color-error)' : 'var(--md-sys-color-success)'}`,
                background: presetFeedback.kind === 'error' ? 'rgba(244, 67, 54, 0.12)' : 'rgba(0, 200, 83, 0.12)',
                color: presetFeedback.kind === 'error' ? 'var(--md-sys-color-error)' : 'var(--md-sys-color-success)',
              }}
            >
              {presetFeedback.message}
            </div>
          )}

          <div className="cards-grid-2">
            {presets.map((preset) => {
              const isSelected = preset.id === activePresetId;
              return (
                <article
                  key={preset.id}
                  aria-label={`Preset profile ${preset.name}`}
                  className="rack-readout-box"
                  style={{
                    flexDirection: 'column',
                    alignItems: 'stretch',
                    gap: 8,
                    padding: '10px 12px',
                    borderColor: isSelected ? 'var(--md-sys-color-primary)' : 'var(--md-sys-color-outline)',
                    background: isSelected ? 'rgba(168, 199, 250, 0.07)' : 'var(--md-sys-color-surface-container-low)',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
                    <div style={{ minWidth: 0 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                        <span style={{ fontSize: 13, fontWeight: 600 }}>{preset.name}</span>
                        <span
                          className="font-mono-tech"
                          style={{
                            fontSize: 10,
                            textTransform: 'uppercase',
                            color: preset.category === 'user' ? 'var(--md-sys-color-accent)' : 'var(--md-sys-color-on-surface-variant)',
                          }}
                        >
                          {preset.category === 'user' ? 'Custom' : 'Factory'}
                        </span>
                        {isSelected && (
                          <span
                            className="font-mono-tech"
                            style={{
                              fontSize: 10,
                              fontWeight: 600,
                              color: isPresetModified ? 'var(--md-sys-color-warning)' : 'var(--md-sys-color-success)',
                            }}
                          >
                            {isPresetModified ? 'Modified' : 'Active'}
                          </span>
                        )}
                      </div>
                      <div style={{ fontSize: 11, color: 'var(--md-sys-color-on-surface-variant)', marginTop: 3 }}>
                        {preset.description}
                      </div>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                      <button
                        type="button"
                        aria-label={`Load preset ${preset.name}`}
                        onClick={() => {
                          loadPreset(preset.id);
                          setPresetFeedback({ kind: 'success', message: `Loaded preset "${preset.name}".` });
                        }}
                        className={`transport-btn ${isSelected && !isPresetModified ? 'is-active' : ''}`}
                        style={{ height: 28, padding: '0 10px', fontSize: 11 }}
                      >
                        {isSelected && !isPresetModified ? <Check size={12} aria-hidden="true" /> : <SlidersHorizontal size={12} aria-hidden="true" />}
                        <span>{isSelected && !isPresetModified ? 'Loaded' : 'Load'}</span>
                      </button>

                      {preset.category === 'user' && (
                        <button
                          type="button"
                          aria-label={`Delete preset ${preset.name}`}
                          onClick={() => deletePreset(preset.id)}
                          className="transport-btn"
                          style={{ height: 28, padding: '0 8px', color: 'var(--md-sys-color-error)' }}
                        >
                          <Trash2 size={12} aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  </div>

                  <div
                    className="font-mono-tech"
                    style={{
                      display: 'flex',
                      flexWrap: 'wrap',
                      gap: '4px 12px',
                      fontSize: 11,
                      color: 'var(--md-sys-color-on-surface-variant)',
                    }}
                  >
                    <span>
                      NR: {preset.noiseReduction.deepFilterEnabled ? `${Math.round(preset.noiseReduction.deepFilterStrength * 100)}%` : 'OFF'}
                      {preset.noiseReduction.rnnoiseEnabled ? ' + RNNoise' : ''}
                    </span>
                    <span>
                      HPF: {preset.eq.hpfEnabled ? `${preset.eq.hpfCutoffHz} Hz` : 'OFF'}
                    </span>
                    <span>
                      EQ: {preset.eq.eqEnabled
                        ? `${formatDb(preset.eq.eqLowGainDb)} / ${formatDb(preset.eq.eqMidGainDb)} / ${formatDb(preset.eq.eqHighGainDb)}`
                        : 'Bypassed'}
                    </span>
                  </div>
                </article>
              );
            })}
          </div>
        </div>
      </section>

      {/* Noise Reduction & 3-Band EQ Calibration */}
      <section className="console-panel" aria-label="Noise Reduction and EQ Calibration">
        <div className="panel-header">
          <div>
            <h2 className="panel-title">Noise Reduction &amp; 3-Band Voice EQ</h2>
            <span className="panel-meta">Fine-tune suppression, high-pass cutoff, and tonal shaping before saving a profile</span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <button
              type="button"
              role="switch"
              aria-checked={dspConfig.eqEnabled}
              aria-label="Toggle 3-Band Voice EQ"
              onClick={() => updateDspConfig({ eqEnabled: !dspConfig.eqEnabled })}
              className={`transport-btn ${dspConfig.eqEnabled ? 'is-active' : ''}`}
              style={{ height: 28, padding: '0 10px', fontSize: 11 }}
            >
              EQ {dspConfig.eqEnabled ? 'ON' : 'OFF'}
            </button>
          </div>
        </div>

        <div className="cards-grid-2 console-panel-padded">
          <div className="rack-readout-box" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 8 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontWeight: 600 }}>Spectral Noise Reduction</span>
              <span className="font-mono-tech">
                {dspConfig.deepFilterEnabled ? `${Math.round(dspConfig.deepFilterStrength * 100)}%` : 'Bypassed'}
              </span>
            </div>
            <input
              type="range"
              aria-label="Calibration Noise Reduction Attenuation"
              min={0}
              max={100}
              value={Math.round(dspConfig.deepFilterStrength * 100)}
              onChange={(e) => updateDspConfig({ deepFilterStrength: Number(e.target.value) / 100, deepFilterEnabled: true })}
              style={{ accentColor: 'var(--md-sys-color-primary)' }}
            />
          </div>

          <div className="rack-readout-box" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 8 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontWeight: 600 }}>VAD Sensitivity Threshold</span>
              <span className="font-mono-tech">{Math.round(dspConfig.vadThreshold * 100)}%</span>
            </div>
            <input
              type="range"
              aria-label="VAD sensitivity threshold"
              min={15}
              max={85}
              value={Math.round(dspConfig.vadThreshold * 100)}
              onChange={(e) => updateDspConfig({ vadThreshold: Number(e.target.value) / 100 })}
              style={{ accentColor: 'var(--md-sys-color-primary)' }}
            />
          </div>

          <div className="rack-readout-box" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 8 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontWeight: 600 }}>High-Pass Filter (HPF)</span>
              <span className="font-mono-tech">{dspConfig.hpfCutoffHz} Hz</span>
            </div>
            <input
              type="range"
              aria-label="HPF cutoff frequency"
              min={40}
              max={200}
              value={dspConfig.hpfCutoffHz}
              onChange={(e) => updateDspConfig({ hpfCutoffHz: Number(e.target.value) })}
              style={{ accentColor: 'var(--md-sys-color-primary)' }}
            />
          </div>

          <div className="rack-readout-box" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 8 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontWeight: 600 }}>EQ Low Shelf (120 Hz)</span>
              <span className="font-mono-tech">{formatDb(dspConfig.eqLowGainDb)}</span>
            </div>
            <input
              type="range"
              aria-label="EQ Low Shelf Gain dB"
              min={-120}
              max={120}
              step={5}
              value={Math.round(dspConfig.eqLowGainDb * 10)}
              onChange={(e) => updateDspConfig({ eqLowGainDb: Number(e.target.value) / 10 })}
              style={{ accentColor: 'var(--md-sys-color-primary)' }}
            />
          </div>

          <div className="rack-readout-box" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 8 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontWeight: 600 }}>EQ Mid Presence (1.8 kHz)</span>
              <span className="font-mono-tech">{formatDb(dspConfig.eqMidGainDb)}</span>
            </div>
            <input
              type="range"
              aria-label="EQ Mid Presence Gain dB"
              min={-120}
              max={120}
              step={5}
              value={Math.round(dspConfig.eqMidGainDb * 10)}
              onChange={(e) => updateDspConfig({ eqMidGainDb: Number(e.target.value) / 10 })}
              style={{ accentColor: 'var(--md-sys-color-primary)' }}
            />
          </div>

          <div className="rack-readout-box" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 8 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontWeight: 600 }}>EQ High Air (8.0 kHz)</span>
              <span className="font-mono-tech">{formatDb(dspConfig.eqHighGainDb)}</span>
            </div>
            <input
              type="range"
              aria-label="EQ High Shelf Gain dB"
              min={-120}
              max={120}
              step={5}
              value={Math.round(dspConfig.eqHighGainDb * 10)}
              onChange={(e) => updateDspConfig({ eqHighGainDb: Number(e.target.value) / 10 })}
              style={{ accentColor: 'var(--md-sys-color-primary)' }}
            />
          </div>
        </div>
      </section>

      {/* Dynamics Calibration */}
      <section className="console-panel" aria-label="Dynamics Calibration">
        <div className="panel-header">
          <h2 className="panel-title">Broadcast Dynamics (AGC &amp; True-Peak Limiter)</h2>
        </div>
        <div className="cards-grid-2 console-panel-padded">
          <div className="rack-readout-box" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 8 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontWeight: 600 }}>AGC Target Loudness</span>
              <span className="font-mono-tech">{dspConfig.agcTargetLufs} LUFS</span>
            </div>
            <input
              type="range"
              aria-label="AGC target LUFS"
              min={-24}
              max={-10}
              value={dspConfig.agcTargetLufs}
              onChange={(e) => updateDspConfig({ agcTargetLufs: Number(e.target.value) })}
              style={{ accentColor: 'var(--md-sys-color-primary)' }}
            />
          </div>

          <div className="rack-readout-box" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 8 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontWeight: 600 }}>True-Peak Limiter Ceiling</span>
              <span className="font-mono-tech">{dspConfig.limiterCeilingDb.toFixed(1)} dBTP</span>
            </div>
            <input
              type="range"
              aria-label="Limiter ceiling dBTP"
              min={-60}
              max={-1}
              value={Math.round(dspConfig.limiterCeilingDb * 10)}
              onChange={(e) => updateDspConfig({ limiterCeilingDb: Number(e.target.value) / 10 })}
              style={{ accentColor: 'var(--md-sys-color-primary)' }}
            />
          </div>
        </div>
      </section>

      <section className="console-panel" aria-label="Console Appearance">
        <div className="panel-header">
          <h2 className="panel-title">Appearance &amp; Surface Theme</h2>
        </div>
        <div className="console-panel-padded" style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <div>
            <div style={{ fontSize: 13, fontWeight: 600 }}>Console Theme Mode</div>
            <div style={{ fontSize: 12, color: 'var(--md-sys-color-on-surface-variant)' }}>
              Dark studio console (#131314) is recommended for critical metering
            </div>
          </div>
          <select
            aria-label="Console theme mode"
            value={themeMode}
            onChange={(e) => setThemeMode(e.target.value as ThemeMode)}
            className="console-select"
            style={{ width: 140 }}
          >
            <option value="dark">Dark Studio</option>
            <option value="light">Light Console</option>
            <option value="system">System</option>
          </select>
        </div>
      </section>
    </div>
  );
}

