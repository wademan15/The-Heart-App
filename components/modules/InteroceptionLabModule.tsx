import React, { useCallback, useEffect, useRef, useState } from 'react';
import { HeartPulse, Play, Square, Check, Keyboard, RotateCcw } from 'lucide-react';
import { ModuleWrapper } from '../ModuleWrapper';
import { DualLensPanel, MetricReadout } from '../shared/DualLensCard';
import { SensoryCueControls, EyesClosedPulseFrame } from '../shared/SensoryCueControls';
import { sensoryCueEngine } from '../../services/sensoryCueEngine';

type InteroTab = 'SCHANDRY' | 'WHITEHEAD';

interface SchandryTrial {
  id: number;
  durationSec: number;
  actualBeats: number;
  countedBeats: number;
  accuracy: number; // 0..1
}

interface WhiteheadTrial {
  id: number;
  condition: 'SYNC_200' | 'DELAY_500';
  response: 'SYNC_200' | 'DELAY_500';
  correct: boolean;
}

interface InteroceptionLabModuleProps {
  id: string;
  index: number;
  bpm: number;
  lastBeatTime: number;
  coherenceScore: number;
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

export const InteroceptionLabModule: React.FC<InteroceptionLabModuleProps> = ({
  id,
  index,
  bpm,
  lastBeatTime,
  coherenceScore,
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
  const [tab, setTab] = useState<InteroTab>('SCHANDRY');

  // --- SCHANDRY COUNTING STATE ---
  const [windowSec, setWindowSec] = useState<25 | 35 | 45>(25);
  const [schandryPhase, setSchandryPhase] = useState<'IDLE' | 'COUNTING' | 'INPUT'>('IDLE');
  const [schandryRemaining, setSchandryRemaining] = useState<number>(25);
  const [countedInput, setCountedInput] = useState<string>('');
  const [schandryTrials, setSchandryTrials] = useState<SchandryTrial[]>([]);
  const actualBeatsRef = useRef<number>(0);
  const lastRecordedBeatTsRef = useRef<number>(0);

  // --- WHITEHEAD R+200ms vs R+500ms STATE ---
  const [whPhase, setWhPhase] = useState<'IDLE' | 'LISTENING' | 'JUDGING'>('IDLE');
  const [whTonesPlayed, setWhTonesPlayed] = useState<number>(0);
  const [whTrials, setWhTrials] = useState<WhiteheadTrial[]>([]);
  const whConditionRef = useRef<'SYNC_200' | 'DELAY_500'>('SYNC_200');
  const whPhaseRef = useRef(whPhase);
  whPhaseRef.current = whPhase;
  const whTonesRef = useRef(0);
  const whPromptTimeoutRef = useRef<number | null>(null);

  // Clean up any active protocol timers/speech on power-off or unmount
  useEffect(() => {
    if (!isPowered) {
      if (whPromptTimeoutRef.current !== null) {
        window.clearTimeout(whPromptTimeoutRef.current);
        whPromptTimeoutRef.current = null;
      }
      setSchandryPhase('IDLE');
      setWhPhase('IDLE');
    }
    return () => {
      if (whPromptTimeoutRef.current !== null) {
        window.clearTimeout(whPromptTimeoutRef.current);
        whPromptTimeoutRef.current = null;
      }
    };
  }, [isPowered]);

  // Track every live R-peak arriving from Polar H10 / BLE / Simulator
  useEffect(() => {
    if (!isPowered || lastBeatTime <= 0 || lastBeatTime === lastRecordedBeatTsRef.current) return;
    lastRecordedBeatTsRef.current = lastBeatTime;

    if (schandryPhase === 'COUNTING') {
      actualBeatsRef.current += 1;
    }

    if (whPhaseRef.current === 'LISTENING') {
      const offsetMs = whConditionRef.current === 'SYNC_200' ? 200 : 500;
      sensoryCueEngine.playScheduledTone(offsetMs, 587.33, 60, 0);
      whTonesRef.current += 1;
      setWhTonesPlayed(whTonesRef.current);

      if (whTonesRef.current >= 8) {
        setWhPhase('JUDGING');
        if (whPromptTimeoutRef.current !== null) {
          window.clearTimeout(whPromptTimeoutRef.current);
        }
        whPromptTimeoutRef.current = window.setTimeout(() => {
          whPromptTimeoutRef.current = null;
          if (whPhaseRef.current === 'JUDGING') {
            sensoryCueEngine.speak(
              'Were the tones in sync with your heartbeat, or delayed? Press S for sync, or D for delayed.',
              { interrupt: true }
            );
          }
        }, 650);
      }
    }
  }, [lastBeatTime, isPowered, schandryPhase]);

  // Schandry Countdown Timer
  useEffect(() => {
    if (schandryPhase !== 'COUNTING') return;
    const startTs = performance.now();
    const timer = window.setInterval(() => {
      const elapsed = (performance.now() - startTs) / 1000;
      const rem = Math.max(0, windowSec - elapsed);
      setSchandryRemaining(rem);
      if (rem <= 0) {
        window.clearInterval(timer);
        // Fallback count if user hasn't started sensor yet: estimate cleanly from current BPM if > 0
        if (actualBeatsRef.current === 0 && bpm > 0) {
          actualBeatsRef.current = Math.round((bpm / 60) * windowSec);
        }
        setSchandryPhase('INPUT');
        sensoryCueEngine.playChime('bowl', { freqHz: 256 });
        sensoryCueEngine.speak('Stop counting. Open your eyes and enter the number of heartbeats you felt.', {
          interrupt: true
        });
      }
    }, 120);
    return () => window.clearInterval(timer);
  }, [schandryPhase, windowSec, bpm]);

  const startSchandry = () => {
    actualBeatsRef.current = 0;
    setCountedInput('');
    setSchandryRemaining(windowSec);
    setSchandryPhase('COUNTING');
    sensoryCueEngine.playChime('crystal', { freqHz: 528 });
    sensoryCueEngine.speak(
      `Close your eyes. Silently count your heartbeats without touching your pulse for ${windowSec} seconds, starting now.`,
      { interrupt: true }
    );
  };

  const submitSchandryCount = (e: React.FormEvent) => {
    e.preventDefault();
    const counted = Math.max(0, parseInt(countedInput, 10));
    if (Number.isNaN(counted)) return;
    const actual = Math.max(1, actualBeatsRef.current);
    const acc = Math.max(0, Math.min(1, 1 - Math.abs(actual - counted) / actual));

    const trial: SchandryTrial = {
      id: Date.now(),
      durationSec: windowSec,
      actualBeats: actual,
      countedBeats: counted,
      accuracy: +acc.toFixed(3)
    };
    setSchandryTrials(prev => [trial, ...prev].slice(0, 12));
    setSchandryPhase('IDLE');
    sensoryCueEngine.playChime('lock', { freqHz: 440 });
    sensoryCueEngine.speak(
      `Actual beats ${actual}. Counted ${counted}. Interoceptive accuracy ${Math.round(acc * 100)} percent.`,
      { interrupt: true }
    );
  };

  const startWhiteheadTrial = useCallback(() => {
    const cond: 'SYNC_200' | 'DELAY_500' = Math.random() < 0.5 ? 'SYNC_200' : 'DELAY_500';
    whConditionRef.current = cond;
    whTonesRef.current = 0;
    setWhTonesPlayed(0);
    setWhPhase('LISTENING');
    sensoryCueEngine.speak('Close your eyes and listen to eight heartbeat tones.', { interrupt: true });
  }, []);

  const submitWhiteheadJudgment = useCallback((choice: 'SYNC_200' | 'DELAY_500') => {
    if (whPhaseRef.current !== 'JUDGING') return;
    const actual = whConditionRef.current;
    const correct = choice === actual;
    const trial: WhiteheadTrial = {
      id: Date.now(),
      condition: actual,
      response: choice,
      correct
    };
    setWhTrials(prev => [trial, ...prev].slice(0, 20));
    setWhPhase('IDLE');
    sensoryCueEngine.playChime(correct ? 'lock' : 'release', { freqHz: correct ? 528 : 330 });
    sensoryCueEngine.speak(
      correct
        ? `Correct. Those tones were ${actual === 'SYNC_200' ? 'synchronous' : 'delayed'}.`
        : `Missed. Those tones were actually ${actual === 'SYNC_200' ? 'synchronous' : 'delayed'}.`,
      { interrupt: true }
    );
  }, []);

  // Eyes-closed S / D keyboard shortcuts for Whitehead discrimination
  useEffect(() => {
    if (tab !== 'WHITEHEAD' || whPhase !== 'JUDGING') return;
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key === 's' || e.key === 'S') {
        e.preventDefault();
        submitWhiteheadJudgment('SYNC_200');
      } else if (e.key === 'd' || e.key === 'D') {
        e.preventDefault();
        submitWhiteheadJudgment('DELAY_500');
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [tab, whPhase, submitWhiteheadJudgment]);

  const meanSchandryAcc =
    schandryTrials.length > 0
      ? Math.round(
          (schandryTrials.reduce((a, t) => a + t.accuracy, 0) / schandryTrials.length) * 100
        )
      : null;

  const whCorrectCount = whTrials.filter(t => t.correct).length;
  const whAccuracyPct =
    whTrials.length > 0 ? Math.round((whCorrectCount / whTrials.length) * 100) : null;

  // Approximate d-prime (Signal Detection sensitivity)
  const whDPrime = (() => {
    if (whTrials.length < 4) return null;
    const syncTrials = whTrials.filter(t => t.condition === 'SYNC_200');
    const delayTrials = whTrials.filter(t => t.condition === 'DELAY_500');
    if (!syncTrials.length || !delayTrials.length) return null;
    const hitRate = Math.min(0.95, Math.max(0.05, syncTrials.filter(t => t.response === 'SYNC_200').length / syncTrials.length));
    const faRate = Math.min(0.95, Math.max(0.05, delayTrials.filter(t => t.response === 'SYNC_200').length / delayTrials.length));
    // Rational inverse-normal approximation
    const invNorm = (p: number) => Math.sqrt(2) * Math.atanh(2 * p - 1) * 0.79;
    return +(invNorm(hitRate) - invNorm(faRate)).toFixed(2);
  })();

  const isRunningActive = schandryPhase === 'COUNTING' || whPhase === 'LISTENING';

  return (
    <ModuleWrapper
      id={id}
      index={index}
      title="Interoception & Heartbeat-Evoked Potential (HEP) Lab"
      subtitle="Schandry Counting Task · Whitehead R+200ms vs R+500ms Discrimination"
      icon={<HeartPulse className="w-4 h-4 text-rose-400" />}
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
        <SensoryCueControls isDarkMode={isDarkMode} />

        {/* Protocol Tabs */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div
            className={`inline-flex items-center p-1 rounded-lg border ${
              isDarkMode ? 'bg-slate-900/70 border-slate-800' : 'bg-slate-100 border-slate-200'
            }`}
          >
            <button
              type="button"
              onClick={() => {
                setTab('SCHANDRY');
                if (whPhase !== 'IDLE') {
                  if (whPromptTimeoutRef.current !== null) {
                    window.clearTimeout(whPromptTimeoutRef.current);
                    whPromptTimeoutRef.current = null;
                  }
                  setWhPhase('IDLE');
                  sensoryCueEngine.cancelSpeech();
                }
              }}
              className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                tab === 'SCHANDRY'
                  ? isDarkMode
                    ? 'bg-slate-800 text-rose-300'
                    : 'bg-white text-slate-900 shadow-sm'
                  : isDarkMode
                    ? 'text-slate-400 hover:text-slate-200'
                    : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Schandry Counting
            </button>
            <button
              type="button"
              onClick={() => {
                setTab('WHITEHEAD');
                if (schandryPhase === 'COUNTING') {
                  setSchandryPhase('IDLE');
                  sensoryCueEngine.cancelSpeech();
                }
              }}
              className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                tab === 'WHITEHEAD'
                  ? isDarkMode
                    ? 'bg-slate-800 text-rose-300'
                    : 'bg-white text-slate-900 shadow-sm'
                  : isDarkMode
                    ? 'text-slate-400 hover:text-slate-200'
                    : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Whitehead Sync / Delay
            </button>
          </div>

          <span className="text-[11px] font-mono text-slate-400">
            Live Sensor: {bpm > 0 ? `${Math.round(bpm)} BPM` : 'Start Simulator or Sensor'}
          </span>
        </div>

        {/* Active Protocol Stage */}
        <EyesClosedPulseFrame
          intensity={isRunningActive ? 0.78 : 0.15}
          accentHex="#f43f5e"
          active={isRunningActive}
          isDarkMode={isDarkMode}
        >
          <div className={`p-5 ${isDarkMode ? 'bg-[#070a11]' : 'bg-slate-50'}`}>
            {tab === 'SCHANDRY' ? (
              <div className="flex flex-col items-center text-center gap-4">
                <div className="flex items-center gap-2 text-xs font-mono text-slate-400">
                  <span>Window Length:</span>
                  {([25, 35, 45] as const).map(sec => (
                    <button
                      key={sec}
                      type="button"
                      disabled={schandryPhase === 'COUNTING'}
                      onClick={() => setWindowSec(sec)}
                      className={`px-2.5 py-1 rounded border text-[11px] ${
                        windowSec === sec
                          ? 'bg-rose-500/20 text-rose-300 border-rose-500/40'
                          : isDarkMode
                            ? 'border-slate-800 text-slate-400'
                            : 'border-slate-200 text-slate-600'
                      } disabled:opacity-40`}
                    >
                      {sec}s
                    </button>
                  ))}
                </div>

                {schandryPhase === 'IDLE' && (
                  <>
                    <p className={`text-sm max-w-md ${isDarkMode ? 'text-slate-300' : 'text-slate-700'}`}>
                      Close your eyes without taking your pulse. Count every heartbeat you feel inside your chest between the opening crystal chime and closing Tibetan bowl.
                    </p>
                    <button
                      type="button"
                      onClick={startSchandry}
                      className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-rose-500 hover:bg-rose-400 text-white font-semibold text-xs transition-colors"
                    >
                      <Play size={14} fill="currentColor" />
                      <span>Begin {windowSec}s Eyes-Closed Window</span>
                    </button>
                  </>
                )}

                {schandryPhase === 'COUNTING' && (
                  <div className="flex flex-col items-center gap-3 py-2">
                    <div className="text-3xl font-mono font-semibold tabular-nums text-rose-400">
                      {schandryRemaining.toFixed(0)}s
                    </div>
                    <p className="text-xs font-mono text-slate-400">
                      Counting silently with eyes closed... actual R-peaks hidden until chime.
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        setSchandryPhase('IDLE');
                        sensoryCueEngine.cancelSpeech();
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-700 text-xs text-slate-300 hover:text-white"
                    >
                      <Square size={11} fill="currentColor" />
                      <span>Cancel</span>
                    </button>
                  </div>
                )}

                {schandryPhase === 'INPUT' && (
                  <form onSubmit={submitSchandryCount} className="flex flex-col sm:flex-row items-center gap-2.5">
                    <input
                      type="number"
                      min={0}
                      max={200}
                      autoFocus
                      value={countedInput}
                      onChange={e => setCountedInput(e.target.value)}
                      placeholder="Beats felt (e.g. 26)"
                      className={`px-3.5 py-2 rounded-lg border font-mono text-sm w-48 ${
                        isDarkMode
                          ? 'bg-slate-900 border-slate-700 text-white'
                          : 'bg-white border-slate-300 text-slate-900'
                      }`}
                    />
                    <button
                      type="submit"
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs"
                    >
                      <Check size={14} />
                      <span>Score Trial</span>
                    </button>
                  </form>
                )}
              </div>
            ) : (
              <div className="flex flex-col items-center text-center gap-4">
                {whPhase === 'IDLE' && (
                  <>
                    <p className={`text-sm max-w-md ${isDarkMode ? 'text-slate-300' : 'text-slate-700'}`}>
                      On each trial, eight short tones trigger automatically from your live R-peaks—either synchronously at <span className="font-mono text-cyan-400">R + 200 ms</span> (systole) or delayed at <span className="font-mono text-amber-400">R + 500 ms</span> (diastole).
                    </p>
                    <button
                      type="button"
                      disabled={bpm <= 0}
                      onClick={startWhiteheadTrial}
                      className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-rose-500 hover:bg-rose-400 text-white font-semibold text-xs transition-colors disabled:opacity-40"
                    >
                      <Play size={14} fill="currentColor" />
                      <span>Start Whitehead Trial (8 R-Peak Tones)</span>
                    </button>
                  </>
                )}

                {whPhase === 'LISTENING' && (
                  <div className="flex flex-col items-center gap-2 py-2">
                    <div className="text-2xl font-mono font-semibold tabular-nums text-amber-400">
                      Tone {whTonesPlayed} / 8
                    </div>
                    <p className="text-xs font-mono text-slate-400">
                      Listen with eyes closed... sensing whether tones match your internal heartbeat.
                    </p>
                  </div>
                )}

                {whPhase === 'JUDGING' && (
                  <div className="flex flex-col items-center gap-3">
                    <div className="flex items-center gap-1.5 text-xs font-mono text-slate-400">
                      <Keyboard size={13} />
                      <span>Judge with eyes closed: Press S (In-Sync) or D (Delayed)</span>
                    </div>
                    <div className="flex flex-wrap items-center justify-center gap-3">
                      <button
                        type="button"
                        onClick={() => submitWhiteheadJudgment('SYNC_200')}
                        className="px-5 py-2.5 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-semibold text-xs"
                      >
                        In-Sync · R+200ms (S)
                      </button>
                      <button
                        type="button"
                        onClick={() => submitWhiteheadJudgment('DELAY_500')}
                        className="px-5 py-2.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-xs"
                      >
                        Delayed · R+500ms (D)
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </EyesClosedPulseFrame>

        {/* Readout Strip */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5">
          <MetricReadout
            label="Schandry IAcc"
            value={meanSchandryAcc !== null ? meanSchandryAcc : '--'}
            unit="%"
            sublabel={`${schandryTrials.length} window${schandryTrials.length === 1 ? '' : 's'}`}
            accentColor={meanSchandryAcc !== null && meanSchandryAcc >= 75 ? '#10b981' : '#f43f5e'}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label="Whitehead Acc"
            value={whAccuracyPct !== null ? whAccuracyPct : '--'}
            unit="%"
            sublabel={`${whCorrectCount}/${whTrials.length} correct`}
            accentColor={whAccuracyPct !== null && whAccuracyPct >= 70 ? '#10b981' : undefined}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label="Sensitivity d′"
            value={whDPrime !== null ? whDPrime.toFixed(2) : '--'}
            sublabel={whDPrime !== null ? (whDPrime >= 1.0 ? 'High Cardiac Awareness' : 'Developing') : 'Need ≥4 trials'}
            isDarkMode={isDarkMode}
          />
          <MetricReadout
            label="Context Coherence"
            value={Math.round(coherenceScore)}
            unit="%"
            sublabel="Autonomic Quietness"
            isDarkMode={isDarkMode}
          />
        </div>

        {(schandryTrials.length > 0 || whTrials.length > 0) && (
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => {
                setSchandryTrials([]);
                setWhTrials([]);
              }}
              className="inline-flex items-center gap-1 text-[11px] font-mono text-slate-400 hover:text-slate-200"
            >
              <RotateCcw size={11} /> Reset Trial History
            </button>
          </div>
        )}

        <DualLensPanel
          classicalTitle="Empirical Cardiac Interoception (Schandry & Whitehead Paradigms)"
          classicalBody="Quantifies interoceptive accuracy using the two gold-standard psychophysiological protocols: silent heartbeat counting (Schandry 1981) and R-peak-locked 200 ms vs. 500 ms tone discrimination (Whitehead 1977). Higher accuracy correlates with stronger cortical Heartbeat-Evoked Potential (HEP) amplitude in insular and somatosensory cortex."
          classicalFormula="IAcc = 1 − |N_real − N_counted| / N_real · d′ = Z(Hit) − Z(FalseAlarm)"
          frontierTitle="Heart–Brain Afferent Channel Calibration"
          frontierBody="Burleson & Schwartz (2005) and Palantzas & Anagnostouli (2026) emphasize that accurate conscious reception of cardiac timing reflects an open vagal-afferent and somatic Heart–Brain Axis—training interoceptive awareness strengthens sensitivity to subtle autonomic shifts before conscious appraisal."
          frontierCitation="Schandry (1981) Psychophysiology · Whitehead (1977) · Palantzas & Anagnostouli (2026)"
          isDarkMode={isDarkMode}
        />
      </div>
    </ModuleWrapper>
  );
};
