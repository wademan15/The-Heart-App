import { CoherenceSessionRecord, CircadianBucket } from './coherenceMemory';
import { formatZoneTime, ZONE_NAMES, type TrainingSummary } from './coherenceTraining';

export interface SessionSummaryCardInput {
  bpm: number;
  rmssd: number;
  coherenceScore: number;
  syntropyIndex: number;
  optimalCadenceBpm: number;
  recommendedInhaleSec?: number;
  recommendedExhaleSec?: number;
  circadianBucket: CircadianBucket;
  bucketMeanCoherence?: number;
  bucketSdCoherence?: number;
  personalZScore: number | null;
  sourceLabel: string;
  note?: string;
  records: CoherenceSessionRecord[];
  /** Zone times and level of the session this card is shared from. */
  training?: TrainingSummary;
  isDarkMode?: boolean;
  isIntuitive?: boolean;
  themeName?: string;
  themePalette?: {
    bg: string;
    card: string;
    primary: string;
    secondary: string;
    text?: string;
  };
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/**
 * Generates and downloads a theme-matched 1200x675 PNG Session Summary Card
 * entirely client-side (zero external network calls).
 */
export function exportSessionSummaryPng(input: SessionSummaryCardInput): string {
  const width = 1200;
  const height = 675;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  const dark = input.isDarkMode !== false;
  const intuitive = Boolean(input.isIntuitive);
  const bgColor = input.themePalette?.bg || (dark ? '#05070c' : '#f4f1ea');
  const frameColor = input.themePalette?.card || (dark ? '#0b0f17' : '#ffffff');
  const wellColor = dark ? '#070a11' : '#f8fafc';
  const primaryHex = input.themePalette?.primary || (dark ? '#06b6d4' : '#0284c7');
  const secondaryHex = input.themePalette?.secondary || (dark ? '#10b981' : '#0d9488');
  const textStrong = dark ? '#f1f5f9' : '#0f172a';
  const textMuted = dark ? '#94a3b8' : '#475569';
  const textDim = dark ? '#64748b' : '#64748b';
  const gridStroke = dark ? 'rgba(148, 163, 184, 0.05)' : 'rgba(15, 23, 42, 0.04)';
  const borderStroke = dark ? 'rgba(148, 163, 184, 0.16)' : 'rgba(15, 23, 42, 0.12)';
  const chartGuide = dark ? 'rgba(148, 163, 184, 0.08)' : 'rgba(15, 23, 42, 0.08)';
  const syntropyAccent = dark ? '#f59e0b' : '#b45309';

  // 1. Theme-Matched Chassis Background
  ctx.fillStyle = bgColor;
  ctx.fillRect(0, 0, width, height);

  // Subtle calibration grid
  ctx.strokeStyle = gridStroke;
  ctx.lineWidth = 1;
  for (let x = 48; x < width; x += 48) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, height);
    ctx.stroke();
  }
  for (let y = 48; y < height; y += 48) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(width, y);
    ctx.stroke();
  }

  // Outer card frame
  drawRoundedRect(ctx, 36, 36, width - 72, height - 72, 18);
  ctx.fillStyle = frameColor;
  ctx.fill();
  ctx.strokeStyle = borderStroke;
  ctx.lineWidth = 1.5;
  ctx.stroke();

  // 2. Header Zone
  ctx.fillStyle = primaryHex;
  ctx.font = '700 28px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText('The He', 72, 94);
  const heWidth = ctx.measureText('The He').width;
  ctx.fillStyle = textStrong;
  ctx.fillText('ART App', 72 + heWidth, 94);

  ctx.fillStyle = textMuted;
  ctx.font = '500 14px "JetBrains Mono", ui-monospace, monospace';
  const dateStr = new Date().toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  });
  const cardTitlePrefix = intuitive
    ? 'HEART & BREATH SESSION SUMMARY'
    : 'CARDIAC COHERENCE SESSION CARD';
  const themeTag = input.themeName ? ` · ${input.themeName}` : '';
  ctx.fillText(
    `${cardTitlePrefix} · ${input.circadianBucket}${themeTag} · ${dateStr}`,
    72,
    122
  );

  // Right-side source label
  ctx.textAlign = 'right';
  ctx.fillStyle = primaryHex;
  ctx.font = '600 13px "JetBrains Mono", ui-monospace, monospace';
  ctx.fillText(input.sourceLabel, width - 72, 94);
  ctx.fillStyle = textDim;
  ctx.font = '400 12px "JetBrains Mono", ui-monospace, monospace';
  ctx.fillText(
    !intuitive && input.personalZScore !== null
      ? `Circadian Z-Score: ${input.personalZScore >= 0 ? '+' : ''}${input.personalZScore.toFixed(2)} sigma`
      : `${input.records.length} Local Snapshots Archived`,
    width - 72,
    120
  );
  ctx.textAlign = 'left';

  // Header hairline divider
  ctx.strokeStyle = borderStroke;
  ctx.beginPath();
  ctx.moveTo(72, 146);
  ctx.lineTo(width - 72, 146);
  ctx.stroke();

  // 3. 4 Primary Telemetry Readout Cards
  const kpis = [
    {
      label: intuitive ? 'CALM BALANCE' : 'COHERENCE SCORE',
      value: `${Math.round(input.coherenceScore)}`,
      unit: '%',
      sub: input.coherenceScore >= 70
        ? (intuitive ? 'Steady & Balanced' : 'High Baroreflex Lock')
        : (intuitive ? 'Settling In' : 'Building Entrainment'),
      color: secondaryHex
    },
    {
      label: intuitive ? 'HEART RECOVERY' : 'VAGAL RMSSD',
      value: `${Math.round(input.rmssd)}`,
      unit: 'ms',
      sub: intuitive ? 'Nervous-System Reserve' : 'Parasympathetic Reserve',
      color: primaryHex
    },
    {
      label: 'HEART RATE',
      value: input.bpm > 0 ? `${Math.round(input.bpm)}` : '--',
      unit: 'BPM',
      sub:
        input.recommendedInhaleSec && input.recommendedExhaleSec
          ? `Pace ${input.optimalCadenceBpm.toFixed(1)} (${input.recommendedInhaleSec}s/${input.recommendedExhaleSec}s)`
          : intuitive
            ? `Sweet Spot ${input.optimalCadenceBpm.toFixed(1)}/min`
            : `Optimal Pace ${input.optimalCadenceBpm.toFixed(1)} br/min`,
      color: textStrong
    },
    {
      label: intuitive ? 'RHYTHM HARMONY' : 'SYNTROPY INDEX',
      value: `${Math.round(input.syntropyIndex)}`,
      unit: '/100',
      sub: intuitive ? 'Heart-Breath Smoothness' : 'Multi-Scale Harmonic Order',
      color: syntropyAccent
    }
  ];

  const cardGap = 20;
  const totalW = width - 144;
  const cardW = (totalW - cardGap * 3) / 4;
  const cardY = 172;
  const cardH = 132;

  kpis.forEach((kpi, idx) => {
    const x = 72 + idx * (cardW + cardGap);
    drawRoundedRect(ctx, x, cardY, cardW, cardH, 12);
    ctx.fillStyle = wellColor;
    ctx.fill();
    ctx.strokeStyle = borderStroke;
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.fillStyle = textMuted;
    ctx.font = '600 11px "JetBrains Mono", ui-monospace, monospace';
    ctx.fillText(kpi.label, x + 20, cardY + 30);

    ctx.fillStyle = kpi.color;
    ctx.font = '700 44px "JetBrains Mono", ui-monospace, monospace';
    ctx.fillText(kpi.value, x + 20, cardY + 84);
    const valW = ctx.measureText(kpi.value).width;

    ctx.fillStyle = textDim;
    ctx.font = '500 16px "JetBrains Mono", ui-monospace, monospace';
    ctx.fillText(kpi.unit, x + 26 + valW, cardY + 84);

    ctx.fillStyle = textDim;
    ctx.font = '400 12px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillText(kpi.sub, x + 20, cardY + 112);
  });

  // 4. Longitudinal Trend Chart Box (or Live Harmonic Wave Preview)
  const plotX = 72;
  const plotY = 330;
  const plotW = width - 144;
  const plotH = 228;

  drawRoundedRect(ctx, plotX, plotY, plotW, plotH, 14);
  ctx.fillStyle = wellColor;
  ctx.fill();
  ctx.strokeStyle = borderStroke;
  ctx.stroke();

  ctx.fillStyle = textMuted;
  ctx.font = '600 12px "JetBrains Mono", ui-monospace, monospace';
  const series = input.records.slice(0, 24).reverse();
  const hasTrend = series.length >= 2;
  ctx.fillText(
    hasTrend
      ? intuitive
        ? `SAVED CALM & HRV PROGRESS (${series.length} SNAPSHOTS)`
        : `LONGITUDINAL COHERENCE & RMSSD CURVE (${series.length} SNAPSHOTS)`
      : intuitive
        ? 'LIVE HEART-BREATH WAVE SNAPSHOT'
        : 'SYNTHETIC 0.10 HZ BAROREFLEX RESONANCE ENVELOPE (LIVE SNAPSHOT)',
    plotX + 24,
    plotY + 30
  );

  // Legend
  ctx.textAlign = 'right';
  ctx.fillStyle = secondaryHex;
  ctx.fillText(intuitive ? '— Balance %' : '— Coherence %', plotX + plotW - 150, plotY + 30);
  ctx.fillStyle = primaryHex;
  ctx.fillText(intuitive ? '— HRV ms' : '— RMSSD ms', plotX + plotW - 24, plotY + 30);
  ctx.textAlign = 'left';

  // Plot region
  const gx = plotX + 28;
  const gy = plotY + 52;
  const gw = plotW - 56;
  const gh = plotH - 76;

  // Horizontal guidelines
  ctx.strokeStyle = chartGuide;
  ctx.lineWidth = 1;
  for (let i = 0; i <= 4; i++) {
    const ly = gy + (gh / 4) * i;
    ctx.beginPath();
    ctx.moveTo(gx, ly);
    ctx.lineTo(gx + gw, ly);
    ctx.stroke();
  }

  if (hasTrend) {
    // Optional circadian ±1σ baseline band
    if (
      typeof input.bucketMeanCoherence === 'number' &&
      typeof input.bucketSdCoherence === 'number' &&
      input.bucketMeanCoherence > 0
    ) {
      const topVal = Math.min(100, input.bucketMeanCoherence + input.bucketSdCoherence);
      const botVal = Math.max(0, input.bucketMeanCoherence - input.bucketSdCoherence);
      const bandTopY = gy + gh - (topVal / 100) * gh;
      const bandBotY = gy + gh - (botVal / 100) * gh;
      ctx.fillStyle = 'rgba(16, 185, 129, 0.08)';
      ctx.fillRect(gx, bandTopY, gw, Math.max(2, bandBotY - bandTopY));

      const meanY = gy + gh - (Math.min(100, input.bucketMeanCoherence) / 100) * gh;
      ctx.save();
      ctx.setLineDash([4, 4]);
      ctx.strokeStyle = 'rgba(16, 185, 129, 0.45)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(gx, meanY);
      ctx.lineTo(gx + gw, meanY);
      ctx.stroke();
      ctx.restore();
    }

    const maxRmssd = Math.max(100, ...series.map(r => r.rmssd));
    // RMSSD curve
    ctx.beginPath();
    series.forEach((rec, i) => {
      const px = gx + (i / (series.length - 1)) * gw;
      const py = gy + gh - (Math.min(maxRmssd, rec.rmssd) / maxRmssd) * gh;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    });
    ctx.strokeStyle = primaryHex;
    ctx.lineWidth = 2.5;
    ctx.stroke();

    // Coherence curve + area fill
    ctx.beginPath();
    series.forEach((rec, i) => {
      const px = gx + (i / (series.length - 1)) * gw;
      const py = gy + gh - (Math.min(100, rec.coherenceScore) / 100) * gh;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    });
    ctx.strokeStyle = secondaryHex;
    ctx.lineWidth = 3;
    ctx.stroke();

    // Area gradient under coherence
    ctx.lineTo(gx + gw, gy + gh);
    ctx.lineTo(gx, gy + gh);
    ctx.closePath();
    const grad = ctx.createLinearGradient(0, gy, 0, gy + gh);
    grad.addColorStop(0, dark ? 'rgba(16, 185, 129, 0.22)' : 'rgba(13, 148, 136, 0.18)');
    grad.addColorStop(1, 'rgba(16, 185, 129, 0.0)');
    ctx.fillStyle = grad;
    ctx.fill();

    // Data points
    series.forEach((rec, i) => {
      const px = gx + (i / (series.length - 1)) * gw;
      const py = gy + gh - (Math.min(100, rec.coherenceScore) / 100) * gh;
      ctx.beginPath();
      ctx.arc(px, py, 3.5, 0, Math.PI * 2);
      ctx.fillStyle = secondaryHex;
      ctx.fill();
    });
  } else {
    // Draw calibrated 0.1 Hz resonance sine + harmonic overtone scaled to live coherence
    const amp = Math.max(0.25, Math.min(0.95, input.coherenceScore / 100));
    ctx.beginPath();
    for (let i = 0; i <= 160; i++) {
      const t = i / 160;
      const px = gx + t * gw;
      const wave =
        Math.sin(t * Math.PI * 6) * amp * 0.65 +
        Math.sin(t * Math.PI * 18) * (1 - amp) * 0.22;
      const py = gy + gh * 0.5 - wave * (gh * 0.45);
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.strokeStyle = secondaryHex;
    ctx.lineWidth = 3;
    ctx.stroke();

    ctx.beginPath();
    for (let i = 0; i <= 160; i++) {
      const t = i / 160;
      const px = gx + t * gw;
      const wave = Math.cos(t * Math.PI * 6 - 0.5) * 0.55;
      const py = gy + gh * 0.5 - wave * (gh * 0.35);
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.strokeStyle = primaryHex;
    ctx.lineWidth = 2;
    ctx.stroke();
  }

  if (input.training) {
    const t = input.training;
    const level = t.leveledUp ? `REACHED LEVEL ${t.level + 1}` : `LEVEL ${t.level}`;
    const zones = (['high', 'mid', 'low'] as const)
      .map(z => `${intuitive ? ZONE_NAMES[z] : `${z[0].toUpperCase()}${z.slice(1)} zone`} ${formatZoneTime(t.zoneSec[z])}`)
      .join('  ·  ');
    ctx.fillStyle = textStrong;
    ctx.font = '600 14px "JetBrains Mono", ui-monospace, monospace';
    ctx.fillText(`${t.isDemo ? 'DEMO  ·  ' : ''}TRAINING ${level}  ·  ${zones}`, 72, height - 90);
  }

  // 5. Footer Disclosure
  ctx.fillStyle = textDim;
  ctx.font = '400 12px "JetBrains Mono", ui-monospace, monospace';
  const footerLeft = input.note
    ? `Note: ${input.note.slice(0, 68)} · 100% Private Local Telemetry`
    : '100% Private Local Telemetry · Polar H10 130 Hz ECG / 200 Hz ACC';
  ctx.fillText(footerLeft, 72, height - 62);
  ctx.textAlign = 'right';
  ctx.fillText('Wellness & research biofeedback instrument — not medical diagnosis', width - 72, height - 62);
  ctx.textAlign = 'left';

  const dataUrl = canvas.toDataURL('image/png');
  const filename = `heart-session-card-${new Date().toISOString().slice(0, 10)}.png`;
  const a = document.createElement('a');
  a.href = dataUrl;
  a.download = filename;
  a.click();
  return filename;
}
