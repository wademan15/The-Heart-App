import React, { useEffect, useId, useRef, useState } from 'react';
import {
  Play,
  Square,
  RotateCcw,
  Bell,
  MessageSquare,
  Volume2,
  Download,
  Check
} from 'lucide-react';
import {
  sensoryCueEngine,
  type SensoryCueConfig
} from '../../services/sensoryCueEngine';
import { VOICES, type VoiceId } from '../../services/voiceCatalog';
import { voicePlayer } from '../../services/voicePlayer';

interface VoiceCustomizerPanelProps {
  isDarkMode?: boolean;
  compact?: boolean;
  showEnableToggle?: boolean;
}

type OfflineSaveStatus =
  | { kind: 'idle' }
  | { kind: 'saving'; done: number; total: number }
  | { kind: 'done' }
  | { kind: 'partial'; failed: number };

/** The five voices with a sample each, and a button that keeps the chosen one on this device. */
export const VoicePicker: React.FC<{ isDarkMode: boolean }> = ({ isDarkMode }) => {
  const headingId = useId();
  const [cfg, setCfg] = useState<SensoryCueConfig>(() => sensoryCueEngine.getConfig());
  const [isSpeaking, setIsSpeaking] = useState<boolean>(() => sensoryCueEngine.isSpeaking());
  const [previewVoiceId, setPreviewVoiceId] = useState<VoiceId | null>(null);
  const [saveStatusByVoice, setSaveStatusByVoice] = useState<Partial<Record<VoiceId, OfflineSaveStatus>>>({});
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => sensoryCueEngine.subscribe(setCfg), []);
  useEffect(
    () =>
      sensoryCueEngine.subscribeSpeaking(speaking => {
        setIsSpeaking(speaking);
        if (!speaking) setPreviewVoiceId(null);
      }),
    []
  );

  const activeVoice = VOICES.find(v => v.id === cfg.voiceId) ?? VOICES[0];
  const saveStatus: OfflineSaveStatus = saveStatusByVoice[cfg.voiceId] ?? { kind: 'idle' };

  const handleSelectVoice = (voiceId: VoiceId) => {
    sensoryCueEngine.updateConfig({ voiceId });
    setPreviewVoiceId(voiceId);
    sensoryCueEngine.previewVoice(voiceId);
  };

  const handleSampleVoice = (voiceId: VoiceId) => {
    if (isSpeaking && previewVoiceId === voiceId) {
      sensoryCueEngine.cancelSpeech();
      return;
    }
    setPreviewVoiceId(voiceId);
    sensoryCueEngine.previewVoice(voiceId);
  };

  const handleSaveOffline = async () => {
    const targetVoice = cfg.voiceId;
    if (saveStatusByVoice[targetVoice]?.kind === 'saving') return;

    setSaveStatusByVoice(prev => ({
      ...prev,
      [targetVoice]: { kind: 'saving', done: 0, total: 1 }
    }));

    const failed = await voicePlayer.saveOffline(targetVoice, (done, total) => {
      if (!mountedRef.current) return;
      setSaveStatusByVoice(prev => ({
        ...prev,
        [targetVoice]: { kind: 'saving', done, total }
      }));
    });

    if (!mountedRef.current) return;
    setSaveStatusByVoice(prev => ({
      ...prev,
      [targetVoice]: failed === 0 ? { kind: 'done' } : { kind: 'partial', failed }
    }));
  };

  const labelCls = isDarkMode ? 'text-slate-400' : 'text-slate-600';
  const borderCls = isDarkMode ? 'border-slate-800/90' : 'border-slate-200';

  return (
    <div className="space-y-2.5">
      {/* Five Recorded Voices Radio Group */}
      <div>
        <div
          id={headingId}
          className="sr-only"
        >
          Voice
        </div>
        <div
          role="radiogroup"
          aria-labelledby={headingId}
          className="space-y-1.5"
        >
          {VOICES.map(voice => {
            const selected = cfg.voiceId === voice.id;
            const samplePlaying = isSpeaking && previewVoiceId === voice.id;
            return (
              <div
                key={voice.id}
                className={`min-h-[44px] flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg border transition-colors ${
                  selected
                    ? isDarkMode
                      ? 'border-amber-500/55 bg-amber-500/15 text-amber-100'
                      : 'border-amber-500 bg-amber-50 text-amber-950'
                    : isDarkMode
                      ? 'border-slate-800 bg-slate-900/55 text-slate-200 hover:border-slate-700'
                      : 'border-slate-200 bg-white text-slate-800 hover:border-slate-300'
                }`}
              >
                <label className="flex-1 min-w-0 flex items-center gap-2.5 cursor-pointer py-0.5">
                  <input
                    type="radio"
                    name={headingId}
                    value={voice.id}
                    checked={selected}
                    onChange={() => handleSelectVoice(voice.id)}
                    onClick={() => {
                      if (selected) handleSampleVoice(voice.id);
                    }}
                    className="sr-only"
                  />
                  <span
                    aria-hidden="true"
                    className={`h-4 w-4 rounded-full border flex items-center justify-center shrink-0 ${
                      selected
                        ? isDarkMode
                          ? 'border-amber-400 bg-amber-400/20'
                          : 'border-amber-600 bg-amber-100'
                        : isDarkMode
                          ? 'border-slate-600 bg-slate-900'
                          : 'border-slate-300 bg-white'
                    }`}
                  >
                    {selected && (
                      <span
                        className={`h-2 w-2 rounded-full ${
                          isDarkMode ? 'bg-amber-300' : 'bg-amber-600'
                        }`}
                      />
                    )}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-xs font-semibold leading-tight">{voice.name}</span>
                    <span
                      className={`block text-[11px] leading-snug mt-0.5 ${
                        selected
                          ? isDarkMode
                            ? 'text-amber-200/80'
                            : 'text-amber-900/80'
                          : labelCls
                      }`}
                    >
                      {voice.description}
                    </span>
                  </span>
                </label>

                <button
                  type="button"
                  onClick={() => handleSampleVoice(voice.id)}
                  aria-label={samplePlaying ? `Stop ${voice.name} sample` : `Play ${voice.name} sample`}
                  className={`h-8 w-8 inline-flex items-center justify-center rounded-md border shrink-0 transition-colors ${
                    samplePlaying
                      ? 'border-rose-500/45 bg-rose-500/15 text-rose-700 dark:text-rose-300'
                      : isDarkMode
                        ? 'border-slate-700 bg-slate-900/80 text-slate-300 hover:text-white hover:border-slate-600'
                        : 'border-slate-200 bg-slate-50 text-slate-700 hover:text-slate-950 hover:border-slate-300'
                  }`}
                >
                  {samplePlaying ? (
                    <Square size={10} fill="currentColor" />
                  ) : (
                    <Play size={11} fill="currentColor" />
                  )}
                </button>
              </div>
            );
          })}
        </div>
      </div>

      {/* Offline Download for Selected Voice. The private copy carries only a few of the clips */}
      {import.meta.env.VITE_DIAL_IN !== '1' && <div className={`pt-2 border-t space-y-1.5 ${borderCls}`}>
        <button
          type="button"
          onClick={handleSaveOffline}
          disabled={saveStatus.kind === 'saving' || saveStatus.kind === 'done'}
          className={`w-full min-h-[40px] px-3 py-2 rounded-lg border text-xs font-medium inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-80 ${
            saveStatus.kind === 'done'
              ? isDarkMode
                ? 'border-emerald-500/45 bg-emerald-500/15 text-emerald-200'
                : 'border-emerald-500 bg-emerald-50 text-emerald-800'
              : isDarkMode
                ? 'border-slate-700 bg-slate-900/75 text-slate-200 hover:text-white hover:border-slate-600'
                : 'border-slate-300 bg-white text-slate-800 hover:text-slate-950 hover:border-slate-400'
          }`}
        >
          {saveStatus.kind === 'done' ? (
            <>
              <Check size={13} />
              <span>{activeVoice.name} saved for offline use</span>
            </>
          ) : saveStatus.kind === 'saving' ? (
            <>
              <Download size={13} />
              <span className="tabular-nums">
                Saving {activeVoice.name}... {saveStatus.done} / {saveStatus.total}
              </span>
            </>
          ) : saveStatus.kind === 'partial' ? (
            <>
              <Download size={13} />
              <span>
                {saveStatus.failed} clip{saveStatus.failed === 1 ? '' : 's'} missed — retry offline save
              </span>
            </>
          ) : (
            <>
              <Download size={13} />
              <span>Save this voice for offline use</span>
            </>
          )}
        </button>

        {saveStatus.kind === 'saving' && saveStatus.total > 0 && (
          <div
            role="progressbar"
            aria-valuenow={saveStatus.done}
            aria-valuemin={0}
            aria-valuemax={saveStatus.total}
            aria-label={`Saving ${activeVoice.name} for offline use`}
            className={`w-full h-1.5 rounded-full overflow-hidden ${
              isDarkMode ? 'bg-slate-800' : 'bg-slate-200'
            }`}
          >
            <div
              className="h-full bg-amber-400 transition-all duration-150"
              style={{ width: `${Math.round((saveStatus.done / saveStatus.total) * 100)}%` }}
            />
          </div>
        )}
      </div>}
    </div>
  );
};

