import React, { useMemo, useRef, useState } from 'react';
import { Brain, Save, Download, Upload, Trash2, Sparkles, ImageDown } from 'lucide-react';
import {
  ResponsiveContainer,
  LineChart,
  Line,
  XAxis,
  YAxis,
  Tooltip
} from 'recharts';
import { ModuleWrapper } from '../ModuleWrapper';
import { DualLensPanel, MetricReadout } from '../shared/DualLensCard';
import {
  appendCoherenceSession,
  CircadianBucket,
  CoherenceSessionRecord,
  computeCircadianBaselines,
  computeOptimalResonance,
  getCircadianBucket,
  loadCoherenceSessions,
  saveCoherenceSessions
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

const BUCKET_FILTERS: ('ALL' | CircadianBucket)[] = ['ALL', 'MORNING', 'AFTERNOON', 'EVENING', 'NIGHT'];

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
  theme,
  isDarkMode = true
}) => {
  const [records, setRecords] = useState<CoherenceSessionRecord[]>(() => loadCoherenceSessions());
  const [filterBucket, setFilterBucket] = useState<'ALL' | CircadianBucket>('ALL');
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const currentBucket = getCircadianBucket();
  const baselines = useMemo(() => computeCircadianBaselines(records), [records]);
  const recommendation = useMemo(() => computeOptimalResonance(records), [records]);

  const currentBucketStats = baselines[currentBucket];
  const personalZScore = useMemo(() => {
    if (currentBucketStats.count < 2) return null;
    return +((coherenceScore - currentBucketStats.meanCoherence) / Math.max(4, currentBucketStats.sdCoherence)).toFixed(2);
  }, [coherenceScore, currentBucketStats]);

  const filteredRecords = useMemo(() => {
    const list = filterBucket === 'ALL' ? records : records.filter(r => r.circadianBucket === filterBucket);
    return list.slice(0, 30).reverse().map((r, i) => ({
      idx: i + 1,
      time: new Date(r.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      coherence: Math.round(r.coherenceScore),
      rmssd: Math.round(r.rmssd),
      syntropy: Math.round(r.syntropyIndex)
    }));
  }, [records, filterBucket]);

  const handleRecordSnapshot = () => {
    const updated = appendCoherenceSession({
      bpm: Math.round(bpm || 0),
      rmssd: +(rmssd || 0).toFixed(1),
      coherenceScore: Math.round(coherenceScore || 0),
      syntropyIndex: Math.round(syntropyIndex || 0),
      breathCadenceBpm: +(currentCadenceBpm || 6.0).toFixed(1)
    });
    setRecords(updated);
    setStatusMessage(`Saved ${currentBucket.toLowerCase()} snapshot (${updated.length} total stored locally).`);
    sensoryCueEngine.playChime('lock', { freqHz: 440 });
    const zPart =
      personalZScore !== null
        ? `, z score ${personalZScore >= 0 ? 'plus' : 'minus'} ${Math.abs(personalZScore).toFixed(1)} versus your ${currentBucket.toLowerCase()} baseline`
        : '';
    sensoryCueEngine.speak(`Snapshot saved. Coherence ${Math.round(coherenceScore)} percent${zPart}.`, {
      interrupt: true
    });
  };

  const handleExportJson = () => {
    const blob = new Blob([JSON.stringify({ version: 1, exportedAt: new Date().toISOString(), records }, null, 2)], {
      type: 'application/json'
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `heart-coherence-memory-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setStatusMessage(`Exported ${records.length} session records to JSON.`);
  };

  const handleExportPngCard = () => {
    const filename = exportSessionSummaryPng({
      bpm,
      rmssd,
      coherenceScore,
      syntropyIndex,
      optimalCadenceBpm: recommendation.recommendedCadenceBpm,
      circadianBucket: currentBucket,
      personalZScore,
      sourceLabel: 'Live Cardiac Session Telemetry',
      records
    });
    if (filename) {
      setStatusMessage(`Saved visual PNG session summary card (${filename}).`);
      sensoryCueEngine.playChime('crystal', { freqHz: 528 });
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

        const validBuckets = new Set<CircadianBucket>(['MORNING', 'AFTERNOON', 'EVENING', 'NIGHT']);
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
          sanitized.push({
            id: typeof item.id === 'string' && item.id.trim() ? item.id.slice(0, 64) : `imp-${ts}-${i}`,
            timestamp: Math.round(ts),
            circadianBucket: bucket,
            bpm: Math.round(clampNum(item.bpm, 30, 220, 65)),
            rmssd: +clampNum(item.rmssd, 0, 350, 40).toFixed(1),
            coherenceScore: Math.round(clampNum(item.coherenceScore, 0, 100, 50)),
            syntropyIndex: Math.round(clampNum(item.syntropyIndex, 0, 100, 50)),
            breathCadenceBpm: +clampNum(item.breathCadenceBpm, 3.0, 14.0, 6.0).toFixed(1),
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
        setRecords(merged);
        setStatusMessage(`Imported ${sanitized.length} validated record${sanitized.length === 1 ? '' : 's'} into local memory.`);
      } catch {
        setStatusMessage('Failed to parse JSON archive.');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleClear = () => {
    saveCoherenceSessions([]);
    setRecords([]);
    setStatusMessage('Cleared local coherence memory.');
  };

  const handleApplyRecommendation = () => {
    onApplyRecommendedCadence(
      recommendation.recommendedCadenceBpm,
      recommendation.recommendedInhaleSec,
      recommendation.recommendedExhaleSec
    );
    setStatusMessage(
      `Applied ${recommendation.recommendedCadenceBpm.toFixed(1)} BPM (${recommendation.recommendedInhaleSec}s in / ${recommendation.recommendedExhaleSec}s out) to Breath Pacer.`
    );
    sensoryCueEngine.playChime('crystal', { freqHz: 528 });
    sensoryCueEngine.speak(
      `Applied learned cadence of ${recommendation.recommendedCadenceBpm.toFixed(1)} breaths per minute.`,
      { interrupt: true }
    );
  };

  return (
    <ModuleWrapper
      id={id}
      index={index}
      title="Adaptive Coherence Memory & Circadian Baseline"
      subtitle={`Private Local Storage · ${records.length} Stored Snapshots · Window: ${currentBucket}`}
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
      theme={theme}
    >
      <div className="flex flex-col gap-4">
        {/* Action Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleRecordSnapshot}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs transition-colors whitespace-nowrap shrink-0"
            >
              <Save size={13} />
              <span>Record Snapshot</span>
            </button>

            <button
              type="button"
              onClick={handleApplyRecommendation}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                isDarkMode
                  ? 'bg-amber-500/15 text-amber-300 border-amber-500/40 hover:bg-amber-500/25'
                  : 'bg-amber-50 text-amber-800 border-amber-300 hover:bg-amber-100'
              }`}
            >
              <Sparkles size={13} />
              <span>Apply {recommendation.recommendedCadenceBpm.toFixed(1)} BPM</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={handleExportPngCard}
              className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border text-[11px] font-mono transition-colors whitespace-nowrap shrink-0 ${
                isDarkMode
                  ? 'border-cyan-500/35 bg-cyan-500/10 text-cyan-300 hover:bg-cyan-500/20'
                  : 'border-cyan-300 bg-cyan-50 text-cyan-800 hover:bg-cyan-100'
              }`}
              title="Download a shareable 1200×675 PNG Session Summary Card"
            >
              <ImageDown size={12} />
              <span>PNG Card</span>
            </button>
            <button
              type="button"
              onClick={handleExportJson}
              disabled={records.length === 0}
              className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border text-[11px] font-mono whitespace-nowrap shrink-0 ${
                isDarkMode
                  ? 'border-slate-800 text-slate-300 hover:text-white'
                  : 'border-slate-300 text-slate-700 hover:text-slate-900'
              } disabled:opacity-40`}
            >
              <Download size={12} />
              <span>JSON</span>
            </button>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border text-[11px] font-mono whitespace-nowrap shrink-0 ${
                isDarkMode
                  ? 'border-slate-800 text-slate-300 hover:text-white'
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
            {records.length > 0 && (
              <button
                type="button"
                onClick={handleClear}
                className="inline-flex items-center gap-1 px-2 py-1.5 rounded-md border border-rose-500/30 text-rose-400 hover:bg-rose-500/10 text-[11px] font-mono"
                title="Clear local coherence history"
              >
                <Trash2 size={12} />
              </button>
            )}
          </div>
        </div>

        {statusMessage && (
          <div className="text-[11px] font-mono text-emerald-400 bg-emerald-950/25 border border-emerald-500/30 rounded-lg px-3 py-1.5">
            {statusMessage}
          </div>
        )}

        {/* Circadian Bucket Filter & Trend Plot */}
        <div
          className={`p-3.5 rounded-xl border ${
            isDarkMode ? 'bg-[#070a11] border-slate-800/80' : 'bg-slate-50 border-slate-200'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <span className="text-[11px] font-mono text-slate-400">
              Personal Longitudinal Trend (Coherence % & RMSSD ms)
            </span>
            <div className="flex flex-wrap items-center gap-1">
              {BUCKET_FILTERS.map(b => (
                <button
                  key={b}
                  type="button"
                  onClick={() => setFilterBucket(b)}
                  className={`px-2 py-0.5 rounded text-[10px] font-mono border ${
                    filterBucket === b
                      ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                      : isDarkMode
                        ? 'border-slate-800 text-slate-400 hover:text-slate-200'
                        : 'border-slate-200 text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {b}
                </button>
              ))}
            </div>
          </div>

          <div className="w-full h-44">
            {filteredRecords.length >= 2 ? (
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={filteredRecords} margin={{ top: 6, right: 12, left: -16, bottom: 0 }}>
                  <XAxis dataKey="time" stroke={isDarkMode ? '#64748b' : '#475569'} fontSize={10} />
                  <YAxis stroke={isDarkMode ? '#64748b' : '#475569'} fontSize={10} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: isDarkMode ? '#0f172a' : '#ffffff',
                      borderColor: isDarkMode ? '#334155' : '#cbd5e1',
                      fontSize: '11px',
                      fontFamily: 'JetBrains Mono, monospace'
                    }}
                  />
                  <Line type="monotone" dataKey="coherence" name="Coherence %" stroke="#10b981" strokeWidth={2} dot={{ r: 2.5 }} isAnimationActive={false} />
                  <Line type="monotone" dataKey="rmssd" name="RMSSD ms" stroke="#06b6d4" strokeWidth={1.75} dot={false} isAnimationActive={false} />
                  <Line type="monotone" dataKey="syntropy" name="Syntropy" stroke="#f59e0b" strokeWidth={1.5} strokeDasharray="3 3" dot={false} isAnimationActive={false} />
                </LineChart>
              </ResponsiveContainer>
            ) : (
              <div className="w-full h-full flex flex-col items-center justify-center text-center gap-1">
                <p className="text-xs font-mono text-slate-400">
                  Click Record Snapshot across 2+ sessions to chart your circadian coherence curve.
                </p>
              </div>
            )}
          </div>
        </div>

        {/* Readouts */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5">
          <MetricReadout
            label={`${currentBucket} Z-Score`}
            value={personalZScore !== null ? `${personalZScore >= 0 ? '+' : ''}${personalZScore.toFixed(2)}` : '--'}
            unit="σ"
            sublabel={currentBucketStats.count >= 2 ? `Mean ${currentBucketStats.meanCoherence}%` : 'Need ≥2 in window'}
            accentColor={personalZScore !== null && personalZScore >= 0.5 ? '#10b981' : '#06b6d4'}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label="Optimal Cadence"
            value={recommendation.recommendedCadenceBpm.toFixed(1)}
            unit="BPM"
            sublabel={`${recommendation.recommendedInhaleSec}s in / ${recommendation.recommendedExhaleSec}s out`}
            accentColor="#f59e0b"
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label="Peak Window"
            value={recommendation.bestCircadianWindow || '--'}
            sublabel="Highest mean coherence"
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label="Stored Ledger"
            value={records.length}
            unit="runs"
            sublabel="100% private local"
            isDarkMode={isDarkMode}
          />
        </div>

        {/* Recommendation Summary Strip */}
        <div
          className={`px-3.5 py-2.5 rounded-lg border text-xs leading-relaxed ${
            isDarkMode
              ? 'bg-slate-900/50 border-slate-800/80 text-slate-300'
              : 'bg-slate-50 border-slate-200 text-slate-700'
          }`}
        >
          {recommendation.rationale}
        </div>

        <DualLensPanel
          classicalTitle="Circadian HRV Chronobiology & On-Device Contextual Optimization"
          classicalBody="Human vagal tone and baroreflex sensitivity follow pronounced 24-hour circadian rhythms. Comparing live RMSSD and coherence against your own time-of-day baseline z-score eliminates false alarms from normal diurnal variation, while recency-weighted cadence optimization learns your exact personal resonance frequency."
          classicalFormula="Z_circadian = (C_live − μ_bucket) / σ_bucket · Score = 0.65·Coh + 0.35·Syntropy"
          frontierTitle="Adaptive Biofeedback Memory & Personalized Tuning"
          frontierBody="Echoing Burleson & Schwartz's emphasis on circadian autonomic flexibility and Zohuri's adaptive feedback paradigm, keeping a private on-device resonance memory allows your breathing pacer and acoustic tuning to adapt continuously to your nervous system without external servers."
          frontierCitation="Burleson & Schwartz (2005) Circadian Flexibility · Zohuri (2025) Adaptive Biofeedback"
          isDarkMode={isDarkMode}
        />
      </div>
    </ModuleWrapper>
  );
};
