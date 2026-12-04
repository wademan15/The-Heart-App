import React, { useState, useRef, useEffect, useMemo } from 'react';
import { ZoomIn, ZoomOut, Magnet, Scissors } from 'lucide-react';
import { BreathBlock, BreathType } from '../../types';

interface BreathDawTimelineProps {
  blocks: BreathBlock[];
  onChangeBlocks: (next: BreathBlock[]) => void;
  onPushUndo: (snapshot: BreathBlock[]) => void;
  playheadSec: number;
  isPlaying: boolean;
  onScrub: (sec: number) => void;
  selectedBlockId: string | null;
  onSelectBlock: (id: string | null) => void;
  onSelectType: (type: BreathType) => void;
  isDarkMode: boolean;
}

const LANE_TYPES: BreathType[] = ['INHALE', 'HOLD_FULL', 'EXHALE', 'HOLD_EMPTY'];

export const DAW_BLOCK_META: Record<
  BreathType,
  { label: string; shortLabel: string; color: string; lane: number }
> = {
  INHALE: { label: 'Inhale', shortLabel: 'Inhale', color: '#06b6d4', lane: 0 },
  HOLD_FULL: { label: 'Hold Full', shortLabel: 'Hold Full', color: '#f59e0b', lane: 1 },
  EXHALE: { label: 'Exhale', shortLabel: 'Exhale', color: '#10b981', lane: 2 },
  HOLD_EMPTY: { label: 'Hold Empty', shortLabel: 'Hold Out', color: '#a855f7', lane: 3 }
};

const RULER_H = 24;
const LANE_H = 40;
const TRACK_H = RULER_H + LANE_H * 4;
const ZOOM_LEVELS = [22, 32, 46, 64];

function snapValue(sec: number, step: number): number {
  if (step <= 0.11) return Math.round(sec * 10) / 10;
  return Math.round(sec / step) * step;
}

/**
 * DAW-style non-overlapping placement:
 * Places `placed` cleanly at its exact target [start, end), trimming or splitting
 * any underlying clip slice it covers (just like Ableton / Logic clip overwrite).
 * Because we run this against `preDragBlocks`, sliding a block *over* another block
 * during a drag NEVER destroys blocks you merely pass across!
 */
function resolveDawPlacement(baseBlocks: BreathBlock[], placed: BreathBlock): BreathBlock[] {
  const pStart = Math.max(0, Math.round(placed.startTime * 10) / 10);
  const pDur = Math.max(0.5, Math.round(placed.duration * 10) / 10);
  const pEnd = Math.round((pStart + pDur) * 10) / 10;
  const cleanPlaced: BreathBlock = { ...placed, startTime: pStart, duration: pDur };

  const out: BreathBlock[] = [];
  for (const b of baseBlocks) {
    if (b.id === cleanPlaced.id) continue;
    const bStart = b.startTime;
    const bEnd = Math.round((b.startTime + b.duration) * 10) / 10;

    // Disjoint
    if (bEnd <= pStart + 0.01 || bStart >= pEnd - 0.01) {
      out.push(b);
      continue;
    }
    // Completely covered -> replaced
    if (bStart >= pStart - 0.01 && bEnd <= pEnd + 0.01) {
      continue;
    }
    // Split in middle (existing block wraps placed block)
    if (bStart < pStart - 0.01 && bEnd > pEnd + 0.01) {
      const leftDur = Math.round((pStart - bStart) * 10) / 10;
      const rightDur = Math.round((bEnd - pEnd) * 10) / 10;
      if (leftDur >= 0.5) {
        out.push({ ...b, duration: leftDur });
      }
      if (rightDur >= 0.5) {
        out.push({
          ...b,
          id: `${b.id}_r_${Date.now().toString(36).slice(-3)}`,
          startTime: pEnd,
          duration: rightDur
        });
      }
      continue;
    }
    // Overlap on right side of existing block -> trim existing end
    if (bStart < pStart) {
      const leftDur = Math.round((pStart - bStart) * 10) / 10;
      if (leftDur >= 0.5) {
        out.push({ ...b, duration: leftDur });
      }
      continue;
    }
    // Overlap on left side of existing block -> trim existing start
    if (bEnd > pEnd) {
      const rightDur = Math.round((bEnd - pEnd) * 10) / 10;
      if (rightDur >= 0.5) {
        out.push({ ...b, startTime: pEnd, duration: rightDur });
      }
    }
  }

  out.push(cleanPlaced);
  return out.sort((a, b) => a.startTime - b.startTime);
}

