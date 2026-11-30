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
          <div style={{ display: 'flex', alignItems: 'baseline', gap: 10 }}>
            <h2 id="about-title" style={{ margin: 0, fontSize: 17, fontWeight: 600 }}>
              Pro-Ear Saturn Edition
            </h2>
            <span className="font-mono-tech" style={{ fontSize: 11, fontWeight: 600, color: 'var(--md-sys-color-accent)' }}>
              v1.0.1
            </span>
          </div>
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
          Pro-Ear Saturn Edition separates ultra-fast raw .WAV capture from full post-capture audio editing and
          10-stage SSL restoration. Record pristine uncompressed audio with an SSL/AVID-style vertical channel fader
          and trim, then import, crop, normalize, process, and export in Playback &amp; Editing mode.
        </p>

        <div className="rack-grid-2 font-mono-tech" style={{ fontSize: 12 }}>
          <div className="rack-readout-box">
            <span className="rack-field-label">Edition</span>
            <span>v1.0.1 Saturn</span>
          </div>
          <div className="rack-readout-box">
            <span className="rack-field-label">Capture Path</span>
            <span>Raw Direct .WAV</span>
          </div>
          <div className="rack-readout-box">
            <span className="rack-field-label">Editing Engine</span>
            <span>Trim · Norm · 10-Stage SSL</span>
          </div>
          <div className="rack-readout-box">
            <span className="rack-field-label">Export Codecs</span>
            <span>WAV · FLAC · OPUS</span>
          </div>
        </div>

        <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
          <button type="button" onClick={() => setAboutOpen(false)} className="transport-btn is-primary">
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
