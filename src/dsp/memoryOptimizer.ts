export interface EngineMemorySnapshotInput {
  waveformHistoryBytes: number;
  fftBuffersBytes: number;
  recordingChunksBytes: number;
  noisePrintBytes: number;
  sessionCacheBytes: number;
}

export interface CompactionPlan {
  targetHistoryLength: number;
  targetFftRingCapacity: number;
  retainMaxEvents: number;
  retainMaxExportJobs: number;
}

export function getCompactionPlan(lowRamMode: boolean): CompactionPlan {
  if (lowRamMode) {
    return {
      targetHistoryLength: 2048,
      targetFftRingCapacity: 16,
      retainMaxEvents: 20,
      retainMaxExportJobs: 10,
    };
  }
  return {
    targetHistoryLength: 4096,
    targetFftRingCapacity: 64,
    retainMaxEvents: 60,
    retainMaxExportJobs: 25,
  };
}

export function computeEngineMemoryFootprintBytes(input: EngineMemorySnapshotInput): number {
  return (
    Math.max(0, input.waveformHistoryBytes) +
    Math.max(0, input.fftBuffersBytes) +
    Math.max(0, input.recordingChunksBytes) +
    Math.max(0, input.noisePrintBytes) +
    Math.max(0, input.sessionCacheBytes)
  );
}

export function formatBytesCompact(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes < 1024 * 1024) {
    return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}
