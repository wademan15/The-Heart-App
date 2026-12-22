import React from 'react';
import {
  AlertTriangle,
  Camera,
  CameraOff,
  Download,
  FlaskConical,
  Headphones,
  Image as ImageIcon,
  Lock,
  Play,
  ShieldAlert,
  Square,
  Trash2,
  Unlock,
  VolumeX
} from 'lucide-react';
import { CanvasStage, type CanvasDrawContext } from '../../shared/CanvasStage';
import {
  DualLensPanel,
  MetricReadout,
  type MetricProvenance
} from '../../shared/DualLensCard';
import {
  ActionRangeControl,
  ActionSegmentedControl,
  ActionToggleButton,
  ModuleActionStrip
} from '../../shared/ModuleTemplatePrimitives';
import {
  ANTICIPATION_SEC,
  COOLDOWN_MAX_SEC,
  COOLDOWN_MIN_SEC,
  ORACLE_WARMUP_BEATS,
  STIMULUS_SEC,
  type EpochCurvesBundle,
  type LabSession,
  type LabTrial
} from '../../../services/prestimulus_labDsp';

export interface PreStimulusEmpiricalBentoProps {
  isDarkMode: boolean;
  isHidden: boolean;
  isPowered: boolean;
  isIntuitive: boolean;
  isSimulating: boolean;
  isConnected: boolean | undefined;
  epochRejected: boolean;
  bpm: number;
  rmssd: number;
  idle: boolean;
  isRunning: boolean;
  phase: 'IDLE' | 'BASELINE' | 'ANTICIPATION' | 'STIMULUS' | 'COOLDOWN' | 'COMPLETE';
  currentTrialIdx: number;
  settings: {
    plannedTrials: 10 | 20 | 30;
    baselineSec: 6 | 8 | 10;
    sealed: boolean;
    volume: number;
    cardiacPhaseGating: boolean;
  };
  updateSettings: (patch: Partial<{ plannedTrials: 10 | 20 | 30; baselineSec: 6 | 8 | 10; sealed: boolean; volume: number; cardiacPhaseGating: boolean }>) => void;
  sqi: {
    status: string;
    canStartProtocol: boolean;
    signalNoisy: boolean;
    artifactPct: number;
    cleanBeats: number;
    warmupTarget: number;
    hasLiveSignal: boolean;
    isSignalFresh: boolean;
  };
  statWarmup: {
    inferentialReady: boolean;
    totalClean: number;
    nArousing: number;
    nCalm: number;
  };
  startButtonDisabledReason: string;
  canTagCardiacPhase: boolean;
  effectiveAudioOn: boolean;
  masterMuted: boolean;
  experimental: boolean;
  setExperimental: React.Dispatch<React.SetStateAction<boolean>>;
  pupilActive: boolean;
  pupilRadiusProxy: number | null;
  pupilError: string | null;
  videoRef: React.RefObject<HTMLVideoElement | null>;
  chartWrapRef: React.RefObject<HTMLDivElement | null>;
  sessions: LabSession[];
  completedSessions: LabSession[];
  viewedSession: LabSession | null;
  activeSessionId: string | null;
  scope: 'session' | 'all';
  setScope: (s: 'session' | 'all') => void;
  scopeTrials: LabTrial[];
  excludedCount: number;
  hideResults: boolean;
  powerTierLabel: string;
  curvesBundle: EpochCurvesBundle | null;
  comparison: {
    diff: number;
    nA: number;
    nB: number;
    pWelch: number;
    t: number;
    df: number;
    cohenD: number;
    dCiLow: number;
    dCiHigh: number;
    pPerm: number | null;
  } | null;
  inferentialShown: boolean;
  activeScopeIsRealHardware: boolean;
  oracleStats: {
    n: number;
    skill: number | null;
    warmupReady: boolean;
    maeOracle: number;
    maeNaive: number;
  };
  preHrProvenance: MetricProvenance;
  liveHrProvenance: MetricProvenance;
  dockedBreath: { isRunning?: boolean; metaText?: string } | null | undefined;
  statusNotice: { text: string; tone: 'amber' | 'rose' | 'cyan' } | null;
  cardiacPhaseSurrogate: {
    ready: boolean;
    systoleCount: number;
    diastoleCount: number;
    cleanRate: number | null;
    surr: {
      passedNullControl: boolean;
      surrogatePValue: number;
      systoleMean: number;
      diastoleMean: number;
      observedDiff: number;
      surrogateMeanDiff: number;
    };
  } | null;
  confirmClear: boolean;
  confirmDeleteId: string | null;
  borderCls: string;
  tableHeadCls: string;
  tableDivideCls: string;
  t: (intuitive: string, classical: string, frontier?: string) => string;
  signed: (v: number) => string;
  fmtP: (p: number) => string;
  PERMUTATIONS: number;
  startProtocol: () => void;
  stopProtocol: () => void;
  handleToggleAudio: () => void;
  togglePupillometry: () => void;
  exportLog: (fmt: 'csv' | 'json') => void;
  exportPng: () => void;
  clearAll: () => void;
  deleteSession: (id: string) => void;
  setViewSessionId: (id: string) => void;
  drawStage: (ctx: CanvasDrawContext) => void;
  drawChart: (ctx: CanvasDrawContext) => void;
}

