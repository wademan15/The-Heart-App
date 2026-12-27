/**
 * The Alien Codex — Translucent Smoked-Obsidian Info, Cosmic Translation & 44-Module Data-Stream Overlay
 * Explains all 5 Chambers x 5 Visualizers (25 modes) visually and audibly, and provides a live
 * 44-Module Data Streams inspector showing exactly which instruments feed each visualizer.
 */

import React, { useEffect, useMemo, useState } from 'react';
import { useDialogFocus } from '../../hooks/useDialogFocus';
import { ALIEN_CHAMBERS, type AlienChamberId, type AlienLookIndex } from './alienTypes';
import { ALIEN_CODEX } from './alienCodexData';
import {
  getLookDataStreamReport,
  type DataStreamRole,
  type ModuleDataStreamEntry
} from './alienDataStreams';
import { CHAPTER_META } from '../../config/moduleCatalog';
import { getTutorialForLook } from './alienTutorialData';
import { translateToShagan } from './shaganLanguage.ts';

export interface AlienCodexModalProps {
  isOpen: boolean;
  activeChamber: AlienChamberId;
  activeLook: AlienLookIndex;
  onClose: () => void;
  onJumpToLook: (chamber: AlienChamberId, look: AlienLookIndex) => void;
  onOpenModuleInTheater?: (moduleId: string) => void;
  onStartTutorial?: (chamber: AlienChamberId, look: AlienLookIndex) => void;
}

const LOOK_LETTERS = ['A', 'B', 'C', 'D', 'E'] as const;
type CodexMenuTab = 'guide' | 'streams';
type StreamFilter = 'look' | 'chamber' | 'all';

const SOUND_BIOFEEDBACK_MAP: readonly {
  name: string;
  trigger: string;
  accent: string;
}[] = [
  {
    name: 'Ambient Music',
    trigger: 'Follows your breath pacer across real acoustic instruments and ambient synths — drifting through suspended mist when scattered and opening into warm stillness in sync.',
    accent: 'text-amber-200'
  },
  {
    name: 'Breath Sound',
    trigger: 'Follows your breath continuously — rises on inhale, softens on exhale (soft noise or nature beds).',
    accent: 'text-cyan-200'
  },
  {
    name: 'Breath Turnarounds',
    trigger: 'Marks your breath transitions gently (musical cues on inhale/exhale turns; wildlife calls once per calm breath cycle).',
    accent: 'text-cyan-200'
  },
  {
    name: 'Sync Background',
    trigger: 'Continuous musical tone or living nature bed that swells louder as heart and breath lock into rhythm.',
    accent: 'text-amber-200'
  },
  {
    name: 'Sync Chime',
    trigger: 'Fires a clear harmonic swell or wildlife call when your heart rate locks into sync with your breath.',
    accent: 'text-amber-200'
  },
  {
    name: 'Heartbeat Pulse',
    trigger: 'Optional soft pulse tucked in a collapsible drawer — plays in real time on each heartbeat.',
    accent: 'text-slate-200'
  },
  {
    name: 'Musical Tuning',
    trigger: 'Shapes the voice range, key, chords, scale, and evolving melody shared across all musical sounds.',
    accent: 'text-amber-200'
  }
];

const CHAPTER_SHORT: Record<string, string> = CHAPTER_META.reduce(
  (acc, item) => {
    acc[item.id] = item.label.replace(/^\d+\.\s*/, '');
    return acc;
  },
  {} as Record<string, string>
);

function roleBadgeStyle(role: DataStreamRole): { label: string; cls: string } {
  if (role === 'both') {
    return {
      label: 'Visual + Audio',
      cls: 'border-amber-300/50 bg-amber-400/15 text-amber-100'
    };
  }
  if (role === 'visual') {
    return {
      label: 'Visual',
      cls: 'border-cyan-300/45 bg-cyan-400/15 text-cyan-100'
    };
  }
  return {
    label: 'Audio',
    cls: 'border-violet-300/45 bg-violet-400/15 text-violet-100'
  };
}

