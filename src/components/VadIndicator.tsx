import { useStudio } from '../stores/studioStore';
import type { VadState } from '../types/audio';

const VAD_STATES: { id: VadState; activeClass: string }[] = [
  { id: 'SILENCE', activeClass: 'is-silence' },
  { id: 'SPEECH', activeClass: 'is-speech' },
  { id: 'NOISE', activeClass: 'is-noise' },
  { id: 'OVERLOAD', activeClass: 'is-overload' },
];

export function VadIndicator() {
  const { snapshot } = useStudio();
  const { vad } = snapshot;
  const confidencePct = Math.round(vad.confidence * 100);

  return (
    <section aria-label="Voice Activity Detection" className="console-panel">
      <div className="panel-header">
        <h2 className="panel-title">VAD</h2>
        <span className="font-mono-tech" style={{ fontSize: 12, fontWeight: 600, color: 'var(--md-sys-color-accent)' }}>
          {confidencePct}%
        </span>
      </div>

      <div className="console-panel-padded" style={{ gap: 10 }}>
        <div>
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, marginBottom: 6 }}>
            <span className="rack-field-label">Confidence</span>
            <span className="font-mono-tech">{vad.state}</span>
          </div>
          <md-linear-progress value={vad.confidence} max={1} aria-label="VAD confidence level" />
        </div>

        <div className="vad-semaphore" role="status" aria-label={`VAD state ${vad.state}`}>
          {VAD_STATES.map((item) => {
            const active = vad.state === item.id;
            return (
              <div
                key={item.id}
                className={`vad-lamp ${active ? item.activeClass : ''}`}
              >
                <span className="vad-lamp-bulb" aria-hidden="true" />
                <span className="font-mono-tech">{item.id}</span>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
