import { Download, Play, Square } from 'lucide-react';
import { RecordingBar } from '../components/RecordingBar';
import { SslMeters } from '../components/SslMeters';
import { WaveformCanvas } from '../components/WaveformCanvas';
import { useStudio } from '../stores/studioStore';

export function RecordingPage() {
  const { sessions, playSessionTrack, playingSessionId, stopPlayback, runExport, recordingFormat } = useStudio();

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <RecordingBar />

      <div className="dashboard-grid">
        <div className="center-column">
          <WaveformCanvas />

          <section className="console-panel" aria-label="Dual-Track Recording Architecture">
            <div className="panel-header">
              <h2 className="panel-title">Dual-Track Capture Matrix</h2>
              <span className="panel-meta font-mono-tech">RAW + Processed Simultaneous</span>
            </div>
            <div className="cards-grid-2" style={{ padding: 14 }}>
              <div className="rack-readout-box" style={{ flexDirection: 'column', alignItems: 'flex-start', gap: 6 }}>
                <div style={{ fontSize: 12, fontWeight: 600 }}>Track A · RAW Input</div>
                <div className="font-mono-tech" style={{ fontSize: 11, color: 'var(--md-sys-color-on-surface-variant)' }}>
                  Unprocessed Web Audio RingBuffer Tap · 32-bit Float · Non-Destructive Backup
                </div>
              </div>
              <div className="rack-readout-box" style={{ flexDirection: 'column', alignItems: 'flex-start', gap: 6 }}>
                <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--md-sys-color-primary)' }}>
                  Track B · DSP Processed
                </div>
                <div className="font-mono-tech" style={{ fontSize: 11, color: 'var(--md-sys-color-on-surface-variant)' }}>
                  HPF → VAD → Spectral Suppressor → AGC → Limiter · Real-Time Master
                </div>
              </div>
            </div>
          </section>
        </div>

        <div className="right-column">
          <SslMeters />
          <section className="console-panel" aria-label="Recent Recorded Takes">
            <div className="panel-header">
              <h2 className="panel-title">Recent Takes</h2>
              <span className="panel-meta font-mono-tech">{sessions.length} saved</span>
            </div>
            <div style={{ padding: 10, display: 'flex', flexDirection: 'column', gap: 8 }}>
              {sessions.length === 0 ? (
                <div
                  className="rack-readout-box"
                  style={{ flexDirection: 'column', alignItems: 'flex-start', gap: 4, padding: '12px' }}
                >
                  <span style={{ fontSize: 12, fontWeight: 600 }}>No recorded takes yet</span>
                  <span style={{ fontSize: 11, color: 'var(--md-sys-color-on-surface-variant)' }}>
                    Connect a microphone or load an audio file, then press Record to capture real dual-track audio.
                  </span>
                </div>
              ) : (
                sessions.slice(0, 4).map((s) => {
                  const isPlaying = playingSessionId?.startsWith(s.id);
                  return (
                    <div
                      key={s.id}
                      className="rack-readout-box"
                      style={{ flexDirection: 'column', alignItems: 'stretch', gap: 6 }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <span style={{ fontSize: 12, fontWeight: 600 }}>{s.name}</span>
                        <span className="font-mono-tech" style={{ fontSize: 11, color: 'var(--md-sys-color-on-surface-variant)' }}>
                          {s.durationSec.toFixed(1)}s
                        </span>
                      </div>
                      <div style={{ display: 'flex', gap: 6 }}>
                        <button
                          type="button"
                          onClick={() => (isPlaying ? stopPlayback() : playSessionTrack(s, 'processed'))}
                          className="transport-btn"
                          style={{ height: 26, fontSize: 11, padding: '0 8px' }}
                        >
                          {isPlaying ? <Square size={11} /> : <Play size={11} />}
                          <span>{isPlaying ? 'Stop' : 'Play Clean'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => runExport(s.id, recordingFormat, 'PROCESSED', '32f')}
                          className="transport-btn"
                          style={{ height: 26, fontSize: 11, padding: '0 8px' }}
                        >
                          <Download size={11} />
                          <span>{recordingFormat}</span>
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
