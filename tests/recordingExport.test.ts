import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { loadH10Recording, SAMPLES_PER_PACKET, type H10Recording } from './helpers/h10Replay.ts';
import {
  FLIGHT_RECORDING_SCHEMA,
  buildRecordingFilename,
  type HeartFlightRecordingV1,
  type RecordedEcgBatch,
  type RecordedHrPacket,
  type RecordedPacerEvent
} from '../services/sessionRecorder.ts';
import { layOutEcg } from '../services/ecgTimeline.ts';
import { buildEdf } from '../services/edfExport.ts';
import { buildEcgReport, measureReport } from '../services/ecgReport.ts';
import { PdfDocument } from '../services/pdfDocument.ts';

interface ParsedEdfSignal {
  label: string;
  transducer: string;
  dimension: string;
  physMin: number;
  physMax: number;
  digMin: number;
  digMax: number;
  prefilter: string;
  samplesPerRecord: number;
  reserved: string;
}

interface ParsedTalAnnotation {
  recordIndex: number;
  onsetSec: number;
  durationSec: number | null;
  text: string;
}

interface ParsedEdf {
  version: string;
  patient: string;
  recording: string;
  startDate: string;
  startTime: string;
  headerBytes: number;
  reserved: string;
  numRecords: number;
  recordDurationRaw: string;
  recordDurationSec: number;
  numSignals: number;
  signals: ParsedEdfSignal[];
  headerStartMs: number;
  recordOnsetsSec: number[];
  ecg: Int16Array;
  annotations: ParsedTalAnnotation[];
}

const MONTH_INDEX: Record<string, number> = {
  JAN: 0, FEB: 1, MAR: 2, APR: 3, MAY: 4, JUN: 5,
  JUL: 6, AUG: 7, SEP: 8, OCT: 9, NOV: 10, DEC: 11
};

function readAscii(bytes: Uint8Array, start: number, len: number): string {
  let out = '';
  for (let i = 0; i < len; i++) out += String.fromCharCode(bytes[start + i]);
  return out;
}

