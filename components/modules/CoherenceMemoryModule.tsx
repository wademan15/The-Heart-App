import React, { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  Brain,
  Save,
  Download,
  Upload,
  Trash2,
  Sparkles,
  ImageDown,
  Bell,
  BellOff,
  Clock,
  List,
  ChevronDown,
  ChevronUp,
  Check,
  X,
  FileSpreadsheet,
  Edit3
} from 'lucide-react';
import { ModuleWrapper } from '../ModuleWrapper';
import { CanvasStage, CanvasDrawContext } from '../shared/CanvasStage';
import { DualLensPanel, GlobalLensContext, MetricReadout } from '../shared/DualLensCard';
import {
  ActionSegmentedControl,
  ActionToggleButton,
  HeaderStatusReadout,
  ModuleActionStrip
} from '../shared/ModuleTemplatePrimitives';
import {
  appendCoherenceSession,
  buildCoherenceCsv,
  CIRCADIAN_BUCKET_META,
  CIRCADIAN_BUCKETS,
  CircadianBucket,
  CoherenceSessionRecord,
  computeCadenceSplit,
  computeCircadianBaselines,
  computeOptimalResonance,
  computePersonalZScores,
  deleteCoherenceSession,
  getCircadianBucket,
  loadCoherenceSessions,
  saveCoherenceSessions,
  SESSION_CONTEXT_TAGS,
  SessionContextTag,
  subscribeCoherenceSessions,
  updateCoherenceSessionNote
} from '../../services/coherenceMemory';
import { sensoryCueEngine } from '../../services/sensoryCueEngine';
import { exportSessionSummaryPng } from '../../services/sessionCardExporter';

interface CoherenceMemoryModuleProps {
  id: string;
  index: number;
  bpm: number;
  rmssd: number;
  coherenceScore: number;
  syntropyIndex: number;
  currentCadenceBpm: number;
  onApplyRecommendedCadence: (cadenceBpm: number, inhaleSec: number, exhaleSec: number) => void;
  isMinimized: boolean;
  isPowered: boolean;
  onToggleMinimize: (id: string) => void;
  onTogglePower: (id: string) => void;
  onOpenInfo: () => void;
  onDragStart: (e: React.DragEvent, index: number) => void;
  onDragOver: (e: React.DragEvent, index: number) => void;
  onDrop: (e: React.DragEvent, index: number) => void;
  isDragOver: boolean;
  mode: any;
  theme: any;
  isDarkMode?: boolean;
}

type StageView = 'TREND' | 'CIRCADIAN' | 'CADENCE';
type AutoIntervalMin = 0 | 3 | 5 | 10;

interface LiveSample {
  bpm: number;
  rmssd: number;
  coherenceScore: number;
  syntropyIndex: number;
  cadenceBpm: number;
}

const BUCKET_FILTERS: { value: 'ALL' | CircadianBucket; label: string }[] = [
  { value: 'ALL', label: 'All' },
  { value: 'MORNING', label: 'Morn' },
  { value: 'AFTERNOON', label: 'Aftn' },
  { value: 'EVENING', label: 'Eve' },
  { value: 'NIGHT', label: 'Night' }
];

const AUTO_INTERVAL_OPTIONS: { value: AutoIntervalMin; label: string }[] = [
  { value: 0, label: 'Off' },
  { value: 3, label: '3m' },
  { value: 5, label: '5m' },
  { value: 10, label: '10m' }
];

const ROLLING_WINDOW_SEC = 15;

function formatShortDateTime(ts: number): string {
  const d = new Date(ts);
  return `${d.toLocaleDateString([], { month: 'short', day: 'numeric' })} ${d.toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit'
  })}`;
}

