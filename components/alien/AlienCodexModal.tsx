/**
 * The Alien Codex — Translucent Smoked-Obsidian Info, Cosmic Translation & 44-Module Data-Stream Overlay
 * Explains all 5 Chambers x 5 Visualizers (25 modes) visually and audibly, and provides a live
 * 44-Module Data Streams inspector showing exactly which instruments feed each visualizer.
 */

import React, { useEffect, useMemo, useState } from 'react';
import { ALIEN_CHAMBERS, type AlienChamberId, type AlienLookIndex } from './alienTypes';
import { ALIEN_CODEX } from './alienCodexData';
import {
  getLookDataStreamReport,
  type DataStreamRole,
  type ModuleDataStreamEntry
} from './alienDataStreams';
import { CHAPTER_META } from '../../config/moduleCatalog';
import { getTutorialForLook } from './alienTutorialData';
import {
  SHAGAN_ALPHABET,
  SHAGAN_LOGOGRAMS,
  SHAGAN_NUMERALS,
  translateToShagan
} from './shaganLanguage.ts';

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
type CodexMenuTab = 'guide' | 'shagan' | 'streams';
type StreamFilter = 'look' | 'chamber' | 'all';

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
  const [viewChamber, setViewChamber] = useState<AlienChamberId>(activeChamber);
  const [viewLook, setViewLook] = useState<AlienLookIndex>(activeLook);
  const [alienScriptOnly, setAlienScriptOnly] = useState(false);
  const [menuTab, setMenuTab] = useState<CodexMenuTab>('guide');
  const [streamFilter, setStreamFilter] = useState<StreamFilter>('look');
  const [translatorInput, setTranslatorInput] = useState<string>(
    'Breathe until heart and star sing as one golden wave of peace'
  );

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
  const liveTranslation = useMemo(
    () => translateToShagan(translatorInput),
    [translatorInput]
  );

  if (!isOpen) return null;

  const isCurrentActive = viewChamber === activeChamber && viewLook === activeLook;
  const hasTutorial = Boolean(getTutorialForLook(viewChamber, viewLook));

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center p-3 sm:p-5 bg-black/80"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Alien Biofeedback Codex"
    >
      <div
        className="relative w-full max-w-2xl max-h-[86dvh] flex flex-col rounded-2xl border border-amber-300/25 bg-[#040710]/[0.97] shadow-[0_0_60px_rgba(0,0,0,0.9)] text-slate-100 overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Header */}
        <div className="flex items-center justify-between gap-2 px-4 sm:px-5 pt-4 pb-3 border-b border-slate-700/40 shrink-0">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-[10px] tracking-[0.22em] uppercase text-amber-300/90 font-light">
              <span
                className="font-shagan text-sm sm:text-base text-amber-200 leading-none"
                title={chamberCodex.alienReading}
              >
                {chamberCodex.alienTitle}
              </span>
              <span className="text-slate-500">·</span>
              <span className="truncate">{chamberCodex.alienReading}</span>
            </div>
            <h2 className="text-sm sm:text-base font-light tracking-wide text-slate-100 truncate mt-0.5">
              Chamber {chamberCodex.roman} · {chamberCodex.name}
            </h2>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {menuTab === 'guide' && (
              <button
                type="button"
                onClick={() => setAlienScriptOnly((v) => !v)}
                className={`px-2.5 py-1 rounded-full border text-[10px] uppercase tracking-[0.16em] transition-colors ${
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
              className="px-2.5 py-1 rounded-full border border-slate-600/40 bg-slate-900/70 text-[10px] uppercase tracking-[0.16em] text-slate-300 hover:text-white hover:border-slate-400/60 transition-colors"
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
                  className={`py-1.5 px-1 rounded-lg border text-center transition-all ${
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
                    className={`px-2.5 py-1 rounded-full border text-[10px] tracking-[0.14em] uppercase transition-colors ${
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
                  className="px-2.5 py-1 rounded-full border border-cyan-300/50 bg-cyan-400/15 text-[10px] uppercase tracking-[0.15em] text-cyan-100 hover:bg-cyan-400/25 transition-colors shrink-0"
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
                  className="px-3 py-1 rounded-full border border-amber-300/55 bg-amber-400/18 text-[10px] uppercase tracking-[0.16em] text-amber-100 hover:bg-amber-400/28 transition-colors shrink-0"
                >
                  Enter {lookCodex.code}
                </button>
              )}
            </div>
          </div>

          {/* Primary Menu Option: Codex Guide vs Shagan Rosetta vs 44 Module Data Streams */}
          <div className="grid grid-cols-3 gap-1.5 pt-0.5" role="tablist" aria-label="Codex Sections">
            <button
              type="button"
              role="tab"
              aria-selected={menuTab === 'guide'}
              onClick={() => setMenuTab('guide')}
              className={`py-1.5 px-2 sm:px-3 rounded-lg border text-[10px] uppercase tracking-[0.14em] transition-colors truncate ${
                menuTab === 'guide'
                  ? 'border-amber-300/60 bg-amber-400/14 text-amber-100'
                  : 'border-slate-700/45 bg-slate-900/45 text-slate-400 hover:text-slate-200'
              }`}
            >
              Visual &amp; Audio
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={menuTab === 'shagan'}
              onClick={() => setMenuTab('shagan')}
              className={`py-1.5 px-2 sm:px-3 rounded-lg border text-[10px] uppercase tracking-[0.14em] transition-colors flex items-center justify-center gap-1.5 truncate ${
                menuTab === 'shagan'
                  ? 'border-amber-300/60 bg-amber-400/15 text-amber-100'
                  : 'border-slate-700/45 bg-slate-900/45 text-slate-400 hover:text-slate-200'
              }`}
            >
              <span className="font-shagan text-xs leading-none" aria-hidden="true">
                {'\uE101\uE135\uE100'}
              </span>
              <span>Shagan Script</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={menuTab === 'streams'}
              onClick={() => setMenuTab('streams')}
              className={`py-1.5 px-2 sm:px-3 rounded-lg border text-[10px] uppercase tracking-[0.14em] transition-colors flex items-center justify-center gap-1.5 truncate ${
                menuTab === 'streams'
                  ? 'border-cyan-300/60 bg-cyan-400/15 text-cyan-100'
                  : 'border-slate-700/45 bg-slate-900/45 text-slate-400 hover:text-slate-200'
              }`}
            >
              <span>44 Streams</span>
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
                <span
                  className="font-shagan text-sm text-amber-300/90 leading-none"
                  title={lookCodex.alienReading}
                >
                  {lookCodex.alienGlyphs}
                </span>
              </div>
              {alienScriptOnly ? (
                <div className="space-y-1.5">
                  <p className="font-shagan text-base sm:text-lg leading-loose text-amber-100/95 break-words">
                    {chamberShagan.glyphs}
                  </p>
                  <p className="text-[10px] font-mono tracking-[0.12em] text-cyan-200/75 uppercase">
                    {chamberShagan.transliteration}
                  </p>
                </div>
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
                <div className="space-y-1.5 mt-1">
                  <p className="font-shagan text-base sm:text-lg leading-loose text-cyan-100/95 break-words">
                    {lookShagan.glyphs}
                  </p>
                  <p className="text-[10px] font-mono tracking-[0.12em] text-amber-200/75 uppercase">
                    {lookShagan.transliteration}
                  </p>
                </div>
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

                <div className="rounded-xl border border-slate-700/45 bg-slate-900/45 p-3.5">
                  <div className="text-[10px] uppercase tracking-[0.2em] text-amber-300/90 mb-1.5">
                    What You Hear (Eyes-Closed Audio Biofeedback)
                  </div>
                  <p className="text-xs sm:text-[13px] leading-relaxed text-slate-200/90 font-light mb-2">
                    {lookCodex.audioGuide}
                  </p>
                  <p className="text-[11px] leading-relaxed text-slate-400 font-light border-t border-slate-800/80 pt-2">
                    {chamberCodex.chamberAudioOverview}
                  </p>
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
        ) : menuTab === 'shagan' ? (
          <div className="flex-1 overflow-y-auto px-4 sm:px-5 py-4 space-y-4">
            {/* Shag-An Origin & Grammar Note */}
            <div className="rounded-xl border border-amber-300/22 bg-amber-500/[0.04] p-3.5">
              <div className="flex items-center justify-between gap-2 mb-1">
                <span className="text-[10px] uppercase tracking-[0.2em] text-amber-200/90">
                  Shag-An (Šag-An · “Heart-Star”)
                </span>
                <span className="font-shagan text-base text-amber-200 leading-none">
                  {'\uE101\uE135\uE100'}
                </span>
              </div>
              <p className="text-xs leading-relaxed text-slate-200/85 font-light">
                A Neo-Sumerian cuneiform script built from four Mesopotamian reed-stylus primitives
                (vertical nail-wedge, horizontal reed-wedge, oblique blade, and tilted Winkelhaken).
                Sacred roots pair Sumerian logograms with agglutinative case particles and a 26-glyph
                phonetic syllabary.
              </p>
            </div>

            {/* Live English -> Shag-An Translator */}
            <div className="rounded-xl border border-cyan-400/25 bg-slate-900/60 p-3.5 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10px] uppercase tracking-[0.2em] text-cyan-200/90">
                  Live English → Shag-An Translator
                </span>
                <span className="text-[9px] uppercase tracking-[0.16em] text-slate-400">
                  Lexicon + Phonetic Wedges
                </span>
              </div>
              <input
                type="text"
                value={translatorInput}
                onChange={(e) => setTranslatorInput(e.target.value)}
                placeholder="Type any phrase (e.g. heart breath star peace gold)..."
                aria-label="Translate English text to Shag-An Cuneiform"
                className="w-full rounded-lg border border-slate-700/60 bg-slate-950/80 px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-amber-300/60"
              />
              {liveTranslation.glyphs ? (
                <div className="rounded-lg border border-amber-300/20 bg-[#02050d]/85 p-3 space-y-1.5">
                  <div className="font-shagan text-lg sm:text-xl leading-loose text-amber-100 break-words">
                    {liveTranslation.glyphs}
                  </div>
                  <div className="text-[10px] font-mono tracking-[0.12em] text-cyan-200/80 uppercase">
                    {liveTranslation.transliteration}
                  </div>
                  <div className="text-[10px] text-slate-400 font-light">
                    Gloss: {liveTranslation.gloss}
                  </div>
                </div>
              ) : (
                <div className="text-[11px] text-slate-500 italic">
                  Enter words above to inscribe in Shag-An cuneiform.
                </div>
              )}
            </div>

            {/* 16 Sacred Biofeedback Logograms */}
            <div>
              <div className="text-[10px] uppercase tracking-[0.2em] text-amber-200/85 mb-2">
                16 Sacred Biofeedback Logograms (U+E100–U+E10F)
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {SHAGAN_LOGOGRAMS.map((logo) => (
                  <div
                    key={logo.id}
                    className="rounded-xl border border-slate-700/50 bg-slate-900/50 p-2.5 flex flex-col gap-1"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-shagan text-2xl text-amber-200 leading-none">
                        {logo.glyph}
                      </span>
                      <span className="text-[10px] font-mono text-cyan-200/90 uppercase">
                        {logo.reading}
                      </span>
                    </div>
                    <div className="text-[11px] font-medium text-slate-100">{logo.meaning}</div>
                    <div className="text-[9px] text-slate-400 font-light">
                      Sumerian: <span className="italic text-slate-300">{logo.sumerianRoot}</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* 26 Phonetic Wedge Syllabary */}
            <div>
              <div className="text-[10px] uppercase tracking-[0.2em] text-cyan-200/85 mb-2">
                26 Phonetic Wedge Syllabary (A–Z)
              </div>
              <div className="grid grid-cols-4 sm:grid-cols-6 gap-1.5">
                {SHAGAN_ALPHABET.map((item) => (
                  <div
                    key={item.letter}
                    title={`${item.letter} (${item.syllable}) · ${item.wedgeClass}`}
                    className="rounded-lg border border-slate-800/80 bg-slate-950/60 px-2 py-1.5 flex items-center justify-between"
                  >
                    <span className="font-shagan text-lg text-slate-100 leading-none">
                      {item.glyph}
                    </span>
                    <div className="text-right">
                      <div className="text-[10px] font-mono text-amber-200/90">{item.letter}</div>
                      <div className="text-[8px] text-slate-400">{item.syllable}</div>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Sexagesimal Wedge Numerals 0-9 */}
            <div>
              <div className="text-[10px] uppercase tracking-[0.2em] text-emerald-200/85 mb-2">
                Sumerian Nail-Wedge Numerals (0–9)
              </div>
              <div className="grid grid-cols-5 sm:grid-cols-10 gap-1.5">
                {SHAGAN_NUMERALS.map((num) => (
                  <div
                    key={num.digit}
                    title={num.sumerianName}
                    className="rounded-lg border border-slate-800/80 bg-slate-950/60 py-1.5 px-1 text-center"
                  >
                    <div className="font-shagan text-lg text-amber-200 leading-none">
                      {num.glyph}
                    </div>
                    <div className="text-[10px] font-mono text-slate-300 mt-1">{num.digit}</div>
                  </div>
                ))}
              </div>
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