/** Independent minimal EDF+ parser to validate exported binary files end to end. */
function parseEdf(bytes: Uint8Array): ParsedEdf {
  assert.ok(bytes.length >= 256, 'EDF file shorter than 256-byte main header');
  const version = readAscii(bytes, 0, 8).trim();
  const patient = readAscii(bytes, 8, 80).trim();
  const recording = readAscii(bytes, 88, 80).trim();
  const startDate = readAscii(bytes, 168, 8);
  const startTime = readAscii(bytes, 176, 8);
  const headerBytes = Number(readAscii(bytes, 184, 8).trim());
  const reserved = readAscii(bytes, 192, 44).trim();
  const numRecords = Number(readAscii(bytes, 236, 8).trim());
  const recordDurationRaw = readAscii(bytes, 244, 8).trim();
  const recordDurationSec = Number(recordDurationRaw);
  const numSignals = Number(readAscii(bytes, 252, 4).trim());

  assert.equal(headerBytes, 256 + numSignals * 256, 'EDF header byte count mismatch');
  assert.ok(bytes.length >= headerBytes, 'EDF file shorter than declared header');

  let p = 256;
  const readPerSignal = (width: number): string[] => {
    const arr: string[] = [];
    for (let s = 0; s < numSignals; s++) {
      arr.push(readAscii(bytes, p, width).trim());
      p += width;
    }
    return arr;
  };

  const labels = readPerSignal(16);
  const transducers = readPerSignal(80);
  const dimensions = readPerSignal(8);
  const physMins = readPerSignal(8).map(Number);
  const physMaxs = readPerSignal(8).map(Number);
  const digMins = readPerSignal(8).map(Number);
  const digMaxs = readPerSignal(8).map(Number);
  const prefilters = readPerSignal(80);
  const samplesPerRecord = readPerSignal(8).map(Number);
  const reserveds = readPerSignal(32);
  assert.equal(p, headerBytes, 'Signal header fields did not sum to headerBytes');

  const signals: ParsedEdfSignal[] = [];
  for (let s = 0; s < numSignals; s++) {
    signals.push({
      label: labels[s],
      transducer: transducers[s],
      dimension: dimensions[s],
      physMin: physMins[s],
      physMax: physMaxs[s],
      digMin: digMins[s],
      digMax: digMaxs[s],
      prefilter: prefilters[s],
      samplesPerRecord: samplesPerRecord[s],
      reserved: reserveds[s]
    });
  }

  const recordBytes = signals.reduce((sum, s) => sum + s.samplesPerRecord * 2, 0);
  assert.equal(bytes.length, headerBytes + numRecords * recordBytes, 'EDF file size mismatch');

  // Reconstruct local header start timestamp (integer seconds) using 4-digit year from recording field.
  const dateMatch = /^Startdate (\d{2})-([A-Z]{3})-(\d{4}) /.exec(recording);
  assert.ok(dateMatch, `Recording header missing Startdate: "${recording}"`);
  const [, ddStr, mmmStr, yyyyStr] = dateMatch;
  const [dd2, mm2, yy2] = startDate.split('.').map(Number);
  const [hh, mi, ss] = startTime.split('.').map(Number);
  assert.equal(dd2, Number(ddStr));
  assert.equal(mm2, MONTH_INDEX[mmmStr] + 1);
  assert.equal(yy2, Number(yyyyStr) % 100);
  const headerStartMs = new Date(Number(yyyyStr), MONTH_INDEX[mmmStr], dd2, hh, mi, ss).getTime();

  const ecgSamplesPerRec = signals[0].samplesPerRecord;
  const annotBytesPerRec = signals[1].samplesPerRecord * 2;
  const ecg = new Int16Array(numRecords * ecgSamplesPerRec);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const recordOnsetsSec: number[] = [];
  const annotations: ParsedTalAnnotation[] = [];

  for (let k = 0; k < numRecords; k++) {
    const recOffset = headerBytes + k * recordBytes;
    for (let i = 0; i < ecgSamplesPerRec; i++) {
      ecg[k * ecgSamplesPerRec + i] = view.getInt16(recOffset + i * 2, true);
    }

    const annotStart = recOffset + ecgSamplesPerRec * 2;
    const annotEnd = annotStart + annotBytesPerRec;
    let cursor = annotStart;
    let talIndex = 0;
    while (cursor < annotEnd && bytes[cursor] !== 0) {
      let nul = cursor;
      while (nul < annotEnd && bytes[nul] !== 0) nul += 1;
      assert.ok(nul < annotEnd, `Record ${k} TAL missing NUL terminator`);
      const tal = readAscii(bytes, cursor, nul - cursor);
      const parts = tal.split('\x14');
      assert.ok(parts.length >= 3 && parts[parts.length - 1] === '', `Malformed TAL: ${JSON.stringify(tal)}`);

      const stamp = parts[0];
      const durSep = stamp.indexOf('\x15');
      const onsetSec = Number(durSep >= 0 ? stamp.slice(0, durSep) : stamp);
      const durationSec = durSep >= 0 ? Number(stamp.slice(durSep + 1)) : null;
      assert.ok(Number.isFinite(onsetSec), `Invalid TAL onset in ${JSON.stringify(tal)}`);

      if (talIndex === 0) {
        assert.equal(parts[1], '', 'Time-keeping TAL must have empty annotation text');
        recordOnsetsSec.push(onsetSec);
      } else {
        for (let t = 1; t < parts.length - 1; t++) {
          if (parts[t].length > 0) {
            annotations.push({ recordIndex: k, onsetSec, durationSec, text: parts[t] });
          }
        }
      }
      talIndex += 1;
      cursor = nul + 1;
    }
    assert.ok(talIndex >= 1, `Record ${k} missing time-keeping TAL`);
  }

  return {
    version,
    patient,
    recording,
    startDate,
    startTime,
    headerBytes,
    reserved,
    numRecords,
    recordDurationRaw,
    recordDurationSec,
    numSignals,
    signals,
    headerStartMs,
    recordOnsetsSec,
    ecg,
    annotations
  };
}

