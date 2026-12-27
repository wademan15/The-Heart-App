import React, { useEffect, useMemo, useState } from 'react';
import {
  Play,
  Square,
  RotateCcw,
  Bell,
  MessageSquare,
  Volume2
} from 'lucide-react';
import {
  sensoryCueEngine,
  SensoryCueConfig,
  VOICE_PRESETS,
  DEFAULT_VOICE_PREVIEW_PHRASE
} from '../../services/sensoryCueEngine';

interface VoiceCustomizerPanelProps {
  isDarkMode?: boolean;
  compact?: boolean;
  showEnableToggle?: boolean;
}

const getLangCode = (lang: string): string => {
  if (!lang) return 'other';
  return lang.split(/[-_]/)[0].toLowerCase();
};

export const VoiceCustomizerPanel: React.FC<VoiceCustomizerPanelProps> = ({
  isDarkMode = true,
  compact = false,
  showEnableToggle = false
}) => {
  const [cfg, setCfg] = useState<SensoryCueConfig>(() => sensoryCueEngine.getConfig());
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>(() =>
    sensoryCueEngine.getAvailableVoices()
  );
  const [isSpeaking, setIsSpeaking] = useState<boolean>(() => sensoryCueEngine.isSpeaking());
  const [langFilter, setLangFilter] = useState<string>('all');
  const [sampleText, setSampleText] = useState<string>('');

  useEffect(() => sensoryCueEngine.subscribe(setCfg), []);
  useEffect(() => sensoryCueEngine.subscribeVoices(setVoices), []);
  useEffect(() => sensoryCueEngine.subscribeSpeaking(setIsSpeaking), []);

  const speechSupported =
    typeof window !== 'undefined' && 'speechSynthesis' in window;

  const availableLangs = useMemo(() => {
    const counts = new Map<string, number>();
    for (const v of voices) {
      const code = getLangCode(v.lang);
      counts.set(code, (counts.get(code) ?? 0) + 1);
    }
    return Array.from(counts.entries())
      .sort((a, b) => {
        if (a[0] === 'en') return -1;
        if (b[0] === 'en') return 1;
        return b[1] - a[1];
      })
      .map(([code]) => code);
  }, [voices]);

  const filteredVoices = useMemo(() => {
    if (langFilter === 'all') return voices;
    return voices.filter(v => getLangCode(v.lang) === langFilter);
  }, [voices, langFilter]);

  const resolvedVoice = useMemo(
    () => sensoryCueEngine.getResolvedVoice(voices),
    [voices, cfg.voiceURI]
  );

  const effectiveVoiceVolPct = Math.round(cfg.masterVolume * cfg.voiceVolume * 100);

  const handleTogglePreview = () => {
    if (isSpeaking) {
      sensoryCueEngine.cancelSpeech();
    } else {
      sensoryCueEngine.previewVoice(sampleText || DEFAULT_VOICE_PREVIEW_PHRASE);
    }
  };

  const labelCls = isDarkMode ? 'text-slate-400' : 'text-slate-600';
  const valueCls = isDarkMode ? 'text-slate-200' : 'text-slate-900';
  const borderCls = isDarkMode ? 'border-slate-800/90' : 'border-slate-200';
  const inputBgCls = isDarkMode
    ? 'bg-slate-900/90 border-slate-800 text-slate-200 placeholder:text-slate-500 focus:border-amber-500/50'
    : 'bg-white border-slate-300 text-slate-900 placeholder:text-slate-400 focus:border-amber-500';

  return (
    <div className={compact ? 'space-y-2.5' : 'space-y-3'}>
      {/* Header Row */}
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <span className={`text-xs font-semibold ${valueCls}`}>Voice Studio</span>
            {cfg.voicePreset === 'custom' && (
              <span className="px-1.5 py-0.5 rounded text-[10px] font-mono bg-amber-500/15 text-amber-800 dark:text-amber-300 border border-amber-500/30">
                Custom
              </span>
            )}
          </div>
          <div className="text-[10px] font-mono text-slate-500 leading-snug break-words">
            {resolvedVoice
              ? `${cfg.voiceURI ? '' : 'Auto · '}${resolvedVoice.name}`
              : speechSupported
                ? 'System Default Voice'
                : 'Speech API unavailable'}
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
            onClick={handleTogglePreview}
            disabled={!speechSupported}
            aria-label={isSpeaking ? 'Stop voice preview' : 'Test voice'}
            className={`h-7 px-2.5 inline-flex items-center gap-1.5 rounded-md border text-xs font-medium transition-colors whitespace-nowrap disabled:opacity-40 ${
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

      {/* Voice Persona Presets */}
      <div>
        <div className={`text-[10px] font-mono uppercase tracking-wider mb-1.5 ${labelCls}`}>
          Voice Profile
        </div>
        <div className="grid grid-cols-2 gap-1.5">
          {VOICE_PRESETS.map(preset => {
            const active = cfg.voicePreset === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => {
                  sensoryCueEngine.applyVoicePreset(preset.id);
                }}
                aria-pressed={active}
                title={preset.description}
                className={`px-2 py-1.5 rounded-lg border text-left transition-colors ${
                  active
                    ? isDarkMode
                      ? 'border-amber-500/50 bg-amber-500/15 text-amber-200'
                      : 'border-amber-400 bg-amber-50 text-amber-900'
                    : isDarkMode
                      ? 'border-slate-800 bg-slate-900/50 text-slate-300 hover:border-slate-700 hover:text-white'
                      : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:text-slate-950'
                }`}
              >
                <div className="text-xs font-medium leading-tight">{preset.label}</div>
                <div className="text-[10px] text-slate-500 leading-snug break-words mt-0.5">
                  {preset.description}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* System Voice Selection + Language Filter */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <label
            htmlFor="voice-select-control"
            className={`text-[10px] font-mono uppercase tracking-wider ${labelCls}`}
          >
            System Voice ({filteredVoices.length})
          </label>
          {availableLangs.length > 1 && (
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setLangFilter('all')}
                className={`px-1.5 py-0.5 rounded text-[10px] font-mono transition-colors ${
                  langFilter === 'all'
                    ? 'bg-cyan-500/20 text-cyan-800 dark:text-cyan-300 border border-cyan-500/40'
                    : 'text-slate-500 hover:text-slate-300'
                }`}
              >
                ALL
              </button>
              {availableLangs.slice(0, 4).map(code => (
                <button
                  key={code}
                  type="button"
                  onClick={() => setLangFilter(code)}
                  className={`px-1.5 py-0.5 rounded text-[10px] font-mono uppercase transition-colors ${
                    langFilter === code
                      ? 'bg-cyan-500/20 text-cyan-800 dark:text-cyan-300 border border-cyan-500/40'
                      : 'text-slate-500 hover:text-slate-300'
                  }`}
                >
                  {code}
                </button>
              ))}
            </div>
          )}
        </div>

        <select
          id="voice-select-control"
          aria-label="Select speech synthesis voice"
          value={cfg.voiceURI}
          onChange={e => {
            sensoryCueEngine.updateConfig({ voiceURI: e.target.value });
          }}
          disabled={!speechSupported}
          className={`w-full h-8 px-2 rounded-lg border text-xs focus:outline-none disabled:opacity-50 ${inputBgCls}`}
        >
          <option value="">
            Auto (Best Natural Voice{resolvedVoice && !cfg.voiceURI ? ` · ${resolvedVoice.name}` : ''})
          </option>
          {filteredVoices.map(v => (
            <option key={v.voiceURI} value={v.voiceURI}>
              {v.name} ({v.lang}){v.localService ? '' : ' · Cloud'}
            </option>
          ))}
        </select>
      </div>

      {/* Sliders: Speed, Pitch, Voice Volume */}
      <div className={`space-y-2.5 pt-2 border-t ${borderCls}`}>
        {/* Cadence / Speed */}
        <div>
          <div className="flex items-center justify-between text-xs mb-1">
            <span className={labelCls}>Speed</span>
            <span className={`font-mono text-[10px] tabular-nums ${valueCls}`}>
              {cfg.voiceRate.toFixed(2)}×
            </span>
          </div>
          <input
            type="range"
            min={0.6}
            max={1.4}
            step={0.02}
            value={cfg.voiceRate}
            onChange={e =>
              sensoryCueEngine.updateConfig({ voiceRate: parseFloat(e.target.value) })
            }
            aria-label="Voice speaking speed"
            className="w-full accent-amber-400 cursor-pointer"
          />
          <div className="flex justify-between text-[10px] font-mono text-slate-500 mt-0.5">
            <span>Slow</span>
            <span>Natural</span>
            <span>Brisk</span>
          </div>
        </div>

        {/* Pitch / Warmth */}
        <div>
          <div className="flex items-center justify-between text-xs mb-1">
            <span className={labelCls}>Pitch</span>
            <span className={`font-mono text-[10px] tabular-nums ${valueCls}`}>
              {cfg.voicePitch.toFixed(2)}
            </span>
          </div>
          <input
            type="range"
            min={0.5}
            max={1.5}
            step={0.02}
            value={cfg.voicePitch}
            onChange={e =>
              sensoryCueEngine.updateConfig({ voicePitch: parseFloat(e.target.value) })
            }
            aria-label="Voice pitch"
            className="w-full accent-amber-400 cursor-pointer"
          />
          <div className="flex justify-between text-[10px] font-mono text-slate-500 mt-0.5">
            <span>Deep</span>
            <span>Neutral</span>
            <span>Bright</span>
          </div>
        </div>

        {/* Voice Balance Level */}
        <div>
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

      {/* Custom Preview Phrase Tester */}
      <form
        onSubmit={e => {
          e.preventDefault();
          sensoryCueEngine.previewVoice(sampleText || DEFAULT_VOICE_PREVIEW_PHRASE);
        }}
        className="flex items-center gap-1.5"
      >
        <input
          type="text"
          value={sampleText}
          onChange={e => setSampleText(e.target.value)}
          placeholder="Custom test phrase..."
          aria-label="Custom phrase to preview voice"
          className={`flex-1 min-w-0 h-8 px-2.5 rounded-lg border text-xs focus:outline-none ${inputBgCls}`}
        />
        <button
          type="submit"
          disabled={!speechSupported}
          className={`h-8 px-2.5 rounded-lg border text-xs font-medium transition-colors shrink-0 disabled:opacity-40 ${
            isDarkMode
              ? 'border-slate-800 bg-slate-900/80 text-slate-300 hover:text-white hover:border-slate-700'
              : 'border-slate-200 bg-slate-50 text-slate-700 hover:text-slate-950'
          }`}
        >
          Speak
        </button>
      </form>
    </div>
  );
};
