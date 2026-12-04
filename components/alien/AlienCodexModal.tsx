/**
 * The Alien Codex — Translucent Smoked-Obsidian Info & Cosmic Translation Overlay
 * Explains all 5 Chambers x 5 Visualizers (25 modes) visually and audibly, with a
 * poetic Alien Script <-> English live decode toggle.
 */

import React, { useEffect, useState } from 'react';
import { ALIEN_CHAMBERS, type AlienChamberId, type AlienLookIndex } from './alienTypes';
import { ALIEN_CODEX } from './alienCodexData';

export interface AlienCodexModalProps {
  isOpen: boolean;
  activeChamber: AlienChamberId;
  activeLook: AlienLookIndex;
  onClose: () => void;
  onJumpToLook: (chamber: AlienChamberId, look: AlienLookIndex) => void;
}

const LOOK_LETTERS = ['A', 'B', 'C', 'D', 'E'] as const;

export const AlienCodexModal: React.FC<AlienCodexModalProps> = ({
  isOpen,
  activeChamber,
  activeLook,
  onClose,
  onJumpToLook
}) => {
  const [viewChamber, setViewChamber] = useState<AlienChamberId>(activeChamber);
  const [viewLook, setViewLook] = useState<AlienLookIndex>(activeLook);
  const [alienScriptOnly, setAlienScriptOnly] = useState(false);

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

  if (!isOpen) return null;

  const chamberCodex = ALIEN_CODEX[viewChamber];
  const lookCodex = chamberCodex.looks[viewLook];
  const isCurrentActive = viewChamber === activeChamber && viewLook === activeLook;

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center p-3 sm:p-5 bg-black/70 backdrop-blur-sm"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Alien Biofeedback Codex"
    >
      <div
        className="relative w-full max-w-xl max-h-[84dvh] flex flex-col rounded-2xl border border-amber-300/25 bg-[#040710]/94 backdrop-blur-2xl shadow-[0_0_60px_rgba(0,0,0,0.9)] text-slate-100 overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Header */}
        <div className="flex items-center justify-between gap-2 px-4 sm:px-5 pt-4 pb-3 border-b border-slate-700/40 shrink-0">
          <div className="min-w-0">
            <div className="text-[10px] tracking-[0.26em] uppercase text-amber-300/85 font-light">
              {chamberCodex.alienTitle} · 5×5 Biofeedback Codex
            </div>
            <h2 className="text-sm sm:text-base font-light tracking-wide text-slate-100 truncate">
              Chamber {chamberCodex.roman} · {chamberCodex.name}
            </h2>
          </div>

          <div className="flex items-center gap-2 shrink-0">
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

        {/* Chamber I–V Selector Row */}
        <div className="px-4 sm:px-5 pt-3 pb-2 border-b border-slate-800/70 shrink-0 space-y-2">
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

        {/* Scrollable Poetic Transmission + Visual & Audio Guide Body */}
        <div className="flex-1 overflow-y-auto px-4 sm:px-5 py-4 space-y-4">
          {/* Chamber Cosmic Purpose */}
          <div className="rounded-xl border border-amber-300/18 bg-amber-500/[0.04] p-3.5">
            <div className="flex items-center justify-between gap-2 mb-1.5">
              <span className="text-[10px] uppercase tracking-[0.2em] text-amber-200/85">
                Goal · {chamberCodex.goal}
              </span>
              <span className="text-xs tracking-[0.25em] text-amber-300/75 font-light">
                {lookCodex.alienGlyphs}
              </span>
            </div>
            {alienScriptOnly ? (
              <p className="text-sm leading-relaxed tracking-[0.22em] text-amber-100/90 font-light">
                {chamberCodex.alienTitle} 〰 {lookCodex.alienGlyphs} ⊹ ◎ ⟐ ◈ ❖ ∞ ⟁ ◌ ⟡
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
            <p className="text-xs sm:text-[13px] leading-relaxed text-cyan-100/85 italic font-light">
              {alienScriptOnly
                ? `${lookCodex.alienGlyphs} · ◈ ⊹ ⟐ 〰 ⟡ ◌`
                : `“${lookCodex.transmission}”`}
            </p>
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
      </div>
    </div>
  );
};