/** Builds a HeartFlightRecordingV1 directly from an H10 fixture (batches of 73, strap hwT + RR). */
function recordingFromFixture(
  h10: H10Recording,
  opts: {
    startIdx?: number;
    endIdx?: number;
    dropRange?: [number, number];
    restartAt?: number;
    deviceName?: string;
    source?: HeartFlightRecordingV1['source'];
    pacer?: RecordedPacerEvent[];
  } = {}
): { rec: HeartFlightRecordingV1; keptIndices: number[] } {
  const startIdx = opts.startIdx ?? 0;
  const endIdx = opts.endIdx ?? h10.uV.length;
  const t0Ns = h10.tNs[startIdx];
  const startedAtMs = Math.floor(Number(t0Ns / 1_000_000n));
  const startedNs = BigInt(startedAtMs) * 1_000_000n;

  const keptIndices: number[] = [];
  for (let i = startIdx; i < endIdx; i++) {
    if (opts.dropRange && i >= opts.dropRange[0] && i < opts.dropRange[1]) continue;
    keptIndices.push(i);
  }

  const restartNs = opts.restartAt !== undefined ? h10.tNs[opts.restartAt] : null;
  const ecg: RecordedEcgBatch[] = [];
  for (let pos = 0; pos < keptIndices.length; pos += SAMPLES_PER_PACKET) {
    const batchEnd = Math.min(pos + SAMPLES_PER_PACKET, keptIndices.length);
    const t: number[] = [];
    const v: number[] = [];
    const hwT: number[] = [];
    for (let k = pos; k < batchEnd; k++) {
      const idx = keptIndices[k];
      const hostRelMs = Number(h10.tNs[idx] - startedNs) / 1e6;
      // Add small deterministic Bluetooth jitter to host t while keeping crystal hwT exact.
      const jitterMs = ((k % 7) - 3) * 0.4;
      const hwOrigin = restartNs !== null && idx >= opts.restartAt! ? restartNs : t0Ns;
      t.push(hostRelMs + jitterMs);
      v.push(h10.uV[idx] / 1000);
      hwT.push(Number(h10.tNs[idx] - hwOrigin) / 1e6);
    }
    ecg.push({ dt: Math.max(0, t[t.length - 1]), t, v, hwT });
  }

  const endMs = Number(h10.tNs[endIdx - 1] - startedNs) / 1e6;
  const hr: RecordedHrPacket[] = [];
  for (let i = 0; i < h10.strapRr.length; i++) {
    const item = h10.strapRr[i];
    const dt = item.tMs - startedAtMs;
    if (dt < 0 || dt > endMs + 1000) continue;
    const prev = hr[hr.length - 1];
    if (prev && Math.abs(prev.dt - dt) < 0.01) {
      prev.rrMs.push(item.rrMs);
      prev.bpm = Math.round(60000 / item.rrMs);
    } else {
      hr.push({ dt, bpm: Math.round(60000 / item.rrMs), rrMs: [item.rrMs], rrFlagPresent: true });
    }
  }

  const rec: HeartFlightRecordingV1 = {
    schema: FLIGHT_RECORDING_SCHEMA,
    recordedAtIso: new Date(startedAtMs).toISOString(),
    startedAtMs,
    durationMs: Math.max(100, endMs),
    deviceName: opts.deviceName ?? 'Polar H10',
    source: opts.source ?? 'POLAR_H10_PMD',
    pmdStats: null,
    summary: {
      hrPackets: hr.length,
      rrBeats: hr.reduce((sum, p) => sum + p.rrMs.length, 0),
      ecgSamples: keptIndices.length,
      accSamples: 0
    },
    hr,
    ecg,
    acc: [],
    pacer: opts.pacer ?? []
  };

  return { rec, keptIndices };
}