function buildLungCurvePath(blocks: BreathBlock[], totalSec: number, pxPerSec: number): string {
  const topY = RULER_H + LANE_H * 0.42;
  const botY = RULER_H + LANE_H * 3.58;
  const sorted = [...blocks].sort((a, b) => a.startTime - b.startTime);
  if (sorted.length === 0) return '';

  const pts: [number, number][] = [];
  let level = 0;
  let cursor = 0;
  pts.push([0, botY]);

  for (const b of sorted) {
    const x0 = b.startTime * pxPerSec;
    const x1 = (b.startTime + b.duration) * pxPerSec;
    if (b.startTime > cursor + 0.01) {
      pts.push([x0, botY - level * (botY - topY)]);
    }
    if (b.type === 'INHALE') {
      const startLvl = level >= 0.85 ? 0.62 : level;
      pts.push([x0, botY - startLvl * (botY - topY)]);
      level = 1;
      pts.push([x1, topY]);
    } else if (b.type === 'HOLD_FULL') {
      level = 1;
      pts.push([x0, topY]);
      pts.push([x1, topY]);
    } else if (b.type === 'EXHALE') {
      pts.push([x0, botY - Math.max(0.25, level) * (botY - topY)]);
      level = 0;
      pts.push([x1, botY]);
    } else {
      level = 0;
      pts.push([x0, botY]);
      pts.push([x1, botY]);
    }
    cursor = Math.max(cursor, b.startTime + b.duration);
  }
  if (cursor < totalSec) {
    pts.push([totalSec * pxPerSec, botY - level * (botY - topY)]);
  }
  return pts.map(([x, y], i) => `${i === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`).join(' ');
}

type InteractionState =
  | {
      kind: 'SCRUB';
    }
  | {
      kind: 'DRAW';
      anchorSec: number;
      originClientX: number;
      draft: BreathBlock;
      preBlocks: BreathBlock[];
      hasMoved: boolean;
    }
  | {
      kind: 'MOVE';
      blockId: string;
      offsetSec: number;
      originClientX: number;
      originClientY: number;
      preBlocks: BreathBlock[];
      current: BreathBlock;
      isDuplicate: boolean;
      hasMoved: boolean;
    }
  | {
      kind: 'RESIZE_LEFT' | 'RESIZE_RIGHT';
      blockId: string;
      preBlocks: BreathBlock[];
      initialStart: number;
      initialEnd: number;
      current: BreathBlock;
      hasMoved: boolean;
    };