export const PreStimulusEmpiricalBento: React.FC<PreStimulusEmpiricalBentoProps> = ({
  isDarkMode,
  isHidden,
  isPowered,
  isIntuitive,
  isSimulating,
  isConnected,
  epochRejected,
  bpm,
  rmssd,
  idle,
  isRunning,
  phase,
  currentTrialIdx,
  settings,
  updateSettings,
  sqi,
  statWarmup,
  startButtonDisabledReason,
  canTagCardiacPhase,
  effectiveAudioOn,
  masterMuted,
  experimental,
  setExperimental,
  pupilActive,
  pupilRadiusProxy,
  pupilError,
  videoRef,
  chartWrapRef,
  sessions,
  completedSessions,
  viewedSession,
  activeSessionId,
  scope,
  setScope,
  scopeTrials,
  excludedCount,
  hideResults,
  powerTierLabel,
  curvesBundle,
  comparison,
  inferentialShown,
  activeScopeIsRealHardware,
  oracleStats,
  preHrProvenance,
  liveHrProvenance,
  dockedBreath,
  statusNotice,
  cardiacPhaseSurrogate,
  confirmClear,
  confirmDeleteId,
  borderCls,
  tableHeadCls,
  tableDivideCls,
  t,
  signed,
  fmtP,
  PERMUTATIONS,
  startProtocol,
  stopProtocol,
  handleToggleAudio,
  togglePupillometry,
  exportLog,
  exportPng,
  clearAll,
  deleteSession,
  setViewSessionId,
  drawStage,
  drawChart
}) => {
  const activeSessionIdRef = { current: activeSessionId };
  return (
      <div className="flex flex-col gap-4 min-w-0">
        {/* Protocol toolbar */}
        <ModuleActionStrip
          left={
            <>
              {idle ? (
                <ActionToggleButton
                  active={sqi.canStartProtocol}
                  accent="cyan"
                  isDarkMode={isDarkMode}
                  onClick={startProtocol}
                  disabled={!sqi.canStartProtocol}
                  icon={<Play size={12} />}
                  label={
                    sqi.status === 'WARMING_UP'
                      ? t(
                          `Warming ${sqi.cleanBeats}/${sqi.warmupTarget}`,
                          `Warmup ${sqi.cleanBeats}/${sqi.warmupTarget}`
                        )
                      : phase === 'COMPLETE'
                        ? t('Go again', 'New Session', 'New Assay')
                        : t('Start', 'Start Protocol', 'Start Assay')
                  }
                  title={startButtonDisabledReason}
                />
              ) : (
                <ActionToggleButton
                  active
                  accent="rose"
                  isDarkMode={isDarkMode}
                  onClick={stopProtocol}
                  icon={<Square size={11} />}
                  label={`${t('Stop', 'Abort', 'Abort')} ${currentTrialIdx + 1}/${settings.plannedTrials}`}
                  title={t(
                    'Stop now. Partial rounds are never pooled into totals.',
                    'Abort: partial sessions are excluded from pooled statistics'
                  )}
                />
              )}

              <ActionSegmentedControl
                value={settings.plannedTrials}
                onChange={v => idle && updateSettings({ plannedTrials: v })}
                options={[
                  { value: 10 as const, label: '10' },
                  { value: 20 as const, label: '20' },
                  { value: 30 as const, label: '30' }
                ]}
                accent="cyan"
                isDarkMode={isDarkMode}
                ariaLabel={t('How many pictures', 'Planned trial count')}
              />

              <ActionSegmentedControl
                value={settings.baselineSec}
                onChange={v => idle && updateSettings({ baselineSec: v })}
                options={[
                  { value: 6 as const, label: '6s' },
                  { value: 8 as const, label: '8s' },
                  { value: 10 as const, label: '10s' }
                ]}
                accent="cyan"
                isDarkMode={isDarkMode}
                ariaLabel={t('Rest time before each picture', 'Baseline duration')}
              />

              <ActionToggleButton
                active={settings.sealed}
                accent="amber"
                isDarkMode={isDarkMode}
                disabled={!idle}
                onClick={() => updateSettings({ sealed: !settings.sealed })}
                icon={settings.sealed ? <Lock size={12} /> : <Unlock size={12} />}
                label={
                  settings.sealed
                    ? t('Results hidden', 'Sealed', 'Blinded Ledger')
                    : t('Results shown', 'Unsealed', 'Open Ledger')
                }
                title={t(
                  'Hide results until the round is done so you cannot stop early when it looks good',
                  'Sealed hides results until planned N completes (prevents optional stopping bias)'
                )}
              />

              <ActionToggleButton
                active={settings.cardiacPhaseGating && canTagCardiacPhase}
                accent="violet"
                isDarkMode={isDarkMode}
                disabled={!canTagCardiacPhase}
                onClick={() =>
                  canTagCardiacPhase &&
                  updateSettings({ cardiacPhaseGating: !settings.cardiacPhaseGating })
                }
                icon={<FlaskConical size={12} />}
                label={
                  !canTagCardiacPhase
                    ? t('Beat Timing (ECG only)', 'ECG Phase Tagging (PMD)', 'ec-Systole Gate (PMD)')
                    : settings.cardiacPhaseGating
                      ? t('Beat Timing On', 'ECG Phase Tagging On', 'ec-Systole Gate On')
                      : t('Beat Timing', 'ECG Phase Tagging', 'ec-Systole Gate')
                }
                title={
                  canTagCardiacPhase
                    ? t(
                        'Checks whether pictures shown during the squeeze vs rest part of a heartbeat act differently',
                        'Tag reveal onset by cardiac phase (ec-Systole R+180-320 ms vs ec-Diastole) with surrogate-heartbeat null control'
                      )
                    : t(
                        'Needs a live Polar H10 ECG stream for exact heartbeat timing',
                        'Requires Polar H10 PMD ECG: BLE HRS packet jitter scrambles R-peak offset timing (rOffsetMs)'
                      )
                }
              />

              <ActionToggleButton
                active={effectiveAudioOn}
                accent="emerald"
                isDarkMode={isDarkMode}
                onClick={handleToggleAudio}
                icon={masterMuted ? <VolumeX size={12} /> : <Headphones size={12} />}
                label={
                  masterMuted
                    ? t('Sounds (Muted)', 'Audio (Master Muted)', 'Audio (Muted)')
                    : t('Sounds', 'Eyes-Closed Audio', 'Acoustic Cues')
                }
                title={t(
                  'Soft chime for calm pictures, short whoosh for startling ones. Always off until you turn it on.',
                  'Opt-in soft swell for Calm and band-passed whoosh for Arousing. Synced to global master mute.'
                )}
              />

              {effectiveAudioOn && (
                <ActionRangeControl
                  label={t('Volume', 'Cue Vol', 'Gain')}
                  value={Math.round(settings.volume * 100)}
                  min={0}
                  max={100}
                  step={5}
                  valueLabel={`${Math.round(settings.volume * 100)}%`}
                  onChange={v => updateSettings({ volume: v / 100 })}
                  accent="emerald"
                  isDarkMode={isDarkMode}
                />
              )}

              <ActionToggleButton
                active={experimental}
                accent="violet"
                isDarkMode={isDarkMode}
                onClick={() => setExperimental(v => !v)}
                icon={<FlaskConical size={12} />}
                label={t('Try camera', 'Experimental', 'Exploratory')}
                title={t(
                  'Show an exploratory camera check of eye darkness',
                  'Show exploratory webcam pupil-darkness proxy'
                )}
              />
              {experimental && (
                <ActionToggleButton
                  active={pupilActive}
                  accent="violet"
                  isDarkMode={isDarkMode}
                  onClick={togglePupillometry}
                  icon={pupilActive ? <CameraOff size={12} /> : <Camera size={12} />}
                  label={
                    pupilActive
                      ? `${t('Eye check', 'Pupil proxy')} ${pupilRadiusProxy ?? '--'}`
                      : t('Eye check', 'Pupil proxy')
                  }
                  title={t(
                    'Counts dark pixels in the middle of the webcam view. Exploratory only.',
                    'Dark-pixel count in the centre of the webcam frame. Not a validated pupil measure.'
                  )}
                />
              )}
            </>
          }
          right={
            sessions.length > 0 ? (
              <>
                <ActionToggleButton
                  accent="cyan"
                  isDarkMode={isDarkMode}
                  onClick={() => exportLog('csv')}
                  icon={<Download size={12} />}
                  label={t('Save table', 'CSV')}
                />
                <ActionToggleButton
                  accent="cyan"
                  isDarkMode={isDarkMode}
                  onClick={() => exportLog('json')}
                  icon={<Download size={12} />}
                  label={t('Save data', 'JSON')}
                />
                <ActionToggleButton
                  accent="cyan"
                  isDarkMode={isDarkMode}
                  onClick={exportPng}
                  icon={<ImageIcon size={12} />}
                  label={t('Save picture', 'PNG')}
                  title={t('Save the curve chart as an image', 'Export epoch average chart as PNG')}
                />
                <ActionToggleButton
                  accent="rose"
                  active={confirmClear}
                  isDarkMode={isDarkMode}
                  disabled={!idle}
                  onClick={clearAll}
                  icon={<Trash2 size={12} />}
                  label={
                    confirmClear
                      ? t('Really delete all?', 'Confirm clear all?')
                      : t('Delete all', 'Clear')
                  }
                  title={t(
                    'Delete every saved round (asks twice)',
                    'Delete all saved sessions (two-step confirm)'
                  )}
                />
              </>
            ) : undefined
          }
        />

        {/* Status, SQI & Persistence Guard Banners (Dark + Light adaptive) */}
        {sqi.signalNoisy && (
          <div
            role="status"
            className={`flex items-start gap-2 text-[11px] font-mono rounded-lg px-3 py-2 border ${
              isDarkMode
                ? 'text-rose-200 bg-rose-950/35 border-rose-500/40'
                : 'text-rose-900 bg-rose-50 border-rose-300'
            }`}
          >
            <ShieldAlert size={14} className="shrink-0 mt-0.5 text-rose-500" />
            <span className="leading-snug">
              {t(
                `Sensor quality dropped (${sqi.artifactPct}% artifacts). Sit still and wet/snug your chest strap — noisy trials are automatically skipped so your totals stay honest.`,
                `SQI Artifact Gate Active (${epochRejected ? 'epoch rejected' : `${sqi.artifactPct}% artifacts > 20%`}). Oracle scoring is paused and any trial spanning degraded SQI is automatically excluded.`,
                `SQI Guard Engaged (${epochRejected ? 'epoch rejected' : `${sqi.artifactPct}% artifact rate`}). Corrupted windows are quarantined from grand-average ΔHR and surrogate tests.`
              )}
            </span>
          </div>
        )}

        {(isSimulating || isConnected === false) && (
          <div
            className={`flex items-start gap-2 text-[11px] font-mono rounded-lg px-3 py-1.5 border ${
              isDarkMode
                ? 'text-amber-200/95 bg-amber-950/30 border-amber-500/35'
                : 'text-amber-900 bg-amber-50 border-amber-300'
            }`}
          >
            <AlertTriangle size={13} className="shrink-0 mt-0.5 text-amber-500" />
            <span className="leading-snug">
              {isSimulating
                ? t(
                    'Demo Mode active — runs stay temporary for this visit and are never saved to your real heart-sensor history or totals.',
                    'Simulator active — runs are session-only (MODEL provenance), blocked from localStorage persistence, and excluded from pooled hardware statistics.',
                    'Synthetic simulator feed active — runs are quarantined from localStorage persistence and real-hardware pooled assays.'
                  )
                : t(
                    'Heart sensor not connected — local history saving is paused until live hardware connects.',
                    'Hardware disconnected (isConnected=false) — localStorage persistence and pooled hardware statistics are locked until live hardware connects.',
                    'No verified hardware link — persistence guard blocks writing unverified runs to the hardware ledger.'
                  )}
            </span>
          </div>
        )}

        {dockedBreath?.isRunning && (
          <div
            className={`text-[11px] font-mono rounded-lg px-3 py-1.5 border ${
              isDarkMode
                ? 'text-cyan-200/90 bg-cyan-950/25 border-cyan-500/30'
                : 'text-cyan-900 bg-cyan-50 border-cyan-300'
            }`}
          >
            {t(
              `Central Breathing Guide is running (${dockedBreath.metaText || 'active'}). Keep breathing the same way across every picture so timing stays fair.`,
              `Central Breath Pacer active (${dockedBreath.metaText || 'running'}). Paced RSA alters baseline HR swings; keep pacing consistent or pause it for spontaneous-breathing runs.`,
              `Unified Breath Pacer active (${dockedBreath.metaText || 'running'}). Note respiratory phase-locking confound when interpreting pre-stimulus ΔHR.`
            )}
          </div>
        )}

        {statusNotice && (
          <div
            role="status"
            className={`text-[11px] font-mono rounded-lg px-3 py-1.5 border ${
              statusNotice.tone === 'rose'
                ? isDarkMode
                  ? 'text-rose-200 bg-rose-950/35 border-rose-500/35'
                  : 'text-rose-900 bg-rose-50 border-rose-300'
                : statusNotice.tone === 'cyan'
                  ? isDarkMode
                    ? 'text-cyan-200 bg-cyan-950/30 border-cyan-500/35'
                    : 'text-cyan-900 bg-cyan-50 border-cyan-300'
                  : isDarkMode
                    ? 'text-amber-200 bg-amber-950/30 border-amber-500/35'
                    : 'text-amber-900 bg-amber-50 border-amber-300'
            }`}
          >
            {statusNotice.text}
          </div>
        )}

        {!canTagCardiacPhase && settings.cardiacPhaseGating && (
          <div
            className={`text-[11px] font-mono rounded-lg px-3 py-1.5 border ${
              isDarkMode
                ? 'text-slate-300 bg-slate-900/70 border-slate-700/70'
                : 'text-slate-700 bg-slate-100 border-slate-300'
            }`}
          >
            {t(
              'Beat-timing tagging needs a live Polar H10 ECG stream for millisecond accuracy.',
              'ECG Phase Tagging requires Polar H10 PMD ECG (BLE HRS packet jitter scrambles R-peak offset timing).',
              'ec-Systole/ec-Diastole phase tagging requires 130 Hz PMD ECG (BLE HRS latency invalidates R+180-320 ms gating).'
            )}
          </div>
        )}

        {experimental && (
          <div
            className={`flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono rounded-lg px-3 py-1.5 border ${
              isDarkMode
                ? 'text-violet-200/90 bg-violet-950/25 border-violet-500/30'
                : 'text-violet-900 bg-violet-50 border-violet-300'
            }`}
          >
            <span className="leading-snug">
              {t(
                'Exploratory only: the eye check counts dark spots in the middle of your camera. Room light and movement change it easily.',
                'Exploratory: the webcam pupil proxy counts dark pixels in frame centre. Ambient light and movement dominate it; treat any slope as exploratory only.',
                'Exploratory optical proxy: central dark-pixel fraction is uncalibrated and confounded by illumination.'
              )}
            </span>
            <span
              className={`inline-flex items-center gap-1 text-[9px] uppercase tracking-wider shrink-0 ${
                isDarkMode ? 'text-amber-400' : 'text-amber-700'
              }`}
            >
              <span className="w-1.5 h-1.5 rounded-full bg-amber-400" aria-hidden="true" />
              Exploratory
            </span>
          </div>
        )}

        {pupilError && (
          <div
            className={`text-xs font-mono rounded-lg px-3 py-1.5 border ${
              isDarkMode
                ? 'text-rose-300 bg-rose-950/35 border-rose-500/35'
                : 'text-rose-800 bg-rose-50 border-rose-300'
            }`}
          >
            {pupilError}
          </div>
        )}
        <video ref={videoRef} className="hidden" muted playsInline />

        {/* Stimulus / fixation stage (60 fps fluid progress arc, Focus Theater visibility aware) */}
        <div className={`w-full h-44 rounded-xl overflow-hidden border ${borderCls}`}>
          <CanvasStage
            onDraw={drawStage}
            mode={isRunning || sqi.hasLiveSignal ? 'continuous' : 'ondemand'}
            redrawKey={`${phase}-${sqi.status}-${sqi.cleanBeats}-${isIntuitive}-${isDarkMode}`}
            maxFps={60}
            isMinimized={isHidden}
            isPowered={isPowered}
            ariaLabel={t(
              'Picture screen',
              'Pre-stimulus fixation and stimulus viewport',
              'Blinded fixation and still-stimulus viewport'
            )}
          />
        </div>

        {/* Scope selector + statistical warmup/power strip */}
        <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <ActionSegmentedControl
              value={scope}
              onChange={v => setScope(v)}
              options={[
                { value: 'session' as const, label: t('This session', 'Session', 'Active Session') },
                {
                  value: 'all' as const,
                  label: t(
                    `All real finished (${completedSessions.length})`,
                    `Pooled hardware (${completedSessions.length})`,
                    `Pooled hardware (${completedSessions.length})`
                  )
                }
              ]}
              accent="amber"
              isDarkMode={isDarkMode}
              ariaLabel={t('Which rounds to count', 'Analysis scope')}
            />
            <span
              className={`text-[11px] font-mono ${isDarkMode ? 'text-slate-400' : 'text-slate-600'}`}
            >
              {t(
                `${scopeTrials.length} pictures · ${excludedCount} skipped (bad reading)`,
                `${scopeTrials.length} trials · ${excludedCount} excluded (SQI / coverage)`,
                `${scopeTrials.length} epochs · ${excludedCount} quarantined`
              )}
            </span>
          </div>

          {!hideResults && scopeTrials.length > 0 && (
            <span
              className={`text-[10px] font-mono px-2 py-0.5 rounded border ${
                statWarmup.inferentialReady
                  ? isDarkMode
                    ? 'border-emerald-500/30 bg-emerald-950/25 text-emerald-300'
                    : 'border-emerald-300 bg-emerald-50 text-emerald-800'
                  : isDarkMode
                    ? 'border-amber-500/30 bg-amber-950/25 text-amber-300'
                    : 'border-amber-300 bg-amber-50 text-amber-800'
              }`}
            >
              {powerTierLabel}
            </span>
          )}
        </div>

        {/* Epoch average chart (60 fps fluid monotone cubic splines + ±1 SE bands) */}
        <div ref={chartWrapRef} className={`w-full h-56 rounded-xl overflow-hidden border ${borderCls}`}>
          <CanvasStage
            onDraw={drawChart}
            mode={curvesBundle && curvesBundle.nCalm + curvesBundle.nArousing > 0 && !hideResults ? 'continuous' : 'ondemand'}
            redrawKey={`${scopeTrials.length}-${hideResults}-${isIntuitive}-${isDarkMode}-${scope}-${viewedSession?.id}`}
            maxFps={60}
            isMinimized={isHidden}
            isPowered={isPowered}
            ariaLabel={t(
              'How your heart rate changed around each picture, calm versus startling',
              'Average heart-rate change around stimulus reveal, calm versus arousing',
              'Grand-average peri-stimulus ΔHR curves with ±1 SE ribbons'
            )}
          />
        </div>

        {/* Telemetry & Statistical Readouts with explicit Provenance & Warmup Gates */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 min-w-0">
          <MetricReadout
            label={t('Early heart shift', 'Pre-ΔHR (A - C)', 'Anticipatory ΔHR')}
            value={
              hideResults
                ? t('hidden', 'sealed')
                : comparison
                  ? signed(comparison.diff)
                  : '--'
            }
            unit={comparison && !hideResults ? t('beats/min', 'bpm') : undefined}
            sublabel={
              hideResults
                ? t('unlocks at finish', `sealed until N=${viewedSession?.plannedTrials ?? settings.plannedTrials}`)
                : comparison
                  ? `${t(`${comparison.nA} startling · ${comparison.nB} calm`, `n=${comparison.nA}A / ${comparison.nB}C`)}${!statWarmup.inferentialReady ? ' · prelim' : ''}${!activeScopeIsRealHardware ? ' · sim' : ''}`
                  : t(
                      `need 2+ each (${statWarmup.nArousing}S/${statWarmup.nCalm}C)`,
                      `warmup ${statWarmup.nArousing}A/${statWarmup.nCalm}C (need >=2 each)`
                    )
            }
            tooltip={t(
              'How much more your heart sped up in the 5 seconds before a startling picture than before a calm one.',
              'Mean heart-rate change in the 5 s before Arousing reveals minus before Calm reveals.',
              'Pre-stimulus 5 s baseline-corrected HR differential (Arousing minus Calm).'
            )}
            accentColor={isDarkMode ? '#f59e0b' : '#b45309'}
            provenance={preHrProvenance}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={t('Fluke chance', 'Welch t-test', 'Welch t-test')}
            value={
              hideResults
                ? t('hidden', 'sealed')
                : inferentialShown
                  ? fmtP(comparison!.pWelch)
                  : '--'
            }
            unit={inferentialShown && !isIntuitive ? 'p' : undefined}
            sublabel={
              inferentialShown
                ? isIntuitive
                  ? 'lower = less likely luck'
                  : `t=${comparison!.t.toFixed(2)} · df=${comparison!.df.toFixed(1)}`
                : t(
                    `warmup ${statWarmup.totalClean}/10 (5+ each)`,
                    `gate ${statWarmup.totalClean}/10 (>=5/group)`
                  )
            }
            tooltip={t(
              'The chance you would see a gap this big by pure luck. Unlocks once you have at least 10 clean rounds (5 of each kind).',
              'Two-sided Welch t-test with Welch-Satterthwaite df. Gated until >=10 clean trials (>=5 per valence).',
              'Two-sided unequal-variance Welch t-test gated on >=5 clean trials per valence arm.'
            )}
            provenance="MODEL"
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={t('Effect size', "Cohen's d", "Cohen's d")}
            value={
              hideResults
                ? t('hidden', 'sealed')
                : inferentialShown
                  ? comparison!.cohenD.toFixed(2)
                  : '--'
            }
            sublabel={
              inferentialShown
                ? t(
                    `range ${comparison!.dCiLow.toFixed(2)} to ${comparison!.dCiHigh.toFixed(2)}`,
                    `95% CI [${comparison!.dCiLow.toFixed(2)}, ${comparison!.dCiHigh.toFixed(2)}]`
                  )
                : t(
                    `warmup ${statWarmup.totalClean}/10`,
                    `gate ${statWarmup.totalClean}/10 (>=5/group)`
                  )
            }
            tooltip={t(
              'How big the difference is. If the range includes 0, the result fits no real difference.',
              'Standardized mean difference with 95% confidence interval. Gated until >=10 clean trials (>=5 per valence).',
              'Pooled-SD effect size and 95% CI. Presentiment meta-analyses report d ~ 0.2-0.3.'
            )}
            provenance="MODEL"
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={t('Shuffle test', 'Permutation p', 'Permutation p')}
            value={
              hideResults
                ? t('hidden', 'sealed')
                : inferentialShown && comparison!.pPerm !== null
                  ? fmtP(comparison!.pPerm)
                  : '--'
            }
            unit={inferentialShown && comparison!.pPerm !== null && !isIntuitive ? 'p' : undefined}
            sublabel={
              inferentialShown
                ? isRunning
                  ? t('runs when finished', 'computed on finish')
                  : t(
                      `${(PERMUTATIONS / 1000).toFixed(0)}k fair shuffles`,
                      `${(PERMUTATIONS / 1000).toFixed(0)}k seeded shuffles`
                    )
                : t(
                    `warmup ${statWarmup.totalClean}/10`,
                    `gate ${statWarmup.totalClean}/10 (>=5/group)`
                  )
            }
            tooltip={t(
              'Mixes up which pictures were calm or startling 10,000 times to check how often luck alone makes a gap this big.',
              'Deterministically seeded 10,000 label shuffles. Non-parametric check unlocked at >=10 clean trials (>=5 per valence).',
              'Seeded 10,000-iteration label permutation null distribution.'
            )}
            provenance="MODEL"
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={t('Beat predictor', 'Oracle skill', 'Micro-LSTM Skill')}
            value={
              oracleStats.skill !== null
                ? `${oracleStats.skill >= 0 ? '+' : ''}${Math.round(oracleStats.skill * 100)}`
                : '--'
            }
            unit={oracleStats.skill !== null ? '%' : undefined}
            sublabel={
              oracleStats.n === 0
                ? t('vs repeating last beat', 'vs "next = last" naive')
                : !oracleStats.warmupReady
                  ? t(
                      `warming up ${oracleStats.n}/${ORACLE_WARMUP_BEATS} beats`,
                      `warmup ${oracleStats.n}/${ORACLE_WARMUP_BEATS} clean beats`
                    )
                  : t(
                      `off ${Math.round(oracleStats.maeOracle)} ms vs ${Math.round(oracleStats.maeNaive)} ms simple`,
                      `MAE ${Math.round(oracleStats.maeOracle)} vs naive ${Math.round(oracleStats.maeNaive)} ms`
                    )
            }
            tooltip={t(
              'A small predictor guesses when your next heartbeat will arrive. Above 0% means it beats simply repeating the last gap.',
              "Micro-LSTM next-beat forecast scored on clean beats (paused during SQI artifacts). Positive beats the naive 'next = last' baseline.",
              'Online point-process forecast skill (1 - MAE_LSTM / MAE_naive) gated on 10 clean beats and SQI.'
            )}
            provenance="MODEL"
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label={t('Heart rate', 'Live HR', 'Live HR')}
            value={sqi.hasLiveSignal && sqi.isSignalFresh ? bpm : '--'}
            unit={sqi.hasLiveSignal && sqi.isSignalFresh ? t('beats/min', 'bpm') : undefined}
            sublabel={
              sqi.status === 'STALE'
                ? t('signal paused', 'stale (>8 s)')
                : sqi.status === 'NO_SIGNAL'
                  ? t('no sensor feed', 'awaiting RR')
                  : `${t(`wobble ${rmssd > 0 ? rmssd.toFixed(1) : '--'} ms`, `RMSSD ${rmssd > 0 ? rmssd.toFixed(1) : '--'} ms`)}${isSimulating ? ' · sim' : ''}`
            }
            tooltip={t(
              'Your live heart rate and beat-to-beat flexibility.',
              'Live instantaneous heart rate and RMSSD from the active RR stream.',
              'Real-time cardiac rate and vagal RMSSD telemetry.'
            )}
            provenance={liveHrProvenance}
            isDarkMode={isDarkMode}
          />
        </div>

        {/* Trial log (hidden while sealed; Dark + Light adaptive) */}
        {scopeTrials.length > 0 && !hideResults && (
          <div className={`rounded-lg border overflow-x-auto min-w-0 ${borderCls}`}>
            <table className="w-full text-left font-mono text-[11px]">
              <thead className={tableHeadCls}>
                <tr>
                  <th className="px-3 py-1.5">#</th>
                  <th className="px-3 py-1.5">{t('Picture', 'Valence', 'Valence')}</th>
                  <th className="px-3 py-1.5">{t('Resting', 'Base HR', 'Base HR')}</th>
                  <th className="px-3 py-1.5">{t('Before', 'Pre-ΔHR (5s)', 'Pre-ΔHR (5s)')}</th>
                  <th className="px-3 py-1.5">{t('After', 'Post-ΔHR', 'Post-ΔHR')}</th>
                  <th className="px-3 py-1.5">{t('Signal', 'Coverage', 'Coverage')}</th>
                  <th className="px-3 py-1.5">{t('Counted?', 'Status', 'SQI / Gate')}</th>
                </tr>
              </thead>
              <tbody className={tableDivideCls}>
                {scopeTrials
                  .slice(-8)
                  .reverse()
                  .map((tr, i) => (
                    <tr
                      key={`${tr.timestamp}-${i}`}
                      className={
                        tr.excluded
                          ? isDarkMode
                            ? 'text-slate-500 bg-slate-950/30'
                            : 'text-slate-400 bg-slate-50/70'
                          : isDarkMode
                            ? 'text-slate-200'
                            : 'text-slate-800'
                      }
                    >
                      <td className={`px-3 py-1.5 tabular-nums ${isDarkMode ? 'text-slate-500' : 'text-slate-500'}`}>
                        {tr.trialIndex}
                      </td>
                      <td
                        className={`px-3 py-1.5 font-semibold ${
                          tr.stimulusType === 'AROUSING'
                            ? isDarkMode
                              ? 'text-rose-400'
                              : 'text-rose-600'
                            : isDarkMode
                              ? 'text-cyan-400'
                              : 'text-cyan-700'
                        }`}
                      >
                        {isIntuitive
                          ? tr.stimulusType === 'AROUSING'
                            ? 'Startling'
                            : 'Calm'
                          : tr.stimulusType}
                      </td>
                      <td className="px-3 py-1.5 tabular-nums">{tr.baselineHr} bpm</td>
                      <td className="px-3 py-1.5 tabular-nums">{signed(tr.preHrDelta)} bpm</td>
                      <td className="px-3 py-1.5 tabular-nums">{signed(tr.postHrDelta)} bpm</td>
                      <td className="px-3 py-1.5 tabular-nums">
                        {Math.round(Math.min(tr.baselineCoverage, tr.preCoverage) * 100)}%
                      </td>
                      <td className="px-3 py-1.5">
                        {tr.excluded
                          ? isIntuitive
                            ? tr.sqiFlagged
                              ? 'skipped (noisy signal)'
                              : 'skipped'
                            : tr.excludeReason
                          : isIntuitive
                            ? 'yes'
                            : 'ok'}
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        )}

        {/* Session ledger (Dark + Light adaptive) */}
        {sessions.length > 0 && (
          <div className={`rounded-lg border overflow-x-auto min-w-0 ${borderCls}`}>
            <table className="w-full text-left font-mono text-[11px]">
              <thead className={tableHeadCls}>
                <tr>
                  <th className="px-3 py-1.5">{t('Round', 'Session', 'Session')}</th>
                  <th className="px-3 py-1.5">{t('Pictures', 'Trials', 'Trials')}</th>
                  <th className="px-3 py-1.5">{t('Rest', 'Baseline', 'Baseline')}</th>
                  <th className="px-3 py-1.5">{t('Results', 'Mode', 'Blinding')}</th>
                  <th className="px-3 py-1.5">{t('State', 'Status', 'Provenance')}</th>
                  <th className="px-3 py-1.5" />
                </tr>
              </thead>
              <tbody className={tableDivideCls}>
                {sessions
                  .slice()
                  .reverse()
                  .slice(0, 12)
                  .map(sess => {
                    const isViewed = scope === 'session' && viewedSession?.id === sess.id;
                    const isActive = sess.id === activeSessionIdRef.current;
                    const isNonHardware =
                      Boolean(sess.simulated) ||
                      sess.origin === 'SIMULATOR' ||
                      sess.origin === 'UNVERIFIED' ||
                      sess.persisted === false;
                    return (
                      <tr
                        key={sess.id}
                        className={`cursor-pointer transition-colors ${
                          isViewed
                            ? isDarkMode
                              ? 'bg-amber-500/10 text-slate-100'
                              : 'bg-amber-50 text-slate-900'
                            : isDarkMode
                              ? 'text-slate-400 hover:text-slate-200 hover:bg-slate-900/40'
                              : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
                        }`}
                        onClick={() => {
                          setViewSessionId(sess.id);
                          setScope('session');
                        }}
                      >
                        <td className="px-3 py-1.5">
                          {new Date(sess.startedAt).toLocaleString([], {
                            dateStyle: 'short',
                            timeStyle: 'short'
                          })}
                        </td>
                        <td className="px-3 py-1.5 tabular-nums">
                          {sess.trials.length}/{sess.plannedTrials}
                        </td>
                        <td className="px-3 py-1.5 tabular-nums">{sess.baselineSec}s</td>
                        <td className="px-3 py-1.5">
                          {sess.sealed ? t('hidden', 'sealed') : t('shown', 'unsealed')}
                        </td>
                        <td
                          className={`px-3 py-1.5 ${
                            isNonHardware
                              ? isDarkMode
                                ? 'text-amber-400'
                                : 'text-amber-700'
                              : sess.completed
                                ? isDarkMode
                                  ? 'text-emerald-400'
                                  : 'text-emerald-700'
                                : isDarkMode
                                  ? 'text-slate-500'
                                  : 'text-slate-500'
                          }`}
                        >
                          {isActive
                            ? t('going now', 'running')
                            : sess.simulated || sess.origin === 'SIMULATOR'
                              ? t('demo (not saved)', 'simulated (session-only)')
                              : isNonHardware
                                ? t('unverified (not saved)', 'unconnected (session-only)')
                                : sess.completed
                                  ? t('done · saved', 'complete · saved')
                                  : t('stopped early (not pooled)', 'partial (not pooled)')}
                        </td>
                        <td className="px-3 py-1.5 text-right">
                          {!isActive && (
                            <button
                              type="button"
                              onClick={e => {
                                e.stopPropagation();
                                deleteSession(sess.id);
                              }}
                              className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border ${
                                confirmDeleteId === sess.id
                                  ? isDarkMode
                                    ? 'border-rose-500/50 text-rose-300 bg-rose-500/10'
                                    : 'border-rose-400 text-rose-700 bg-rose-50'
                                  : isDarkMode
                                    ? 'border-transparent text-slate-500 hover:text-rose-300'
                                    : 'border-transparent text-slate-400 hover:text-rose-600'
                              }`}
                              aria-label={t('Delete this round', 'Delete session')}
                            >
                              <Trash2 size={11} />
                              {confirmDeleteId === sess.id ? t('sure?', 'confirm') : ''}
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
              </tbody>
            </table>
          </div>
        )}

        {/* Exploratory Cardiac-Cycle Phase Tagging (ec-Systole vs ec-Diastole) & Surrogate Null Control */}
        {!hideResults && settings.cardiacPhaseGating && cardiacPhaseSurrogate && (
          <div
            className={`rounded-lg border p-3 space-y-2 min-w-0 ${
              isDarkMode ? 'bg-slate-950/50 border-slate-800/80' : 'bg-slate-50 border-slate-200'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className={`text-xs font-semibold ${isDarkMode ? 'text-slate-100' : 'text-slate-900'}`}>
                    {t(
                      'Heartbeat Timing Check (Squeeze vs. Rest) & Shuffle Control',
                      'ECG Phase Tagging (ec-Systole R+180-320 ms vs. ec-Diastole) & Surrogate Null Control',
                      'Baroreceptor Afferent Phase Gating (ec-Systole vs. ec-Diastole) & Surrogate Control'
                    )}
                  </span>
                  <span
                    className={`inline-flex items-center gap-1 text-[9px] font-mono uppercase tracking-wider ${
                      isDarkMode ? 'text-amber-400/90' : 'text-amber-700'
                    }`}
                  >
                    <span className="w-1.5 h-1.5 rounded-full bg-amber-400" aria-hidden="true" />
                    Exploratory
                  </span>
                </div>
                <div className={`text-[11px] ${isDarkMode ? 'text-slate-400' : 'text-slate-600'}`}>
                  {t(
                    'Checks whether pictures appearing during the squeeze vs. rest moment of a beat show different reactions across 500 random shuffles.',
                    'Tests baroreceptor afferent phase tagging against 500 shuffled-heartbeat surrogate permutations (coverage gate >=60%; requires Polar H10 PMD ECG).',
                    'Non-parametric 500-surrogate test comparing ec-Systole (R+180-320 ms) baroreceptor burst vs. ec-Diastole quiescence.'
                  )}
                </div>
              </div>
              <span
                className={`font-mono text-xs shrink-0 ${
                  !cardiacPhaseSurrogate.ready
                    ? isDarkMode
                      ? 'text-slate-400'
                      : 'text-slate-600'
                    : cardiacPhaseSurrogate.surr.passedNullControl
                      ? isDarkMode
                        ? 'text-emerald-400'
                        : 'text-emerald-700'
                      : isDarkMode
                        ? 'text-amber-400'
                        : 'text-amber-700'
                }`}
              >
                {!cardiacPhaseSurrogate.ready
                  ? t(
                      `WARMUP: NEED 2+ SQUEEZE & 2+ REST (${cardiacPhaseSurrogate.systoleCount}S/${cardiacPhaseSurrogate.diastoleCount}D)`,
                      `NEED >=2 SYSTOLE & >=2 DIASTOLE (${cardiacPhaseSurrogate.systoleCount}S/${cardiacPhaseSurrogate.diastoleCount}D)`,
                      `GATE: ${cardiacPhaseSurrogate.systoleCount}S / ${cardiacPhaseSurrogate.diastoleCount}D (MIN 2 EACH)`
                    )
                  : cardiacPhaseSurrogate.surr.passedNullControl
                    ? `PHASE EFFECT p=${cardiacPhaseSurrogate.surr.surrogatePValue.toFixed(3)}`
                    : `NULL CONSISTENT p=${cardiacPhaseSurrogate.surr.surrogatePValue.toFixed(3)}`}
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 font-mono tabular-nums text-xs">
              <div
                className={`p-2 rounded border ${
                  isDarkMode ? 'bg-slate-900/60 border-slate-800' : 'bg-white border-slate-200'
                }`}
              >
                <div className={`text-[10px] ${isDarkMode ? 'text-slate-400' : 'text-slate-500'}`}>
                  {t('Squeeze shift', 'ec-Systole ΔHR', 'ec-Systole ΔHR')}
                </div>
                <div className={`font-semibold ${isDarkMode ? 'text-rose-400' : 'text-rose-600'}`}>
                  {cardiacPhaseSurrogate.systoleCount >= 2
                    ? `${signed(cardiacPhaseSurrogate.surr.systoleMean)} bpm`
                    : '--'}
                </div>
              </div>
              <div
                className={`p-2 rounded border ${
                  isDarkMode ? 'bg-slate-900/60 border-slate-800' : 'bg-white border-slate-200'
                }`}
              >
                <div className={`text-[10px] ${isDarkMode ? 'text-slate-400' : 'text-slate-500'}`}>
                  {t('Rest shift', 'ec-Diastole ΔHR', 'ec-Diastole ΔHR')}
                </div>
                <div className={`font-semibold ${isDarkMode ? 'text-cyan-400' : 'text-cyan-700'}`}>
                  {cardiacPhaseSurrogate.diastoleCount >= 2
                    ? `${signed(cardiacPhaseSurrogate.surr.diastoleMean)} bpm`
                    : '--'}
                </div>
              </div>
              <div
                className={`p-2 rounded border ${
                  isDarkMode ? 'bg-slate-900/60 border-slate-800' : 'bg-white border-slate-200'
                }`}
              >
                <div className={`text-[10px] ${isDarkMode ? 'text-slate-400' : 'text-slate-500'}`}>
                  {t('Actual vs. Shuffled', 'Observed vs Surrogate', 'Observed / Surrogate')}
                </div>
                <div className={`font-semibold ${isDarkMode ? 'text-slate-200' : 'text-slate-900'}`}>
                  {cardiacPhaseSurrogate.ready
                    ? `${signed(cardiacPhaseSurrogate.surr.observedDiff)} / ${signed(cardiacPhaseSurrogate.surr.surrogateMeanDiff)}`
                    : '--'}
                </div>
              </div>
              <div
                className={`p-2 rounded border ${
                  isDarkMode ? 'bg-slate-900/60 border-slate-800' : 'bg-white border-slate-200'
                }`}
              >
                <div className={`text-[10px] ${isDarkMode ? 'text-slate-400' : 'text-slate-500'}`}>
                  {t('Clean readings', 'ECG Artifact Pass', 'SQI Clean Rate')}
                </div>
                <div className={`font-semibold ${isDarkMode ? 'text-emerald-400' : 'text-emerald-700'}`}>
                  {cardiacPhaseSurrogate.cleanRate !== null
                    ? `${cardiacPhaseSurrogate.cleanRate}% clean`
                    : '--'}
                </div>
              </div>
            </div>
          </div>
        )}

        <DualLensPanel
          classicalTitle="Empirical Design: Blinded Coin-Flip Trials & Online RNN Prediction"
          classicalBody={`Each trial records a ${settings.baselineSec} s resting baseline, a ${ANTICIPATION_SEC} s blind pre-stimulus window, a ${STIMULUS_SEC} s still-image (and opt-in sound) reveal, and a jittered ${COOLDOWN_MIN_SEC}-${COOLDOWN_MAX_SEC} s cooldown. Valence is drawn by an independent crypto coin flip at the instant of reveal, so trial history carries zero information about the next stimulus (eliminating balanced-queue expectation bias). HR is computed time-weighted from beat-accurate RR intervals with ectopic (>20% jump) and SQI artifact-rate (>20% / rejected epoch) exclusion; trials with <60% clean coverage are excluded. Inferential Welch t-test, Cohen's d with 95% CI, and 10,000-shuffle permutation p-values unlock only after >=10 clean trials (>=5 per valence), and simulated or disconnected runs are strictly blocked from persistent hardware statistics.`}
          classicalFormula="t = (μ_A - μ_C) / sqrt(s²_A/n_A + s²_C/n_C) · df = Welch-Satterthwaite · d = (μ_A - μ_C)/s_pooled · skill = 1 - MAE_LSTM / MAE_naive"
          frontierTitle="Frontier: McCraty (2004), Radin & Mossbridge Presentiment Hypothesis"
          frontierBody="HeartMath (McCraty et al. 2004) and pupillometry/electrodermal studies (Radin; Mossbridge et al. 2012 meta-analysis) report small pre-stimulus physiological differences a few seconds before randomly selected arousing stimuli. Critics attribute such effects to expectation bias, optional stopping, low-N p-hacking, and analysis flexibility. This lab eliminates those artifacts by design (independent crypto randomization, sealed planned N, statistical warmup gates, hardware-only persistence, SQI rejection, and exportable raw data) so any residual effect can be evaluated honestly."
          frontierCitation="McCraty R, Atkinson M, Bradley RT (2004) J Altern Complement Med 10:133 · Mossbridge J, Tressoldi P, Utts J (2012) Front Psychol 3:390 · Oschman & Oschman (2015) J Vortex Sci Technol 2:121"
          isDarkMode={isDarkMode}
        />
      </div>
  );
};
