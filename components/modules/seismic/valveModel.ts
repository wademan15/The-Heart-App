import type React from 'react';
import type { CanvasDrawContext } from '../../shared/CanvasStage';
import type {
  ScgDetectionMode,
  SeismicEvaluation,
  SeismicHistoryPoint,
  SeismicRawSnapshot
} from '../../../services/seismicDsp';
import type { CalmBeat, KeptBeat } from '../../../services/valveBeats';
import type { SteadyBeat } from './valveCanvas';
import type { ValveView } from './ValveHeartStage';

/** What the three modes share. Numbers that move are read twice a second. */
export interface ValveModel {
  isDarkMode: boolean;
  isHidden: boolean;
  isPowered: boolean;
  snap: SeismicRawSnapshot;
  evaluation: SeismicEvaluation;
  /** The visit: time still. */
  quietSec: number;
  goalSec: number;
  atGoal: boolean;
  sentence: string;
  beat: React.MutableRefObject<SteadyBeat | null>;
  view: React.MutableRefObject<ValveView>;
  kept: readonly KeptBeat[];
  calm: CalmBeat | null;
  listening: boolean;
  onListen: () => void;
  /** The headphone button: whether a visit is heard. */
  soundOn: boolean;
  /** Nothing can be heard: the app is muted, or the sound is off. */
  silent: boolean;
  onTurnSoundOn: () => void;
  notice: string | null;
}

export interface ValveExpertTools {
  mode: ScgDetectionMode;
  onMode: (mode: ScgDetectionMode) => void;
  gain: 1 | 2 | 4;
  onGain: (gain: 1 | 2 | 4) => void;
  frozen: boolean;
  onFreeze: () => void;
  onExport: () => void;
  history: readonly SeismicHistoryPoint[];
  drawEcg: (frame: CanvasDrawContext) => void;
  drawChest: (frame: CanvasDrawContext) => void;
  drawSpectrogram: (frame: CanvasDrawContext) => void;
  onChestHover: (x: number | null) => void;
}
