import type { SimPreset, TuningSystem, BreathPhase } from '../types';
import type { ScienceLens } from '../components/shared/DualLensCard';

export type ExperienceDoor = 'calm' | 'immerse' | 'science';

export type QuickBreathProtocolId =
  | 'rapid_sigh'
  | 'heart_resonance'
  | 'clear_focus'
  | 'sleep_winddown';

export interface BreathPatternConfig {
  inhale: number;
  holdIn: number;
  exhale: number;
  holdOut: number;
}

export interface QuickBreathProtocol {
  id: QuickBreathProtocolId;
  label: string;
  shortLabel: string;
  durationSec: number;
  durationLabel: string;
  subtitle: string;
  config: BreathPatternConfig;
  rateBpm: number;
  fadeOutLastSec: number;
}

export interface WorkspacePrefsV1 {
  version: 1;
  welcomed: boolean;
  door: ExperienceDoor;
  activeLayoutId: string;
  globalLens: ScienceLens;
  breathConfig: BreathPatternConfig;
  activeProtocol: QuickBreathProtocolId;
  simPreset: SimPreset;
  userAge: number;
  tuningSystem: TuningSystem;
  gridMode: 'bento' | 'stack';
  showDeepMetrics: boolean;
}

export const WORKSPACE_PREFS_STORAGE_KEY = 'heartapp_workspace_prefs_v1';

export const DEFAULT_WORKSPACE_PREFS: WorkspacePrefsV1 = {
  version: 1,
  welcomed: false,
  door: 'calm',
  activeLayoutId: 'holistic_biofeedback',
  globalLens: 'INTUITIVE',
  breathConfig: { inhale: 4.2, holdIn: 0, exhale: 5.8, holdOut: 0 },
  activeProtocol: 'heart_resonance',
  simPreset: 'RESONANCE_FLOW',
  userAge: 30,
  tuningSystem: 'JUST_INTONATION',
  gridMode: 'stack',
  showDeepMetrics: false
};

const VALID_DOORS: ReadonlySet<ExperienceDoor> = new Set(['calm', 'immerse', 'science']);
const VALID_PROTOCOLS: ReadonlySet<QuickBreathProtocolId> = new Set([
  'rapid_sigh',
  'heart_resonance',
  'clear_focus',
  'sleep_winddown'
]);
const VALID_LENSES: ReadonlySet<ScienceLens> = new Set(['INTUITIVE', 'CLASSICAL']);
const VALID_GRID_MODES: ReadonlySet<'bento' | 'stack'> = new Set(['bento', 'stack']);
const VALID_TUNING: ReadonlySet<TuningSystem> = new Set([
  'EQUAL_TEMP',
  'JUST_INTONATION',
  'PYTHAGOREAN',
  'SOLFEGGIO',
  'SCHUMANN',
  'GOLDEN_RATIO'
] as TuningSystem[]);

const VALID_LAYOUT_IDS: ReadonlySet<string> = new Set([
  'alien_temple',
  'holistic_biofeedback',
  'consolidated_observatory',
  'clinical_hrv',
  'art_sound_3d',
  'frontier_lab',
  'grand_unification'
]);

const VALID_SIM_PRESETS: ReadonlySet<string> = new Set([
  'RESONANCE_FLOW',
  'SYMPATHETIC_STRESS',
  'DEEP_REST',
  'ATHLETIC_RECOVERY',
  'COHERENT_EXHALE',
  'ARRHYTHMIA_TEST',
  'NORMAL_SINUS'
]);

export const QUICK_BREATH_PROTOCOLS: QuickBreathProtocol[] = [
  {
    id: 'rapid_sigh',
    label: 'Rapid Sigh (2m)',
    shortLabel: 'Rapid Sigh',
    durationSec: 120,
    durationLabel: '2m',
    subtitle: 'Double-inhale style calm reset with a long soft exhale',
    config: { inhale: 3.0, holdIn: 1.0, exhale: 6.0, holdOut: 0 },
    rateBpm: 6.0,
    fadeOutLastSec: 0
  },
  {
    id: 'heart_resonance',
    label: 'Heart Resonance (3m)',
    shortLabel: 'Heart Resonance',
    durationSec: 180,
    durationLabel: '3m',
    subtitle: 'Steady slow rhythm tuned to smooth heart-breath waves',
    config: { inhale: 4.2, holdIn: 0, exhale: 5.8, holdOut: 0 },
    rateBpm: 6.0,
    fadeOutLastSec: 0
  },
  {
    id: 'clear_focus',
    label: 'Clear Focus (3m)',
    shortLabel: 'Clear Focus',
    durationSec: 180,
    durationLabel: '3m',
    subtitle: 'Balanced 4-part box rhythm to settle scattered attention',
    config: { inhale: 4.0, holdIn: 4.0, exhale: 4.0, holdOut: 4.0 },
    rateBpm: 3.75,
    fadeOutLastSec: 0
  },
  {
    id: 'sleep_winddown',
    label: 'Sleep Wind-Down (5m)',
    shortLabel: 'Sleep Wind-Down',
    durationSec: 300,
    durationLabel: '5m',
    subtitle: 'Long slow out-breath with gentle audio fade in the final minute',
    config: { inhale: 4.0, holdIn: 0, exhale: 8.0, holdOut: 0 },
    rateBpm: 5.0,
    fadeOutLastSec: 60
  }
];