export const AlienCodexModal: React.FC<AlienCodexModalProps> = ({
  isOpen,
  activeChamber,
  activeLook,
  onClose,
  onJumpToLook,
  onOpenModuleInTheater,
  onStartTutorial
}) => {
  const popup = useDialogFocus();
  const [viewChamber, setViewChamber] = useState<AlienChamberId>(activeChamber);
  const [viewLook, setViewLook] = useState<AlienLookIndex>(activeLook);
  const [alienScriptOnly, setAlienScriptOnly] = useState(false);
  const [menuTab, setMenuTab] = useState<CodexMenuTab>('guide');
  const [streamFilter, setStreamFilter] = useState<StreamFilter>('look');

  // Sync to user's currently active chamber & look whenever opened
  useEffect(() => {
    if (isOpen) {
      setViewChamber(activeChamber);
      setViewLook(activeLook);
    }
  }, [isOpen, activeChamber, activeLook]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [isOpen, onClose]);

  const streamReport = useMemo(
    () => getLookDataStreamReport(viewChamber, viewLook),
    [viewChamber, viewLook]
  );

  const visibleEntries = useMemo<ModuleDataStreamEntry[]>(() => {
    if (streamFilter === 'look') {
      return streamReport.entries.filter((e) => e.status === 'active_look');
    }
    if (streamFilter === 'chamber') {
      return streamReport.entries.filter(
        (e) => e.status === 'active_look' || e.status === 'chamber_family'
      );
    }
    return streamReport.entries;
  }, [streamReport, streamFilter]);

  const chamberCodex = ALIEN_CODEX[viewChamber];
  const lookCodex = chamberCodex.looks[viewLook];
  const chamberShagan = useMemo(
    () => translateToShagan(chamberCodex.chamberTransmission),
    [chamberCodex.chamberTransmission]
  );
  const lookShagan = useMemo(
    () => translateToShagan(lookCodex.transmission),
    [lookCodex.transmission]
  );

  if (!isOpen) return null;

  const isCurrentActive = viewChamber === activeChamber && viewLook === activeLook;
  const hasTutorial = Boolean(getTutorialForLook(viewChamber, viewLook));

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center p-3 sm:p-5 bg-black/80"
      onClick={onClose}
      ref={popup}
      role="dialog"
      aria-modal="true"
      aria-label="Alien Biofeedback Codex"
    >
      <div
        className="relative w-full max-w-2xl max-h-[86dvh] flex flex-col rounded-2xl border border-amber-300/25 bg-[#040710]/[0.97] shadow-[0_0_60px_rgba(0,0,0,0.9)] text-slate-100 overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Header */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 sm:px-5 pt-4 pb-3 border-b border-slate-700/40 shrink-0">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10px] tracking-[0.22em] uppercase text-amber-300/85 font-light">
              <span className="font-shagan text-sm sm:text-base text-amber-200 leading-none">
                {chamberCodex.alienTitle}
              </span>
              <span>· 5×5 Biofeedback Codex</span>
            </div>
            <h2 className="text-sm sm:text-base font-light tracking-wide text-slate-100 truncate">
              Chamber {chamberCodex.roman} · {chamberCodex.name}
            </h2>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {menuTab === 'guide' && (
              <button
                type="button"
                onClick={() => setAlienScriptOnly((v) => !v)}
                className={`min-h-[36px] inline-flex items-center px-3 py-1.5 rounded-full border text-[10px] uppercase tracking-[0.14em] transition-colors whitespace-nowrap ${
                  alienScriptOnly
                    ? 'border-amber-300/60 bg-amber-400/20 text-amber-100'
                    : 'border-cyan-400/35 bg-cyan-500/10 text-cyan-200 hover:border-cyan-300/60'
                }`}
                title="Toggle Alien Script vs Translated English"
              >
                {alienScriptOnly ? 'Decode English' : 'Alien Script'}
              </button>
            )}

            <button
              type="button"
              onClick={onClose}
              className="min-h-[36px] inline-flex items-center px-3 py-1.5 rounded-full border border-slate-600/40 bg-slate-900/70 text-[10px] uppercase tracking-[0.14em] text-slate-300 hover:text-white hover:border-slate-400/60 transition-colors"
              aria-label="Close Codex"
            >
              Close
            </button>
          </div>
        </div>

        {/* Chamber I–V + Look A–E + Primary Menu Switch */}
        <div className="px-4 sm:px-5 pt-3 pb-2.5 border-b border-slate-800/70 shrink-0 space-y-2.5">
          <div className="grid grid-cols-5 gap-1.5">
            {ALIEN_CHAMBERS.map((ch) => {
              const sel = ch.id === viewChamber;
              return (
                <button
                  key={ch.id}
                  type="button"
                  onClick={() => setViewChamber(ch.id)}
                  className={`min-h-[36px] py-1.5 px-1 rounded-lg border text-center transition-all ${
                    sel
                      ? 'border-amber-300/60 bg-amber-400/15 text-amber-100'
                      : 'border-slate-700/40 bg-slate-900/40 text-slate-400 hover:text-slate-200 hover:border-slate-600'
                  }`}
                >
                  <div className="text-[11px] font-medium tracking-[0.16em]">{ch.roman}</div>
                  <div className="text-[9px] truncate opacity-80 hidden sm:block">
                    {ch.name.replace(/^The\s+/i, '')}
                  </div>
                </button>
              );
            })}
          </div>

          {/* Look A–E Selector Row */}
          <div className="flex items-center justify-between gap-1.5">
            <div className="flex items-center gap-1.5 flex-wrap">
              {chamberCodex.looks.map((lk, idx) => {
                const sel = idx === viewLook;
                return (
                  <button
                    key={lk.code}
                    type="button"
                    onClick={() => setViewLook(idx as AlienLookIndex)}
                    className={`min-w-[40px] min-h-[38px] px-3 inline-flex items-center justify-center rounded-full border text-[11px] tracking-[0.14em] uppercase transition-colors ${
                      sel
                        ? 'border-cyan-300/65 bg-cyan-400/18 text-cyan-100'
                        : 'border-slate-700/50 bg-slate-900/50 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {LOOK_LETTERS[idx]}
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {hasTutorial && onStartTutorial && (
                <button
                  type="button"
                  onClick={() => {
                    onStartTutorial(viewChamber, viewLook);
                    onClose();
                  }}
                  className="min-h-[38px] px-3 inline-flex items-center rounded-full border border-cyan-300/50 bg-cyan-400/15 text-[10px] uppercase tracking-[0.14em] text-cyan-100 hover:bg-cyan-400/25 transition-colors shrink-0"
                >
                  Visual Tutorial
                </button>
              )}
              {!isCurrentActive && (
                <button
                  type="button"
                  onClick={() => {
                    onJumpToLook(viewChamber, viewLook);
                    onClose();
                  }}
                  className="min-h-[38px] px-3 inline-flex items-center rounded-full border border-amber-300/55 bg-amber-400/18 text-[10px] uppercase tracking-[0.14em] text-amber-100 hover:bg-amber-400/28 transition-colors shrink-0"
                >
                  Enter {lookCodex.code}
                </button>
              )}
            </div>
          </div>

          {/* Primary Menu Option: Codex Guide vs 44 Module Data Streams */}
          <div className="grid grid-cols-2 gap-1.5 pt-0.5" role="tablist" aria-label="Codex Sections">
            <button
              type="button"
              role="tab"
              aria-selected={menuTab === 'guide'}
              onClick={() => setMenuTab('guide')}
              className={`py-1.5 px-3 rounded-lg border text-[10px] uppercase tracking-[0.16em] transition-colors ${
                menuTab === 'guide'
                  ? 'border-amber-300/60 bg-amber-400/14 text-amber-100'
                  : 'border-slate-700/45 bg-slate-900/45 text-slate-400 hover:text-slate-200'
              }`}
            >
              Visual &amp; Audio Guide
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={menuTab === 'streams'}
              onClick={() => setMenuTab('streams')}
              className={`py-1.5 px-3 rounded-lg border text-[10px] uppercase tracking-[0.16em] transition-colors flex items-center justify-center gap-2 ${
                menuTab === 'streams'
                  ? 'border-cyan-300/60 bg-cyan-400/15 text-cyan-100'
                  : 'border-slate-700/45 bg-slate-900/45 text-slate-400 hover:text-slate-200'
              }`}
            >
              <span>44 Data Streams</span>
              <span className="px-1.5 py-0.5 rounded-full bg-slate-950/70 border border-cyan-300/35 text-[9px] text-cyan-200 tabular-nums">
                {streamReport.activeInLookCount}/{streamReport.totalModules}
              </span>
            </button>
          </div>
        </div>

        {/* Scrollable Body */}
        {menuTab === 'guide' ? (
          <div className="flex-1 overflow-y-auto px-4 sm:px-5 py-4 space-y-4">
            {/* Chamber Cosmic Purpose */}
            <div className="rounded-xl border border-amber-300/18 bg-amber-500/[0.04] p-3.5">
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <span className="text-[10px] uppercase tracking-[0.2em] text-amber-200/85">
                  Goal · {chamberCodex.goal}
                </span>
                <span className="font-shagan text-sm text-amber-300/90 leading-none">
                  {lookCodex.alienGlyphs}
                </span>
              </div>
              {alienScriptOnly ? (
                <p className="font-shagan text-base sm:text-lg leading-loose text-amber-100/95 break-words">
                  {chamberShagan.glyphs}
                </p>
              ) : (
                <p className="text-xs sm:text-[13px] leading-relaxed text-amber-50/90 italic font-light">
                  “{chamberCodex.chamberTransmission}”
                </p>
              )}
            </div>

            {/* Active Look Header & Poetic Whisper */}
            <div>
              <div className="flex items-baseline justify-between gap-2 mb-1">
                <h3 className="text-sm sm:text-base font-medium text-slate-100 tracking-wide">
                  {lookCodex.code} · {lookCodex.name}
                </h3>
                {isCurrentActive && (
                  <span className="text-[9px] uppercase tracking-[0.2em] text-emerald-300/90">
                    Active Now
                  </span>
                )}
              </div>
              {alienScriptOnly ? (
                <p className="font-shagan text-base sm:text-lg leading-loose text-cyan-100/95 break-words mt-1">
                  {lookShagan.glyphs}
                </p>
              ) : (
                <p className="text-xs sm:text-[13px] leading-relaxed text-cyan-100/85 italic font-light">
                  “{lookCodex.transmission}”
                </p>
              )}
            </div>

            {/* Visual & Audio Biofeedback Breakdown */}
            {!alienScriptOnly && (
              <div className="space-y-3">
                <div className="rounded-xl border border-slate-700/45 bg-slate-900/45 p-3.5">
                  <div className="text-[10px] uppercase tracking-[0.2em] text-cyan-300/90 mb-1.5">
                    What You See (Visual Biofeedback)
                  </div>
                  <p className="text-xs sm:text-[13px] leading-relaxed text-slate-200/90 font-light">
                    {lookCodex.visualGuide}
                  </p>
                </div>

                <div className="rounded-xl border border-slate-700/45 bg-slate-900/45 p-3.5 space-y-2.5">
                  <div className="text-[10px] uppercase tracking-[0.2em] text-amber-300/90">
                    What You Hear (Eyes-Closed Audio Biofeedback)
                  </div>
                  <p className="text-xs sm:text-[13px] leading-relaxed text-slate-200/90 font-light">
                    {lookCodex.audioGuide}
                  </p>
                  <p className="text-[11px] leading-relaxed text-slate-400 font-light border-t border-slate-800/80 pt-2">
                    {chamberCodex.chamberAudioOverview}
                  </p>

                  <div className="border-t border-slate-800/80 pt-2.5 space-y-1.5">
                    <div className="text-[10px] uppercase tracking-[0.18em] text-cyan-200/90">
                      Sound-to-Biofeedback Map (Soundwave Mixer)
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                      {SOUND_BIOFEEDBACK_MAP.map((item) => (
                        <div
                          key={item.name}
                          className="rounded-lg border border-slate-800/90 bg-slate-950/60 px-2.5 py-2"
                        >
                          <div className={`text-[11px] font-medium ${item.accent}`}>
                            {item.name}
                          </div>
                          <p className="text-[11px] leading-snug text-slate-300/85 font-light mt-0.5">
                            {item.trigger}
                          </p>
                        </div>
                      ))}
                    </div>
                    <p className="text-[11px] text-slate-400 font-light">
                      Click Soundwave below for the Sound Mixer: pick a 1-tap starting mix, watch live meters glow as each sound reacts to your body, and tap <span className="font-serif italic text-cyan-200">i</span> on any channel to see when it plays.
                    </p>
                  </div>
                </div>

                <div className="rounded-xl border border-emerald-400/20 bg-emerald-500/[0.04] p-3.5">
                  <div className="text-[10px] uppercase tracking-[0.2em] text-emerald-300/90 mb-1">
                    How To Practice
                  </div>
                  <p className="text-xs sm:text-[13px] leading-relaxed text-slate-200/90 font-light">
                    {lookCodex.practiceCue}
                  </p>
                </div>
              </div>
            )}

            {/* Quick Universal Controls Footer */}
            <div className="pt-2 border-t border-slate-800/80 text-[10px] text-slate-400 flex flex-wrap items-center justify-between gap-2">
              <span>Keys: 1–5 Looks · P Breath · A Audio · F Zen · I Codex</span>
              <span>Dock: 5 Chambers · Aperture · Soundwave · Live BPM</span>
            </div>
          </div>
        ) : (
          <div className="flex-1 overflow-y-auto px-4 sm:px-5 py-4 space-y-3.5">
            {/* Stream Telemetry Summary Banner */}
            <div className="rounded-xl border border-cyan-400/22 bg-cyan-500/[0.05] p-3.5 flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-[10px] uppercase tracking-[0.2em] text-cyan-200/90">
                  Live Module Data Streams · {lookCodex.code}
                </div>
                <div className="text-xs sm:text-[13px] text-slate-100 font-light mt-0.5">
                  {lookCodex.name} draws live telemetry from{' '}
                  <span className="text-amber-200 font-medium tabular-nums">
                    {streamReport.activeInLookCount}
                  </span>{' '}
                  of{' '}
                  <span className="text-slate-200 font-medium tabular-nums">
                    {streamReport.totalModules}
                  </span>{' '}
                  instruments ({streamReport.activeInChamberCount} active across Chamber {chamberCodex.roman}).
                </div>
              </div>
            </div>

            {/* Filter Pills: Active in Look / Chamber Family / All 44 Modules */}
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  {
                    id: 'look' as const,
                    label: `Active in ${lookCodex.code}`,
                    count: streamReport.activeInLookCount
                  },
                  {
                    id: 'chamber' as const,
                    label: `Chamber ${chamberCodex.roman}`,
                    count: streamReport.activeInChamberCount
                  },
                  {
                    id: 'all' as const,
                    label: 'All 44 Modules',
                    count: streamReport.totalModules
                  }
                ] as const
              ).map((f) => {
                const active = streamFilter === f.id;
                return (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setStreamFilter(f.id)}
                    className={`px-2.5 py-1 rounded-full border text-[10px] uppercase tracking-[0.14em] transition-colors flex items-center gap-1.5 ${
                      active
                        ? 'border-amber-300/60 bg-amber-400/15 text-amber-100'
                        : 'border-slate-700/50 bg-slate-900/50 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    <span>{f.label}</span>
                    <span className="text-[9px] opacity-80 tabular-nums">{f.count}</span>
                  </button>
                );
              })}
            </div>

            {/* Module Stream Cards */}
            <div className="space-y-2">
              {visibleEntries.map((entry) => {
                const isLookActive = entry.status === 'active_look';
                const isChamber = entry.status === 'chamber_family';
                const roleBadge = entry.binding ? roleBadgeStyle(entry.binding.role) : null;

                return (
                  <div
                    key={entry.module.id}
                    className={`rounded-xl border p-3 transition-colors ${
                      isLookActive
                        ? 'border-amber-300/28 bg-slate-900/65'
                        : isChamber
                          ? 'border-cyan-400/20 bg-slate-900/45'
                          : 'border-slate-800/80 bg-slate-950/45 opacity-80'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                              isLookActive
                                ? 'bg-amber-300 shadow-[0_0_8px_rgba(251,191,36,0.9)]'
                                : isChamber
                                  ? 'bg-cyan-400/80'
                                  : 'bg-slate-600'
                            }`}
                          />
                          <span className="text-xs sm:text-[13px] font-medium text-slate-100">
                            {entry.module.shortTitle}
                          </span>
                          <span className="text-[9px] uppercase tracking-[0.14em] text-slate-400 px-1.5 py-0.5 rounded bg-slate-800/70">
                            {CHAPTER_SHORT[entry.module.chapter] ?? entry.module.chapter}
                          </span>
                          {roleBadge && (
                            <span
                              className={`text-[9px] uppercase tracking-[0.14em] px-1.5 py-0.5 rounded-full border ${roleBadge.cls}`}
                            >
                              {roleBadge.label}
                            </span>
                          )}
                          {!isLookActive && (
                            <span className="text-[9px] uppercase tracking-[0.14em] px-1.5 py-0.5 rounded-full border border-slate-700/60 text-slate-400">
                              {isChamber
                                ? `Chamber ${chamberCodex.roman} Feed`
                                : `Chamber ${entry.homeChamber.roman}`}
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-400 font-light mt-0.5">
                          {entry.module.title}
                        </div>
                      </div>

                      {onOpenModuleInTheater && (
                        <button
                          type="button"
                          onClick={() => {
                            onOpenModuleInTheater(entry.module.id);
                            onClose();
                          }}
                          className="px-2.5 py-1 rounded-full border border-slate-600/50 bg-slate-900/75 text-[9px] uppercase tracking-[0.16em] text-slate-200 hover:border-cyan-300/60 hover:text-cyan-100 transition-colors shrink-0"
                          title={`Open ${entry.module.title}`}
                        >
                          Open Lab
                        </button>
                      )}
                    </div>

                    {entry.binding && (
                      <p className="mt-2 pt-2 border-t border-slate-800/80 text-[11px] sm:text-xs leading-relaxed text-cyan-100/85 font-light">
                        {entry.binding.signal}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