/** Validates PDF header, xref offsets (each pointing at "n 0 obj"), and extracts page count. */
function verifyPdfStructure(bytes: Uint8Array): { pageCount: number; text: string } {
  const text = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString('latin1');
  assert.ok(text.startsWith('%PDF-1.4\n'), 'PDF missing %PDF-1.4 header');
  assert.ok(text.trimEnd().endsWith('%%EOF'), 'PDF missing %%EOF trailer');

  const startxrefMatch = /startxref\s+(\d+)\s+%%EOF/.exec(text);
  assert.ok(startxrefMatch, 'PDF missing startxref offset');
  const xrefOffset = Number(startxrefMatch[1]);
  assert.equal(text.slice(xrefOffset, xrefOffset + 5), 'xref\n', 'startxref does not point to xref table');

  const trailerIdx = text.indexOf('trailer', xrefOffset);
  assert.ok(trailerIdx > xrefOffset, 'Missing trailer after xref');
  const xrefLines = text.slice(xrefOffset, trailerIdx).trim().split('\n');
  assert.equal(xrefLines[0], 'xref');
  const [firstObj, count] = xrefLines[1].split(' ').map(Number);
  assert.equal(firstObj, 0);
  assert.equal(xrefLines.length, 2 + count);

  for (let id = 1; id < count; id++) {
    const line = xrefLines[2 + id];
    const [offStr, genStr, flag] = line.trim().split(/\s+/);
    assert.equal(genStr, '00000');
    assert.equal(flag, 'n');
    const offset = Number(offStr);
    const prefix = `${id} 0 obj`;
    assert.equal(
      text.slice(offset, offset + prefix.length),
      prefix,
      `xref offset ${offset} for object ${id} did not point at "${prefix}"`
    );
  }

  const pagesMatch = /\/Type\s+\/Pages\b[^>]*\/Count\s+(\d+)/.exec(text);
  assert.ok(pagesMatch, 'PDF missing /Type /Pages /Count');
  return { pageCount: Number(pagesMatch[1]), text };
}