export function buildResonanceProtocolConfig(optimalBpm = 6.0): BreathPatternConfig {
  const clamped = Number.isFinite(optimalBpm) ? Math.max(4.0, Math.min(8.0, optimalBpm)) : 6.0;
  const cycleSec = 60 / clamped;
  const inhale = Math.max(1.8, Math.round(cycleSec * 0.42 * 10) / 10);
  const exhale = Math.max(2.2, Math.round((cycleSec - inhale) * 10) / 10);
  return { inhale, holdIn: 0, exhale, holdOut: 0 };
}

export function getProtocolPhasePrompt(
  protocolId: QuickBreathProtocolId,
  phase: BreathPhase
): string {
  if (phase === 'Inhale') {
    if (protocolId === 'rapid_sigh') return 'Breathe in gently, then top up';
    if (protocolId === 'sleep_winddown') return 'Soft, quiet inhale';
    return 'Inhale smoothly';
  }
  if (phase === 'Hold (Full)') {
    if (protocolId === 'rapid_sigh') return 'Short top-up sip';
    return 'Pause lightly';
  }
  if (phase === 'Exhale') {
    if (protocolId === 'sleep_winddown') return 'Long slow exhale, soften shoulders';
    if (protocolId === 'rapid_sigh') return 'Long sigh out';
    return 'Exhale slowly';
  }
  return 'Rest empty';
}

export function resolveDoorTransition(
  door: ExperienceDoor,
  currentLayoutId?: string
): {
  door: ExperienceDoor;
  activeLayoutId: string;
  globalLens: ScienceLens;
  showDeepMetrics: boolean;
} {
  if (door === 'immerse') {
    return {
      door: 'immerse',
      activeLayoutId: 'alien_temple',
      globalLens: 'INTUITIVE',
      showDeepMetrics: false
    };
  }
  if (door === 'science') {
    const keepScienceLayout =
      currentLayoutId &&
      currentLayoutId !== 'alien_temple' &&
      currentLayoutId !== 'holistic_biofeedback' &&
      VALID_LAYOUT_IDS.has(currentLayoutId);
    return {
      door: 'science',
      activeLayoutId: keepScienceLayout ? currentLayoutId : 'consolidated_observatory',
      globalLens: 'CLASSICAL',
      showDeepMetrics: true
    };
  }
  return {
    door: 'calm',
    activeLayoutId: 'holistic_biofeedback',
    globalLens: 'INTUITIVE',
    showDeepMetrics: false
  };
}

function clampDuration(val: unknown, fallback: number, min: number, max: number): number {
  if (typeof val !== 'number' || !Number.isFinite(val)) return fallback;
  return Math.max(min, Math.min(max, val));
}

function sanitizePrefs(raw: Partial<WorkspacePrefsV1> | null | undefined): WorkspacePrefsV1 {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_WORKSPACE_PREFS };
  const door: ExperienceDoor = VALID_DOORS.has(raw.door as ExperienceDoor)
    ? (raw.door as ExperienceDoor)
    : DEFAULT_WORKSPACE_PREFS.door;
  const activeLayoutId =
    typeof raw.activeLayoutId === 'string' && VALID_LAYOUT_IDS.has(raw.activeLayoutId)
      ? raw.activeLayoutId
      : DEFAULT_WORKSPACE_PREFS.activeLayoutId;
  const globalLens: ScienceLens = VALID_LENSES.has(raw.globalLens as ScienceLens)
    ? (raw.globalLens as ScienceLens)
    : DEFAULT_WORKSPACE_PREFS.globalLens;
  const activeProtocol: QuickBreathProtocolId = VALID_PROTOCOLS.has(
    raw.activeProtocol as QuickBreathProtocolId
  )
    ? (raw.activeProtocol as QuickBreathProtocolId)
    : DEFAULT_WORKSPACE_PREFS.activeProtocol;
  const gridMode: 'bento' | 'stack' = VALID_GRID_MODES.has(raw.gridMode as 'bento' | 'stack')
    ? (raw.gridMode as 'bento' | 'stack')
    : DEFAULT_WORKSPACE_PREFS.gridMode;
  const simPreset: SimPreset =
    typeof raw.simPreset === 'string' && VALID_SIM_PRESETS.has(raw.simPreset)
      ? (raw.simPreset as SimPreset)
      : DEFAULT_WORKSPACE_PREFS.simPreset;
  const tuningSystem: TuningSystem = VALID_TUNING.has(raw.tuningSystem as TuningSystem)
    ? (raw.tuningSystem as TuningSystem)
    : DEFAULT_WORKSPACE_PREFS.tuningSystem;
  const userAge =
    typeof raw.userAge === 'number' && Number.isFinite(raw.userAge)
      ? Math.round(Math.max(12, Math.min(110, raw.userAge)))
      : DEFAULT_WORKSPACE_PREFS.userAge;

  const bc = raw.breathConfig;
  const breathConfig: BreathPatternConfig = {
    inhale: clampDuration(bc?.inhale, DEFAULT_WORKSPACE_PREFS.breathConfig.inhale, 1.5, 12),
    holdIn: clampDuration(bc?.holdIn, DEFAULT_WORKSPACE_PREFS.breathConfig.holdIn, 0, 12),
    exhale: clampDuration(bc?.exhale, DEFAULT_WORKSPACE_PREFS.breathConfig.exhale, 1.5, 14),
    holdOut: clampDuration(bc?.holdOut, DEFAULT_WORKSPACE_PREFS.breathConfig.holdOut, 0, 12)
  };

  return {
    version: 1,
    welcomed: typeof raw.welcomed === 'boolean' ? raw.welcomed : DEFAULT_WORKSPACE_PREFS.welcomed,
    door,
    activeLayoutId,
    globalLens,
    breathConfig,
    activeProtocol,
    simPreset,
    userAge,
    tuningSystem,
    gridMode,
    showDeepMetrics:
      typeof raw.showDeepMetrics === 'boolean'
        ? raw.showDeepMetrics
        : DEFAULT_WORKSPACE_PREFS.showDeepMetrics
  };
}

