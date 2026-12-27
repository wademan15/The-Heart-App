import React from 'react';
import {
  AlertTriangle,
  Bell,
  BellOff,
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  Download,
  Edit3,
  FileSpreadsheet,
  ImageDown,
  Link2,
  List,
  RefreshCw,
  Save,
  Sparkles,
  Square,
  Trash2,
  Upload,
  Wind,
  X
} from 'lucide-react';
import {
  CIRCADIAN_BUCKET_META,
  SESSION_CONTEXT_TAGS,
  type CircadianBucket,
  type CoherenceSessionRecord,
  type SessionContextTag
} from '../../../services/coherenceMemory';
import { CanvasStage, type CanvasDrawContext } from '../../shared/CanvasStage';
import {
  DualLensPanel,
  MetricReadout,
  type MetricProvenance,
  type ScienceLens
} from '../../shared/DualLensCard';
import {
  ActionSegmentedControl,
  ActionToggleButton,
  ModuleActionStrip
} from '../../shared/ModuleTemplatePrimitives';

type StageView = 'TREND' | 'CIRCADIAN' | 'CADENCE';
type AutoIntervalMin = 0 | 3 | 5 | 10;

export interface CoherenceMemoryEmpiricalBentoProps {
  isDarkMode: boolean;
  isHidden: boolean;
  isPowered: boolean;
  isIntuitive: boolean;
  isSimulating: boolean;
  isConnected: boolean;
  lens: ScienceLens;
  copy: any;
  guard: {
    canPersistSnapshot: boolean;
    canSyncResonanceProfile: boolean;
    signalNoisy: boolean;
  };
  artifactPct: number;
  records: CoherenceSessionRecord[];
  filteredLedgerNewest: CoherenceSessionRecord[];
  currentBucketLabel: string;
  currentBucket: CircadianBucket;
  stageView: StageView;
  setStageView: (v: StageView) => void;
  filterBucket: 'ALL' | CircadianBucket;
  setFilterBucket: (b: 'ALL' | CircadianBucket) => void;
  captureSettled: boolean;
  setCaptureSettled: React.Dispatch<React.SetStateAction<boolean>>;
  settledToggleLabel: string;
  recordDisabledTitle?: string;
  guidance: {
    actionCadenceBpm: number;
    inhaleSec: number;
    exhaleSec: number;
    verifiedCadenceBpm: number | null;
    canOfferProfileSync: boolean;
    source: string;
    profileRateBpm: number | null;
    profileSourceLabel: string | null;
  };
  recommendation: { confidence: 'LOW' | 'BUILDING' | 'HIGH' };
  audioCuesEnabled: boolean;
  masterMuted: boolean;
  pacerActive: boolean;
  activePacedCadenceBpm: number | null;
  hasStopPacer: boolean;
  onOpenBreathPacer?: () => void;
  autoIntervalMin: AutoIntervalMin;
  setAutoIntervalMin: (m: AutoIntervalMin) => void;
  autoRemainingSec: number;
  showLedger: boolean;
  setShowLedger: React.Dispatch<React.SetStateAction<boolean>>;
  selectedTag: SessionContextTag | undefined;
  setSelectedTag: React.Dispatch<React.SetStateAction<SessionContextTag | undefined>>;
  draftNote: string;
  setDraftNote: (v: string) => void;
  statusMessage: string | null;
  inspectorText: string;
  personalZ: { coherenceZ: number | null; rmssdZ: number | null };
  zScoreDisplay: string;
  zCardSublabel: string;
  zProvenance: MetricProvenance;
  cadenceCardSublabel: string;
  cadenceProvenance: MetricProvenance;
  momentumLabel: { label: string; value: string; unit?: string; sub: string; color: string };
  momentumProvenance: MetricProvenance;
  ledgerProvenance: MetricProvenance;
  archiveHighlights: { bestCoherence: number | null; pacedRuns: number };
  editingId: string | null;
  setEditingId: (id: string | null) => void;
  editingNoteText: string;
  setEditingNoteText: (v: string) => void;
  confirmClear: boolean;
  setConfirmClear: (v: boolean) => void;
  fileInputRef: React.RefObject<HTMLInputElement | null>;
  BUCKET_FILTERS: Array<{ value: 'ALL' | CircadianBucket; label: string }>;
  AUTO_INTERVAL_OPTIONS: Array<{ value: AutoIntervalMin; label: string }>;
  confidenceLabel: (c: 'LOW' | 'BUILDING' | 'HIGH', l: ScienceLens) => string;
  formatCountdown: (sec: number) => string;
  formatShortDateTime: (ts: number) => string;
  recordSnapshotInternal: (mode: 'manual' | 'auto') => void;
  handleApplyCadence: (c: number, inh: number, exh: number) => void;
  handleSyncToResonanceProfile: () => void;
  handleToggleAudioCues: () => void;
  handleStopLinkedPacer: () => void;
  handleStagePointerMove: (e: React.PointerEvent<HTMLDivElement>) => void;
  handleStagePointerLeave: () => void;
  handleStageClick: (e: React.MouseEvent<HTMLDivElement>) => void;
  handleDeleteRow: (id: string) => void;
  handleSaveEditedNote: (id: string) => void;
  handleExportPngCard: () => void;
  handleExportCsv: () => void;
  handleExportJson: () => void;
  handleImportJson: (e: React.ChangeEvent<HTMLInputElement>) => void;
  handleConfirmClearAll: () => void;
  drawStage: (ctx: CanvasDrawContext) => void;
}