export const VoiceCustomizerPanel: React.FC<VoiceCustomizerPanelProps> = ({
  isDarkMode = true,
  compact = false,
  showEnableToggle = false
}) => {
  const [cfg, setCfg] = useState<SensoryCueConfig>(() => sensoryCueEngine.getConfig());
  const [isSpeaking, setIsSpeaking] = useState<boolean>(() => sensoryCueEngine.isSpeaking());

  useEffect(() => sensoryCueEngine.subscribe(setCfg), []);
  useEffect(() => sensoryCueEngine.subscribeSpeaking(setIsSpeaking), []);

  const activeVoice = VOICES.find(v => v.id === cfg.voiceId) ?? VOICES[0];
  const effectiveVoiceVolPct = Math.round(cfg.masterVolume * cfg.voiceVolume * 100);

  const handleToggleHeaderPreview = () => {
    if (isSpeaking) {
      sensoryCueEngine.cancelSpeech();
    } else {
      sensoryCueEngine.previewVoice(cfg.voiceId);
    }
  };

  const labelCls = isDarkMode ? 'text-slate-400' : 'text-slate-600';
  const valueCls = isDarkMode ? 'text-slate-200' : 'text-slate-900';
  const borderCls = isDarkMode ? 'border-slate-800/90' : 'border-slate-200';

  return (
    <div className={compact ? 'space-y-2.5' : 'space-y-3'}>
      {/* Header Row */}
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <span className={`text-xs font-semibold ${valueCls}`}>Voice Studio</span>
          </div>
          <div className="text-[10px] font-mono text-slate-500 leading-snug break-words">
            {activeVoice.name} · {activeVoice.description}
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => sensoryCueEngine.resetVoiceDefaults()}
            title="Reset voice settings to default"
            aria-label="Reset voice settings to default"
            className={`h-7 w-7 inline-flex items-center justify-center rounded-md border transition-colors ${
              isDarkMode
                ? 'border-slate-800 bg-slate-900/70 text-slate-400 hover:text-slate-200 hover:border-slate-700'
                : 'border-slate-200 bg-white text-slate-500 hover:text-slate-900 hover:border-slate-300'
            }`}
          >
            <RotateCcw size={12} />
          </button>

          <button
            type="button"
            onClick={handleToggleHeaderPreview}
            aria-label={isSpeaking ? 'Stop voice preview' : 'Test voice'}
            className={`h-7 px-2.5 inline-flex items-center gap-1.5 rounded-md border text-xs font-medium transition-colors whitespace-nowrap ${
              isSpeaking
                ? 'border-rose-500/45 bg-rose-500/15 text-rose-800 dark:text-rose-300 hover:bg-rose-500/25'
                : isDarkMode
                  ? 'border-amber-500/45 bg-amber-500/15 text-amber-300 hover:bg-amber-500/25'
                  : 'border-amber-400 bg-amber-50 text-amber-800 hover:bg-amber-100'
            }`}
          >
            {isSpeaking ? (
              <>
                <Square size={10} fill="currentColor" />
                <span>Stop</span>
              </>
            ) : (
              <>
                <Play size={10} fill="currentColor" />
                <span>Test</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Optional Voice Master On/Off Row */}
      {showEnableToggle && (
        <button
          type="button"
          onClick={() => {
            const next = !cfg.voiceEnabled;
            sensoryCueEngine.updateConfig({ voiceEnabled: next });
            if (next) sensoryCueEngine.speak('Voice guidance on', { interrupt: true });
          }}
          aria-pressed={cfg.voiceEnabled}
          className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg border text-xs transition-colors ${
            cfg.voiceEnabled
              ? isDarkMode
                ? 'bg-amber-500/15 border-amber-500/40 text-amber-300'
                : 'bg-amber-50 border-amber-300 text-amber-800'
              : isDarkMode
                ? 'border-slate-800 bg-slate-900/50 text-slate-400'
                : 'border-slate-200 bg-slate-50 text-slate-600'
          }`}
        >
          <span className="inline-flex items-center gap-2 font-medium">
            <MessageSquare size={12} /> Spoken Prompts
          </span>
          <span className="font-mono text-[10px]">{cfg.voiceEnabled ? 'ON' : 'OFF'}</span>
        </button>
      )}

      <VoicePicker isDarkMode={isDarkMode} />

      {/* Voice Volume Balance */}
      <div className={`pt-2 border-t ${borderCls}`}>
        <div className="flex items-center justify-between text-xs mb-1">
          <span className={`inline-flex items-center gap-1 ${labelCls}`}>
            <Volume2 size={11} /> Voice Level
          </span>
          <span className={`font-mono text-[10px] tabular-nums ${valueCls}`}>
            {Math.round(cfg.voiceVolume * 100)}%
            <span className="text-slate-500 ml-1">({effectiveVoiceVolPct}% eff)</span>
          </span>
        </div>
        <input
          type="range"
          min={0.1}
          max={1.0}
          step={0.05}
          value={cfg.voiceVolume}
          onChange={e =>
            sensoryCueEngine.updateConfig({ voiceVolume: parseFloat(e.target.value) })
          }
          aria-label="Voice volume balance"
          className="w-full accent-amber-400 cursor-pointer"
        />
      </div>

      {/* Lead-in Chime Option */}
      <div className={`pt-2 border-t ${borderCls}`}>
        <button
          type="button"
          onClick={() =>
            sensoryCueEngine.updateConfig({ voiceLeadInChime: !cfg.voiceLeadInChime })
          }
          aria-pressed={cfg.voiceLeadInChime}
          className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg border text-xs transition-colors ${
            cfg.voiceLeadInChime
              ? isDarkMode
                ? 'bg-cyan-500/15 border-cyan-500/40 text-cyan-300'
                : 'bg-cyan-50 border-cyan-300 text-cyan-800'
              : isDarkMode
                ? 'border-slate-800 bg-slate-900/50 text-slate-400 hover:text-slate-200'
                : 'border-slate-200 bg-white text-slate-600 hover:text-slate-900'
          }`}
          title="Play a soft crystal tone before each spoken prompt to gently orient attention"
        >
          <span className="inline-flex items-center gap-1.5">
            <Bell size={12} /> Soft Lead-in Chime
          </span>
          <span className="font-mono text-[10px]">{cfg.voiceLeadInChime ? 'ON' : 'OFF'}</span>
        </button>
      </div>

    </div>
  );
};
