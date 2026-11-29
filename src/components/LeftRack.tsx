import { useRef } from 'react';
import {
  Activity,
  Cpu,
  Download,
  FileAudio,
  LayoutDashboard,
  Mic,
  MicOff,
  Sliders,
  Upload,
} from 'lucide-react';
import { useStudio } from '../stores/studioStore';
import type { NavPage } from '../types/audio';

const NAV_ITEMS: { id: NavPage; label: string; icon: React.ComponentType<{ size?: number }> }[] = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'recording', label: 'Recording', icon: Mic },
  { id: 'sessions', label: 'Sessions', icon: FileAudio },
  { id: 'models', label: 'DSP Engine', icon: Cpu },
  { id: 'telemetry', label: 'Telemetry', icon: Activity },
  { id: 'export', label: 'Export', icon: Download },
  { id: 'settings', label: 'Settings', icon: Sliders },
];

export function LeftRack() {
  const {
    activePage,
    setActivePage,
    sessions,
    recordingState,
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
    rescanAsioDrivers,
    connectAsioBridge,
    disconnectAsioBridge,
    rawCaptureMode,
    setRawCaptureMode,
    devices,
    selectedDeviceId,
    setSelectedDeviceId,
    connectMicrophone,
    loadAudioFile,
    disconnectInput,
    sampleRate,
    setSampleRate,
    bufferSize,
    setBufferSize,
    bitDepth,
    setBitDepth,
    snapshot,
  } = useStudio();

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const isConnected = snapshot.inputKind !== 'none';
  const bitDepthBits = bitDepth === '32f' ? 32 : bitDepth === '24bit' ? 24 : 16;
  const pcmBitrateKbps = Math.round((snapshot.actualSampleRate * bitDepthBits) / 1000);

  return (
    <aside className="saturn-left-rack" aria-label="Console Navigation and Device Rack">
      <section className="rack-section" aria-label="Navigation">
        <div className="rack-header">
          <span>Navigation</span>
        </div>
        <nav className="nav-list">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activePage === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActivePage(item.id)}
                aria-current={active ? 'page' : undefined}
                className={`nav-item-btn ${active ? 'is-active' : ''}`}
              >
                <span className="nav-item-label">
                  <Icon size={15} />
                  <span>{item.label}</span>
                </span>
                {item.id === 'sessions' && (
                  <span className="font-mono-tech" style={{ fontSize: 11 }}>
                    {sessions.length}
                  </span>
                )}
                {item.id === 'recording' && recordingState === 'RECORDING' && (
                  <span className="font-mono-tech" style={{ fontSize: 10, color: 'var(--md-sys-color-error)' }}>
                    REC
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      </section>

      <section className="rack-section" aria-label="Audio Devices">
        <div className="rack-header">
          <span>Devices</span>
          <span
            className="font-mono-tech"
            style={{ color: isConnected ? 'var(--md-sys-color-success)' : 'var(--md-sys-color-on-surface-variant)' }}
          >
            {isConnected ? 'LIVE' : 'IDLE'}
          </span>
        </div>

        <div className="rack-field">
          <label htmlFor="rack-driver-select" className="rack-field-label">
            Audio Driver Backend
          </label>
          <select
            id="rack-driver-select"
            aria-label="Audio Driver Backend"
            value={driverMode}
            onChange={(e) => setDriverMode(e.target.value as 'web-audio' | 'asio')}
            className="console-select font-mono-tech"
          >
            <option value="web-audio">Web Audio API · Float32 (Browser)</option>
            <option value="asio">Steinberg ASIO 2.3.4 (Native Bridge)</option>
          </select>
        </div>

        {driverMode === 'asio' ? (
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: 8,
              padding: 8,
              marginBottom: 10,
              borderRadius: 6,
              border: '1px solid var(--md-sys-color-outline)',
              background: 'var(--md-sys-color-surface-container-low)',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span className="rack-field-label">ASIO Bridge Endpoint</span>
              <span
                className="font-mono-tech"
                data-testid="asio-bridge-status"
                style={{
                  fontSize: 10,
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
                {asioStatus.toUpperCase()}
              </span>
            </div>

            <input
              type="text"
              aria-label="ASIO Bridge WebSocket URL"
              value={asioBridgeUrl}
              onChange={(e) => setAsioBridgeUrl(e.target.value)}
              className="console-input font-mono-tech"
              style={{ height: 30, fontSize: 11 }}
            />

            <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
              <label htmlFor="rack-asio-driver-select" className="rack-field-label">
                ASIO Driver ({asioDrivers.length})
              </label>
              <select
                id="rack-asio-driver-select"
                aria-label="Sidebar ASIO Driver"
                value={selectedAsioDriverId}
                disabled={asioDrivers.length === 0}
                onChange={(e) => setSelectedAsioDriverId(e.target.value)}
                className="console-select font-mono-tech"
                style={{ height: 30, fontSize: 11 }}
              >
                {asioDrivers.length === 0 ? (
                  <option value="">No ASIO drivers detected</option>
                ) : (
                  asioDrivers.map((drv) => (
                    <option key={drv.id} value={drv.id}>
                      {drv.name}
                    </option>
                  ))
                )}
              </select>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
              <label htmlFor="rack-asio-channel-select" className="rack-field-label">
                Input Channel
              </label>
              <select
                id="rack-asio-channel-select"
                aria-label="Sidebar ASIO Channel Routing"
                value={asioChannelMode}
                onChange={(e) => setAsioChannelMode(e.target.value as 'ch1' | 'ch2' | 'sum12')}
                className="console-select font-mono-tech"
                style={{ height: 30, fontSize: 11 }}
              >
                <option value="ch1">ASIO In 1 (Mono)</option>
                <option value="ch2">ASIO In 2 (Mono)</option>
                <option value="sum12">ASIO In 1+2 (Sum)</option>
              </select>
            </div>

            <div style={{ display: 'flex', gap: 6 }}>
              {asioStatus === 'connected' ? (
                <button
                  type="button"
                  onClick={disconnectAsioBridge}
                  className="transport-btn is-warning"
                  style={{ flex: 1, justifyContent: 'center', height: 30 }}
                >
                  Disconnect
                </button>
              ) : (
                <button
                  type="button"
                  onClick={connectAsioBridge}
                  disabled={asioStatus === 'connecting'}
                  className="transport-btn is-active"
                  style={{ flex: 1, justifyContent: 'center', height: 30 }}
                >
                  {asioStatus === 'connecting' ? 'Probing...' : 'Connect ASIO'}
                </button>
              )}
              <button
                type="button"
                aria-label="Rescan ASIO Drivers"
                onClick={rescanAsioDrivers}
                className="transport-btn"
                style={{ height: 30, padding: '0 9px', fontSize: 11 }}
              >
                Scan
              </button>
            </div>

            <div
              role={asioStatus === 'unavailable' ? 'status' : undefined}
              style={{
                fontSize: 11,
                lineHeight: 1.35,
                color:
                  asioStatus === 'unavailable'
                    ? 'var(--md-sys-color-warning)'
                    : 'var(--md-sys-color-on-surface-variant)',
              }}
            >
              {asioMessage}
            </div>
          </div>
        ) : (
          <>
            <div className="rack-field">
              <label htmlFor="rack-device-select" className="rack-field-label">
                Hardware Input ({devices.length})
              </label>
              <select
                id="rack-device-select"
                value={selectedDeviceId}
                onChange={(e) => setSelectedDeviceId(e.target.value)}
                className="console-select"
              >
                {devices.length === 0 ? (
                  <option value="">No hardware inputs detected</option>
                ) : (
                  devices.map((dev) => (
                    <option key={dev.deviceId} value={dev.deviceId}>
                      {dev.label}
                    </option>
                  ))
                )}
              </select>
            </div>

            <div className="rack-readout-box" style={{ marginBottom: 10, padding: '6px 9px' }}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
                <span style={{ fontSize: 11, fontWeight: 600 }}>Raw Capture</span>
                <span style={{ fontSize: 10, color: 'var(--md-sys-color-on-surface-variant)' }}>
                  {rawCaptureMode ? 'AEC / NS / AGC OFF' : 'Browser Voice FX ON'}
                </span>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={rawCaptureMode}
                aria-label="Toggle Raw Capture Mode"
                onClick={() => setRawCaptureMode(!rawCaptureMode)}
                className={`transport-btn ${rawCaptureMode ? 'is-active' : ''}`}
                style={{ height: 24, padding: '0 8px', fontSize: 10 }}
              >
                {rawCaptureMode ? 'RAW' : 'OS FX'}
              </button>
            </div>
          </>
        )}

        <div className="rack-grid-2">
          <div className="rack-field">
            <label htmlFor="rack-sr-select" className="rack-field-label">
              Sample Rate
            </label>
            <select
              id="rack-sr-select"
              value={sampleRate}
              onChange={(e) => setSampleRate(Number(e.target.value))}
              className="console-select font-mono-tech"
            >
              <option value={44100}>44.1 kHz</option>
              <option value={48000}>48.0 kHz</option>
              <option value={88200}>88.2 kHz</option>
              <option value={96000}>96.0 kHz</option>
              <option value={176400}>176.4 kHz</option>
              <option value={192000}>192.0 kHz</option>
            </select>
          </div>

          <div className="rack-field">
            <label htmlFor="rack-buf-select" className="rack-field-label">
              Buffer
            </label>
            <select
              id="rack-buf-select"
              value={bufferSize}
              onChange={(e) => setBufferSize(Number(e.target.value))}
              className="console-select font-mono-tech"
            >
              {[32, 64, 128, 256, 512, 1024, 2048].map((bs) => (
                <option key={bs} value={bs}>
                  {bs} smp
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="rack-grid-2" style={{ marginBottom: 10 }}>
          <div className="rack-field" style={{ marginBottom: 0 }}>
            <label htmlFor="rack-bitdepth-select" className="rack-field-label">
              Bit Depth
            </label>
            <select
              id="rack-bitdepth-select"
              aria-label="Sidebar Bit Depth"
              value={bitDepth}
              onChange={(e) => setBitDepth(e.target.value as '32f' | '24bit' | '16bit')}
              className="console-select font-mono-tech"
            >
              <option value="32f">32f Float</option>
              <option value="24bit">24-bit PCM</option>
              <option value="16bit">16-bit PCM</option>
            </select>
          </div>

          <div className="rack-readout-box" style={{ alignSelf: 'end', height: 34, padding: '0 8px' }}>
            <span className="rack-field-label">Rate</span>
            <span className="font-mono-tech" style={{ fontSize: 11, fontWeight: 600, color: 'var(--md-sys-color-primary)' }}>
              {pcmBitrateKbps} kbps
            </span>
          </div>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginBottom: 10 }}>
          {snapshot.inputKind === 'microphone' ? (
            <button
              type="button"
              onClick={disconnectInput}
              className="transport-btn is-warning"
              style={{ width: '100%', justifyContent: 'center' }}
            >
              <MicOff size={13} aria-hidden="true" />
              <span>Disconnect Mic</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={connectMicrophone}
              className="transport-btn is-active"
              style={{ width: '100%', justifyContent: 'center' }}
            >
              <Mic size={13} aria-hidden="true" />
              <span>Connect Microphone</span>
            </button>
          )}

          <input
            ref={fileInputRef}
            type="file"
            accept="audio/*"
            className="sr-only"
            aria-label="Load real audio file"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) loadAudioFile(file);
              e.target.value = '';
            }}
          />

          {snapshot.inputKind === 'audio-file' ? (
            <button
              type="button"
              onClick={disconnectInput}
              className="transport-btn is-warning"
              style={{ width: '100%', justifyContent: 'center' }}
            >
              <Upload size={13} aria-hidden="true" />
              <span>Stop Audio File</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="transport-btn"
              style={{ width: '100%', justifyContent: 'center' }}
            >
              <Upload size={13} aria-hidden="true" />
              <span>Load Audio File</span>
            </button>
          )}
        </div>

        <div className="rack-readout-box">
          <span className="rack-field-label">Latency</span>
          <span className="font-mono-tech" style={{ fontWeight: 600, color: 'var(--md-sys-color-accent)' }}>
            {snapshot.telemetry.latencyMs > 0 ? `${snapshot.telemetry.latencyMs.toFixed(2)} ms` : '--'}
          </span>
        </div>
      </section>
    </aside>
  );
}