export const CoherenceMemoryEmpiricalBento: React.FC<CoherenceMemoryEmpiricalBentoProps> = ({
  isDarkMode,
  isHidden,
  isPowered,
  isIntuitive,
  isSimulating,
  isConnected,
  lens,
  copy,
  guard,
  artifactPct,
  records,
  filteredLedgerNewest,
  currentBucketLabel,
  currentBucket,
  stageView,
  setStageView,
  filterBucket,
  setFilterBucket,
  captureSettled,
  setCaptureSettled,
  settledToggleLabel,
  recordDisabledTitle,
  guidance,
  recommendation,
  audioCuesEnabled,
  masterMuted,
  pacerActive,
  activePacedCadenceBpm,
  hasStopPacer,
  onOpenBreathPacer,
  autoIntervalMin,
  setAutoIntervalMin,
  autoRemainingSec,
  showLedger,
  setShowLedger,
  selectedTag,
  setSelectedTag,
  draftNote,
  setDraftNote,
  statusMessage,
  inspectorText,
  personalZ,
  zScoreDisplay,
  zCardSublabel,
  zProvenance,
  cadenceCardSublabel,
  cadenceProvenance,
  momentumLabel,
  momentumProvenance,
  ledgerProvenance,
  archiveHighlights,
  editingId,
  setEditingId,
  editingNoteText,
  setEditingNoteText,
  confirmClear,
  setConfirmClear,
  fileInputRef,
  BUCKET_FILTERS,
  AUTO_INTERVAL_OPTIONS,
  confidenceLabel,
  formatCountdown,
  formatShortDateTime,
  recordSnapshotInternal,
  handleApplyCadence,
  handleSyncToResonanceProfile,
  handleToggleAudioCues,
  handleStopLinkedPacer,
  handleStagePointerMove,
  handleStagePointerLeave,
  handleStageClick,
  handleDeleteRow,
  handleSaveEditedNote,
  handleExportPngCard,
  handleExportCsv,
  handleExportJson,
  handleImportJson,
  handleConfirmClearAll,
  drawStage
}) => {
  const onStopPacer = hasStopPacer;
  const dockedBreath = hasStopPacer ? { onToggleRun: true } : null;
  return (
      <div className="flex flex-col gap-3.5 min-w-0">
        {/* Simulation Protection Notice Banner */}
        {isSimulating && (
          <div
            className={`flex flex-wrap items-start gap-2 px-3 py-2 rounded-lg border text-xs leading-snug ${
              isDarkMode
                ? 'bg-amber-950/25 border-amber-500/35 text-amber-200'
                : 'bg-amber-50 border-amber-300 text-amber-900'
            }`}
          >
            <AlertTriangle size={14} className="shrink-0 mt-0.5 text-amber-700 dark:text-amber-500" />
            <div className="min-w-0 flex-1 break-words">
              <span className="font-semibold">{copy.simBannerTitle}:</span>{' '}
              <span className={isDarkMode ? 'text-amber-200/85' : 'text-amber-800'}>
                {copy.simBannerBody}
              </span>
            </div>
          </div>
        )}

        {/* SQI Protection Notice Banner (real hardware noisy epoch / >20% artifacts) */}
        {!isSimulating && isConnected && guard.signalNoisy && (
          <div
            className={`flex flex-wrap items-start gap-2 px-3 py-2 rounded-lg border text-xs leading-snug ${
              isDarkMode
                ? 'bg-rose-950/30 border-rose-500/40 text-rose-200'
                : 'bg-rose-50 border-rose-300 text-rose-900'
            }`}
          >
            <AlertTriangle size={14} className="shrink-0 mt-0.5 text-rose-700 dark:text-rose-500" />
            <div className="min-w-0 flex-1 break-words">
              <span className="font-semibold">{copy.sqiBannerTitle}:</span>{' '}
              <span className={isDarkMode ? 'text-rose-200/85' : 'text-rose-800'}>
                {copy.sqiBannerBody(artifactPct)}
              </span>
            </div>
          </div>
        )}

        {/* Layer 2: Primary Action Strip */}
        <ModuleActionStrip
          left={
            <>
              <button
                type="button"
                disabled={!guard.canPersistSnapshot}
                onClick={() => recordSnapshotInternal('manual')}
                title={recordDisabledTitle}
                className="h-8 sm:h-7 px-3 inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-emerald-500 text-slate-950 font-semibold text-xs transition-colors whitespace-nowrap shrink-0"
              >
                <Save size={13} />
                <span>{copy.recordBtn}</span>
              </button>

              <button
                type="button"
                onClick={() =>
                  handleApplyCadence(
                    guidance.actionCadenceBpm,
                    guidance.inhaleSec,
                    guidance.exhaleSec
                  )
                }
                className={`h-8 sm:h-7 px-2.5 inline-flex items-center gap-1.5 rounded-lg border text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                  isDarkMode
                    ? 'bg-amber-500/15 text-amber-300 border-amber-500/40 hover:bg-amber-500/25'
                    : 'bg-amber-50 text-amber-800 border-amber-300 hover:bg-amber-100'
                }`}
                title={
                  isIntuitive
                    ? `Use ${guidance.actionCadenceBpm.toFixed(1)} breaths a minute (${guidance.inhaleSec}s in, ${guidance.exhaleSec}s out) in Breath Studio`
                    : `Send ${guidance.actionCadenceBpm.toFixed(1)} BPM (${guidance.inhaleSec}s in / ${guidance.exhaleSec}s out) to Breath Pacer`
                }
              >
                <Sparkles size={12} />
                <span>
                  {guidance.verifiedCadenceBpm !== null ? copy.applyPrefix : copy.tryStarterPrefix}{' '}
                  {guidance.actionCadenceBpm.toFixed(1)} {copy.unitBpm}
                </span>
              </button>

              {guidance.canOfferProfileSync && (
                <button
                  type="button"
                  disabled={!guard.canSyncResonanceProfile}
                  onClick={handleSyncToResonanceProfile}
                  title={
                    guard.canSyncResonanceProfile
                      ? `Publish learned ${guidance.actionCadenceBpm.toFixed(1)} BPM to shared Personal RF profile`
                      : 'Requires live hardware connection (not simulation) and clean signal quality to update Personal RF profile'
                  }
                  className={`h-8 sm:h-7 px-2.5 inline-flex items-center gap-1.5 rounded-lg border text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 disabled:opacity-40 disabled:cursor-not-allowed ${
                    isDarkMode
                      ? 'bg-violet-500/15 text-violet-300 border-violet-500/40 hover:bg-violet-500/25'
                      : 'bg-violet-50 text-violet-800 border-violet-300 hover:bg-violet-100'
                  }`}
                >
                  <RefreshCw size={11} />
                  <span>{copy.syncRfBtn}</span>
                </button>
              )}

              <ActionToggleButton
                active={captureSettled}
                onClick={() => setCaptureSettled(v => !v)}
                label={settledToggleLabel}
                accent="emerald"
                isDarkMode={isDarkMode}
                title={
                  isIntuitive
                    ? 'Save a smoothed 15-second average, or just this exact moment'
                    : 'Toggle between 15-second rolling mean (smoother HRV) and single-tick instant snapshot'
                }
              />

              <ActionToggleButton
                active={audioCuesEnabled && !masterMuted}
                onClick={handleToggleAudioCues}
                icon={audioCuesEnabled && !masterMuted ? <Bell size={12} /> : <BellOff size={12} />}
                label={
                  masterMuted
                    ? 'App Muted'
                    : audioCuesEnabled
                      ? copy.chimeOn
                      : copy.chimeOff
                }
                accent="cyan"
                isDarkMode={isDarkMode}
                title={
                  masterMuted
                    ? 'Global app audio is muted'
                    : isIntuitive
                      ? 'Play a soft chime when something is saved (off by default)'
                      : 'Toggle soft confirmation chime when snapshots save (off by default)'
                }
              />
            </>
          }
          right={
            <>
              {pacerActive && activePacedCadenceBpm !== null && (
                <div
                  className={`inline-flex items-center gap-1.5 h-8 sm:h-7 px-2 rounded-lg border text-[11px] font-mono tabular-nums whitespace-nowrap shrink-0 ${
                    isDarkMode
                      ? 'border-cyan-500/35 bg-cyan-500/10 text-cyan-300'
                      : 'border-cyan-300 bg-cyan-50 text-cyan-800'
                  }`}
                >
                  <Wind size={11} className="shrink-0" />
                  <span>
                    {activePacedCadenceBpm.toFixed(1)} {isIntuitive ? 'br/m' : 'BPM'}
                  </span>
                  {(onStopPacer || dockedBreath?.onToggleRun) && (
                    <button
                      type="button"
                      onClick={handleStopLinkedPacer}
                      className={`ml-0.5 p-0.5 rounded transition-colors ${
                        isDarkMode
                          ? 'text-rose-300 hover:bg-rose-500/20'
                          : 'text-rose-700 hover:bg-rose-100'
                      }`}
                      title="Stop Breath Pacer"
                      aria-label="Stop Breath Pacer"
                    >
                      <Square size={9} fill="currentColor" />
                    </button>
                  )}
                </div>
              )}

              {onOpenBreathPacer && (
                <button
                  type="button"
                  onClick={onOpenBreathPacer}
                  className={`h-8 sm:h-7 px-2 inline-flex items-center gap-1 rounded-lg border text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                    isDarkMode
                      ? 'border-slate-800 bg-slate-900/70 text-slate-300 hover:text-white hover:border-slate-700'
                      : 'border-slate-200 bg-white text-slate-700 hover:text-slate-950 hover:border-slate-300'
                  }`}
                  title="Jump to unified Breath Pacer"
                >
                  <Link2 size={11} />
                  <span>{isIntuitive ? 'Breath Guide' : 'Pacer'}</span>
                </button>
              )}

              <div className="inline-flex items-center gap-1.5">
                <Clock
                  size={12}
                  className={`shrink-0 ${isDarkMode ? 'text-slate-400' : 'text-slate-600'}`}
                />
                <span
                  className={`text-[11px] whitespace-nowrap ${isDarkMode ? 'text-slate-400' : 'text-slate-600'}`}
                >
                  {copy.autoLabel}
                </span>
                <ActionSegmentedControl
                  options={AUTO_INTERVAL_OPTIONS}
                  value={autoIntervalMin}
                  onChange={setAutoIntervalMin}
                  accent="emerald"
                  isDarkMode={isDarkMode}
                  ariaLabel={
                    isIntuitive
                      ? 'How often to save automatically'
                      : 'Eyes-closed auto-checkpoint interval'
                  }
                />
              </div>

              <ActionToggleButton
                active={showLedger}
                onClick={() => setShowLedger(v => !v)}
                icon={<List size={12} />}
                label={`${copy.historyLabel} (${records.length})`}
                accent="cyan"
                isDarkMode={isDarkMode}
              />
            </>
          }
        />

        {/* Compact Context Tag & Note Capture Row */}
        <div
          className={`flex flex-wrap items-center gap-2 px-3 py-2 rounded-lg border min-w-0 ${
            isDarkMode
              ? 'bg-slate-900/45 border-slate-800/80'
              : 'bg-slate-50/90 border-slate-200'
          }`}
        >
          <span
            className={`text-[11px] whitespace-nowrap shrink-0 ${isDarkMode ? 'text-slate-400' : 'text-slate-600'}`}
          >
            {copy.tagLabel}
          </span>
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
              if (e.key === 'Enter' && guard.canPersistSnapshot) {
                recordSnapshotInternal('manual');
              }
            }}
            maxLength={140}
            placeholder={copy.notePlaceholder}
            className={`flex-1 min-w-0 w-full sm:w-auto sm:min-w-[180px] h-7 px-2.5 rounded-md border text-xs bg-transparent outline-none transition-colors ${
              isDarkMode
                ? 'border-slate-800 text-slate-200 placeholder:text-slate-500 focus:border-emerald-500/50'
                : 'border-slate-200 text-slate-800 placeholder:text-slate-400 focus:border-emerald-500'
            }`}
          />
        </div>

        {statusMessage && (
          <div
            className={`text-[11px] font-mono rounded-lg px-3 py-1.5 border leading-snug break-words ${
              isDarkMode
                ? 'text-emerald-300 bg-emerald-950/30 border-emerald-500/30'
                : 'text-emerald-800 bg-emerald-50 border-emerald-200'
            }`}
          >
            {statusMessage}
          </div>
        )}

        {/* Layer 3: Interactive 60 fps 3-View CanvasStage Observatory */}
        <div
          className={`rounded-xl border overflow-hidden min-w-0 ${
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
                { value: 'TREND', label: copy.tabTrend },
                { value: 'CIRCADIAN', label: copy.tabCircadian },
                { value: 'CADENCE', label: copy.tabCadence }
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
                ariaLabel={
                  isIntuitive ? 'Show only one time of day' : 'Filter trend by circadian window'
                }
              />
            ) : (
              <span
                className={`text-[11px] font-mono leading-snug break-words ${
                  isDarkMode ? 'text-slate-400' : 'text-slate-600'
                }`}
              >
                {stageView === 'CIRCADIAN'
                  ? `${isIntuitive ? 'Now' : 'Active'}: ${currentBucketLabel} (${CIRCADIAN_BUCKET_META[currentBucket].hoursLabel})`
                  : isIntuitive
                    ? `How sure: ${confidenceLabel(recommendation.confidence, lens)} · Click a bar to use it`
                    : `Confidence: ${confidenceLabel(recommendation.confidence, lens)} · Click bin to apply`}
              </span>
            )}
          </div>

          {/* High-DPI 60 fps Interactive Canvas */}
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
              maxFps={60}
              isMinimized={isHidden}
              isPowered={isPowered}
              ariaLabel={
                isIntuitive
                  ? 'Chart of your saved calm levels over time'
                  : 'Adaptive coherence memory longitudinal and circadian baseline chart'
              }
            />
          </div>

          {/* Zero-Overlap Responsive Stage Inspector Readout Strip */}
          <div
            className={`flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-3 py-1.5 border-t text-[11px] font-mono leading-snug ${
              isDarkMode
                ? 'border-slate-800/70 bg-slate-950/60 text-slate-300'
                : 'border-slate-200 bg-white/80 text-slate-700'
            }`}
          >
            <span className="min-w-0 break-words">{inspectorText}</span>
            {guidance.profileRateBpm !== null && guidance.profileSourceLabel && (
              <span
                className={`shrink-0 ${isDarkMode ? 'text-violet-300' : 'text-violet-700'}`}
              >
                {isIntuitive
                  ? `${guidance.profileSourceLabel}: ${guidance.profileRateBpm.toFixed(1)} br/m`
                  : `Synced RF: ${guidance.profileRateBpm.toFixed(1)} BPM (${guidance.profileSourceLabel})`}
              </span>
            )}
          </div>
        </div>

        {/* Layer 4: 4 Precision Telemetry Readouts with Explicit Provenance */}
        <div className="grid grid-cols-1 min-[420px]:grid-cols-2 md:grid-cols-4 gap-2.5 min-w-0">
          <MetricReadout
            label={copy.zCardLabel(currentBucketLabel)}
            value={
              isIntuitive
                ? personalZ.coherenceZ === null
                  ? '--'
                  : personalZ.coherenceZ >= 0.5
                    ? 'Calmer'
                    : personalZ.coherenceZ <= -0.5
                      ? 'Less calm'
                      : 'Usual'
                : zScoreDisplay
            }
            unit={isIntuitive ? undefined : 'σ'}
            sublabel={zCardSublabel}
            tooltip={
              isIntuitive
                ? 'Compares how calm you are right now with your own usual for this time of day.'
                : 'Standard deviations of live real-hardware coherence above or below your own sample baseline for this circadian window.'
            }
            provenance={zProvenance}
            accentColor={
              personalZ.coherenceZ !== null && personalZ.coherenceZ >= 0.5 ? '#10b981' : '#06b6d4'
            }
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={copy.cadenceCardLabel}
            value={
              guidance.verifiedCadenceBpm !== null
                ? guidance.verifiedCadenceBpm.toFixed(1)
                : '--'
            }
            unit={guidance.verifiedCadenceBpm !== null ? copy.unitBpm : undefined}
            sublabel={cadenceCardSublabel}
            tooltip={
              isIntuitive
                ? 'Your calmest breathing pace, learned from your saved guided sessions or synced from Mayer Wave.'
                : 'Personal resonance breathing cadence learned via recency-weighted Empirical-Bayes shrinkage or synced from resonanceProfileStore.'
            }
            provenance={cadenceProvenance}
            accentColor={guidance.source === 'CALIBRATED_PROFILE' ? '#a78bfa' : '#f59e0b'}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={momentumLabel.label}
            value={momentumLabel.value}
            unit={momentumLabel.unit}
            sublabel={momentumLabel.sub}
            provenance={momentumProvenance}
            accentColor={momentumLabel.color}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={copy.ledgerCardLabel}
            value={records.length}
            unit={copy.ledgerUnit}
            sublabel={
              autoIntervalMin > 0 && autoRemainingSec > 0
                ? `${isIntuitive ? 'Next auto-save in' : 'Auto-log in'} ${formatCountdown(autoRemainingSec)}`
                : archiveHighlights.bestCoherence !== null
                  ? isIntuitive
                    ? `Best calm ${archiveHighlights.bestCoherence}% · Private local`
                    : `Peak ${archiveHighlights.bestCoherence}% · ${archiveHighlights.pacedRuns} paced`
                  : isIntuitive
                    ? 'Kept only on this device'
                    : '100% private local'
            }
            provenance={ledgerProvenance}
            isDarkMode={isDarkMode}
          />
        </div>

        {/* Expandable Session Ledger */}
        {showLedger && (
          <div
            className={`rounded-xl border overflow-hidden min-w-0 ${
              isDarkMode ? 'bg-[#070a11] border-slate-800/80' : 'bg-white border-slate-200'
            }`}
          >
            <div
              className={`flex flex-wrap items-center justify-between gap-2 px-3 py-2 border-b text-xs ${
                isDarkMode ? 'border-slate-800/70 text-slate-300' : 'border-slate-200 text-slate-700'
              }`}
            >
              <span className="font-medium">
                {copy.historyLabel} · {filteredLedgerNewest.length}{' '}
                {filterBucket === 'ALL'
                  ? 'total'
                  : CIRCADIAN_BUCKET_META[filterBucket].label.toLowerCase()}
              </span>
              <button
                type="button"
                onClick={() => setShowLedger(false)}
                className={`inline-flex items-center gap-1 text-[11px] transition-colors ${
                  isDarkMode
                    ? 'text-slate-400 hover:text-slate-200'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <span>Hide</span>
                <ChevronUp size={13} />
              </button>
            </div>

            {filteredLedgerNewest.length === 0 ? (
              <div
                className={`px-3 py-6 text-center text-xs font-mono ${
                  isDarkMode ? 'text-slate-400' : 'text-slate-600'
                }`}
              >
                {isIntuitive
                  ? 'Nothing saved at this time of day yet.'
                  : 'No snapshots recorded in this window yet.'}
              </div>
            ) : (
              <div
                className={`max-h-64 overflow-y-auto divide-y ${
                  isDarkMode ? 'divide-slate-800/60' : 'divide-slate-200'
                }`}
              >
                {filteredLedgerNewest.slice(0, 50).map(rec => {
                  const isEditing = editingId === rec.id;
                  return (
                    <div
                      key={rec.id}
                      className={`px-3 py-2 flex flex-col gap-1.5 text-xs ${
                        isDarkMode ? 'hover:bg-slate-900/50' : 'hover:bg-slate-50'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono tabular-nums min-w-0">
                          <span className={isDarkMode ? 'text-slate-200' : 'text-slate-800'}>
                            {formatShortDateTime(rec.timestamp)}
                          </span>
                          <span className="text-slate-500" aria-hidden="true">
                            ·
                          </span>
                          <span className={isDarkMode ? 'text-slate-400' : 'text-slate-600'}>
                            {CIRCADIAN_BUCKET_META[rec.circadianBucket].shortLabel}
                          </span>
                          {rec.tag && (
                            <>
                              <span className="text-slate-500" aria-hidden="true">
                                ·
                              </span>
                              <span
                                className={isDarkMode ? 'text-emerald-400' : 'text-emerald-700'}
                              >
                                {rec.tag}
                              </span>
                            </>
                          )}
                          {rec.captureMode === 'settled' && (
                            <>
                              <span className="text-slate-500" aria-hidden="true">
                                ·
                              </span>
                              <span className="text-slate-500">
                                {isIntuitive ? 'smoothed' : '15s avg'}
                              </span>
                            </>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono tabular-nums">
                          <span
                            className={`font-semibold ${
                              isDarkMode ? 'text-emerald-400' : 'text-emerald-700'
                            }`}
                          >
                            {Math.round(rec.coherenceScore)}%
                          </span>
                          <span className={isDarkMode ? 'text-cyan-400' : 'text-cyan-700'}>
                            {isIntuitive
                              ? `Flex ${rec.rmssd.toFixed(0)}`
                              : `${rec.rmssd.toFixed(0)}ms`}
                          </span>
                          <span className={isDarkMode ? 'text-slate-400' : 'text-slate-600'}>
                            {Math.round(rec.bpm)} {isIntuitive ? 'beats' : 'HR'}
                          </span>
                          <span className={isDarkMode ? 'text-amber-400' : 'text-amber-700'}>
                            {rec.breathCadenceBpm !== null
                              ? `${rec.breathCadenceBpm.toFixed(1)} ${isIntuitive ? 'br/m' : 'BPM'}`
                              : isIntuitive
                                ? 'natural'
                                : 'unpaced'}
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingId(rec.id);
                              setEditingNoteText(rec.note || '');
                            }}
                            className={`p-1 transition-colors ${
                              isDarkMode
                                ? 'text-slate-400 hover:text-slate-200'
                                : 'text-slate-500 hover:text-slate-900'
                            }`}
                            title="Edit note"
                          >
                            <Edit3 size={12} />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteRow(rec.id)}
                            className="p-1 text-slate-500 hover:text-rose-500 transition-colors"
                            title="Delete snapshot"
                          >
                            <Trash2 size={12} />
                          </button>
                        </div>
                      </div>

                      {isEditing ? (
                        <div className="flex flex-wrap items-center gap-1.5">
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
                            className={`flex-1 min-w-[140px] h-7 px-2 rounded border text-xs bg-transparent outline-none ${
                              isDarkMode
                                ? 'border-slate-700 text-slate-200'
                                : 'border-slate-300 text-slate-800'
                            }`}
                          />
                          <button
                            type="button"
                            onClick={() => handleSaveEditedNote(rec.id)}
                            className={`h-7 px-2 rounded text-[11px] inline-flex items-center gap-1 ${
                              isDarkMode
                                ? 'bg-emerald-500/20 text-emerald-300 hover:bg-emerald-500/30'
                                : 'bg-emerald-100 text-emerald-800 hover:bg-emerald-200'
                            }`}
                          >
                            <Check size={12} />
                            <span>Save</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingId(null)}
                            className={`h-7 px-2 rounded border text-[11px] inline-flex items-center ${
                              isDarkMode
                                ? 'border-slate-700 text-slate-400 hover:text-slate-200'
                                : 'border-slate-300 text-slate-600 hover:text-slate-900'
                            }`}
                          >
                            <X size={12} />
                          </button>
                        </div>
                      ) : (
                        rec.note && (
                          <div
                            className={`text-[11px] leading-snug break-words ${
                              isDarkMode ? 'text-slate-400' : 'text-slate-600'
                            }`}
                          >
                            {rec.note}
                          </div>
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
              title={
                isIntuitive
                  ? 'Save a picture summary you can share'
                  : 'Download a shareable 1200x675 PNG Session Summary Card'
              }
            >
              <ImageDown size={12} />
              <span>{copy.pictureBtn}</span>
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

          <div className="flex flex-wrap items-center gap-1.5">
            {!showLedger && records.length > 0 && (
              <button
                type="button"
                onClick={() => setShowLedger(true)}
                className={`h-7 px-2 inline-flex items-center gap-1 text-[11px] whitespace-nowrap transition-colors ${
                  isDarkMode
                    ? 'text-slate-400 hover:text-slate-200'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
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
                    <span>
                      {isIntuitive
                        ? `Yes, delete all ${records.length}`
                        : `Confirm Clear (${records.length})`}
                    </span>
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
                  className={`h-7 px-2 inline-flex items-center gap-1 rounded-md border text-[11px] font-mono whitespace-nowrap transition-colors ${
                    isDarkMode
                      ? 'border-rose-500/30 text-rose-400 hover:bg-rose-500/10'
                      : 'border-rose-300 text-rose-700 hover:bg-rose-50'
                  }`}
                  title="Clear local coherence history"
                >
                  <Trash2 size={12} />
                  <span>Clear</span>
                </button>
              ))}
          </div>
        </div>

        <DualLensPanel
          laymanTitle="Your Personal Heart-Calm Journal Over Time"
          laymanBody="Everyone's nervous system shifts throughout the day, so your morning calm naturally looks different from late evening. This journal stores short snapshots privately on this device from your real heart strap only, compares today against your own normal, and learns which slow breathing speed calms you best."
          laymanTakeaway="Save a few real-sensor sessions across different times of day and breathing paces to unlock your personal sweet spot."
          classicalTitle="Circadian HRV Chronobiology & On-Device Contextual Optimization"
          classicalBody="Human vagal tone and baroreflex sensitivity follow pronounced 24-hour circadian rhythms. Comparing live real-hardware ln(RMSSD) and spectral coherence against your time-of-day baseline z-score (Bessel sample SD) removes false diurnal alarms, while recency-weighted Empirical-Bayes cadence shrinkage reconciles with your calibrated PersonalResonanceProfile store without ever writing simulated or SQI-rejected epochs."
          classicalFormula="Z_rmssd = (ln(RMSSD) − μ_ln) / s_ln · w_i = exp(−Δdays / 14) · R_bin = (Σ w_i·R_i + 0.8·μ_global) / (Σ w_i + 0.8)"
          frontierTitle="Adaptive Biofeedback Memory & Circadian Resonance Attractors"
          frontierBody="Echoing Burleson & Schwartz's emphasis on circadian autonomic flexibility and Zohuri's adaptive feedback paradigm, keeping a private on-device chronobiological attractor archive allows your breathing pacer and acoustic tuning to co-adapt continuously to your physiological resonance without external servers."
          frontierCitation="Burleson & Schwartz (2005) Circadian Flexibility · Zohuri (2025) Adaptive Biofeedback"
          isDarkMode={isDarkMode}
        />
      </div>
  );
};