export function loadWorkspacePrefs(): WorkspacePrefsV1 {
  try {
    if (typeof localStorage === 'undefined') return { ...DEFAULT_WORKSPACE_PREFS };
    const raw = localStorage.getItem(WORKSPACE_PREFS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_WORKSPACE_PREFS };
    return sanitizePrefs(JSON.parse(raw) as Partial<WorkspacePrefsV1>);
  } catch {
    return { ...DEFAULT_WORKSPACE_PREFS };
  }
}

export function saveWorkspacePrefs(patch: Partial<WorkspacePrefsV1>): WorkspacePrefsV1 {
  const current = loadWorkspacePrefs();
  const next = sanitizePrefs({
    ...current,
    ...patch,
    breathConfig: patch.breathConfig ? { ...current.breathConfig, ...patch.breathConfig } : current.breathConfig
  });
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(WORKSPACE_PREFS_STORAGE_KEY, JSON.stringify(next));
    }
  } catch {
    // Storage full or restricted; keep running in memory.
  }
  return next;
}

// Browser-safe Screen Wake Lock manager (never throws in unsupported browsers or Node)
type WakeLockListener = (active: boolean) => void;

class WakeLockManager {
  private sentinel: { release?: () => Promise<void>; addEventListener?: (t: string, cb: () => void) => void } | null = null;
  private wanted = false;
  private active = false;
  private listenerAttached = false;
  private listeners = new Set<WakeLockListener>();

  private notify(): void {
    this.listeners.forEach(cb => {
      try {
        cb(this.active);
      } catch {
        // Ignore listener errors
      }
    });
  }

  private ensureVisibilityListener(): void {
    if (this.listenerAttached || typeof document === 'undefined') return;
    this.listenerAttached = true;
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && this.wanted && !this.active) {
        void this.requestSentinel();
      }
    });
  }

  private async requestSentinel(): Promise<void> {
    if (typeof navigator === 'undefined') return;
    const wl = (navigator as unknown as { wakeLock?: { request?: (t: string) => Promise<any> } }).wakeLock;
    if (!wl || typeof wl.request !== 'function') return;
    try {
      const sent = await wl.request('screen');
      if (!this.wanted) {
        await sent?.release?.();
        return;
      }
      this.sentinel = sent;
      this.active = true;
      this.notify();
      sent?.addEventListener?.('release', () => {
        if (this.sentinel === sent) {
          this.sentinel = null;
          this.active = false;
          this.notify();
        }
      });
    } catch {
      this.active = false;
      this.notify();
    }
  }

  setActive(nextWanted: boolean): void {
    this.ensureVisibilityListener();
    this.wanted = nextWanted;
    if (nextWanted) {
      if (!this.active && !this.sentinel) {
        void this.requestSentinel();
      }
    } else if (this.sentinel) {
      const current = this.sentinel;
      this.sentinel = null;
      this.active = false;
      this.notify();
      void current.release?.().catch?.(() => {});
    }
  }

  isActive(): boolean {
    return this.active;
  }

  subscribe(cb: WakeLockListener): () => void {
    this.listeners.add(cb);
    cb(this.active);
    return () => {
      this.listeners.delete(cb);
    };
  }
}

export const wakeLockManager = new WakeLockManager();
