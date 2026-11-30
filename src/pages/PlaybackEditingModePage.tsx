import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Download,
  FolderOpen,
  Mic,
  Play,
  RotateCcw,
  Scissors,
  Search,
  Sparkles,
  Square,
  Trash2,
  Upload,
  Wand2,
} from 'lucide-react';
import { PhaseScopeCanvas } from '../components/PhaseScopeCanvas';
import { SpectrogramCanvas } from '../components/SpectrogramCanvas';
import { SpectrumAnalyzerCanvas } from '../components/SpectrumAnalyzerCanvas';
import { WaveformCanvas } from '../components/WaveformCanvas';
import { StripDynamics } from '../components/channel-strip/StripDynamics';
import { StripInputGain } from '../components/channel-strip/StripInputGain';
import { buildWaveformPeaks } from '../dsp/audioEditor';
import { estimateExportSizeKb } from '../dsp/exporter';
import { useStudio } from '../stores/studioStore';
import type { BitDepthOption, ExportFormat } from '../types/audio';

type AnalyzerTab = 'spectrum' | 'spectrogram' | 'phase' | 'oscilloscope';

export function PlaybackEditingModePage() {
  const {
    sessions,
    selectedSessionId,
    setSelectedSessionId,
    importAudioToRepository,
    deleteSession,
    renameSession,
    playingSessionId,
    playSessionTrack,
    stopPlayback,
    playheadSec,
    auditionLiveDsp,
    setAuditionLiveDsp,
    trimSession,
    normalizeSession,
    fadeSession,
    gainSession,
    reverseSession,
    applyDspToSession,
    revertSessionToOriginal,
    presets,
    activePresetId,
    loadPreset,
    bypassDsp,
    toggleBypassDsp,
    resetDspDefaults,
    bitDepth,
    opusBitrateKbps,
    runExport,
    setActivePage,
    resolvedTheme,
    lastError,
    clearError,
  } = useStudio();

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const timelineCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [dragActive, setDragActive] = useState(false);
  const [trimStartSec, setTrimStartSec] = useState(0);
  const [trimEndSec, setTrimEndSec] = useState(0);
  const [analyzerTab, setAnalyzerTab] = useState<AnalyzerTab>('spectrum');
  const [exportFormat, setExportFormat] = useState<ExportFormat>('WAV');
  const [exportBitDepth, setExportBitDepth] = useState<BitDepthOption>(bitDepth);
  const [exportTrack, setExportTrack] = useState<'PROCESSED' | 'RAW'>('PROCESSED');
  const [editingName, setEditingName] = useState('');

  const filteredSessions = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return sessions;
    return sessions.filter(
      (s) => s.name.toLowerCase().includes(q) || s.deviceName.toLowerCase().includes(q) || s.dspProfileName.toLowerCase().includes(q)
    );
  }, [searchQuery, sessions]);

  const selected = useMemo(
    () => sessions.find((s) => s.id === selectedSessionId) ?? sessions[0] ?? null,
    [selectedSessionId, sessions]
  );

  // Sync trim bounds & editable name when switching selected session or after duration edits
  useEffect(() => {
    if (selected) {
      setTrimStartSec(0);
      setTrimEndSec(selected.durationSec);
      setEditingName(selected.name);
      setExportTrack(selected.hasProcessedTrack ? 'PROCESSED' : 'RAW');
    } else {
      setTrimStartSec(0);
      setTrimEndSec(0);
      setEditingName('');
    }
  }, [selected?.id, selected?.durationSec]);

  useEffect(() => {
    if (selected) {
      setEditingName(selected.name);
    }
  }, [selected?.name]);

  const activeBufferLeft = useMemo(() => {
    if (!selected) return null;
    if (auditionLiveDsp && selected.hasProcessedTrack && selected.processedSamples) {
      return selected.processedSamples;
    }
    return selected.rawSamples ?? selected.processedSamples ?? null;
  }, [auditionLiveDsp, selected]);

  const activeBufferRight = useMemo(() => {
    if (!selected) return undefined;
    if (auditionLiveDsp && selected.hasProcessedTrack && selected.processedSamplesRight) {
      return selected.processedSamplesRight;
    }
    return selected.rawSamplesRight ?? selected.processedSamplesRight;
  }, [auditionLiveDsp, selected]);

  const peaks = useMemo(() => {
    if (!activeBufferLeft || activeBufferLeft.length === 0) return [];
    return buildWaveformPeaks(activeBufferLeft, activeBufferRight, 260);
  }, [activeBufferLeft, activeBufferRight]);

  const isSelectedPlaying = Boolean(selected && playingSessionId?.startsWith(`${selected.id}:`));

  // Draw interactive waveform timeline with trim region and live playhead
  useEffect(() => {
    const canvas = timelineCanvasRef.current;
    if (!canvas || !selected) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const rect = canvas.getBoundingClientRect();
    const width = Math.max(300, Math.floor(rect.width));
    const height = Math.max(128, Math.floor(rect.height));

    if (canvas.width !== Math.floor(width * dpr) || canvas.height !== Math.floor(height * dpr)) {
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
    }

    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.save();
    ctx.scale(dpr, dpr);

    ctx.fillStyle = resolvedTheme === 'dark' ? '#0B0C0D' : '#111317';
    ctx.fillRect(0, 0, width, height);

    const dur = Math.max(0.01, selected.durationSec);
    const startX = Math.max(0, Math.min(width, (trimStartSec / dur) * width));
    const endX = Math.max(startX + 2, Math.min(width, (trimEndSec / dur) * width));

    // Horizontal grid & 0-axis
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.06)';
    ctx.lineWidth = 1;
    for (const g of [-0.5, 0.5]) {
      const y = height / 2 - g * (height * 0.42);
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
      ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(168, 199, 250, 0.22)';
    ctx.beginPath();
    ctx.moveTo(0, height / 2);
    ctx.lineTo(width, height / 2);
    ctx.stroke();

    // Active region subtle highlight
    ctx.fillStyle = 'rgba(127, 207, 255, 0.06)';
    ctx.fillRect(startX, 0, endX - startX, height);

    // Waveform peak bars
    if (peaks.length > 0) {
      const midY = height / 2;
      const ampH = height * 0.43;
      const barW = Math.max(1.2, width / peaks.length);
      for (let i = 0; i < peaks.length; i++) {
        const x = (i / peaks.length) * width;
        const inSel = x >= startX && x <= endX;
        const p = peaks[i];
        const yTop = midY - p.max * ampH;
        const yBot = midY - p.min * ampH;
        const barH = Math.max(1.5, yBot - yTop);
        ctx.fillStyle = inSel
          ? selected.hasProcessedTrack && auditionLiveDsp
            ? '#7FCFFF'
            : '#A8C7FA'
          : 'rgba(154, 160, 166, 0.28)';
        ctx.fillRect(x, yTop, Math.max(1, barW - 0.5), barH);
      }
    }

    // Dim excluded regions outside [trimStartSec, trimEndSec]
    ctx.fillStyle = 'rgba(0, 0, 0, 0.45)';
    if (startX > 0) ctx.fillRect(0, 0, startX, height);
    if (endX < width) ctx.fillRect(endX, 0, width - endX, height);

    // Trim In / Out handles
    ctx.strokeStyle = '#00C853';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(startX, 0);
    ctx.lineTo(startX, height);
    ctx.stroke();

    ctx.strokeStyle = '#FFB300';
    ctx.beginPath();
    ctx.moveTo(endX, 0);
    ctx.lineTo(endX, height);
    ctx.stroke();

    // Live playhead cursor
    if (isSelectedPlaying && playheadSec >= 0) {
      const px = Math.max(0, Math.min(width, (playheadSec / dur) * width));
      ctx.strokeStyle = '#F44336';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(px, 0);
      ctx.lineTo(px, height);
      ctx.stroke();
    }

    // Time markers
    ctx.fillStyle = '#9AA0A6';
    ctx.font = '10px "IBM Plex Mono", monospace';
    ctx.fillText(`IN ${trimStartSec.toFixed(2)}s`, Math.min(width - 66, startX + 5), 14);
    ctx.fillText(`OUT ${trimEndSec.toFixed(2)}s`, Math.max(6, endX - 68), height - 6);

    ctx.restore();
  }, [auditionLiveDsp, isSelectedPlaying, peaks, playheadSec, resolvedTheme, selected, trimEndSec, trimStartSec]);

  const handleImportFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    for (let i = 0; i < fileList.length; i++) {
      await importAudioToRepository(fileList[i]);
    }
  };

  const handleTimelineClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (!selected) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
    const clickedSec = Number((ratio * selected.durationSec).toFixed(2));
    if (e.shiftKey) {
      if (clickedSec > trimStartSec + 0.05) {
        setTrimEndSec(clickedSec);
      }
    } else if (clickedSec < trimEndSec - 0.05) {
      setTrimStartSec(clickedSec);
    }
  };

  const selectionDur = selected ? Math.max(0, trimEndSec - trimStartSec) : 0;
  const canTrim = Boolean(selected && (trimStartSec > 0.01 || trimEndSec < selected.durationSec - 0.01) && selectionDur >= 0.05);
  const canRevert = Boolean(
    selected && (selected.editedAt || selected.hasProcessedTrack)
  );
  const exportChannels = selected?.channelLayout === 'stereo' && selected.rawSamplesRight ? 2 : 1;
  const estimatedKb = selected
    ? estimateExportSizeKb(selected.durationSec, selected.sampleRate, exportFormat, exportBitDepth, opusBitrateKbps, exportChannels)
    : 0;

  return (
    <div className="mode-page-container">
      {lastError && (
        <div
          role="alert"
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 10,
            padding: '9px 14px',
            borderRadius: 8,
            border: '1px solid rgba(244, 67, 54, 0.5)',
            background: 'rgba(244, 67, 54, 0.12)',
            color: 'var(--md-sys-color-error)',
            fontSize: 12,
          }}
        >
          <span>{lastError}</span>
          <button type="button" onClick={clearError} className="transport-btn" style={{ height: 24, padding: '0 8px', fontSize: 11 }}>
            Dismiss
          </button>
        </div>
      )}

      <div className="editing-workspace-grid">
        {/* Left Sidebar: Audio Repository & External File Import */}
        <aside
          className={`console-panel repository-sidebar ${dragActive ? 'is-drag-over' : ''}`}
          aria-label="Recorded and Imported Audio Repository"
          onDragOver={(e) => {
            e.preventDefault();
            setDragActive(true);
          }}
          onDragLeave={() => setDragActive(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragActive(false);
            handleImportFiles(e.dataTransfer.files);
          }}
        >
          <div className="panel-header" style={{ padding: '10px 12px' }}>
            <div>
              <h1 className="panel-title">Audio Repository</h1>
              <span className="panel-meta font-mono-tech">{sessions.length} files stored</span>
            </div>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="transport-btn is-primary"
              style={{ height: 28, padding: '0 10px', fontSize: 11 }}
              data-testid="import-audio-btn"
            >
              <Upload size={12} aria-hidden="true" />
              <span>Import Audio</span>
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="audio/*,.wav,.flac,.mp3,.ogg,.m4a,.aac"
              multiple
              data-testid="import-audio-input"
              className="sr-only"
              onChange={(e) => {
                handleImportFiles(e.target.files);
                e.target.value = '';
              }}
            />
          </div>

          <div style={{ padding: '8px 10px', borderBottom: '1px solid var(--md-sys-color-outline)' }}>
            <div style={{ position: 'relative' }}>
              <Search
                size={13}
                aria-hidden="true"
                style={{
                  position: 'absolute',
                  left: 9,
                  top: '50%',
                  transform: 'translateY(-50%)',
                  color: 'var(--md-sys-color-on-surface-variant)',
                  pointerEvents: 'none',
                }}
              />
              <input
                type="search"
                aria-label="Filter audio repository"
                placeholder="Search takes or imports..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="console-input"
                style={{ height: 30, paddingLeft: 28, fontSize: 12 }}
              />
            </div>
          </div>

          <div className="repository-list" role="list" aria-label="Audio Files List">
            {filteredSessions.length === 0 ? (
              <div style={{ padding: '24px 14px', textAlign: 'center', fontSize: 12, color: 'var(--md-sys-color-on-surface-variant)' }}>
                {sessions.length === 0
                  ? 'No audio files yet. Record a raw .WAV take or import an external audio file (.wav, .mp3, .flac, .ogg).'
                  : 'No files match your search.'}
              </div>
            ) : (
              filteredSessions.map((s) => {
                const isActive = selected?.id === s.id;
                const isRowPlaying = playingSessionId?.startsWith(`${s.id}:`) ?? false;
                return (
                  <div
                    key={s.id}
                    role="listitem"
                    className={`repository-item ${isActive ? 'is-selected' : ''}`}
                    data-testid={`repo-item-${s.id}`}
                  >
                    <button
                      type="button"
                      onClick={() => setSelectedSessionId(s.id)}
                      className="repository-select-btn"
                      aria-label={`Select "${s.name}"`}
                      aria-current={isActive ? 'true' : undefined}
                    >
                      <span className="repository-item-name">{s.name}</span>
                      <span className="repository-item-meta font-mono-tech">
                        {s.durationSec.toFixed(2)}s · {(s.sampleRate / 1000).toFixed(1)} kHz · {s.rawSamplesRight && s.channelLayout === 'stereo' ? 'ST' : 'MO'} ·{' '}
                        {s.isImported ? 'Imported' : s.hasProcessedTrack ? 'Processed' : s.editedAt ? 'Edited' : 'RAW'}
                      </span>
                    </button>

                    <div className="repository-item-actions">
                      <button
                        type="button"
                        aria-label={isRowPlaying ? `Stop "${s.name}"` : `Play "${s.name}"`}
                        onClick={() =>
                          isRowPlaying
                            ? stopPlayback()
                            : playSessionTrack(s, s.hasProcessedTrack ? 'processed' : 'raw', { useLiveDsp: false })
                        }
                        className={`transport-btn ${isRowPlaying ? 'is-active' : ''}`}
                        style={{ width: 26, height: 26, padding: 0, justifyContent: 'center' }}
                      >
                        {isRowPlaying ? <Square size={11} /> : <Play size={11} />}
                      </button>
                      <button
                        type="button"
                        aria-label={`Export "${s.name}" as WAV`}
                        onClick={() => runExport(s.id, 'WAV', s.hasProcessedTrack ? 'PROCESSED' : 'RAW', bitDepth)}
                        className="transport-btn"
                        style={{ width: 26, height: 26, padding: 0, justifyContent: 'center' }}
                      >
                        <Download size={11} />
                      </button>
                      <button
                        type="button"
                        aria-label={`Delete "${s.name}"`}
                        onClick={() => deleteSession(s.id)}
                        className="transport-btn"
                        style={{ width: 26, height: 26, padding: 0, justifyContent: 'center' }}
                      >
                        <Trash2 size={11} />
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </aside>

        {/* Right Main Editor: Waveform Timeline, Editing Tools, Visualizers & 10-Stage DSP Chain */}
        <div className="editing-main-col">
          {!selected ? (
            <section className="console-panel console-panel-padded" style={{ alignItems: 'center', justifyContent: 'center', minHeight: 360, textAlign: 'center' }}>
              <FolderOpen size={34} style={{ color: 'var(--md-sys-color-primary)' }} aria-hidden="true" />
              <div>
                <h2 style={{ margin: '0 0 6px', fontSize: 16, fontWeight: 600 }}>Playback &amp; Audio Editing Studio</h2>
                <p style={{ margin: 0, maxWidth: 460, fontSize: 13, color: 'var(--md-sys-color-on-surface-variant)' }}>
                  Record a raw .WAV take in Recording Mode or import any external audio file (.wav, .flac, .mp3, .ogg) to inspect, trim, normalize, process, and export.
                </p>
              </div>
              <div style={{ display: 'inline-flex', gap: 10, flexWrap: 'wrap', justifyContent: 'center' }}>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="transport-btn is-primary"
                >
                  <Upload size={14} aria-hidden="true" />
                  <span>Import External Audio File</span>
                </button>
                <button
                  type="button"
                  onClick={() => setActivePage('recording')}
                  className="transport-btn"
                >
                  <Mic size={14} aria-hidden="true" />
                  <span>Go to Recording Mode</span>
                </button>
              </div>
            </section>
          ) : (
            <>
              {/* Timeline & Non-Destructive / Buffer Editing Panel */}
              <section className="console-panel" aria-label="Waveform Timeline and Audio Editor">
                <div className="panel-header" style={{ flexWrap: 'wrap', gap: 8 }}>
                  <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', minWidth: 0 }}>
                    <input
                      type="text"
                      aria-label="Selected Audio File Name"
                      value={editingName}
                      onChange={(e) => setEditingName(e.target.value)}
                      onBlur={() => {
                        if (editingName.trim() && editingName.trim() !== selected.name) {
                          renameSession(selected.id, editingName);
                        }
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          renameSession(selected.id, editingName);
                          e.currentTarget.blur();
                        }
                      }}
                      className="console-input"
                      style={{ width: 200, height: 28, fontSize: 12.5, fontWeight: 600 }}
                    />
                    <span className="panel-meta font-mono-tech" data-testid="selected-session-meta">
                      {selected.durationSec.toFixed(2)}s · {(selected.sampleRate / 1000).toFixed(1)} kHz · PK {selected.peakDb.toFixed(1)} dBFS · RMS {selected.rmsDb.toFixed(1)} dBFS ·{' '}
                      {selected.dspProfileName}
                    </span>
                  </div>

                  <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      aria-pressed={auditionLiveDsp}
                      onClick={() => setAuditionLiveDsp(!auditionLiveDsp)}
                      className={`transport-btn ${auditionLiveDsp ? 'is-active' : ''}`}
                      style={{ height: 26, padding: '0 9px', fontSize: 11 }}
                      title="Toggle between auditioning live DSP chain vs raw audio buffer"
                    >
                      <Wand2 size={12} aria-hidden="true" />
                      <span>{auditionLiveDsp ? 'Audition: Live DSP' : 'Audition: Raw'}</span>
                    </button>

                    <button
                      type="button"
                      data-testid="editor-play-btn"
                      onClick={() =>
                        isSelectedPlaying
                          ? stopPlayback()
                          : playSessionTrack(selected, selected.hasProcessedTrack && auditionLiveDsp ? 'processed' : 'raw', {
                              startSec: trimStartSec,
                              endSec: trimEndSec,
                              useLiveDsp: auditionLiveDsp,
                            })
                      }
                      className={`transport-btn ${isSelectedPlaying ? 'is-record-active' : 'is-primary'}`}
                      style={{ height: 28, padding: '0 12px', fontSize: 11.5 }}
                    >
                      {isSelectedPlaying ? <Square size={12} aria-hidden="true" /> : <Play size={12} aria-hidden="true" />}
                      <span>{isSelectedPlaying ? 'Stop' : 'Play Selection'}</span>
                    </button>
                  </div>
                </div>

                <div className="console-panel-padded" style={{ gap: 10 }}>
                  {/* Waveform Timeline */}
                  <div className="timeline-canvas-wrap">
                    <canvas
                      ref={timelineCanvasRef}
                      data-testid="editing-timeline-canvas"
                      onClick={handleTimelineClick}
                      title="Click to move Trim In point · Shift+Click to move Trim Out point"
                      style={{ width: '100%', height: '100%', display: 'block', cursor: 'crosshair' }}
                    />
                  </div>

                  {/* Trim Sliders */}
                  <div className="timeline-trim-controls">
                    <div className="tool-slider-row">
                      <div className="tool-slider-head">
                        <span>Trim In</span>
                        <span className="font-mono-tech">{trimStartSec.toFixed(2)}s</span>
                      </div>
                      <input
                        type="range"
                        aria-label="Trim Start Seconds"
                        min={0}
                        max={Math.max(0.05, selected.durationSec - 0.05)}
                        step={0.01}
                        value={trimStartSec}
                        onChange={(e) => {
                          const v = Number(e.target.value);
                          setTrimStartSec(Math.min(v, trimEndSec - 0.05));
                        }}
                        style={{ accentColor: '#00C853' }}
                      />
                    </div>

                    <div className="tool-slider-row">
                      <div className="tool-slider-head">
                        <span>Trim Out</span>
                        <span className="font-mono-tech">{trimEndSec.toFixed(2)}s (Sel {selectionDur.toFixed(2)}s)</span>
                      </div>
                      <input
                        type="range"
                        aria-label="Trim End Seconds"
                        min={0.05}
                        max={selected.durationSec}
                        step={0.01}
                        value={trimEndSec}
                        onChange={(e) => {
                          const v = Number(e.target.value);
                          setTrimEndSec(Math.max(v, trimStartSec + 0.05));
                        }}
                        style={{ accentColor: '#FFB300' }}
                      />
                    </div>
                  </div>

                  {/* Audio Editing Action Buttons */}
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 6 }}>
                    <div style={{ display: 'inline-flex', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
                      <button
                        type="button"
                        disabled={!canTrim}
                        onClick={() => trimSession(selected.id, trimStartSec, trimEndSec)}
                        className="transport-btn"
                        style={{ height: 28, padding: '0 10px', fontSize: 11 }}
                      >
                        <Scissors size={12} aria-hidden="true" />
                        <span>Crop Trim</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => normalizeSession(selected.id, -1.0)}
                        className="transport-btn"
                        style={{ height: 28, padding: '0 10px', fontSize: 11 }}
                      >
                        Normalize -1 dB
                      </button>

                      <button
                        type="button"
                        onClick={() => fadeSession(selected.id, Math.min(0.25, selected.durationSec * 0.2), Math.min(0.25, selected.durationSec * 0.2))}
                        className="transport-btn"
                        style={{ height: 28, padding: '0 10px', fontSize: 11 }}
                      >
                        Fade In/Out
                      </button>

                      <button
                        type="button"
                        onClick={() => gainSession(selected.id, -3)}
                        className="transport-btn font-mono-tech"
                        style={{ height: 28, padding: '0 9px', fontSize: 11 }}
                      >
                        -3 dB
                      </button>

                      <button
                        type="button"
                        onClick={() => gainSession(selected.id, 3)}
                        className="transport-btn font-mono-tech"
                        style={{ height: 28, padding: '0 9px', fontSize: 11 }}
                      >
                        +3 dB
                      </button>

                      <button
                        type="button"
                        onClick={() => reverseSession(selected.id)}
                        className="transport-btn"
                        style={{ height: 28, padding: '0 10px', fontSize: 11 }}
                      >
                        Reverse
                      </button>
                    </div>

                    <button
                      type="button"
                      disabled={!canRevert}
                      onClick={() => revertSessionToOriginal(selected.id)}
                      className="transport-btn"
                      style={{ height: 28, padding: '0 10px', fontSize: 11 }}
                    >
                      <RotateCcw size={12} aria-hidden="true" />
                      <span>Revert Original</span>
                    </button>
                  </div>
                </div>
              </section>

              {/* Compact Tabbed Analyzer Deck */}
              <div className="editing-analyzer-deck">
                <div className="editing-analyzer-tabs" role="tablist" aria-label="Playback Visualizers">
                  {(
                    [
                      { id: 'spectrum', label: 'Spectrum & EQ' },
                      { id: 'spectrogram', label: 'Spectrogram' },
                      { id: 'phase', label: 'Phase Scope' },
                      { id: 'oscilloscope', label: 'Oscilloscope' },
                    ] as const
                  ).map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      role="tab"
                      aria-selected={analyzerTab === tab.id}
                      onClick={() => setAnalyzerTab(tab.id)}
                      className={`transport-btn ${analyzerTab === tab.id ? 'is-active' : ''}`}
                      style={{ height: 27, padding: '0 11px', fontSize: 11 }}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>

                {analyzerTab === 'spectrum' && <SpectrumAnalyzerCanvas />}
                {analyzerTab === 'spectrogram' && <SpectrogramCanvas />}
                {analyzerTab === 'phase' && <PhaseScopeCanvas />}
                {analyzerTab === 'oscilloscope' && <WaveformCanvas />}
              </div>

              {/* 10-Stage SSL / DSP Processing Rack + Apply & Export */}
              <section className="console-panel" aria-label="Post-Capture DSP Processing and Export">
                <div className="panel-header" style={{ flexWrap: 'wrap', gap: 8 }}>
                  <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                    <Sparkles size={15} style={{ color: 'var(--md-sys-color-accent)' }} aria-hidden="true" />
                    <div>
                      <h2 className="panel-title">Post-Capture Processing &amp; SSL Channel Strip</h2>
                      <span className="panel-meta">Shape EQ, noise gate, de-esser, and SSL compression, then render to file</span>
                    </div>
                  </div>

                  <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                    <select
                      aria-label="DSP Preset Selector"
                      value={activePresetId ?? ''}
                      onChange={(e) => {
                        if (e.target.value) loadPreset(e.target.value);
                      }}
                      className="console-select"
                      style={{ width: 175, height: 28, fontSize: 11 }}
                    >
                      {presets.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                    </select>

                    <button
                      type="button"
                      role="switch"
                      aria-checked={bypassDsp}
                      onClick={toggleBypassDsp}
                      className={`transport-btn ${bypassDsp ? 'is-warning' : ''}`}
                      style={{ height: 28, padding: '0 9px', fontSize: 11 }}
                    >
                      {bypassDsp ? 'DSP Bypassed' : 'Bypass DSP'}
                    </button>

                    <button
                      type="button"
                      onClick={resetDspDefaults}
                      className="transport-btn"
                      style={{ height: 28, padding: '0 9px', fontSize: 11 }}
                    >
                      Reset DSP
                    </button>

                    <button
                      type="button"
                      data-testid="apply-dsp-btn"
                      onClick={() => applyDspToSession(selected.id)}
                      className="transport-btn is-primary"
                      style={{ height: 28, padding: '0 12px', fontSize: 11.5 }}
                    >
                      <Check size={13} aria-hidden="true" />
                      <span>Apply DSP to File</span>
                    </button>
                  </div>
                </div>

                <div className="console-panel-padded" style={{ gap: 12 }}>
                  <div className="editing-dsp-grid">
                    <StripInputGain />
                    <StripDynamics />
                  </div>

                  {/* Direct File Export Strip */}
                  <div className="editing-export-strip" role="group" aria-label="Export Edited Audio File">
                    <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 11.5 }}>
                        <span>Format</span>
                        <select
                          aria-label="Export Format"
                          value={exportFormat}
                          onChange={(e) => setExportFormat(e.target.value as ExportFormat)}
                          className="console-select font-mono-tech"
                          style={{ width: 88, height: 28, fontSize: 11 }}
                        >
                          <option value="WAV">WAV</option>
                          <option value="FLAC">FLAC</option>
                          <option value="OPUS">OPUS</option>
                        </select>
                      </label>

                      <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 11.5 }}>
                        <span>Depth</span>
                        <select
                          aria-label="Export Bit Depth"
                          value={exportBitDepth}
                          disabled={exportFormat !== 'WAV'}
                          onChange={(e) => setExportBitDepth(e.target.value as BitDepthOption)}
                          className="console-select font-mono-tech"
                          style={{ width: 92, height: 28, fontSize: 11 }}
                        >
                          <option value="32f">32-bit Float</option>
                          <option value="24bit">24-bit PCM</option>
                          <option value="16bit">16-bit PCM</option>
                        </select>
                      </label>

                      <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 11.5 }}>
                        <span>Track</span>
                        <select
                          aria-label="Export Track Source"
                          value={exportTrack}
                          onChange={(e) => setExportTrack(e.target.value as 'PROCESSED' | 'RAW')}
                          className="console-select"
                          style={{ width: 138, height: 28, fontSize: 11 }}
                        >
                          <option value="PROCESSED">Edited / Processed</option>
                          <option value="RAW">Raw Track</option>
                        </select>
                      </label>
                    </div>

                    <div style={{ display: 'inline-flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                      <span className="font-mono-tech" style={{ fontSize: 11, color: 'var(--md-sys-color-on-surface-variant)' }}>
                        Est. {estimatedKb >= 1024 ? `${(estimatedKb / 1024).toFixed(2)} MB` : `${estimatedKb} KB`} · {exportChannels === 2 ? 'Stereo' : 'Mono'}
                      </span>
                      <button
                        type="button"
                        data-testid="editing-export-btn"
                        onClick={() => runExport(selected.id, exportFormat, exportTrack, exportBitDepth)}
                        className="transport-btn is-primary"
                        style={{ height: 30, padding: '0 14px', fontSize: 12 }}
                      >
                        <Download size={13} aria-hidden="true" />
                        <span>Export {exportFormat}</span>
                      </button>
                    </div>
                  </div>
                </div>
              </section>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