describe('EDF+ and PDF ECG recording export', () => {
  const restH10 = loadH10Recording('rest');

  it('exports rest.csv.gz bit-exact, timed within 4 ms, with valid EDF+ headers and contiguous onsets', () => {
    const { rec } = recordingFromFixture(restH10);
    const edfBytes = buildEdf(rec);
    assert.ok(edfBytes, 'buildEdf returned null for rest fixture');

    const parsed = parseEdf(edfBytes);
    assert.equal(parsed.version, '0');
    assert.equal(parsed.patient, 'X X X X');
    assert.match(parsed.recording, /^Startdate \d{2}-[A-Z]{3}-\d{4} X X Polar_H10$/);
    assert.equal(parsed.reserved, 'EDF+C');
    assert.equal(parsed.numSignals, 2);
    assert.equal(parsed.headerBytes, 768);
    assert.ok(parsed.recordDurationRaw.length <= 8, `Duration "${parsed.recordDurationRaw}" exceeds 8 chars`);

    assert.equal(parsed.signals[0].label, 'ECG');
    assert.equal(parsed.signals[0].transducer, 'Chest strap electrodes');
    assert.equal(parsed.signals[0].dimension, 'uV');
    assert.equal(parsed.signals[0].physMin, -32768);
    assert.equal(parsed.signals[0].physMax, 32767);
    assert.equal(parsed.signals[0].digMin, -32768);
    assert.equal(parsed.signals[0].digMax, 32767);
    assert.equal(parsed.signals[0].prefilter, 'HP:0.5Hz');
    assert.equal(parsed.signals[0].samplesPerRecord, 130);

    assert.equal(parsed.signals[1].label, 'EDF Annotations');
    assert.equal(parsed.signals[1].physMin, -1);
    assert.equal(parsed.signals[1].physMax, 1);
    assert.equal(parsed.signals[1].digMin, -32768);
    assert.equal(parsed.signals[1].digMax, 32767);
    assert.equal(parsed.signals[1].transducer, '');
    assert.equal(parsed.signals[1].dimension, '');
    assert.equal(parsed.signals[1].prefilter, '');

    // Record onsets must be strictly contiguous in integer microseconds.
    for (let k = 1; k < parsed.numRecords; k++) {
      const stepUs = Math.round((parsed.recordOnsetsSec[k] - parsed.recordOnsetsSec[k - 1]) * 1_000_000);
      const durUs = Math.round(parsed.recordDurationSec * 1_000_000);
      assert.equal(stepUs, durUs, `Record ${k} onset gap ${stepUs} us != ${durUs} us`);
    }

    // Every sample comes back bit-exact and in order.
    const n = restH10.uV.length;
    assert.ok(parsed.ecg.length >= n);
    for (let i = 0; i < n; i++) {
      assert.equal(parsed.ecg[i], restH10.uV[i], `Sample mismatch at index ${i}`);
    }

    // Sample times from the EDF agree with the strap clock within 4 ms at start, middle and end.
    const edfSampleEpochMs = (sampleIdx: number): number => {
      const recIdx = Math.floor(sampleIdx / 130);
      const inRec = sampleIdx - recIdx * 130;
      return parsed.headerStartMs + (parsed.recordOnsetsSec[recIdx] + (inRec / 130) * parsed.recordDurationSec) * 1000;
    };
    for (const idx of [0, Math.floor(n / 2), n - 1]) {
      const strapMs = Number(restH10.tNs[idx] / 1000n) / 1000;
      const errMs = Math.abs(edfSampleEpochMs(idx) - strapMs);
      assert.ok(errMs <= 4, `Sample ${idx} time error ${errMs.toFixed(3)} ms > 4 ms`);
    }

    // Trailing zero-pad annotation when sample count is not a multiple of 130.
    if (n % 130 !== 0) {
      const endAnn = parsed.annotations.find(a => a.text === 'Recording ends');
      assert.ok(endAnn, 'Expected "Recording ends" annotation for padded final record');
      assert.equal(endAnn.recordIndex, parsed.numRecords - 1);
    }
  });

  it('marks a removed 5 s stretch as "Signal lost" and keeps post-gap samples at their true time', () => {
    const dropStart = 7800; // ~60 s into rest.csv.gz
    const dropCount = 650; // ~5 s
    const dropEnd = dropStart + dropCount;
    const { rec } = recordingFromFixture(restH10, { dropRange: [dropStart, dropEnd] });
    const edfBytes = buildEdf(rec);
    assert.ok(edfBytes);

    const parsed = parseEdf(edfBytes);
    const lost = parsed.annotations.filter(a => a.text === 'Signal lost');
    assert.equal(lost.length, 1, 'Expected exactly one "Signal lost" annotation');

    const expectedStartMs = Number(restH10.tNs[dropStart] / 1000n) / 1000;
    const expectedEndMs = Number(restH10.tNs[dropEnd] / 1000n) / 1000;
    const expectedDurSec = (expectedEndMs - expectedStartMs) / 1000;

    const actualStartMs = parsed.headerStartMs + lost[0].onsetSec * 1000;
    assert.ok(Math.abs(actualStartMs - expectedStartMs) < 20, `Lost onset off by ${actualStartMs - expectedStartMs} ms`);
    assert.ok(lost[0].durationSec !== null);
    assert.ok(Math.abs(lost[0].durationSec! - expectedDurSec) < 0.025, `Lost duration ${lost[0].durationSec}s vs ${expectedDurSec}s`);

    // Verify samples after the gap match the original fixture values at the right grid position and time.
    const timeline = layOutEcg(rec)!;
    assert.equal(timeline.runs.length, 2);
    const postRunStart = timeline.runs[1].start;
    for (let k = 0; k < 200; k++) {
      assert.equal(parsed.ecg[postRunStart + k], restH10.uV[dropEnd + k], `Post-gap sample ${k} mismatch`);
    }
    const postRecIdx = Math.floor(postRunStart / 130);
    const postInRec = postRunStart - postRecIdx * 130;
    const postEpochMs =
      parsed.headerStartMs + (parsed.recordOnsetsSec[postRecIdx] + (postInRec / 130) * parsed.recordDurationSec) * 1000;
    assert.ok(Math.abs(postEpochMs - expectedEndMs) <= 4, `Post-gap time off by ${postEpochMs - expectedEndMs} ms`);
  });

  it('continues cleanly across a strap crystal restart where hwT jumps back to 0', () => {
    const restartAt = 10_000;
    const { rec } = recordingFromFixture(restH10, { restartAt });
    const edfBytes = buildEdf(rec);
    assert.ok(edfBytes);

    const parsed = parseEdf(edfBytes);
    const n = restH10.uV.length;
    const timeline = layOutEcg(rec)!;
    assert.equal(timeline.measured, n);
    assert.equal(timeline.runs.length, 1, 'Continuous restart with no missing samples should merge touching runs');
    for (let i = 0; i < n; i++) {
      assert.equal(parsed.ecg[i], restH10.uV[i], `Sample mismatch across restart at ${i}`);
    }
    const endRecIdx = Math.floor((n - 1) / 130);
    const endInRec = n - 1 - endRecIdx * 130;
    const endEpochMs =
      parsed.headerStartMs + (parsed.recordOnsetsSec[endRecIdx] + (endInRec / 130) * parsed.recordDurationSec) * 1000;
    const strapEndMs = Number(restH10.tNs[n - 1] / 1000n) / 1000;
    assert.ok(Math.abs(endEpochMs - strapEndMs) <= 4, `Post-restart end time off by ${endEpochMs - strapEndMs} ms`);
  });

  it('encodes SIMULATOR metadata and deduplicated breathing guide annotations cleanly', () => {
    const pacer: RecordedPacerEvent[] = [
      { dt: 0, running: false, rateBpm: 6, phase: 'Inhale', inhale: 4, holdIn: 0, exhale: 6, holdOut: 0 },
      { dt: 0, running: true, rateBpm: 6.0, phase: 'Inhale', inhale: 4, holdIn: 0, exhale: 6, holdOut: 0 },
      { dt: 2000, running: true, rateBpm: 6.0, phase: 'Exhale', inhale: 4, holdIn: 0, exhale: 6, holdOut: 0 },
      { dt: 5000, running: true, rateBpm: 5.5, phase: 'Inhale', inhale: 4.5, holdIn: 0, exhale: 6.4, holdOut: 0 },
      { dt: 8000, running: false, rateBpm: 5.5, phase: 'Exhale', inhale: 4.5, holdIn: 0, exhale: 6.4, holdOut: 0 },
      { dt: 99_000, running: true, rateBpm: 4.5, phase: 'Inhale', inhale: 5, holdIn: 0, exhale: 8.3, holdOut: 0 }
    ];
    const { rec } = recordingFromFixture(restH10, {
      endIdx: 2600,
      source: 'SIMULATOR',
      deviceName: 'Simulator (RESONANCE)',
      pacer
    });
    const parsed = parseEdf(buildEdf(rec)!);
    assert.match(parsed.recording, / X X Demo_heart$/);
    assert.equal(parsed.signals[0].transducer, 'Simulated');

    const guideTexts = parsed.annotations
      .filter(a => a.text.startsWith('Breathing guide'))
      .map(a => a.text);
    assert.deepEqual(guideTexts, [
      'Breathing guide 6 a minute',
      'Breathing guide 5.5 a minute',
      'Breathing guide off'
    ]);
  });

  it('computes report facts matching independent RR calculations and builds a valid PDF with exact xref', () => {
    const { rec } = recordingFromFixture(restH10);
    const timeline = layOutEcg(rec)!;
    const facts = measureReport(rec, timeline);

    // Independent RR calculation directly from rec.hr.
    const flat: { rr: number; afterSilence: boolean }[] = [];
    let prevDt = 0;
    let hasPrev = false;
    for (const pkt of rec.hr) {
      if (pkt.rrMs.length === 0) continue;
      const sum = pkt.rrMs.reduce((a, b) => a + b, 0);
      const silence = hasPrev && pkt.dt - prevDt - sum > 4000;
      prevDt = pkt.dt;
      hasPrev = true;
      pkt.rrMs.forEach((rr, idx) => flat.push({ rr, afterSilence: idx === 0 && silence }));
    }
    const countedMask = flat.map((b, i) => {
      if (b.rr < 300 || b.rr > 2000) return false;
      const win = flat
        .slice(Math.max(0, i - 5), Math.min(flat.length, i + 6))
        .map(x => x.rr)
        .filter(r => r >= 300 && r <= 2000)
        .sort((a, b2) => a - b2);
      const mid = win.length >> 1;
      const med = (win.length & 1) === 1 ? win[mid] : (win[mid - 1] + win[mid]) * 0.5;
      return Math.abs(b.rr - med) <= 0.3 * med;
    });
    const countedRr = flat.filter((_, i) => countedMask[i]).map(x => x.rr);
    const meanRr = countedRr.reduce((a, b) => a + b, 0) / countedRr.length;
    const expectedAvgHr = 60000 / meanRr;
    const expectedSdnn = Math.sqrt(
      countedRr.reduce((s, r) => s + (r - meanRr) ** 2, 0) / (countedRr.length - 1)
    );
    const diffs: number[] = [];
    for (let i = 1; i < flat.length; i++) {
      if (countedMask[i] && countedMask[i - 1] && !flat[i].afterSilence) {
        diffs.push(flat[i].rr - flat[i - 1].rr);
      }
    }
    const expectedRmssd = Math.sqrt(diffs.reduce((s, d) => s + d * d, 0) / diffs.length);

    let expMinHr = Infinity;
    let expMaxHr = -Infinity;
    for (let a = 0; a < flat.length; a++) {
      if (!countedMask[a]) continue;
      let sum = 0;
      for (let b = a; b < flat.length; b++) {
        if (!countedMask[b] || (b > a && flat[b].afterSilence)) break;
        sum += flat[b].rr;
        if (sum >= 10_000) {
          const hr = (60000 * (b - a + 1)) / sum;
          if (hr < expMinHr) expMinHr = hr;
          if (hr > expMaxHr) expMaxHr = hr;
          break;
        }
      }
    }

    assert.equal(facts.countedBeats, countedRr.length);
    assert.ok(Math.abs(facts.avgHrBpm! - expectedAvgHr) < 1e-6);
    assert.ok(Math.abs(facts.sdnnMs! - expectedSdnn) < 1e-6);
    assert.ok(Math.abs(facts.rmssdMs! - expectedRmssd) < 1e-6);
    assert.ok(Math.abs(facts.minHrBpm! - expMinHr) < 1e-6);
    assert.ok(Math.abs(facts.maxHrBpm! - expMaxHr) < 1e-6);

    // Full rest.csv.gz is 8.2 min (> 4 min) -> 24 strips -> 1 + ceil(23 / 4) = 7 pages.
    const pdf = buildEcgReport(rec);
    assert.ok(pdf);
    const { pageCount, text } = verifyPdfStructure(pdf);
    assert.equal(pageCount, 7);
    assert.ok(text.includes('(ECG report)'));
    assert.ok(text.includes('(25 mm/s, 10 mm/mV unless marked)'));
    assert.ok(text.includes('(Page 1 of 7)'));
    assert.ok(text.includes('(Page 7 of 7)'));
    assert.ok(text.includes('Lowest heart rate'));
    assert.ok(text.includes('Highest heart rate'));

    // Short recording (35 s -> 4 strips -> 1 + ceil(3 / 4) = 2 pages).
    const shortRec = recordingFromFixture(restH10, { endIdx: 4550 }).rec;
    const shortPdf = buildEcgReport(shortRec)!;
    assert.equal(verifyPdfStructure(shortPdf).pageCount, 2);

    // Fewer than 20 counted beats -> null metrics and "Not measured" in report.
    const fewBeatsRec: HeartFlightRecordingV1 = { ...shortRec, hr: shortRec.hr.slice(0, 5) };
    const fewFacts = measureReport(fewBeatsRec, layOutEcg(fewBeatsRec)!);
    assert.equal(fewFacts.avgHrBpm, null);
    assert.equal(fewFacts.rmssdMs, null);
    assert.equal(fewFacts.sdnnMs, null);
    assert.equal(fewFacts.minHrBpm, null);
    assert.equal(fewFacts.maxHrBpm, null);
    assert.ok(verifyPdfStructure(buildEcgReport(fewBeatsRec)!).text.includes('(Not measured)'));

    // Poor contact fixture (> 2.8 mV spikes) switches affected strips to 5 mm/mV and keeps xref valid.
    const poorRec = recordingFromFixture(loadH10Recording('run-poor-contact')).rec;
    const poorPdf = verifyPdfStructure(buildEcgReport(poorRec)!);
    assert.ok(poorPdf.text.includes('5 mm/mV'));

    // Characters outside Latin-1 become '?' in PdfDocument.
    const doc = new PdfDocument('Title \u2603');
    const p = doc.addPage(279.4, 215.9);
    p.text('Hello \u03A9', 20, 20, 10);
    const verified = verifyPdfStructure(doc.toBytes());
    assert.ok(verified.text.includes('(Title ?)'));
    assert.ok(verified.text.includes('(Hello ?)'));
  });

  it('returns null for recordings without ECG and supports custom extensions in buildRecordingFilename', () => {
    const noEcg: HeartFlightRecordingV1 = {
      schema: FLIGHT_RECORDING_SCHEMA,
      recordedAtIso: '2026-01-15T12:00:00.000Z',
      startedAtMs: 1_768_478_400_000,
      durationMs: 10_000,
      deviceName: 'Polar H10',
      source: 'BLE_HRM',
      pmdStats: null,
      summary: { hrPackets: 1, rrBeats: 1, ecgSamples: 0, accSamples: 0 },
      hr: [{ dt: 1000, bpm: 60, rrMs: [1000], rrFlagPresent: true }],
      ecg: [],
      acc: [],
      pacer: []
    };
    assert.equal(layOutEcg(noEcg), null);
    assert.equal(buildEdf(noEcg), null);
    assert.equal(buildEcgReport(noEcg), null);
    assert.match(buildRecordingFilename(noEcg), /\.json$/);
    assert.match(buildRecordingFilename(noEcg, 'edf'), /\.edf$/);
    assert.match(buildRecordingFilename(noEcg, 'pdf'), /\.pdf$/);
  });

  it('exports a 1,000,000 sample recording quickly without quadratic slowdowns', () => {
    const total = 1_000_000;
    const dtMs = 1000 / 129.88;
    const startedAtMs = 1_768_478_400_000;
    const ecg: RecordedEcgBatch[] = [];
    for (let i = 0; i < total; i += SAMPLES_PER_PACKET) {
      const count = Math.min(SAMPLES_PER_PACKET, total - i);
      const t = new Array<number>(count);
      const v = new Array<number>(count);
      const hwT = new Array<number>(count);
      for (let k = 0; k < count; k++) {
        const ms = (i + k) * dtMs;
        t[k] = ms;
        hwT[k] = ms;
        v[k] = ((i + k) % 130 === 0 ? 1.1 : 0.02);
      }
      ecg.push({ dt: t[count - 1], t, v, hwT });
    }
    const rec: HeartFlightRecordingV1 = {
      schema: FLIGHT_RECORDING_SCHEMA,
      recordedAtIso: new Date(startedAtMs).toISOString(),
      startedAtMs,
      durationMs: total * dtMs,
      deviceName: 'Polar H10',
      source: 'POLAR_H10_PMD',
      pmdStats: null,
      summary: { hrPackets: 0, rrBeats: 0, ecgSamples: total, accSamples: 0 },
      hr: [],
      ecg,
      acc: [],
      pacer: []
    };

    const tStart = performance.now();
    const edf = buildEdf(rec);
    const pdf = buildEcgReport(rec);
    const elapsedMs = performance.now() - tStart;

    assert.ok(edf && edf.byteLength > 2_000_000);
    assert.ok(pdf && pdf.byteLength > 10_000);
    assert.equal(verifyPdfStructure(pdf).pageCount, 7);
    assert.ok(elapsedMs < 8000, `1,000,000 sample export took ${Math.round(elapsedMs)} ms`);
  });
});
