import { useState } from 'react';
import { Download } from 'lucide-react';
import { estimateExportSizeKb } from '../dsp/exporter';
import { useStudio } from '../stores/studioStore';
import type { BitDepthOption, ExportFormat } from '../types/audio';

export function ExportPage() {
  const { sessions, exportJobs, runExport, opusBitrateKbps, setOpusBitrateKbps } = useStudio();
  const [sessionId, setSessionId] = useState<string>(sessions[0]?.id ?? '');
  const [format, setFormat] = useState<ExportFormat>('WAV');
  const [track, setTrack] = useState<'RAW' | 'PROCESSED'>('PROCESSED');
  const [bitDepth, setBitDepth] = useState<BitDepthOption>('32f');

  const selectedSession = sessions.find((s) => s.id === sessionId) ?? sessions[0];
  const estimatedKb = selectedSession
    ? estimateExportSizeKb(selectedSession.durationSec, selectedSession.sampleRate, format, bitDepth, opusBitrateKbps)
    : 0;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <section className="console-panel" aria-label="Audio Export Configuration">
        <div className="panel-header">
          <div>
            <h2 className="panel-title">Broadcast &amp; Studio Export</h2>
            <span className="panel-meta">Export real recorded PCM tracks to WAV (32f/24b/16b), FLAC, or Opus</span>
          </div>
          <span className="font-mono-tech" style={{ fontSize: 12, color: 'var(--md-sys-color-accent)' }}>
            Est. {estimatedKb} KB
          </span>
        </div>

        <div className="console-panel-padded">
          {sessions.length === 0 ? (
            <div style={{ padding: 20, textAlign: 'center', fontSize: 13, color: 'var(--md-sys-color-on-surface-variant)' }}>
              No recorded sessions available to export. Record audio from your microphone or an audio file first.
            </div>
          ) : (
            <>
              <div className="cards-grid-2">
                <div className="rack-field">
                  <label htmlFor="export-session" className="rack-field-label">
                    Source Session
                  </label>
                  <select
                    id="export-session"
                    value={selectedSession?.id ?? ''}
                    onChange={(e) => setSessionId(e.target.value)}
                    className="console-select"
                  >
                    {sessions.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name} ({s.durationSec.toFixed(1)}s)
                      </option>
                    ))}
                  </select>
                </div>

                <div className="rack-field">
                  <label htmlFor="export-track" className="rack-field-label">
                    Track Selection
                  </label>
                  <select
                    id="export-track"
                    value={track}
                    onChange={(e) => setTrack(e.target.value as 'RAW' | 'PROCESSED')}
                    className="console-select"
                  >
                    <option value="PROCESSED">Processed Track (Noise Suppressed + Limited)</option>
                    <option value="RAW">RAW Track (Unprocessed Input)</option>
                  </select>
                </div>

                <div className="rack-field">
                  <label htmlFor="export-format" className="rack-field-label">
                    Container / Codec
                  </label>
                  <select
                    id="export-format"
                    value={format}
                    onChange={(e) => setFormat(e.target.value as ExportFormat)}
                    className="console-select font-mono-tech"
                  >
                    <option value="WAV">WAV (RIFF Uncompressed)</option>
                    <option value="FLAC">FLAC (Lossless Verbatim)</option>
                    <option value="OPUS">OPUS (MediaRecorder Encoded)</option>
                  </select>
                </div>

                <div className="rack-grid-2">
                  <div className="rack-field">
                    <label htmlFor="export-depth" className="rack-field-label">
                      Sample Precision (WAV)
                    </label>
                    <select
                      id="export-depth"
                      value={bitDepth}
                      onChange={(e) => setBitDepth(e.target.value as BitDepthOption)}
                      className="console-select font-mono-tech"
                    >
                      <option value="32f">32-bit IEEE Float</option>
                      <option value="24bit">24-bit Studio PCM</option>
                      <option value="16bit">16-bit PCM</option>
                    </select>
                  </div>

                  <div className="rack-field">
                    <label htmlFor="export-opus-bitrate" className="rack-field-label">
                      Opus Bitrate
                    </label>
                    <select
                      id="export-opus-bitrate"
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
                </div>
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                <md-filled-button
                  disabled={!selectedSession}
                  onClick={() => selectedSession && runExport(selectedSession.id, format, track, bitDepth)}
                >
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                    <Download size={14} aria-hidden="true" />
                    <span>Export {format}</span>
                  </span>
                </md-filled-button>
              </div>
            </>
          )}
        </div>
      </section>

      <section className="console-panel" aria-label="Export History">
        <div className="panel-header">
          <h2 className="panel-title">Export History</h2>
          <span className="panel-meta font-mono-tech">{exportJobs.length} completed</span>
        </div>

        {exportJobs.length === 0 ? (
          <div style={{ padding: 20, textAlign: 'center', fontSize: 13, color: 'var(--md-sys-color-on-surface-variant)' }}>
            No exports completed in this session yet.
          </div>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table className="console-table">
              <thead>
                <tr>
                  <th>Session</th>
                  <th>Format</th>
                  <th>Track</th>
                  <th>Precision</th>
                  <th>Size</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {exportJobs.map((job) => (
                  <tr key={job.id}>
                    <td style={{ fontWeight: 500 }}>{job.sessionName}</td>
                    <td className="font-mono-tech">{job.format}</td>
                    <td className="font-mono-tech">{job.track}</td>
                    <td className="font-mono-tech">{job.bitDepth}</td>
                    <td className="font-mono-tech">{job.fileSizeKb} KB</td>
                    <td className="font-mono-tech" style={{ color: 'var(--md-sys-color-success)' }}>
                      {job.status}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