function formatCountdown(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export const CoherenceMemoryModule: React.FC<CoherenceMemoryModuleProps> = ({
  id,
  index,
  bpm,
  rmssd,
  coherenceScore,
  syntropyIndex,
  currentCadenceBpm,
  onApplyRecommendedCadence,
  isMinimized,
  isPowered,
  onToggleMinimize,
  onTogglePower,
  onOpenInfo,
  onDragStart,
  onDragOver,
  onDrop,
  isDragOver,
  mode,
  isDarkMode = true
}) => {
  const { globalLens } = useContext(GlobalLensContext);
  const isIntuitive = globalLens === 'INTUITIVE';

  const [records, setRecords] = useState<CoherenceSessionRecord[]>(() => loadCoherenceSessions());
  const [stageView, setStageView] = useState<StageView>('TREND');
  const [filterBucket, setFilterBucket] = useState<'ALL' | CircadianBucket>('ALL');
  const [currentBucket, setCurrentBucket] = useState<CircadianBucket>(() => getCircadianBucket());

  // Capture & sanctuary controls
  const [captureSettled, setCaptureSettled] = useState<boolean>(true);
  const [selectedTag, setSelectedTag] = useState<SessionContextTag | undefined>(undefined);
  const [draftNote, setDraftNote] = useState<string>('');
  const [autoIntervalMin, setAutoIntervalMin] = useState<AutoIntervalMin>(0);
  const [autoRemainingSec, setAutoRemainingSec] = useState<number>(0);
  const [audioCuesEnabled, setAudioCuesEnabled] = useState<boolean>(false);
  const [bufferCount, setBufferCount] = useState<number>(0);

  // Ledger & safety states
  const [showLedger, setShowLedger] = useState<boolean>(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingNoteText, setEditingNoteText] = useState<string>('');
  const [confirmClear, setConfirmClear] = useState<boolean>(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const pointerRef = useRef<{ x: number; y: number; inside: boolean }>({
    x: 0,
    y: 0,
    inside: false
  });
  const cadenceHitBoxesRef = useRef<{ x: number; w: number; cadenceBpm: number; count: number }[]>(
    []
  );

  // Latest live metrics ref (for 1 Hz rolling buffer & canvas reads without tearing down loops)
  const liveRef = useRef<LiveSample>({
    bpm: bpm || 0,
    rmssd: rmssd || 0,
    coherenceScore: coherenceScore || 0,
    syntropyIndex: syntropyIndex || 0,
    cadenceBpm: currentCadenceBpm || 6.0
  });
  liveRef.current = {
    bpm: bpm || 0,
    rmssd: rmssd || 0,
    coherenceScore: coherenceScore || 0,
    syntropyIndex: syntropyIndex || 0,
    cadenceBpm: currentCadenceBpm || 6.0
  };

  const rollingBufferRef = useRef<LiveSample[]>([]);

  // Subscribe to cross-module coherence memory updates (e.g. Bentov protocol logs)
  useEffect(() => {
    return subscribeCoherenceSessions(next => {
      setRecords(next);
    });
  }, []);

  // Keep circadian bucket fresh across hour boundaries
  useEffect(() => {
    const timer = window.setInterval(() => {
      const next = getCircadianBucket();
      setCurrentBucket(prev => (prev === next ? prev : next));
    }, 60_000);
    return () => window.clearInterval(timer);
  }, []);

  // 15-second rolling telemetry sampler for clean settled snapshots
  useEffect(() => {
    if (!isPowered) {
      rollingBufferRef.current = [];
      setBufferCount(0);
      return;
    }
    const timer = window.setInterval(() => {
      const snap = liveRef.current;
      if (snap.bpm > 0 || snap.coherenceScore > 0 || snap.rmssd > 0) {
        const buf = rollingBufferRef.current;
        buf.push({ ...snap });
        if (buf.length > ROLLING_WINDOW_SEC) {
          buf.shift();
        }
        setBufferCount(prev => (prev === buf.length ? prev : buf.length));
      }
    }, 1000);
    return () => window.clearInterval(timer);
  }, [isPowered]);

  // Auto-dismiss destructive clear confirmation after 4.5s
  useEffect(() => {
    if (!confirmClear) return;
    const t = window.setTimeout(() => setConfirmClear(false), 4500);
    return () => window.clearTimeout(t);
  }, [confirmClear]);

  // Auto-clear transient status message after 6s
  useEffect(() => {
    if (!statusMessage) return;
    const t = window.setTimeout(() => setStatusMessage(null), 6000);
    return () => window.clearTimeout(t);
  }, [statusMessage]);

  const baselines = useMemo(() => computeCircadianBaselines(records), [records]);
  const recommendation = useMemo(
    () => computeOptimalResonance(records, currentBucket),
    [records, currentBucket]
  );

  const currentBucketStats = baselines[currentBucket];
  const personalZ = useMemo(
    () => computePersonalZScores({ coherenceScore, rmssd }, currentBucketStats),
    [coherenceScore, rmssd, currentBucketStats]
  );

  const filteredRecordsChrono = useMemo(() => {
    const list =
      filterBucket === 'ALL' ? records : records.filter(r => r.circadianBucket === filterBucket);
    return list.slice(0, 40).reverse();
  }, [records, filterBucket]);

  const filteredLedgerNewest = useMemo(() => {
    return filterBucket === 'ALL'
      ? records
      : records.filter(r => r.circadianBucket === filterBucket);
  }, [records, filterBucket]);

  // Helper to compute either 15s settled mean or instant reading
  const getCapturePayload = useCallback(
    (forceSettled?: boolean): { sample: LiveSample; usedSettled: boolean } => {
      const wantSettled = forceSettled ?? captureSettled;
      const buf = rollingBufferRef.current;
      if (wantSettled && buf.length >= 3) {
        const n = buf.length;
        const avg: LiveSample = {
          bpm: buf.reduce((s, v) => s + v.bpm, 0) / n,
          rmssd: buf.reduce((s, v) => s + v.rmssd, 0) / n,
          coherenceScore: buf.reduce((s, v) => s + v.coherenceScore, 0) / n,
          syntropyIndex: buf.reduce((s, v) => s + v.syntropyIndex, 0) / n,
          cadenceBpm: buf.reduce((s, v) => s + v.cadenceBpm, 0) / n
        };
        return { sample: avg, usedSettled: true };
      }
      return { sample: liveRef.current, usedSettled: false };
    },
    [captureSettled]
  );

  const recordSnapshotInternal = useCallback(
    (modeKind: 'manual' | 'auto') => {
      const { sample, usedSettled } = getCapturePayload(modeKind === 'auto' ? true : undefined);
      const bucketNow = getCircadianBucket();
      setCurrentBucket(bucketNow);

      const trimmedNote = modeKind === 'manual' ? draftNote.trim().slice(0, 200) : undefined;
      const tagToSave: SessionContextTag | undefined =
        modeKind === 'auto' ? 'Auto' : selectedTag;

      const updated = appendCoherenceSession({
        bpm: Math.round(sample.bpm || 0),
        rmssd: +(sample.rmssd || 0).toFixed(1),
        coherenceScore: Math.round(sample.coherenceScore || 0),
        syntropyIndex: Math.round(sample.syntropyIndex || 0),
        breathCadenceBpm: +(sample.cadenceBpm || 6.0).toFixed(1),
        tag: tagToSave,
        captureMode: modeKind === 'auto' ? 'auto' : usedSettled ? 'settled' : 'instant',
        note: trimmedNote || undefined
      });

      if (modeKind === 'manual') {
        setDraftNote('');
      }

      const modeLabel =
        modeKind === 'auto'
          ? 'auto-checkpoint'
          : usedSettled
            ? `${Math.min(ROLLING_WINDOW_SEC, rollingBufferRef.current.length)}s settled`
            : 'instant';

      setStatusMessage(
        `Saved ${CIRCADIAN_BUCKET_META[bucketNow].label.toLowerCase()} ${modeLabel} snapshot (${Math.round(sample.coherenceScore)}% coh · ${updated.length} stored).`
      );

      if (audioCuesEnabled) {
        sensoryCueEngine.playChime('lock', { freqHz: 440, gainScale: 0.65 });
      }
    },
    [audioCuesEnabled, draftNote, getCapturePayload, selectedTag]
  );

  // Eyes-closed Auto-Checkpoint countdown loop
  const autoSaveRef = useRef(recordSnapshotInternal);
  autoSaveRef.current = recordSnapshotInternal;

  useEffect(() => {
    if (!isPowered || autoIntervalMin === 0) {
      setAutoRemainingSec(0);
      return;
    }
    const intervalSec = autoIntervalMin * 60;
    setAutoRemainingSec(intervalSec);

    const timer = window.setInterval(() => {
      setAutoRemainingSec(prev => {
        if (prev <= 1) {
          autoSaveRef.current('auto');
          return intervalSec;
        }
        return prev - 1;
      });
    }, 1000);

    return () => window.clearInterval(timer);
  }, [isPowered, autoIntervalMin]);

  const handleApplyCadence = useCallback(
    (cadenceBpm: number, inhaleSec?: number, exhaleSec?: number) => {
      const split =
        inhaleSec && exhaleSec ? { inhaleSec, exhaleSec } : computeCadenceSplit(cadenceBpm);
      onApplyRecommendedCadence(cadenceBpm, split.inhaleSec, split.exhaleSec);
      setStatusMessage(
        `Applied ${cadenceBpm.toFixed(1)} BPM (${split.inhaleSec}s in / ${split.exhaleSec}s out) to Breath Studio.`
      );
      if (audioCuesEnabled) {
        sensoryCueEngine.playChime('crystal', { freqHz: 528, gainScale: 0.65 });
      }
    },
    [audioCuesEnabled, onApplyRecommendedCadence]
  );

  const handleExportJson = () => {
    const blob = new Blob(
      [JSON.stringify({ version: 2, exportedAt: new Date().toISOString(), records }, null, 2)],
      { type: 'application/json' }
    );
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `heart-coherence-memory-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setStatusMessage(`Exported ${records.length} session records to JSON.`);
  };

  const handleExportCsv = () => {
    const csv = buildCoherenceCsv(records);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `heart-coherence-memory-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    setStatusMessage(`Exported ${records.length} session records to CSV.`);
  };

  const handleExportPngCard = () => {
    const filename = exportSessionSummaryPng({
      bpm,
      rmssd,
      coherenceScore,
      syntropyIndex,
      optimalCadenceBpm: recommendation.recommendedCadenceBpm,
      recommendedInhaleSec: recommendation.recommendedInhaleSec,
      recommendedExhaleSec: recommendation.recommendedExhaleSec,
      circadianBucket: currentBucket,
      bucketMeanCoherence:
        currentBucketStats.count >= 2 ? currentBucketStats.meanCoherence : undefined,
      bucketSdCoherence:
        currentBucketStats.count >= 2 ? currentBucketStats.sdCoherence : undefined,
      personalZScore: personalZ.coherenceZ,
      sourceLabel: 'Adaptive Coherence Memory',
      note: draftNote.trim() || records[0]?.note,
      records
    });
    if (filename) {
      setStatusMessage(`Saved visual PNG session summary card (${filename}).`);
      if (audioCuesEnabled) {
        sensoryCueEngine.playChime('crystal', { freqHz: 528, gainScale: 0.6 });
      }
    }
  };

  const handleImportJson = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result));
        const rawList: unknown[] = Array.isArray(parsed)
          ? parsed
          : Array.isArray(parsed?.records)
            ? parsed.records
            : [];

        const validBuckets = new Set<CircadianBucket>(CIRCADIAN_BUCKETS);
        const validTags = new Set<SessionContextTag>([...SESSION_CONTEXT_TAGS, 'Auto', 'Dyadic']);
        const clampNum = (v: unknown, min: number, max: number, fb: number) => {
          const n = Number(v);
          return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : fb;
        };

        const sanitized: CoherenceSessionRecord[] = [];
        for (let i = 0; i < rawList.length; i++) {
          const item = rawList[i] as Record<string, unknown> | null;
          if (!item || typeof item !== 'object') continue;
          const ts = Number(item.timestamp);
          if (!Number.isFinite(ts) || ts <= 0) continue;
          const bucketCandidate = String(item.circadianBucket || '') as CircadianBucket;
          const bucket: CircadianBucket = validBuckets.has(bucketCandidate)
            ? bucketCandidate
            : getCircadianBucket(new Date(ts));
          const tagCandidate =
            typeof item.tag === 'string' && validTags.has(item.tag as SessionContextTag)
              ? (item.tag as SessionContextTag)
              : undefined;
          const capCandidate =
            item.captureMode === 'settled' ||
            item.captureMode === 'instant' ||
            item.captureMode === 'auto'
              ? item.captureMode
              : undefined;

          sanitized.push({
            id:
              typeof item.id === 'string' && item.id.trim()
                ? item.id.slice(0, 64)
                : `imp-${ts}-${i}`,
            timestamp: Math.round(ts),
            circadianBucket: bucket,
            bpm: Math.round(clampNum(item.bpm, 30, 220, 65)),
            rmssd: +clampNum(item.rmssd, 0, 350, 40).toFixed(1),
            coherenceScore: Math.round(clampNum(item.coherenceScore, 0, 100, 50)),
            syntropyIndex: Math.round(clampNum(item.syntropyIndex, 0, 100, 50)),
            breathCadenceBpm: +clampNum(item.breathCadenceBpm, 3.0, 14.0, 6.0).toFixed(1),
            tag: tagCandidate,
            captureMode: capCandidate,
            note: typeof item.note === 'string' ? item.note.slice(0, 200) : undefined
          });
        }

        if (sanitized.length === 0) {
          setStatusMessage('No valid session records found in file.');
          return;
        }

        const dedupMap = new Map<string, CoherenceSessionRecord>();
        for (const rec of [...sanitized, ...records]) {
          if (!dedupMap.has(rec.id)) dedupMap.set(rec.id, rec);
        }
        const merged = Array.from(dedupMap.values())
          .sort((a, b) => b.timestamp - a.timestamp)
          .slice(0, 200);

        saveCoherenceSessions(merged);
        setStatusMessage(
          `Imported ${sanitized.length} validated record${sanitized.length === 1 ? '' : 's'} into local memory.`
        );
      } catch {
        setStatusMessage('Failed to parse JSON archive.');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleConfirmClearAll = () => {
    saveCoherenceSessions([]);
    setConfirmClear(false);
    setEditingId(null);
    setStatusMessage('Cleared local coherence memory.');
  };

  const handleDeleteRow = (recId: string) => {
    deleteCoherenceSession(recId);
    if (editingId === recId) setEditingId(null);
    setStatusMessage('Removed snapshot from local memory.');
  };

  const handleSaveEditedNote = (recId: string) => {
    updateCoherenceSessionNote(recId, editingNoteText);
    setEditingId(null);
    setEditingNoteText('');
    setStatusMessage('Updated snapshot note.');
  };

  // Pack canvas render dependencies into a ref so CanvasStage rAF never restarts on state ticks
  const drawStateRef = useRef({
    stageView,
    filterBucket,
    currentBucket,
    filteredRecordsChrono,
    baselines,
    recommendation,
    isDarkMode,
    isIntuitive
  });
  drawStateRef.current = {
    stageView,
    filterBucket,
    currentBucket,
    filteredRecordsChrono,
    baselines,
    recommendation,
    isDarkMode,
    isIntuitive
  };

  const drawStage = useCallback(({ ctx, width, height, elapsed }: CanvasDrawContext) => {
    const st = drawStateRef.current;
    const live = liveRef.current;
    const ptr = pointerRef.current;
    const dark = st.isDarkMode;

    // Background
    ctx.fillStyle = dark ? '#060911' : '#f8fafc';
    ctx.fillRect(0, 0, width, height);

    const gridColor = dark ? 'rgba(148, 163, 184, 0.08)' : 'rgba(15, 23, 42, 0.08)';
    const axisText = dark ? '#64748b' : '#475569';
    const strongText = dark ? '#e2e8f0' : '#0f172a';
    const mutedText = dark ? '#94a3b8' : '#64748b';
    const pulse = 0.5 + 0.5 * Math.sin(elapsed * 2.6);

    const padL = 44;
    const padR = st.stageView === 'TREND' ? 48 : 20;
    const padT = 34;
    const padB = 30;
    const plotW = Math.max(40, width - padL - padR);
    const plotH = Math.max(40, height - padT - padB);

    // ─── VIEW 1: LONGITUDINAL DUAL-AXIS TREND ────────────────────────────────
    if (st.stageView === 'TREND') {
      const series = st.filteredRecordsChrono;
      const baselineKey: CircadianBucket =
        st.filterBucket === 'ALL' ? st.currentBucket : st.filterBucket;
      const activeBaseline = st.baselines[baselineKey];

      // Horizontal 0..100% grid lines
      ctx.strokeStyle = gridColor;
      ctx.lineWidth = 1;
      ctx.font = '500 10px "JetBrains Mono", ui-monospace, monospace';
      for (let i = 0; i <= 4; i++) {
        const pct = 100 - i * 25;
        const y = padT + (plotH * i) / 4;
        ctx.beginPath();
        ctx.moveTo(padL, y);
        ctx.lineTo(padL + plotW, y);
        ctx.stroke();

        ctx.fillStyle = axisText;
        ctx.textAlign = 'right';
        ctx.fillText(`${pct}%`, padL - 7, y + 3);
      }

      const maxRmssd = Math.max(
        100,
        Math.ceil((Math.max(live.rmssd, ...series.map(r => r.rmssd)) + 15) / 20) * 20
      );

      // Right axis ticks (RMSSD ms)
      ctx.textAlign = 'left';
      for (let i = 0; i <= 4; i++) {
        const val = Math.round(maxRmssd * (1 - i / 4));
        const y = padT + (plotH * i) / 4;
        ctx.fillStyle = dark ? 'rgba(6, 182, 212, 0.72)' : 'rgba(8, 145, 178, 0.85)';
        ctx.fillText(`${val}ms`, padL + plotW + 6, y + 3);
      }

      // Personal ±1σ baseline band for the active circadian window
      if (activeBaseline && activeBaseline.count >= 2) {
        const topPct = Math.min(100, activeBaseline.meanCoherence + activeBaseline.sdCoherence);
        const botPct = Math.max(0, activeBaseline.meanCoherence - activeBaseline.sdCoherence);
        const yTop = padT + plotH * (1 - topPct / 100);
        const yBot = padT + plotH * (1 - botPct / 100);
        const yMean = padT + plotH * (1 - activeBaseline.meanCoherence / 100);

        ctx.fillStyle = dark ? 'rgba(16, 185, 129, 0.09)' : 'rgba(16, 185, 129, 0.11)';
        ctx.fillRect(padL, yTop, plotW, Math.max(2, yBot - yTop));

        ctx.save();
        ctx.setLineDash([4, 4]);
        ctx.strokeStyle = dark ? 'rgba(16, 185, 129, 0.48)' : 'rgba(5, 150, 105, 0.55)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(padL, yMean);
        ctx.lineTo(padL + plotW, yMean);
        ctx.stroke();
        ctx.restore();

        ctx.fillStyle = dark ? 'rgba(16, 185, 129, 0.82)' : 'rgba(4, 120, 87, 0.85)';
        ctx.textAlign = 'left';
        ctx.fillText(
          st.isIntuitive
            ? `${CIRCADIAN_BUCKET_META[baselineKey].shortLabel} usual ${Math.round(activeBaseline.meanCoherence)}%`
            : `${CIRCADIAN_BUCKET_META[baselineKey].shortLabel} μ ${Math.round(activeBaseline.meanCoherence)}% ±${Math.round(activeBaseline.sdCoherence)}`,
          padL + 6,
          Math.max(padT + 11, yTop - 4)
        );
      }

      // Top-left compact legend
      ctx.textAlign = 'left';
      ctx.font = '500 10px "JetBrains Mono", ui-monospace, monospace';
      ctx.fillStyle = '#10b981';
      ctx.fillText(st.isIntuitive ? '— Calm %' : '— Coh %', padL, 18);
      ctx.fillStyle = '#06b6d4';
      ctx.fillText(st.isIntuitive ? '— Heart flex' : '— RMSSD', padL + 64, 18);
      ctx.fillStyle = '#f59e0b';
      ctx.fillText(st.isIntuitive ? '┄ Order' : '┄ Syntropy', padL + 126, 18);

      const liveMarkerX = padL + plotW - 4;
      const chartW = Math.max(24, plotW - 18);

      if (series.length >= 2) {
        const xForIdx = (i: number) => padL + (i / (series.length - 1)) * chartW;
        const yForPct = (v: number) => padT + plotH * (1 - Math.max(0, Math.min(100, v)) / 100);
        const yForRmssd = (v: number) =>
          padT + plotH * (1 - Math.max(0, Math.min(maxRmssd, v)) / maxRmssd);

        // Syntropy dashed curve
        ctx.save();
        ctx.setLineDash([4, 3]);
        ctx.beginPath();
        series.forEach((r, i) => {
          const x = xForIdx(i);
          const y = yForPct(r.syntropyIndex);
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        });
        ctx.strokeStyle = 'rgba(245, 158, 11, 0.72)';
        ctx.lineWidth = 1.4;
        ctx.stroke();
        ctx.restore();

        // RMSSD curve (right axis)
        ctx.beginPath();
        series.forEach((r, i) => {
          const x = xForIdx(i);
          const y = yForRmssd(r.rmssd);
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        });
        ctx.strokeStyle = '#06b6d4';
        ctx.lineWidth = 1.7;
        ctx.stroke();

        // Coherence area fill
        ctx.beginPath();
        series.forEach((r, i) => {
          const x = xForIdx(i);
          const y = yForPct(r.coherenceScore);
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        });
        ctx.lineTo(xForIdx(series.length - 1), padT + plotH);
        ctx.lineTo(xForIdx(0), padT + plotH);
        ctx.closePath();
        const grad = ctx.createLinearGradient(0, padT, 0, padT + plotH);
        grad.addColorStop(0, dark ? 'rgba(16, 185, 129, 0.22)' : 'rgba(16, 185, 129, 0.16)');
        grad.addColorStop(1, 'rgba(16, 185, 129, 0.0)');
        ctx.fillStyle = grad;
        ctx.fill();

        // Coherence main line
        ctx.beginPath();
        series.forEach((r, i) => {
          const x = xForIdx(i);
          const y = yForPct(r.coherenceScore);
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        });
        ctx.strokeStyle = '#10b981';
        ctx.lineWidth = 2.2;
        ctx.stroke();

        // Data nodes
        series.forEach((r, i) => {
          const x = xForIdx(i);
          const y = yForPct(r.coherenceScore);
          ctx.beginPath();
          ctx.arc(x, y, series.length > 24 ? 2.1 : 3, 0, Math.PI * 2);
          ctx.fillStyle = '#10b981';
          ctx.fill();
        });

        // X-axis sparse labels (first, middle, last)
        ctx.fillStyle = axisText;
        ctx.textAlign = 'center';
        const labelIndices =
          series.length <= 4
            ? series.map((_, idx) => idx)
            : [0, Math.floor((series.length - 1) / 2), series.length - 1];
        labelIndices.forEach(idx => {
          const x = xForIdx(idx);
          const label = new Date(series[idx].timestamp).toLocaleTimeString([], {
            hour: '2-digit',
            minute: '2-digit'
          });
          ctx.fillText(label, Math.max(padL + 18, Math.min(padL + chartW - 18, x)), height - 10);
        });

        // Crosshair hover probe
        if (ptr.inside && ptr.x >= padL - 6 && ptr.x <= padL + chartW + 8) {
          let nearest = 0;
          let minDist = Infinity;
          for (let i = 0; i < series.length; i++) {
            const d = Math.abs(xForIdx(i) - ptr.x);
            if (d < minDist) {
              minDist = d;
              nearest = i;
            }
          }
          const rec = series[nearest];
          const hx = xForIdx(nearest);
          const hyCoh = yForPct(rec.coherenceScore);
          const hyRmssd = yForRmssd(rec.rmssd);

          ctx.save();
          ctx.setLineDash([2, 2]);
          ctx.strokeStyle = dark ? 'rgba(226, 232, 240, 0.35)' : 'rgba(15, 23, 42, 0.3)';
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(hx, padT);
          ctx.lineTo(hx, padT + plotH);
          ctx.stroke();
          ctx.restore();

          // Focus rings
          ctx.beginPath();
          ctx.arc(hx, hyCoh, 5.5, 0, Math.PI * 2);
          ctx.strokeStyle = '#10b981';
          ctx.lineWidth = 2;
          ctx.stroke();

          ctx.beginPath();
          ctx.arc(hx, hyRmssd, 4.5, 0, Math.PI * 2);
          ctx.strokeStyle = '#06b6d4';
          ctx.lineWidth = 1.8;
          ctx.stroke();

          // Top-right monospace hover HUD
          const tagPart = rec.tag ? ` · ${rec.tag}` : '';
          const hudText = st.isIntuitive
            ? `${formatShortDateTime(rec.timestamp)} · calm ${Math.round(rec.coherenceScore)}% · ${rec.breathCadenceBpm.toFixed(1)} breaths/min${tagPart}`
            : `${formatShortDateTime(rec.timestamp)} · ${Math.round(rec.coherenceScore)}% · ${rec.rmssd.toFixed(0)}ms · ${rec.breathCadenceBpm.toFixed(1)} BPM${tagPart}`;
          ctx.textAlign = 'right';
          ctx.fillStyle = strongText;
          ctx.fillText(hudText, width - 12, 18);
        }
      } else {
        // 0 or 1 snapshot: show live reference horizon + crisp empty-state prompt
        const liveY = padT + plotH * (1 - Math.max(0, Math.min(100, live.coherenceScore)) / 100);
        ctx.save();
        ctx.setLineDash([5, 4]);
        ctx.strokeStyle = 'rgba(16, 185, 129, 0.42)';
        ctx.lineWidth = 1.25;
        ctx.beginPath();
        ctx.moveTo(padL, liveY);
        ctx.lineTo(padL + plotW, liveY);
        ctx.stroke();
        ctx.restore();

        if (series.length === 1) {
          const sx = padL + plotW * 0.5;
          const sy = padT + plotH * (1 - series[0].coherenceScore / 100);
          ctx.beginPath();
          ctx.arc(sx, sy, 4.5, 0, Math.PI * 2);
          ctx.fillStyle = '#10b981';
          ctx.fill();
        }

        ctx.textAlign = 'center';
        ctx.fillStyle = mutedText;
        ctx.font = '500 11px "JetBrains Mono", ui-monospace, monospace';
        const promptText =
          series.length === 1
            ? st.isIntuitive
              ? '1 snapshot saved — record 1 more to plot your personal calm curve'
              : '1 snapshot stored — record 1 more to plot dual-axis longitudinal trend'
            : st.isIntuitive
              ? 'Live calm level shown · Save 2+ snapshots to build your personal curve'
              : 'Live coherence horizon active · Record 2+ snapshots to map circadian trend';
        ctx.fillText(promptText, padL + plotW * 0.5, padT + plotH * 0.5 + 4);
      }

      // Live right-edge telemetry marker (Coh emerald diamond + RMSSD cyan dot)
      const liveCohY = padT + plotH * (1 - Math.max(0, Math.min(100, live.coherenceScore)) / 100);
      const liveRmssdY =
        padT + plotH * (1 - Math.max(0, Math.min(maxRmssd, live.rmssd)) / maxRmssd);

      ctx.beginPath();
      ctx.arc(liveMarkerX, liveCohY, 5 + pulse * 2.5, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(16, 185, 129, ${0.14 + pulse * 0.14})`;
      ctx.fill();

      ctx.save();
      ctx.translate(liveMarkerX, liveCohY);
      ctx.rotate(Math.PI / 4);
      ctx.fillStyle = '#10b981';
      ctx.fillRect(-3.2, -3.2, 6.4, 6.4);
      ctx.restore();

      ctx.beginPath();
      ctx.arc(liveMarkerX, liveRmssdY, 3, 0, Math.PI * 2);
      ctx.fillStyle = '#06b6d4';
      ctx.fill();

      ctx.textAlign = 'right';
      ctx.fillStyle = '#10b981';
      ctx.font = '600 9px "JetBrains Mono", ui-monospace, monospace';
      ctx.fillText(st.isIntuitive ? 'NOW' : 'LIVE', liveMarkerX + 2, height - 10);
      return;
    }

    // ─── VIEW 2: CIRCADIAN 24H PROFILE ───────────────────────────────────────
    if (st.stageView === 'CIRCADIAN') {
      // Horizontal grid 0..100%
      ctx.strokeStyle = gridColor;
      ctx.lineWidth = 1;
      ctx.font = '500 10px "JetBrains Mono", ui-monospace, monospace';
      for (let i = 0; i <= 4; i++) {
        const pct = 100 - i * 25;
        const y = padT + (plotH * i) / 4;
        ctx.beginPath();
        ctx.moveTo(padL, y);
        ctx.lineTo(padL + plotW, y);
        ctx.stroke();

        ctx.fillStyle = axisText;
        ctx.textAlign = 'right';
        ctx.fillText(`${pct}%`, padL - 7, y + 3);
      }

      // Legend
      ctx.textAlign = 'left';
      ctx.fillStyle = '#10b981';
      ctx.fillText(st.isIntuitive ? '■ Usual calm' : '■ Mean Coh (±1σ)', padL, 18);
      ctx.fillStyle = '#f59e0b';
      ctx.fillText('◆ Live Now', padL + 130, 18);

      const colW = plotW / 4;
      let hoveredBucket: CircadianBucket | null = null;

      CIRCADIAN_BUCKETS.forEach((b, idx) => {
        const bx = padL + idx * colW;
        const cx = bx + colW * 0.5;
        const stats = st.baselines[b];
        const isNow = b === st.currentBucket;
        const isHover = ptr.inside && ptr.x >= bx && ptr.x < bx + colW;
        if (isHover) hoveredBucket = b;

        // Subtle column backdrop for active time-of-day window or hover
        if (isNow || isHover) {
          ctx.fillStyle = isNow
            ? dark
              ? 'rgba(16, 185, 129, 0.07)'
              : 'rgba(16, 185, 129, 0.08)'
            : dark
              ? 'rgba(148, 163, 184, 0.05)'
              : 'rgba(15, 23, 42, 0.04)';
          ctx.fillRect(bx + 4, padT, colW - 8, plotH);
        }

        // Column separator
        if (idx > 0) {
          ctx.strokeStyle = gridColor;
          ctx.beginPath();
          ctx.moveTo(bx, padT);
          ctx.lineTo(bx, padT + plotH);
          ctx.stroke();
        }

        const barW = Math.min(44, colW * 0.36);

        if (stats.count > 0) {
          const meanY = padT + plotH * (1 - stats.meanCoherence / 100);
          const hiPct = Math.min(100, stats.meanCoherence + stats.sdCoherence);
          const loPct = Math.max(0, stats.meanCoherence - stats.sdCoherence);
          const hiY = padT + plotH * (1 - hiPct / 100);
          const loY = padT + plotH * (1 - loPct / 100);

          // Main mean coherence bar
          const grad = ctx.createLinearGradient(0, meanY, 0, padT + plotH);
          grad.addColorStop(
            0,
            isNow ? 'rgba(16, 185, 129, 0.55)' : 'rgba(16, 185, 129, 0.32)'
          );
          grad.addColorStop(1, 'rgba(16, 185, 129, 0.06)');
          ctx.fillStyle = grad;
          ctx.fillRect(cx - barW * 0.5, meanY, barW, padT + plotH - meanY);

          // Top mean cap
          ctx.strokeStyle = isNow ? '#34d399' : '#10b981';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(cx - barW * 0.5, meanY);
          ctx.lineTo(cx + barW * 0.5, meanY);
          ctx.stroke();

          // ±1σ error whisker (when count >= 2)
          if (stats.count >= 2) {
            ctx.strokeStyle = dark ? 'rgba(226, 232, 240, 0.65)' : 'rgba(15, 23, 42, 0.55)';
            ctx.lineWidth = 1.25;
            ctx.beginPath();
            ctx.moveTo(cx, hiY);
            ctx.lineTo(cx, loY);
            ctx.moveTo(cx - 6, hiY);
            ctx.lineTo(cx + 6, hiY);
            ctx.moveTo(cx - 6, loY);
            ctx.lineTo(cx + 6, loY);
            ctx.stroke();
          }

          // Numeric readout above bar
          ctx.textAlign = 'center';
          ctx.fillStyle = strongText;
          ctx.font = '600 11px "JetBrains Mono", ui-monospace, monospace';
          ctx.fillText(`${Math.round(stats.meanCoherence)}%`, cx, Math.max(padT + 12, hiY - 6));

          ctx.fillStyle = mutedText;
          ctx.font = '500 9px "JetBrains Mono", ui-monospace, monospace';
          ctx.fillText(st.isIntuitive ? `${stats.count} saved` : `n=${stats.count}`, cx, padT + plotH - 6);
        } else {
          ctx.textAlign = 'center';
          ctx.fillStyle = mutedText;
          ctx.font = '500 10px "JetBrains Mono", ui-monospace, monospace';
          ctx.fillText('—', cx, padT + plotH * 0.54);
        }

        // Live coherence needle inside active time-of-day window
        if (isNow) {
          const liveY = padT + plotH * (1 - Math.max(0, Math.min(100, live.coherenceScore)) / 100);
          ctx.strokeStyle = '#f59e0b';
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.moveTo(bx + 10, liveY);
          ctx.lineTo(bx + colW - 10, liveY);
          ctx.stroke();

          ctx.save();
          ctx.translate(cx, liveY);
          ctx.rotate(Math.PI / 4);
          ctx.fillStyle = '#f59e0b';
          ctx.fillRect(-3.8, -3.8, 7.6, 7.6);
          ctx.restore();
        }

        // Bottom window label
        const meta = CIRCADIAN_BUCKET_META[b];
        ctx.textAlign = 'center';
        ctx.fillStyle = isNow ? '#10b981' : axisText;
        ctx.font = isNow
          ? '600 10px "JetBrains Mono", ui-monospace, monospace'
          : '500 10px "JetBrains Mono", ui-monospace, monospace';
        ctx.fillText(isNow ? `${meta.label} · Now` : meta.label, cx, height - 10);
      });

      // Top-right HUD for hovered or current window
      const inspectKey = hoveredBucket ?? st.currentBucket;
      const insp = st.baselines[inspectKey];
      ctx.textAlign = 'right';
      ctx.font = '500 10px "JetBrains Mono", ui-monospace, monospace';
      ctx.fillStyle = strongText;
      if (insp.count > 0) {
        const bestStr = insp.bestCadenceBpm ? ` · Best ${insp.bestCadenceBpm.toFixed(1)} BPM` : '';
        ctx.fillText(
          st.isIntuitive
            ? `${CIRCADIAN_BUCKET_META[inspectKey].label} (${CIRCADIAN_BUCKET_META[inspectKey].hoursLabel}) · usual calm ${insp.meanCoherence}%${bestStr}`
            : `${CIRCADIAN_BUCKET_META[inspectKey].label} (${CIRCADIAN_BUCKET_META[inspectKey].hoursLabel}) · Coh ${insp.meanCoherence}% ±${insp.sdCoherence} · RMSSD ${insp.meanRmssd}ms${bestStr}`,
          width - 12,
          18
        );
      } else {
        ctx.fillStyle = mutedText;
        ctx.fillText(
          `${CIRCADIAN_BUCKET_META[inspectKey].label} (${CIRCADIAN_BUCKET_META[inspectKey].hoursLabel}) · No snapshots yet`,
          width - 12,
          18
        );
      }
      return;
    }

    // ─── VIEW 3: CADENCE REWARD LANDSCAPE ────────────────────────────────────
    const bins = st.recommendation.cadenceBins;
    cadenceHitBoxesRef.current = [];

    ctx.strokeStyle = gridColor;
    ctx.lineWidth = 1;
    ctx.font = '500 10px "JetBrains Mono", ui-monospace, monospace';
    for (let i = 0; i <= 4; i++) {
      const score = 100 - i * 25;
      const y = padT + (plotH * i) / 4;
      ctx.beginPath();
      ctx.moveTo(padL, y);
      ctx.lineTo(padL + plotW, y);
      ctx.stroke();

      ctx.fillStyle = axisText;
      ctx.textAlign = 'right';
      ctx.fillText(`${score}`, padL - 7, y + 3);
    }

    // Legend
    ctx.textAlign = 'left';
    ctx.fillStyle = '#f59e0b';
    ctx.fillText(st.isIntuitive ? '■ Best Pace' : '■ Learned Peak', padL, 18);
    ctx.fillStyle = '#10b981';
    ctx.fillText(st.isIntuitive ? '■ Your results' : '■ Observed Bin', padL + 105, 18);
    ctx.fillStyle = '#06b6d4';
    ctx.fillText(st.isIntuitive ? '▲ Current pace' : '▲ Current Pacer', padL + 205, 18);

    const binCount = Math.max(1, bins.length);
    const slotW = plotW / binCount;
    const barW = Math.min(34, slotW * 0.62);
    let hoveredBinIdx = -1;

    bins.forEach((bin, i) => {
      const bx = padL + i * slotW;
      const cx = bx + slotW * 0.5;
      cadenceHitBoxesRef.current.push({
        x: bx,
        w: slotW,
        cadenceBpm: bin.cadenceBpm,
        count: bin.count
      });

      const isHover = ptr.inside && ptr.x >= bx && ptr.x < bx + slotW;
      if (isHover) hoveredBinIdx = i;

      if (bin.count > 0) {
        const yVal = padT + plotH * (1 - Math.max(0, Math.min(100, bin.shrunkReward)) / 100);
        const isPeak = bin.isRecommended && st.recommendation.hasEnoughData;

        ctx.fillStyle = isPeak
          ? isHover
            ? 'rgba(245, 158, 11, 0.72)'
            : 'rgba(245, 158, 11, 0.52)'
          : isHover
            ? 'rgba(16, 185, 129, 0.55)'
            : 'rgba(16, 185, 129, 0.30)';
        ctx.fillRect(cx - barW * 0.5, yVal, barW, padT + plotH - yVal);

        ctx.strokeStyle = isPeak ? '#fbbf24' : '#10b981';
        ctx.lineWidth = isPeak ? 2 : 1.5;
        ctx.beginPath();
        ctx.moveTo(cx - barW * 0.5, yVal);
        ctx.lineTo(cx + barW * 0.5, yVal);
        ctx.stroke();

        // Raw mean dot when different from shrunk score
        const yRaw = padT + plotH * (1 - Math.max(0, Math.min(100, bin.rawMeanReward)) / 100);
        ctx.beginPath();
        ctx.arc(cx, yRaw, 2.6, 0, Math.PI * 2);
        ctx.fillStyle = dark ? '#f8fafc' : '#0f172a';
        ctx.fill();

        ctx.textAlign = 'center';
        ctx.fillStyle = isPeak ? '#fbbf24' : strongText;
        ctx.font = '600 10px "JetBrains Mono", ui-monospace, monospace';
        ctx.fillText(`${Math.round(bin.shrunkReward)}`, cx, Math.max(padT + 12, yVal - 6));

        ctx.fillStyle = mutedText;
        ctx.font = '500 9px "JetBrains Mono", ui-monospace, monospace';
        ctx.fillText(st.isIntuitive ? `${bin.count}` : `n=${bin.count}`, cx, padT + plotH - 5);
      } else {
        // Subtle empty bin placeholder tick
        ctx.fillStyle = dark ? 'rgba(148, 163, 184, 0.10)' : 'rgba(15, 23, 42, 0.07)';
        ctx.fillRect(cx - barW * 0.5, padT + plotH - 4, barW, 4);
      }

      // X-axis BPM label
      ctx.textAlign = 'center';
      ctx.fillStyle =
        bin.isRecommended && st.recommendation.hasEnoughData ? '#f59e0b' : axisText;
      ctx.font = '500 10px "JetBrains Mono", ui-monospace, monospace';
      ctx.fillText(bin.cadenceBpm.toFixed(1), cx, height - 10);
    });

    // Current Breath Pacer cadence triangle marker along bottom axis
    const clampedCurrent = Math.max(4.0, Math.min(8.0, live.cadenceBpm || 6.0));
    const currentNorm = (clampedCurrent - 4.0) / 4.0;
    const markerX = padL + slotW * 0.5 + currentNorm * (plotW - slotW);
    const markerY = padT + plotH;
    ctx.beginPath();
    ctx.moveTo(markerX, markerY - 6);
    ctx.lineTo(markerX - 5, markerY + 2);
    ctx.lineTo(markerX + 5, markerY + 2);
    ctx.closePath();
    ctx.fillStyle = '#06b6d4';
    ctx.fill();

    // Top-right HUD
    ctx.textAlign = 'right';
    ctx.font = '500 10px "JetBrains Mono", ui-monospace, monospace';
    if (hoveredBinIdx >= 0) {
      const hb = bins[hoveredBinIdx];
      if (hb.count > 0) {
        ctx.fillStyle = strongText;
        ctx.fillText(
          st.isIntuitive
            ? `${hb.cadenceBpm.toFixed(1)} breaths/min · ${hb.count} saved · calm ${hb.meanCoherence}% · tap to use this pace`
            : `${hb.cadenceBpm.toFixed(1)} BPM (n=${hb.count}) · Score ${hb.shrunkReward} · Coh ${hb.meanCoherence}% · RMSSD ${hb.meanRmssd}ms · Click to apply`,
          width - 12,
          18
        );
      } else {
        ctx.fillStyle = mutedText;
        ctx.fillText(
          st.isIntuitive
            ? `${hb.cadenceBpm.toFixed(1)} breaths/min · nothing saved yet · tap to try this pace`
            : `${hb.cadenceBpm.toFixed(1)} BPM · No sessions yet · Click to test pace`,
          width - 12,
          18
        );
      }
    } else if (!st.recommendation.hasEnoughData) {
      ctx.fillStyle = mutedText;
      ctx.fillText(st.isIntuitive ? 'Save 3 or more at different breathing paces to find your best one' : 'Save 3+ snapshots across breathing paces to map your peak resonance', width - 12, 18);
    } else {
      ctx.fillStyle = '#f59e0b';
      ctx.fillText(
        st.isIntuitive
          ? `Best pace ${st.recommendation.recommendedCadenceBpm.toFixed(1)} breaths/min (in ${st.recommendation.recommendedInhaleSec}s, out ${st.recommendation.recommendedExhaleSec}s) · tap a bar to use it`
          : `Peak ${st.recommendation.recommendedCadenceBpm.toFixed(1)} BPM (${st.recommendation.recommendedInhaleSec}s/${st.recommendation.recommendedExhaleSec}s) · Click any bin to apply`,
        width - 12,
        18
      );
    }
  }, []);

  const handleStagePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    pointerRef.current = {
      x: e.clientX - rect.left,
      y: e.clientY - rect.top,
      inside: true
    };
  };

  const handleStagePointerLeave = () => {
    pointerRef.current.inside = false;
  };

  const handleStageClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (stageView !== 'CADENCE') return;
    const rect = e.currentTarget.getBoundingClientRect();
    const clickX = e.clientX - rect.left;
    const hit = cadenceHitBoxesRef.current.find(b => clickX >= b.x && clickX <= b.x + b.w);
    if (hit) {
      handleApplyCadence(hit.cadenceBpm);
    }
  };

  const currentBucketLabel = CIRCADIAN_BUCKET_META[currentBucket].label;

  const coachingText = useMemo(() => {
    if (records.length === 0) {
      return isIntuitive
        ? 'Tap Record Snapshot when you feel settled to start building your private calm baseline—or turn on Auto-Log for hands-free eyes-closed sessions.'
        : 'No local snapshots archived yet. Capture a 15s settled snapshot or enable timed auto-checkpoints to establish your personal circadian z-score baseline.';
    }
    if (personalZ.coherenceZ !== null) {
      const z = personalZ.coherenceZ;
      if (isIntuitive) {
        if (z >= 0.75) {
          return `You are noticeably calmer than your usual ${currentBucketLabel.toLowerCase()} baseline. Save a snapshot to remember this state.`;
        }
        if (z <= -0.75) {
          return `You are slightly below your typical ${currentBucketLabel.toLowerCase()} calm. Try your best breathing pace of ${recommendation.recommendedCadenceBpm.toFixed(1)} breaths a minute.`;
        }
        return `Right on your personal ${currentBucketLabel.toLowerCase()} normal. Your sweet-spot pace is ${recommendation.recommendedCadenceBpm.toFixed(1)} breaths a minute.`;
      }
      return `Live coherence is ${z >= 0 ? '+' : ''}${z.toFixed(2)}σ vs. your ${currentBucketLabel} baseline (μ=${currentBucketStats.meanCoherence}% ± ${currentBucketStats.sdCoherence}%, n=${currentBucketStats.count}); learned optimum is ${recommendation.recommendedCadenceBpm.toFixed(1)} BPM.`;
    }
    return isIntuitive ? recommendation.intuitiveRationale : recommendation.rationale;
  }, [
    records.length,
    personalZ.coherenceZ,
    isIntuitive,
    currentBucketLabel,
    currentBucketStats.meanCoherence,
    currentBucketStats.sdCoherence,
    currentBucketStats.count,
    recommendation
  ]);

  const zScoreDisplay = useMemo(() => {
    if (personalZ.coherenceZ === null) return '--';
    return `${personalZ.coherenceZ >= 0 ? '+' : ''}${personalZ.coherenceZ.toFixed(2)}`;
  }, [personalZ.coherenceZ]);

  const momentumLabel = useMemo(() => {
    if (recommendation.trendDeltaCoherence !== null) {
      const d = recommendation.trendDeltaCoherence;
      return {
        label: isIntuitive ? 'Recent Trend' : 'Momentum Δ',
        value: `${d >= 0 ? '+' : ''}${d.toFixed(1)}`,
        unit: '%',
        sub:
          recommendation.bestCircadianWindow
            ? `${isIntuitive ? 'Best time' : 'Peak'}: ${CIRCADIAN_BUCKET_META[recommendation.bestCircadianWindow].label}`
            : isIntuitive ? 'Recent vs. earlier' : 'Recent vs. prior runs',
        color: d >= 2 ? '#10b981' : d <= -2 ? '#f59e0b' : undefined
      };
    }
    return {
      label: isIntuitive ? 'Best Time of Day' : 'Peak Window',
      value: recommendation.bestCircadianWindow
        ? CIRCADIAN_BUCKET_META[recommendation.bestCircadianWindow].label
        : '--',
      unit: undefined,
      sub: isIntuitive ? 'When you are calmest' : 'Highest mean coherence',
      color: undefined
    };
  }, [recommendation, isIntuitive]);

  return (
    <ModuleWrapper
      id={id}
      index={index}
      title={{ intuitive: 'Your Calm Diary', empirical: 'Adaptive Coherence Memory & Circadian Baseline' }}
      subtitle={isIntuitive
        ? `Saved only on this device · ${records.length} saved · ${currentBucketLabel}${autoIntervalMin > 0 ? ` · next auto-save ${formatCountdown(autoRemainingSec)}` : ''}`
        : `Private Local Storage · ${records.length} Snapshot${records.length === 1 ? '' : 's'} · Window: ${currentBucketLabel}${autoIntervalMin > 0 ? ` · Auto ${formatCountdown(autoRemainingSec)}` : ''}`}
      icon={<Brain className="w-4 h-4 text-emerald-400" />}
      isMinimized={isMinimized}
      isPowered={isPowered}
      onToggleMinimize={onToggleMinimize}
      onTogglePower={onTogglePower}
      onOpenInfo={onOpenInfo}
      onDragStart={onDragStart}
      onDragOver={onDragOver}
      onDrop={onDrop}
      isDragOver={isDragOver}
      mode={mode}
      headerContent={
        <HeaderStatusReadout
          label={isIntuitive ? 'Sweet Spot' : 'Learned'}
          value={recommendation.recommendedCadenceBpm.toFixed(1)}
          unit={isIntuitive ? 'breaths/min' : 'BPM'}
          accentColor="#10b981"
        />
      }
      coachingPrefix={isIntuitive ? `Your ${currentBucketLabel.toLowerCase()} normal` : `${currentBucketLabel} Baseline`}
      coachingAccentColor="#10b981"
      coachingCue={coachingText}
    >
      <div className="flex flex-col gap-3.5">
        {/* Layer 2: Primary Action Strip */}
        <ModuleActionStrip
          left={
            <>
              <button
                type="button"
                onClick={() => recordSnapshotInternal('manual')}
                className="h-8 sm:h-7 px-3 inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs transition-colors whitespace-nowrap shrink-0"
              >
                <Save size={13} />
                <span>{isIntuitive ? 'Save now' : 'Record Snapshot'}</span>
              </button>

              <button
                type="button"
                onClick={() =>
                  handleApplyCadence(
                    recommendation.recommendedCadenceBpm,
                    recommendation.recommendedInhaleSec,
                    recommendation.recommendedExhaleSec
                  )
                }
                className={`h-8 sm:h-7 px-2.5 inline-flex items-center gap-1.5 rounded-lg border text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                  isDarkMode
                    ? 'bg-amber-500/15 text-amber-300 border-amber-500/40 hover:bg-amber-500/25'
                    : 'bg-amber-50 text-amber-800 border-amber-300 hover:bg-amber-100'
                }`}
                title={isIntuitive ? `Use ${recommendation.recommendedCadenceBpm.toFixed(1)} breaths a minute (${recommendation.recommendedInhaleSec}s in, ${recommendation.recommendedExhaleSec}s out) in Breath Studio` : `Send ${recommendation.recommendedCadenceBpm.toFixed(1)} BPM (${recommendation.recommendedInhaleSec}s in / ${recommendation.recommendedExhaleSec}s out) to Breath Studio`}
              >
                <Sparkles size={12} />
                <span>{isIntuitive ? `Use ${recommendation.recommendedCadenceBpm.toFixed(1)} breaths/min` : `Apply ${recommendation.recommendedCadenceBpm.toFixed(1)} BPM`}</span>
              </button>

              <ActionToggleButton
                active={captureSettled}
                onClick={() => setCaptureSettled(v => !v)}
                label={
                  captureSettled
                    ? isIntuitive
                      ? `Smoothed (${Math.min(ROLLING_WINDOW_SEC, bufferCount)}/${ROLLING_WINDOW_SEC}s)`
                      : `15s Avg (${Math.min(ROLLING_WINDOW_SEC, bufferCount)}/${ROLLING_WINDOW_SEC}s)`
                    : isIntuitive ? 'This moment' : 'Instant'
                }
                accent="emerald"
                isDarkMode={isDarkMode}
                title={isIntuitive ? 'Save a smoothed 15-second average, or just this exact moment' : 'Toggle between 15-second rolling mean (smoother HRV) and single-tick instant snapshot'}
              />

              <ActionToggleButton
                active={audioCuesEnabled}
                onClick={() => setAudioCuesEnabled(v => !v)}
                icon={audioCuesEnabled ? <Bell size={12} /> : <BellOff size={12} />}
                label={audioCuesEnabled ? (isIntuitive ? 'Chime on' : 'Chime On') : 'Muted'}
                accent="cyan"
                isDarkMode={isDarkMode}
                title={isIntuitive ? 'Play a soft chime when something is saved (off by default)' : 'Toggle soft confirmation chime when snapshots save (off by default)'}
              />
            </>
          }
          right={
            <>
              <div className="inline-flex items-center gap-1.5">
                <Clock size={12} className="text-slate-400 shrink-0" />
                <span className="text-[11px] text-slate-400 whitespace-nowrap">{isIntuitive ? 'Auto-save' : 'Auto'}</span>
                <ActionSegmentedControl
                  options={AUTO_INTERVAL_OPTIONS}
                  value={autoIntervalMin}
                  onChange={setAutoIntervalMin}
                  accent="emerald"
                  isDarkMode={isDarkMode}
                  ariaLabel={isIntuitive ? 'How often to save automatically' : 'Eyes-closed auto-checkpoint interval'}
                />
              </div>

              <ActionToggleButton
                active={showLedger}
                onClick={() => setShowLedger(v => !v)}
                icon={<List size={12} />}
                label={isIntuitive ? `History (${records.length})` : `Ledger (${records.length})`}
                accent="cyan"
                isDarkMode={isDarkMode}
              />
            </>
          }
        />

        {/* Compact Context Tag & Note Capture Row */}
        <div
          className={`flex flex-wrap items-center gap-2 px-3 py-2 rounded-lg border ${
            isDarkMode
              ? 'bg-slate-900/45 border-slate-800/80'
              : 'bg-slate-50/90 border-slate-200'
          }`}
        >
          <span className="text-[11px] text-slate-400 whitespace-nowrap shrink-0">{isIntuitive ? 'Label' : 'Tag'}</span>
          <div className="flex flex-wrap items-center gap-1">
            {SESSION_CONTEXT_TAGS.map(tag => {
              const active = selectedTag === tag;
              return (
                <button
                  key={tag}
                  type="button"
                  onClick={() => setSelectedTag(prev => (prev === tag ? undefined : tag))}
                  className={`px-2 py-0.5 rounded text-[11px] transition-colors whitespace-nowrap shrink-0 border ${
                    active
                      ? isDarkMode
                        ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/45'
                        : 'bg-emerald-50 text-emerald-800 border-emerald-300'
                      : isDarkMode
                        ? 'border-slate-800 text-slate-400 hover:text-slate-200 hover:border-slate-700'
                        : 'border-slate-200 text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tag}
                </button>
              );
            })}
          </div>
          <input
            type="text"
            value={draftNote}
            onChange={e => setDraftNote(e.target.value)}
            onKeyDown={e => {
              if (e.key === 'Enter') recordSnapshotInternal('manual');
            }}
            maxLength={140}
            placeholder={isIntuitive ? 'Add a note if you like (e.g. after a walk, quiet room)…' : 'Optional session note (e.g. post-walk, quiet room)...'}
            className={`flex-1 min-w-[180px] h-7 px-2.5 rounded-md border text-xs bg-transparent outline-none transition-colors ${
              isDarkMode
                ? 'border-slate-800 text-slate-200 placeholder:text-slate-500 focus:border-emerald-500/50'
                : 'border-slate-200 text-slate-800 placeholder:text-slate-400 focus:border-emerald-500'
            }`}
          />
        </div>

        {statusMessage && (
          <div
            className={`text-[11px] font-mono rounded-lg px-3 py-1.5 border ${
              isDarkMode
                ? 'text-emerald-300 bg-emerald-950/30 border-emerald-500/30'
                : 'text-emerald-800 bg-emerald-50 border-emerald-200'
            }`}
          >
            {statusMessage}
          </div>
        )}

        {/* Layer 3: Interactive 3-View CanvasStage Observatory */}
        <div
          className={`rounded-xl border overflow-hidden ${
            isDarkMode ? 'bg-[#060911] border-slate-800/80' : 'bg-slate-50 border-slate-200'
          }`}
        >
          {/* Stage Header Controls */}
          <div
            className={`flex flex-wrap items-center justify-between gap-2 px-3 py-2 border-b ${
              isDarkMode ? 'border-slate-800/70' : 'border-slate-200'
            }`}
          >
            <ActionSegmentedControl<StageView>
              options={[
                { value: 'TREND', label: isIntuitive ? 'Progress Curve' : 'Longitudinal Trend' },
                { value: 'CIRCADIAN', label: isIntuitive ? 'Time of Day' : 'Circadian 24h' },
                { value: 'CADENCE', label: isIntuitive ? 'Best Pace Map' : 'Cadence Landscape' }
              ]}
              value={stageView}
              onChange={setStageView}
              accent="emerald"
              isDarkMode={isDarkMode}
              ariaLabel={isIntuitive ? 'Which chart to show' : 'Coherence memory chart view'}
            />

            {stageView === 'TREND' ? (
              <ActionSegmentedControl<'ALL' | CircadianBucket>
                options={BUCKET_FILTERS}
                value={filterBucket}
                onChange={setFilterBucket}
                accent="cyan"
                isDarkMode={isDarkMode}
                ariaLabel={isIntuitive ? 'Show only one time of day' : 'Filter trend by circadian window'}
              />
            ) : (
              <span className="text-[11px] font-mono text-slate-400 whitespace-nowrap">
                {stageView === 'CIRCADIAN'
                  ? `${isIntuitive ? 'Now' : 'Active'}: ${currentBucketLabel} (${CIRCADIAN_BUCKET_META[currentBucket].hoursLabel})`
                  : isIntuitive
                    ? `How sure: ${recommendation.confidence.toLowerCase()} · tap a bar to use it`
                    : `Confidence: ${recommendation.confidence.toLowerCase()} · Click bin to apply`}
              </span>
            )}
          </div>

          {/* High-DPI Interactive Canvas */}
          <div
            className={`w-full h-56 sm:h-60 relative ${
              stageView === 'CADENCE' ? 'cursor-pointer' : 'cursor-crosshair'
            }`}
            onPointerMove={handleStagePointerMove}
            onPointerLeave={handleStagePointerLeave}
            onClick={handleStageClick}
          >
            <CanvasStage
              onDraw={drawStage}
              mode="continuous"
              maxFps={24}
              isMinimized={isMinimized}
              isPowered={isPowered}
              ariaLabel={isIntuitive ? 'Chart of your saved calm levels over time' : 'Adaptive coherence memory longitudinal and circadian baseline chart'}
            />
          </div>
        </div>

        {/* Layer 4: 4 Precision Telemetry Readouts */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5">
          <MetricReadout
            label={isIntuitive ? `vs. ${currentBucketLabel} Normal` : `${currentBucketLabel} Z-Score`}
            value={isIntuitive ? (personalZ.coherenceZ === null ? '--' : personalZ.coherenceZ >= 0.5 ? 'Calmer' : personalZ.coherenceZ <= -0.5 ? 'Less calm' : 'Usual') : zScoreDisplay}
            unit={isIntuitive ? undefined : 'σ'}
            sublabel={
              currentBucketStats.count >= 2
                ? isIntuitive
                  ? `your usual is ${currentBucketStats.meanCoherence}% calm`
                  : `Mean ${currentBucketStats.meanCoherence}% · RMSSD ${personalZ.rmssdZ !== null ? `${personalZ.rmssdZ >= 0 ? '+' : ''}${personalZ.rmssdZ.toFixed(1)}σ` : '--'}`
                : isIntuitive ? 'Save 2 at this time of day first' : 'Need ≥2 in window'
            }
            tooltip={isIntuitive ? 'Compares how calm you are now with your own usual for this time of day.' : 'How many standard deviations your current coherence sits above or below your own baseline for this time of day.'}
            accentColor={
              personalZ.coherenceZ !== null && personalZ.coherenceZ >= 0.5 ? '#10b981' : '#06b6d4'
            }
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={isIntuitive ? 'Best Breathing Pace' : 'Optimal Cadence'}
            value={recommendation.recommendedCadenceBpm.toFixed(1)}
            unit={isIntuitive ? 'breaths/min' : 'BPM'}
            sublabel={`${recommendation.recommendedInhaleSec}s in / ${recommendation.recommendedExhaleSec}s out`}
            tooltip={isIntuitive ? 'The breathing pace that has made you calmest, learned from what you have saved.' : 'Personal resonance breathing rate learned from your recorded sessions using recency-weighted coherence + syntropy reward.'}
            accentColor="#f59e0b"
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={momentumLabel.label}
            value={momentumLabel.value}
            unit={momentumLabel.unit}
            sublabel={momentumLabel.sub}
            accentColor={momentumLabel.color}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={isIntuitive ? 'Saved' : 'Stored Ledger'}
            value={records.length}
            unit={isIntuitive ? undefined : 'runs'}
            sublabel={
              autoIntervalMin > 0
                ? `${isIntuitive ? 'Next auto-save in' : 'Auto-log in'} ${formatCountdown(autoRemainingSec)}`
                : isIntuitive ? 'Kept only on this device' : '100% private local'
            }
            isDarkMode={isDarkMode}
          />
        </div>

        {/* Expandable Session Ledger */}
        {showLedger && (
          <div
            className={`rounded-xl border overflow-hidden ${
              isDarkMode ? 'bg-[#070a11] border-slate-800/80' : 'bg-white border-slate-200'
            }`}
          >
            <div
              className={`flex flex-wrap items-center justify-between gap-2 px-3 py-2 border-b text-xs ${
                isDarkMode ? 'border-slate-800/70 text-slate-300' : 'border-slate-200 text-slate-700'
              }`}
            >
              <span className="font-medium">
                {isIntuitive ? 'History' : 'Session Ledger'} · {filteredLedgerNewest.length}{' '}
                {filterBucket === 'ALL'
                  ? 'total'
                  : CIRCADIAN_BUCKET_META[filterBucket].label.toLowerCase()}
              </span>
              <button
                type="button"
                onClick={() => setShowLedger(false)}
                className="inline-flex items-center gap-1 text-[11px] text-slate-400 hover:text-slate-200"
              >
                <span>Hide</span>
                <ChevronUp size={13} />
              </button>
            </div>

            {filteredLedgerNewest.length === 0 ? (
              <div className="px-3 py-6 text-center text-xs text-slate-400 font-mono">
                {isIntuitive ? 'Nothing saved at this time of day yet.' : 'No snapshots recorded in this window yet.'}
              </div>
            ) : (
              <div className="max-h-64 overflow-y-auto divide-y divide-slate-800/60">
                {filteredLedgerNewest.slice(0, 50).map(rec => {
                  const isEditing = editingId === rec.id;
                  return (
                    <div
                      key={rec.id}
                      className={`px-3 py-2 flex flex-col gap-1.5 text-xs ${
                        isDarkMode ? 'hover:bg-slate-900/50' : 'hover:bg-slate-50'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono tabular-nums">
                          <span className={isDarkMode ? 'text-slate-200' : 'text-slate-800'}>
                            {formatShortDateTime(rec.timestamp)}
                          </span>
                          <span className="text-slate-500" aria-hidden="true">·</span>
                          <span className="text-slate-400">
                            {CIRCADIAN_BUCKET_META[rec.circadianBucket].shortLabel}
                          </span>
                          {rec.tag && (
                            <>
                              <span className="text-slate-500" aria-hidden="true">·</span>
                              <span className="text-emerald-400">{rec.tag}</span>
                            </>
                          )}
                          {rec.captureMode === 'settled' && (
                            <>
                              <span className="text-slate-500" aria-hidden="true">·</span>
                              <span className="text-slate-500">{isIntuitive ? 'smoothed' : '15s avg'}</span>
                            </>
                          )}
                        </div>

                        <div className="flex items-center gap-3 font-mono tabular-nums">
                          <span className="text-emerald-400 font-semibold">
                            {Math.round(rec.coherenceScore)}%
                          </span>
                          <span className="text-cyan-400">{rec.rmssd.toFixed(0)}ms</span>
                          <span className="text-slate-400">{Math.round(rec.bpm)} HR</span>
                          <span className="text-amber-400">{rec.breathCadenceBpm.toFixed(1)} br/m</span>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingId(rec.id);
                              setEditingNoteText(rec.note || '');
                            }}
                            className="p-1 text-slate-400 hover:text-slate-200 transition-colors"
                            title="Edit note"
                          >
                            <Edit3 size={12} />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteRow(rec.id)}
                            className="p-1 text-slate-500 hover:text-rose-400 transition-colors"
                            title="Delete snapshot"
                          >
                            <Trash2 size={12} />
                          </button>
                        </div>
                      </div>

                      {isEditing ? (
                        <div className="flex items-center gap-1.5">
                          <input
                            type="text"
                            value={editingNoteText}
                            onChange={e => setEditingNoteText(e.target.value)}
                            onKeyDown={e => {
                              if (e.key === 'Enter') handleSaveEditedNote(rec.id);
                              if (e.key === 'Escape') setEditingId(null);
                            }}
                            maxLength={200}
                            autoFocus
                            placeholder="Add note..."
                            className={`flex-1 h-7 px-2 rounded border text-xs bg-transparent outline-none ${
                              isDarkMode
                                ? 'border-slate-700 text-slate-200'
                                : 'border-slate-300 text-slate-800'
                            }`}
                          />
                          <button
                            type="button"
                            onClick={() => handleSaveEditedNote(rec.id)}
                            className="h-7 px-2 rounded bg-emerald-500/20 text-emerald-300 hover:bg-emerald-500/30 text-[11px] inline-flex items-center gap-1"
                          >
                            <Check size={12} />
                            <span>Save</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingId(null)}
                            className="h-7 px-2 rounded border border-slate-700 text-slate-400 hover:text-slate-200 text-[11px] inline-flex items-center"
                          >
                            <X size={12} />
                          </button>
                        </div>
                      ) : (
                        rec.note && (
                          <div className="text-[11px] text-slate-400 leading-snug">{rec.note}</div>
                        )
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Data Portability & Safe Clear Strip */}
        <div
          className={`flex flex-wrap items-center justify-between gap-2 pt-2.5 border-t ${
            isDarkMode ? 'border-slate-800/70' : 'border-slate-200'
          }`}
        >
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={handleExportPngCard}
              className={`h-7 px-2.5 inline-flex items-center gap-1.5 rounded-md border text-[11px] font-mono transition-colors whitespace-nowrap shrink-0 ${
                isDarkMode
                  ? 'border-cyan-500/35 bg-cyan-500/10 text-cyan-300 hover:bg-cyan-500/20'
                  : 'border-cyan-300 bg-cyan-50 text-cyan-800 hover:bg-cyan-100'
              }`}
              title={isIntuitive ? 'Save a picture summary you can share' : 'Download a shareable 1200×675 PNG Session Summary Card'}
            >
              <ImageDown size={12} />
              <span>{isIntuitive ? 'Picture' : 'PNG Card'}</span>
            </button>
            <button
              type="button"
              onClick={handleExportCsv}
              disabled={records.length === 0}
              className={`h-7 px-2.5 inline-flex items-center gap-1.5 rounded-md border text-[11px] font-mono whitespace-nowrap shrink-0 transition-colors ${
                isDarkMode
                  ? 'border-slate-800 text-slate-300 hover:text-white hover:border-slate-700'
                  : 'border-slate-300 text-slate-700 hover:text-slate-900'
              } disabled:opacity-40`}
            >
              <FileSpreadsheet size={12} />
              <span>CSV</span>
            </button>
            <button
              type="button"
              onClick={handleExportJson}
              disabled={records.length === 0}
              className={`h-7 px-2.5 inline-flex items-center gap-1.5 rounded-md border text-[11px] font-mono whitespace-nowrap shrink-0 transition-colors ${
                isDarkMode
                  ? 'border-slate-800 text-slate-300 hover:text-white hover:border-slate-700'
                  : 'border-slate-300 text-slate-700 hover:text-slate-900'
              } disabled:opacity-40`}
            >
              <Download size={12} />
              <span>JSON</span>
            </button>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className={`h-7 px-2.5 inline-flex items-center gap-1.5 rounded-md border text-[11px] font-mono whitespace-nowrap shrink-0 transition-colors ${
                isDarkMode
                  ? 'border-slate-800 text-slate-300 hover:text-white hover:border-slate-700'
                  : 'border-slate-300 text-slate-700 hover:text-slate-900'
              }`}
            >
              <Upload size={12} />
              <span>Import</span>
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="application/json"
              onChange={handleImportJson}
              className="hidden"
            />
          </div>

          <div className="flex items-center gap-1.5">
            {!showLedger && records.length > 0 && (
              <button
                type="button"
                onClick={() => setShowLedger(true)}
                className="h-7 px-2 inline-flex items-center gap-1 text-[11px] text-slate-400 hover:text-slate-200 whitespace-nowrap"
              >
                <span>Browse rows</span>
                <ChevronDown size={12} />
              </button>
            )}

            {records.length > 0 &&
              (confirmClear ? (
                <div className="inline-flex items-center gap-1">
                  <button
                    type="button"
                    onClick={handleConfirmClearAll}
                    className="h-7 px-2.5 inline-flex items-center gap-1 rounded-md bg-rose-600 hover:bg-rose-500 text-white text-[11px] font-mono whitespace-nowrap"
                  >
                    <Trash2 size={11} />
                    <span>{isIntuitive ? `Yes, delete all ${records.length}` : `Confirm Clear (${records.length})`}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmClear(false)}
                    className={`h-7 px-2 rounded-md border text-[11px] font-mono ${
                      isDarkMode
                        ? 'border-slate-700 text-slate-300 hover:text-white'
                        : 'border-slate-300 text-slate-700'
                    }`}
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmClear(true)}
                  className="h-7 px-2 inline-flex items-center gap-1 rounded-md border border-rose-500/30 text-rose-400 hover:bg-rose-500/10 text-[11px] font-mono whitespace-nowrap"
                  title="Clear local coherence history"
                >
                  <Trash2 size={12} />
                  <span>Clear</span>
                </button>
              ))}
          </div>
        </div>

        <DualLensPanel
          classicalTitle="Circadian HRV Chronobiology & On-Device Contextual Optimization"
          classicalBody="Human vagal tone and baroreflex sensitivity follow pronounced 24-hour circadian rhythms. Comparing live RMSSD and coherence against your own time-of-day baseline z-score eliminates false alarms from normal diurnal variation, while recency-weighted cadence optimization with Bayesian shrinkage learns your exact personal resonance frequency."
          classicalFormula="Z_circadian = (C_live − μ_bucket) / σ_bucket · R_bin = (Σ w_i·(0.65·Coh + 0.35·Syn) + 0.8·μ_global) / (Σ w_i + 0.8)"
          frontierTitle="Adaptive Biofeedback Memory & Personalized Tuning"
          frontierBody="Echoing Burleson & Schwartz's emphasis on circadian autonomic flexibility and Zohuri's adaptive feedback paradigm, keeping a private on-device resonance memory allows your breathing pacer and acoustic tuning to adapt continuously to your nervous system without external servers."
          frontierCitation="Burleson & Schwartz (2005) Circadian Flexibility · Zohuri (2025) Adaptive Biofeedback"
          isDarkMode={isDarkMode}
        />
      </div>
    </ModuleWrapper>
  );
};