export const BreathDawTimeline: React.FC<BreathDawTimelineProps> = ({
  blocks,
  onChangeBlocks,
  onPushUndo,
  playheadSec,
  isPlaying,
  onScrub,
  selectedBlockId,
  onSelectBlock,
  onSelectType,
  isDarkMode
}) => {
  const [zoomIdx, setZoomIdx] = useState<number>(1); // 32 px/s default
  const [snapStep, setSnapStep] = useState<number>(0.5);
  const [interaction, setInteraction] = useState<InteractionState | null>(null);
  const [hoverCell, setHoverCell] = useState<{ sec: number; lane: number } | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);

  const pxPerSec = ZOOM_LEVELS[zoomIdx] ?? 32;

  // Live display blocks: while dragging/resizing, preview clean placement without permanently modifying preBlocks until drop!
  const displayedBlocks = useMemo(() => {
    if (!interaction) return blocks;
    if (interaction.kind === 'MOVE' || interaction.kind === 'RESIZE_LEFT' || interaction.kind === 'RESIZE_RIGHT') {
      return resolveDawPlacement(interaction.preBlocks, interaction.current);
    }
    if (interaction.kind === 'DRAW') {
      return interaction.preBlocks;
    }
    return blocks;
  }, [blocks, interaction]);

  const totalSeconds = useMemo(() => {
    const maxEnd = displayedBlocks.reduce((acc, b) => Math.max(acc, b.startTime + b.duration), 20);
    const drawEnd =
      interaction?.kind === 'DRAW'
        ? interaction.draft.startTime + interaction.draft.duration
        : 0;
    return Math.max(28, Math.ceil(Math.max(maxEnd, drawEnd) / 4) * 4 + 8);
  }, [displayedBlocks, interaction]);

  const loopDurationSec = useMemo(() => {
    const maxEnd = displayedBlocks.reduce((acc, b) => Math.max(acc, b.startTime + b.duration), 0);
    return Math.max(4, Math.round(maxEnd * 10) / 10);
  }, [displayedBlocks]);

  const lungCurvePath = useMemo(() => {
    const forCurve =
      interaction?.kind === 'DRAW' && interaction.draft.duration >= 0.5
        ? resolveDawPlacement(interaction.preBlocks, interaction.draft)
        : displayedBlocks;
    return buildLungCurvePath(forCurve, totalSeconds, pxPerSec);
  }, [displayedBlocks, interaction, totalSeconds, pxPerSec]);

  // Keyboard Delete / Backspace to remove selected note (DAW standard)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!selectedBlockId) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        onPushUndo(blocks);
        onChangeBlocks(blocks.filter(b => b.id !== selectedBlockId));
        onSelectBlock(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectedBlockId, blocks, onChangeBlocks, onPushUndo, onSelectBlock]);

  const clientToTrack = (clientX: number, clientY: number) => {
    const svg = svgRef.current;
    if (!svg) return { sec: 0, y: 0, laneIdx: 0 };
    const rect = svg.getBoundingClientRect();
    const x = Math.max(0, clientX - rect.left);
    const y = clientY - rect.top;
    const sec = Math.max(0, x / pxPerSec);
    const laneIdx = Math.min(3, Math.max(0, Math.floor((y - RULER_H) / LANE_H)));
    return { sec, y, laneIdx };
  };

  // --- SVG BACKGROUND POINTER DOWN (Ruler Scrub OR Pencil Draw) ---
  const handleSvgPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (e.button !== 0) return; // left click only
    const { sec, y, laneIdx } = clientToTrack(e.clientX, e.clientY);
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore
    }

    // 1. Ruler scrub
    if (y <= RULER_H) {
      onScrub(Math.min(loopDurationSec, snapValue(sec, snapStep)));
      setInteraction({ kind: 'SCRUB' });
      return;
    }

    // 2. Pencil draw on empty lane
    const anchor = snapValue(sec, snapStep);
    const type = LANE_TYPES[laneIdx] ?? 'INHALE';
    onSelectType(type);
    const draft: BreathBlock = {
      id: `blk_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      type,
      startTime: anchor,
      duration: snapStep
    };
    setInteraction({
      kind: 'DRAW',
      anchorSec: anchor,
      originClientX: e.clientX,
      draft,
      preBlocks: blocks,
      hasMoved: false
    });
  };

  // --- BLOCK POINTER DOWN (Move 2D / Alt+Copy / Left or Right Trim) ---
  const handleBlockPointerDown = (
    e: React.PointerEvent,
    blk: BreathBlock,
    kind: 'MOVE' | 'RESIZE_LEFT' | 'RESIZE_RIGHT'
  ) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    if (svgRef.current) {
      try {
        svgRef.current.setPointerCapture(e.pointerId);
      } catch {
        // Ignore
      }
    }

    const { sec } = clientToTrack(e.clientX, e.clientY);

    if (kind === 'MOVE') {
      const isDuplicate = e.altKey;
      const activeBlk: BreathBlock = isDuplicate
        ? { ...blk, id: `dup_${Date.now()}_${Math.random().toString(36).slice(2, 5)}` }
        : { ...blk };
      onSelectBlock(activeBlk.id);
      onSelectType(activeBlk.type);
      setInteraction({
        kind: 'MOVE',
        blockId: activeBlk.id,
        offsetSec: sec - blk.startTime,
        originClientX: e.clientX,
        originClientY: e.clientY,
        preBlocks: isDuplicate ? blocks : blocks.filter(b => b.id !== blk.id),
        current: activeBlk,
        isDuplicate,
        hasMoved: false
      });
    } else {
      onSelectBlock(blk.id);
      setInteraction({
        kind,
        blockId: blk.id,
        preBlocks: blocks.filter(b => b.id !== blk.id),
        initialStart: blk.startTime,
        initialEnd: Math.round((blk.startTime + blk.duration) * 10) / 10,
        current: { ...blk },
        hasMoved: false
      });
    }
  };

  const handleSvgPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const { sec, y, laneIdx } = clientToTrack(e.clientX, e.clientY);

    if (!interaction) {
      if (y > RULER_H) {
        setHoverCell({ sec: snapValue(sec, snapStep), lane: laneIdx });
      } else {
        setHoverCell(null);
      }
      return;
    }

    if (interaction.kind === 'SCRUB') {
      onScrub(Math.min(loopDurationSec, snapValue(sec, snapStep)));
      return;
    }

    if (interaction.kind === 'DRAW') {
      const moved = Math.abs(e.clientX - interaction.originClientX) >= 5;
      const curSec = snapValue(sec, snapStep);
      const start = Math.max(0, Math.min(interaction.anchorSec, curSec));
      const end = Math.max(interaction.anchorSec, curSec);
      const dur = Math.max(0.5, Math.min(30, Math.round((end - start) * 10) / 10));
      const type = LANE_TYPES[laneIdx] ?? interaction.draft.type;
      setInteraction({
        ...interaction,
        hasMoved: interaction.hasMoved || moved,
        draft: { ...interaction.draft, startTime: start, duration: dur, type }
      });
      return;
    }

    if (interaction.kind === 'MOVE') {
      const moved =
        Math.abs(e.clientX - interaction.originClientX) >= 4 ||
        Math.abs(e.clientY - interaction.originClientY) >= 4;
      const nextStart = Math.max(0, snapValue(sec - interaction.offsetSec, snapStep));
      const nextType = LANE_TYPES[laneIdx] ?? interaction.current.type;
      setInteraction({
        ...interaction,
        hasMoved: interaction.hasMoved || moved,
        current: { ...interaction.current, startTime: nextStart, type: nextType }
      });
      return;
    }

    if (interaction.kind === 'RESIZE_RIGHT') {
      const nextEnd = Math.max(
        interaction.initialStart + 0.5,
        Math.min(interaction.initialStart + 40, snapValue(sec, snapStep))
      );
      const nextDur = Math.max(0.5, Math.round((nextEnd - interaction.initialStart) * 10) / 10);
      setInteraction({
        ...interaction,
        hasMoved: true,
        current: { ...interaction.current, duration: nextDur }
      });
      return;
    }

    if (interaction.kind === 'RESIZE_LEFT') {
      const nextStart = Math.max(
        0,
        Math.min(interaction.initialEnd - 0.5, snapValue(sec, snapStep))
      );
      const nextDur = Math.max(0.5, Math.round((interaction.initialEnd - nextStart) * 10) / 10);
      setInteraction({
        ...interaction,
        hasMoved: true,
        current: { ...interaction.current, startTime: nextStart, duration: nextDur }
      });
    }
  };

  const handleSvgPointerUp = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!interaction) return;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // Ignore
    }

    if (interaction.kind === 'DRAW') {
      let finalDraft = interaction.draft;
      // Single click without dragging -> drop a smart 4s block (trimmed to neighbor if tighter)
      if (!interaction.hasMoved) {
        const nextBlk = interaction.preBlocks
          .filter(b => b.startTime > interaction.anchorSec + 0.01)
          .sort((a, b) => a.startTime - b.startTime)[0];
        const avail = nextBlk ? Math.round((nextBlk.startTime - interaction.anchorSec) * 10) / 10 : 4;
        finalDraft = {
          ...interaction.draft,
          startTime: interaction.anchorSec,
          duration: Math.max(0.5, Math.min(4, avail))
        };
      }
      onPushUndo(blocks);
      const next = resolveDawPlacement(interaction.preBlocks, finalDraft);
      onChangeBlocks(next);
      onSelectBlock(finalDraft.id);
      onSelectType(finalDraft.type);
    } else if (
      interaction.kind === 'MOVE' ||
      interaction.kind === 'RESIZE_LEFT' ||
      interaction.kind === 'RESIZE_RIGHT'
    ) {
      if (interaction.hasMoved || (interaction.kind === 'MOVE' && interaction.isDuplicate)) {
        onPushUndo(blocks);
        const next = resolveDawPlacement(interaction.preBlocks, interaction.current);
        onChangeBlocks(next);
        onSelectBlock(interaction.current.id);
        onSelectType(interaction.current.type);
      }
    }

    setInteraction(null);
  };

  const handleSplitAtPlayhead = () => {
    const target = blocks.find(
      b => playheadSec > b.startTime + 0.45 && playheadSec < b.startTime + b.duration - 0.45
    );
    if (!target) return;
    const splitPt = snapValue(playheadSec, snapStep);
    const leftDur = Math.round((splitPt - target.startTime) * 10) / 10;
    const rightDur = Math.round((target.startTime + target.duration - splitPt) * 10) / 10;
    if (leftDur < 0.5 || rightDur < 0.5) return;
    onPushUndo(blocks);
    const next = blocks
      .flatMap(b =>
        b.id === target.id
          ? [
              { ...b, duration: leftDur },
              {
                ...b,
                id: `spl_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
                startTime: splitPt,
                duration: rightDur
              }
            ]
          : [b]
      )
      .sort((a, b) => a.startTime - b.startTime);
    onChangeBlocks(next);
  };

  const statusHud = useMemo(() => {
    if (!interaction) return null;
    if (interaction.kind === 'DRAW') {
      return `Drawing ${DAW_BLOCK_META[interaction.draft.type].label} · ${interaction.draft.duration.toFixed(1)}s`;
    }
    if (interaction.kind === 'MOVE') {
      const prefix = interaction.isDuplicate ? 'Copying' : 'Moving';
      return `${prefix} ${DAW_BLOCK_META[interaction.current.type].label} → ${interaction.current.startTime.toFixed(1)}s`;
    }
    if (interaction.kind === 'RESIZE_LEFT' || interaction.kind === 'RESIZE_RIGHT') {
      return `Resize ${DAW_BLOCK_META[interaction.current.type].label} · ${interaction.current.duration.toFixed(1)}s`;
    }
    return `Scrub ${playheadSec.toFixed(1)}s`;
  }, [interaction, playheadSec]);

  return (
    <div className="space-y-2">
      {/* DAW Piano-Roll Sub-Toolbar: Snap Grid, Split, Zoom, Live Gesture HUD */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="inline-flex items-center gap-1 text-slate-400 mr-0.5">
            <Magnet size={11} className="text-cyan-400" />
            <span>Snap:</span>
          </span>
          {[
            { label: '0.5s', val: 0.5 },
            { label: '1.0s', val: 1.0 },
            { label: 'Free', val: 0.1 }
          ].map(opt => (
            <button
              key={opt.label}
              type="button"
              onClick={() => setSnapStep(opt.val)}
              className={`px-2 py-0.5 rounded border font-mono text-[10px] transition-colors ${
                snapStep === opt.val
                  ? 'border-cyan-500/60 bg-cyan-500/15 text-cyan-300'
                  : isDarkMode
                    ? 'border-slate-800 text-slate-400 hover:text-slate-200'
                    : 'border-slate-300 text-slate-600'
              }`}
            >
              {opt.label}
            </button>
          ))}

          <button
            type="button"
            onClick={handleSplitAtPlayhead}
            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[10px] font-medium transition-colors ${
              isDarkMode
                ? 'border-slate-800 text-slate-300 hover:bg-slate-800'
                : 'border-slate-300 text-slate-700 hover:bg-slate-100'
            }`}
            title="Split clip at current playhead position"
          >
            <Scissors size={10} />
            <span>Split</span>
          </button>
        </div>

        <div className="flex items-center gap-2">
          {statusHud && (
            <span className="px-2 py-0.5 rounded bg-cyan-500/15 border border-cyan-500/40 text-cyan-300 font-mono text-[10px]">
              {statusHud}
            </span>
          )}
          <div className="inline-flex items-center gap-1">
            <button
              type="button"
              onClick={() => setZoomIdx(z => Math.max(0, z - 1))}
              disabled={zoomIdx === 0}
              className={`p-1 rounded border transition-colors ${
                zoomIdx === 0
                  ? 'border-slate-800/50 text-slate-600 cursor-not-allowed'
                  : isDarkMode
                    ? 'border-slate-800 text-slate-300 hover:bg-slate-800'
                    : 'border-slate-300 text-slate-700'
              }`}
              title="Zoom out timeline"
            >
              <ZoomOut size={11} />
            </button>
            <button
              type="button"
              onClick={() => setZoomIdx(z => Math.min(ZOOM_LEVELS.length - 1, z + 1))}
              disabled={zoomIdx === ZOOM_LEVELS.length - 1}
              className={`p-1 rounded border transition-colors ${
                zoomIdx === ZOOM_LEVELS.length - 1
                  ? 'border-slate-800/50 text-slate-600 cursor-not-allowed'
                  : isDarkMode
                    ? 'border-slate-800 text-slate-300 hover:bg-slate-800'
                    : 'border-slate-300 text-slate-700'
              }`}
              title="Zoom in timeline"
            >
              <ZoomIn size={11} />
            </button>
          </div>
        </div>
      </div>

      {/* Piano-Roll DAW Track Container */}
      <div
        className={`w-full rounded-lg border flex overflow-hidden select-none ${
          isDarkMode ? 'bg-[#060a12] border-slate-800' : 'bg-slate-50 border-slate-200'
        }`}
      >
        {/* Fixed Left DAW Track Headers */}
        <div
          className={`w-[86px] shrink-0 border-r flex flex-col ${
            isDarkMode
              ? 'bg-slate-900/95 border-slate-800 text-slate-300'
              : 'bg-slate-100 border-slate-200 text-slate-700'
          }`}
        >
          <div
            style={{ height: RULER_H }}
            className="px-2.5 flex items-center text-[9px] font-mono uppercase tracking-wider text-slate-500 border-b border-slate-800/70"
          >
            Time
          </div>
          {LANE_TYPES.map(t => (
            <div
              key={t}
              style={{ height: LANE_H }}
              className="px-2 flex items-center gap-1.5 text-[11px] font-medium border-b border-slate-800/35 last:border-b-0"
            >
              <span
                className="w-2 h-2 rounded-full shrink-0"
                style={{ backgroundColor: DAW_BLOCK_META[t].color }}
              />
              <span className="leading-tight break-words">{DAW_BLOCK_META[t].shortLabel}</span>
            </div>
          ))}
        </div>

        {/* Scrollable Interactive DAW Grid */}
        <div className="flex-1 overflow-x-auto relative">
          <svg
            ref={svgRef}
            width={totalSeconds * pxPerSec}
            height={TRACK_H}
            className="block touch-none cursor-crosshair"
            onPointerDown={handleSvgPointerDown}
            onPointerMove={handleSvgPointerMove}
            onPointerUp={handleSvgPointerUp}
            onPointerCancel={handleSvgPointerUp}
            onPointerLeave={() => {
              if (!interaction) setHoverCell(null);
            }}
          >
            {/* Top Scrubbable Time Ruler */}
            <rect
              x={0}
              y={0}
              width="100%"
              height={RULER_H}
              fill={isDarkMode ? 'rgba(15,23,42,0.92)' : 'rgba(226,232,240,0.75)'}
              className="cursor-ew-resize"
            />
            <line
              x1={0}
              y1={RULER_H}
              x2="100%"
              y2={RULER_H}
              stroke={isDarkMode ? 'rgba(148,163,184,0.22)' : 'rgba(15,23,42,0.16)'}
            />

            {/* 4 Piano-Roll Lanes */}
            {[0, 1, 2, 3].map(lane => (
              <g key={lane} pointerEvents="none">
                <rect
                  x={0}
                  y={RULER_H + lane * LANE_H}
                  width="100%"
                  height={LANE_H}
                  fill={
                    lane % 2 === 0
                      ? isDarkMode
                        ? 'rgba(255,255,255,0.025)'
                        : 'rgba(15,23,42,0.03)'
                      : 'transparent'
                  }
                />
                <line
                  x1={0}
                  y1={RULER_H + (lane + 1) * LANE_H}
                  x2="100%"
                  y2={RULER_H + (lane + 1) * LANE_H}
                  stroke={isDarkMode ? 'rgba(148,163,184,0.08)' : 'rgba(15,23,42,0.07)'}
                />
              </g>
            ))}

            {/* Major (1s / 4s) & Sub-Grid (0.5s) Beat Lines */}
            {Array.from({ length: totalSeconds * 2 + 1 }).map((_, halfIdx) => {
              const s = halfIdx * 0.5;
              const isWhole = halfIdx % 2 === 0;
              const isBar = isWhole && s % 4 === 0;
              if (!isWhole && pxPerSec < 28) return null;
              return (
                <g key={halfIdx} pointerEvents="none">
                  <line
                    x1={s * pxPerSec}
                    y1={isWhole ? RULER_H : RULER_H + 2}
                    x2={s * pxPerSec}
                    y2={TRACK_H}
                    stroke={
                      isBar
                        ? isDarkMode
                          ? 'rgba(148,163,184,0.22)'
                          : 'rgba(15,23,42,0.18)'
                        : isWhole
                          ? isDarkMode
                            ? 'rgba(148,163,184,0.11)'
                            : 'rgba(15,23,42,0.09)'
                          : isDarkMode
                            ? 'rgba(148,163,184,0.05)'
                            : 'rgba(15,23,42,0.04)'
                    }
                    strokeDasharray={isWhole ? undefined : '2 3'}
                  />
                  {isWhole && (pxPerSec >= 30 ? s % 2 === 0 : s % 4 === 0) && (
                    <text
                      x={s * pxPerSec + 4}
                      y={15}
                      fontSize="9"
                      fill={isBar ? '#94a3b8' : '#64748b'}
                      fontFamily="IBM Plex Mono, monospace"
                    >
                      {s}s
                    </text>
                  )}
                </g>
              );
            })}

            {/* Subtle Hover Pencil Guide on Empty Cells */}
            {!interaction && hoverCell && (
              <rect
                x={hoverCell.sec * pxPerSec}
                y={RULER_H + hoverCell.lane * LANE_H + 4}
                width={Math.max(12, snapStep * pxPerSec)}
                height={LANE_H - 8}
                rx={4}
                fill={DAW_BLOCK_META[LANE_TYPES[hoverCell.lane]].color}
                fillOpacity={0.14}
                stroke={DAW_BLOCK_META[LANE_TYPES[hoverCell.lane]].color}
                strokeOpacity={0.45}
                strokeDasharray="3 2"
                pointerEvents="none"
              />
            )}

            {/* Live Continuous Lung-Volume Contour Curve */}
            {lungCurvePath && (
              <path
                d={lungCurvePath}
                fill="none"
                stroke={isDarkMode ? 'rgba(241,245,249,0.38)' : 'rgba(15,23,42,0.32)'}
                strokeWidth={2}
                strokeLinejoin="round"
                pointerEvents="none"
              />
            )}

            {/* Placed Breath Clips (2D Move + Left/Right Trim + Right-Click Erase) */}
            {displayedBlocks.map(blk => {
              const meta = DAW_BLOCK_META[blk.type];
              const bx = blk.startTime * pxPerSec;
              const by = RULER_H + meta.lane * LANE_H + 4;
              const bw = Math.max(14, blk.duration * pxPerSec - 2);
              const bh = LANE_H - 8;
              const isSelected = selectedBlockId === blk.id;
              const isActiveClip =
                isPlaying && playheadSec >= blk.startTime && playheadSec < blk.startTime + blk.duration;
              const isBeingDragged =
                (interaction?.kind === 'MOVE' ||
                  interaction?.kind === 'RESIZE_LEFT' ||
                  interaction?.kind === 'RESIZE_RIGHT') &&
                interaction.blockId === blk.id;

              const durLabel = blk.duration % 1 === 0 ? `${blk.duration}s` : `${blk.duration.toFixed(1)}s`;
              const clipText = bw >= 76 ? `${meta.shortLabel} ${durLabel}` : bw >= 26 ? durLabel : '';

              return (
                <g
                  key={blk.id}
                  onContextMenu={e => {
                    e.preventDefault();
                    e.stopPropagation();
                    onPushUndo(blocks);
                    onChangeBlocks(blocks.filter(item => item.id !== blk.id));
                    if (selectedBlockId === blk.id) onSelectBlock(null);
                  }}
                >
                  {/* Main Clip Body (drag horizontally for time, vertically for breath phase!) */}
                  <rect
                    x={bx}
                    y={by}
                    width={bw}
                    height={bh}
                    rx={5}
                    fill={meta.color}
                    fillOpacity={isBeingDragged ? 0.96 : isActiveClip ? 0.96 : isSelected ? 0.9 : 0.8}
                    stroke={isBeingDragged || isSelected || isActiveClip ? '#f8fafc' : 'rgba(2,6,23,0.35)'}
                    strokeWidth={isBeingDragged || isSelected || isActiveClip ? 1.75 : 1}
                    className="cursor-grab active:cursor-grabbing"
                    onPointerDown={e => handleBlockPointerDown(e, blk, 'MOVE')}
                    onDoubleClick={e => {
                      e.stopPropagation();
                      onPushUndo(blocks);
                      onChangeBlocks(blocks.filter(item => item.id !== blk.id));
                      if (selectedBlockId === blk.id) onSelectBlock(null);
                    }}
                  />

                  {/* Clip Label */}
                  {clipText && (
                    <text
                      x={bx + 9}
                      y={by + bh / 2 + 3.5}
                      fontSize="10"
                      fontWeight="600"
                      fill="#020617"
                      fontFamily="IBM Plex Mono, monospace"
                      pointerEvents="none"
                    >
                      {clipText}
                    </text>
                  )}

                  {/* Left Trim Handle */}
                  <rect
                    x={bx}
                    y={by}
                    width={Math.min(7, bw * 0.25)}
                    height={bh}
                    rx={3}
                    fill="rgba(255,255,255,0.32)"
                    className="cursor-ew-resize hover:fill-white/70"
                    onPointerDown={e => handleBlockPointerDown(e, blk, 'RESIZE_LEFT')}
                  />

                  {/* Right Trim Handle */}
                  <rect
                    x={bx + bw - Math.min(7, bw * 0.25)}
                    y={by}
                    width={Math.min(7, bw * 0.25)}
                    height={bh}
                    rx={3}
                    fill="rgba(255,255,255,0.42)"
                    className="cursor-ew-resize hover:fill-white/80"
                    onPointerDown={e => handleBlockPointerDown(e, blk, 'RESIZE_RIGHT')}
                  />
                </g>
              );
            })}

            {/* Live Drawing Ghost Clip (Pencil Drag Preview) */}
            {interaction?.kind === 'DRAW' && (
              <g pointerEvents="none">
                {(() => {
                  const d = interaction.draft;
                  const meta = DAW_BLOCK_META[d.type];
                  const gx = d.startTime * pxPerSec;
                  const gy = RULER_H + meta.lane * LANE_H + 4;
                  const gw = Math.max(12, d.duration * pxPerSec - 2);
                  const gh = LANE_H - 8;
                  return (
                    <>
                      <rect
                        x={gx}
                        y={gy}
                        width={gw}
                        height={gh}
                        rx={5}
                        fill={meta.color}
                        fillOpacity={0.55}
                        stroke="#f8fafc"
                        strokeWidth={1.5}
                        strokeDasharray="4 2"
                      />
                      <text
                        x={gx + 8}
                        y={gy + gh / 2 + 3.5}
                        fontSize="10"
                        fontWeight="700"
                        fill="#f8fafc"
                        fontFamily="IBM Plex Mono, monospace"
                      >
                        {d.duration.toFixed(1)}s
                      </text>
                    </>
                  );
                })()}
              </g>
            )}

            {/* Loop End Marker */}
            {loopDurationSec > 0 && (
              <line
                x1={loopDurationSec * pxPerSec}
                y1={RULER_H}
                x2={loopDurationSec * pxPerSec}
                y2={TRACK_H}
                stroke="rgba(34,211,238,0.45)"
                strokeWidth={1.5}
                strokeDasharray="4 3"
                pointerEvents="none"
              />
            )}

            {/* Scrubbable DAW Playhead */}
            {(isPlaying || playheadSec > 0) && (
              <g pointerEvents="none">
                <line
                  x1={playheadSec * pxPerSec}
                  y1={0}
                  x2={playheadSec * pxPerSec}
                  y2={TRACK_H}
                  stroke="#f8fafc"
                  strokeWidth={1.75}
                />
                <polygon
                  points={`${playheadSec * pxPerSec - 5},0 ${playheadSec * pxPerSec + 5},0 ${playheadSec * pxPerSec},9`}
                  fill="#22d3ee"
                />
              </g>
            )}
          </svg>
        </div>
      </div>
    </div>
  );
};
