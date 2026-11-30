import { Mic, RefreshCw, Sliders, Volume2 } from 'lucide-react';
import { calculateLatencyMs } from '../dsp/pipeline';
import { useStudio } from '../stores/studioStore';
import type { BitDepthOption, ChannelLayoutMode, ThemeMode } from '../types/audio';

export function SettingsModePage() {
  const {
    devices,
    outputDevices,
    selectedDeviceId,
    setSelectedDeviceId,
    selectedSinkId,
    setSelectedSinkId,
    supportsSinkSelection,
    refreshDevices,
    connectMicrophone,
    disconnectInput,
    consoleEnabled,
    sampleRate,
    setSampleRate,
    bufferSize,
    setBufferSize,
    bitDepth,
    setBitDepth,
    opusBitrateKbps,
    setOpusBitrateKbps,
    rawCaptureMode,
    setRawCaptureMode,
    dspConfig,
    setChannelLayout,
    themeMode,
    setThemeMode,
    snapshot,
  } = useStudio();

  const bitDepthBits = bitDepth === '32f' ? 32 : bitDepth === '24bit' ? 24 : 16;
  const channelCount = dspConfig.channelLayout === 'stereo' ? 2 : 1;
  const pcmBitrateKbps = Math.round((snapshot.actualSampleRate * bitDepthBits * channelCount) / 1000);
  const latencyMs = calculateLatencyMs(bufferSize, sampleRate);

  return (
    <div className="mode-page-container mode-settings-wrap">
      <div className="mode-header-row">
        <div>
          <h1 className="mode-page-title">Audio Settings</h1>
          <p className="mode-page-subtitle">
            Configure hardware input/output devices, sample rate, bit depth, and bitrate for raw capture and export.
          </p>
        </div>
        <div className="font-mono-tech" style={{ fontSize: 12, color: 'var(--md-sys-color-primary)', fontWeight: 600 }}>
          {(snapshot.actualSampleRate / 1000).toFixed(1)} kHz · {bitDepthBits}-bit · {pcmBitrateKbps} kbps PCM · {latencyMs.toFixed(2)} ms
        </div>
      </div>

      {/* Card 1: Audio Input & Output Routing */}
      <section className="console-panel" aria-label="Audio Input and Output Devices">
        <div className="panel-header">
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
            <Mic size={15} style={{ color: 'var(--md-sys-color-accent)' }} aria-hidden="true" />
            <h2 className="panel-title">Inputs &amp; Outputs</h2>
          </div>
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
            <button
              type="button"
              onClick={() => refreshDevices()}
              className="transport-btn"
              style={{ height: 28, padding: '0 10px', fontSize: 11 }}
            >
              <RefreshCw size={12} aria-hidden="true" />
              <span>Rescan Devices</span>
            </button>
            <button
              type="button"
              onClick={() => (consoleEnabled ? disconnectInput() : connectMicrophone())}
              className={`transport-btn ${consoleEnabled ? 'is-active' : 'is-primary'}`}
              style={{ height: 28, padding: '0 12px', fontSize: 11 }}
            >
              {consoleEnabled ? 'Disconnect Input' : 'Connect Input'}
            </button>
          </div>
        </div>

        <div className="console-panel-padded cards-grid-2">
          <div className="rack-field" style={{ marginBottom: 0 }}>
            <label htmlFor="settings-input-device" className="rack-field-label">
              Audio Input Device ({devices.length} detected)
            </label>
            <select
              id="settings-input-device"
              aria-label="Audio Input Device"
              value={selectedDeviceId}
              onChange={(e) => setSelectedDeviceId(e.target.value)}
              className="console-select"
            >
              {devices.length === 0 && <option value="">Default System Microphone</option>}
              {devices.map((d) => (
                <option key={d.deviceId} value={d.deviceId}>
                  {d.label}
                </option>
              ))}
            </select>
          </div>

          <div className="rack-field" style={{ marginBottom: 0 }}>
            <label htmlFor="settings-output-device" className="rack-field-label" style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
              <Volume2 size={12} aria-hidden="true" />
              <span>Audio Output Device ({outputDevices.length} detected)</span>
            </label>
            <select
              id="settings-output-device"
              aria-label="Audio Output Device"
              value={selectedSinkId}
              disabled={!supportsSinkSelection || outputDevices.length === 0}
              onChange={(e) => setSelectedSinkId(e.target.value)}
              className="console-select"
            >
              <option value="">
                {supportsSinkSelection ? 'System Default Audio Output' : 'Controlled by OS Audio Output'}
              </option>
              {outputDevices.map((d) => (
                <option key={d.deviceId} value={d.deviceId}>
                  {d.label}
                </option>
              ))}
            </select>
          </div>

          <div className="rack-field" style={{ marginBottom: 0 }}>
            <label htmlFor="settings-channel-layout" className="rack-field-label">
              Input Channel Routing
            </label>
            <select
              id="settings-channel-layout"
              aria-label="Input Channel Routing"
              value={dspConfig.channelLayout}
              onChange={(e) => setChannelLayout(e.target.value as ChannelLayoutMode)}
              className="console-select"
            >
              <option value="stereo">Stereo (2ch L / R)</option>
              <option value="mono-sum">Mono (Sum L + R)</option>
              <option value="mono-left">Mono (Channel 1 / Left)</option>
              <option value="mono-right">Mono (Channel 2 / Right)</option>
            </select>
          </div>

          <div className="rack-readout-box" style={{ alignSelf: 'end', height: 34 }}>
            <span style={{ fontSize: 12, fontWeight: 600 }}>Raw OS Capture (AEC / NS / AGC OFF)</span>
            <button
              type="button"
              role="switch"
              aria-checked={rawCaptureMode}
              aria-label="Toggle Raw OS Capture"
              onClick={() => setRawCaptureMode(!rawCaptureMode)}
              className={`transport-btn ${rawCaptureMode ? 'is-active' : ''}`}
              style={{ height: 24, padding: '0 10px', fontSize: 10.5 }}
            >
              {rawCaptureMode ? 'RAW ON' : 'OS FX'}
            </button>
          </div>
        </div>
      </section>

      {/* Card 2: Sample Rate, Bit Depth, Bit Rate & Buffer */}
      <section className="console-panel" aria-label="Sample Rate, Bit Depth and Bit Rate">
        <div className="panel-header">
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
            <Sliders size={15} style={{ color: 'var(--md-sys-color-primary)' }} aria-hidden="true" />
            <h2 className="panel-title">Sample Rate, Bit Depth &amp; Bit Rate</h2>
          </div>
          <span className="panel-meta font-mono-tech">
            WAV Capture Precision: {bitDepth === '32f' ? '32-bit Float' : bitDepth === '24bit' ? '24-bit PCM' : '16-bit PCM'}
          </span>
        </div>

        <div className="console-panel-padded cards-grid-3">
          <div className="rack-field" style={{ marginBottom: 0 }}>
            <label htmlFor="settings-sample-rate" className="rack-field-label">
              Sample Rate
            </label>
            <select
              id="settings-sample-rate"
              aria-label="Sample Rate"
              value={sampleRate}
              onChange={(e) => setSampleRate(Number(e.target.value))}
              className="console-select font-mono-tech"
            >
              <option value={44100}>44.1 kHz (CD)</option>
              <option value={48000}>48.0 kHz (Studio / Broadcast)</option>
              <option value={88200}>88.2 kHz (2x Mastering)</option>
              <option value={96000}>96.0 kHz (Hi-Res)</option>
            </select>
          </div>

          <div className="rack-field" style={{ marginBottom: 0 }}>
            <label htmlFor="settings-bit-depth" className="rack-field-label">
              WAV Bit Depth
            </label>
            <select
              id="settings-bit-depth"
              aria-label="WAV Bit Depth"
              value={bitDepth}
              onChange={(e) => setBitDepth(e.target.value as BitDepthOption)}
              className="console-select font-mono-tech"
            >
              <option value="32f">32-bit IEEE Float (Headroom Safe)</option>
              <option value="24bit">24-bit Integer PCM</option>
              <option value="16bit">16-bit Standard PCM</option>
            </select>
          </div>

          <div className="rack-field" style={{ marginBottom: 0 }}>
            <label htmlFor="settings-opus-bitrate" className="rack-field-label">
              Compressed Export Bit Rate (Opus)
            </label>
            <select
              id="settings-opus-bitrate"
              aria-label="Compressed Export Bit Rate"
              value={opusBitrateKbps}
              onChange={(e) => setOpusBitrateKbps(Number(e.target.value))}
              className="console-select font-mono-tech"
            >
              {[64, 96, 128, 192, 256, 320].map((kbps) => (
                <option key={kbps} value={kbps}>
                  {kbps} kbps
                </option>
              ))}
            </select>
          </div>

          <div className="rack-field" style={{ marginBottom: 0 }}>
            <label htmlFor="settings-buffer-size" className="rack-field-label">
              Engine Buffer Block Size
            </label>
            <select
              id="settings-buffer-size"
              aria-label="Engine Buffer Block Size"
              value={bufferSize}
              onChange={(e) => setBufferSize(Number(e.target.value))}
              className="console-select font-mono-tech"
            >
              {[128, 256, 512, 1024, 2048].map((bs) => (
                <option key={bs} value={bs}>
                  {bs} samples ({calculateLatencyMs(bs, sampleRate).toFixed(2)} ms)
                </option>
              ))}
            </select>
          </div>

          <div className="rack-readout-box" style={{ alignSelf: 'end', height: 34 }}>
            <span className="rack-field-label">Uncompressed .WAV Bitrate</span>
            <span className="font-mono-tech" style={{ fontWeight: 700, color: 'var(--md-sys-color-accent)' }}>
              {pcmBitrateKbps} kbps
            </span>
          </div>

          <div className="rack-field" style={{ marginBottom: 0 }}>
            <label htmlFor="settings-theme" className="rack-field-label">
              Console Surface Theme
            </label>
            <select
              id="settings-theme"
              aria-label="Console Surface Theme"
              value={themeMode}
              onChange={(e) => setThemeMode(e.target.value as ThemeMode)}
              className="console-select"
            >
              <option value="dark">Dark Studio</option>
              <option value="light">Light Console</option>
              <option value="system">System Default</option>
            </select>
          </div>
        </div>
      </section>
    </div>
  );
}
