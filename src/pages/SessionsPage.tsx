import { useState } from 'react';
import { Download, Play, Search, Square, Trash2 } from 'lucide-react';
import { useStudio } from '../stores/studioStore';

export function SessionsPage() {
  const {
    sessions,
    deleteSession,
    playSessionTrack,
    playingSessionId,
    stopPlayback,
    runExport,
    connectMicrophone,
  } = useStudio();
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(sessions[0]?.id ?? null);

  const filtered = sessions.filter(
    (s) =>
      s.name.toLowerCase().includes(query.toLowerCase()) ||
      s.deviceName.toLowerCase().includes(query.toLowerCase()) ||
      s.dspProfileName.toLowerCase().includes(query.toLowerCase())
  );

  const inspected = sessions.find((s) => s.id === selectedId) ?? filtered[0] ?? null;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <section className="console-panel" aria-label="Recorded Sessions">
        <div className="panel-header">
          <div>
            <h2 className="panel-title">Sessions</h2>
            <span className="panel-meta">Real recorded dual-track PCM sessions stored in IndexedDB</span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
              <Search size={13} style={{ position: 'absolute', left: 10, color: 'var(--md-sys-color-on-surface-variant)' }} />
              <input
                type="search"
                aria-label="Filter sessions"
                placeholder="Search takes, device..."
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                className="console-input"
                style={{ paddingLeft: 30, width: 230, height: 32 }}
              />
            </div>
          </div>
        </div>

        {filtered.length === 0 ? (
          <div style={{ padding: 32, textAlign: 'center', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 12 }}>
            <div style={{ color: 'var(--md-sys-color-on-surface-variant)', fontSize: 13 }}>
              {sessions.length === 0
                ? 'No recorded sessions yet. Connect a microphone or load an audio file, then press Record to capture real dual-track audio.'
                : 'No sessions match your search query.'}
            </div>
            {sessions.length === 0 && (
              <md-filled-button onClick={connectMicrophone}>Connect Microphone</md-filled-button>
            )}
          </div>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table className="console-table">
              <thead>
                <tr>
                  <th>Session Name</th>
                  <th>Duration</th>
                  <th>Sample Rate</th>
                  <th>DSP Profile</th>
                  <th>SNR / Peak</th>
                  <th>A/B Playback</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((s) => {
                  const playingRaw = playingSessionId === `${s.id}:raw`;
                  const playingClean = playingSessionId === `${s.id}:processed`;
                  return (
                    <tr
                      key={s.id}
                      onClick={() => setSelectedId(s.id)}
                      style={{
                        cursor: 'pointer',
                        background: inspected?.id === s.id ? 'rgba(168, 199, 250, 0.08)' : undefined,
                      }}
                    >
                      <td>
                        <div style={{ fontWeight: 600 }}>{s.name}</div>
                        <div className="font-mono-tech" style={{ fontSize: 11, color: 'var(--md-sys-color-on-surface-variant)' }}>
                          {s.deviceName}
                        </div>
                      </td>
                      <td className="font-mono-tech">{s.durationSec.toFixed(2)}s</td>
                      <td className="font-mono-tech">{(s.sampleRate / 1000).toFixed(1)} kHz · {s.bufferSize} smp</td>
                      <td className="font-mono-tech" style={{ fontSize: 12 }}>{s.dspProfileName}</td>
                      <td className="font-mono-tech" style={{ fontSize: 12 }}>
                        {s.quality.snrDb !== null ? `${s.quality.snrDb.toFixed(1)} dB` : '--'} · {s.peakDb.toFixed(1)} dBFS
                      </td>
                      <td onClick={(e) => e.stopPropagation()}>
                        <div style={{ display: 'flex', gap: 6 }}>
                          <button
                            type="button"
                            onClick={() => (playingRaw ? stopPlayback() : playSessionTrack(s, 'raw'))}
                            className={`transport-btn ${playingRaw ? 'is-warning' : ''}`}
                            style={{ height: 28, padding: '0 9px', fontSize: 11 }}
                          >
                            {playingRaw ? <Square size={11} /> : <Play size={11} />}
                            <span>RAW</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => (playingClean ? stopPlayback() : playSessionTrack(s, 'processed'))}
                            className={`transport-btn ${playingClean ? 'is-active' : ''}`}
                            style={{ height: 28, padding: '0 9px', fontSize: 11 }}
                          >
                            {playingClean ? <Square size={11} /> : <Play size={11} />}
                            <span>Clean</span>
                          </button>
                        </div>
                      </td>
                      <td onClick={(e) => e.stopPropagation()}>
                        <div style={{ display: 'flex', gap: 6 }}>
                          <button
                            type="button"
                            aria-label={`Export ${s.name}`}
                            onClick={() => runExport(s.id, s.format, 'PROCESSED', '32f')}
                            className="transport-btn"
                            style={{ height: 28, padding: '0 9px', fontSize: 11 }}
                          >
                            <Download size={12} />
                            <span>{s.format}</span>
                          </button>
                          <button
                            type="button"
                            aria-label={`Delete ${s.name}`}
                            onClick={() => deleteSession(s.id)}
                            className="transport-btn"
                            style={{ height: 28, padding: '0 8px', color: 'var(--md-sys-color-error)' }}
                          >
                            <Trash2 size={12} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {inspected && (
        <section className="console-panel" aria-label="Session DSP Metadata">
          <div className="panel-header">
            <h3 className="panel-title">Session Metadata · {inspected.name}</h3>
            <span className="panel-meta font-mono-tech">{inspected.createdAt}</span>
          </div>
          <div className="cards-grid-3 font-mono-tech" style={{ padding: 14, fontSize: 12 }}>
            <div className="rack-readout-box">
              <span className="rack-field-label">HPF / Limiter</span>
              <span>{inspected.dspConfig.hpfCutoffHz} Hz / {inspected.dspConfig.limiterCeilingDb} dBTP</span>
            </div>
            <div className="rack-readout-box">
              <span className="rack-field-label">Suppression Strength</span>
              <span>{Math.round(inspected.dspConfig.deepFilterStrength * 100)}%</span>
            </div>
            <div className="rack-readout-box">
              <span className="rack-field-label">RMS / Crest Factor</span>
              <span>
                {inspected.rmsDb.toFixed(1)} dBFS /{' '}
                {inspected.quality.crestFactorDb !== null ? `${inspected.quality.crestFactorDb.toFixed(1)} dB` : '--'}
              </span>
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
