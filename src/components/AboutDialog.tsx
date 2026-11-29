import { X } from 'lucide-react';
import { useStudio } from '../stores/studioStore';

export function AboutDialog() {
  const { aboutOpen, setAboutOpen } = useStudio();

  if (!aboutOpen) return null;

  return (
    <div className="modal-backdrop" role="presentation" onClick={() => setAboutOpen(false)}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="about-title"
        className="modal-card"
        onClick={(e) => e.stopPropagation()}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <h2 id="about-title" style={{ margin: 0, fontSize: 17, fontWeight: 600 }}>
            Saturn Pro Audio
          </h2>
          <button
            type="button"
            aria-label="Close About dialog"
            onClick={() => setAboutOpen(false)}
            className="transport-btn"
            style={{ width: 32, height: 32, padding: 0, justifyContent: 'center' }}
          >
            <X size={15} />
          </button>
        </div>

        <p style={{ margin: 0, fontSize: 13, lineHeight: 1.55, color: 'var(--md-sys-color-on-surface-variant)' }}>
          Real-time Web Audio voice recording and DSP broadcast console. Captures live MediaDevices hardware input or
          decoded audio files through a Float32 ring buffer and modular HPF, VAD, Spectral Noise Suppression, AGC, and
          True-Peak Limiter pipeline with IndexedDB session persistence and WAV/FLAC/Opus export.
        </p>

        <div className="rack-grid-2 font-mono-tech" style={{ fontSize: 12 }}>
          <div className="rack-readout-box">
            <span className="rack-field-label">Capture API</span>
            <span>Web Audio Float32</span>
          </div>
          <div className="rack-readout-box">
            <span className="rack-field-label">DSP Pipeline</span>
            <span>6-Stage Modular</span>
          </div>
          <div className="rack-readout-box">
            <span className="rack-field-label">Storage</span>
            <span>IndexedDB PCM</span>
          </div>
          <div className="rack-readout-box">
            <span className="rack-field-label">Export Codecs</span>
            <span>WAV · FLAC · OPUS</span>
          </div>
        </div>

        <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
          <md-filled-button onClick={() => setAboutOpen(false)}>Close</md-filled-button>
        </div>
      </div>
    </div>
  );
}
