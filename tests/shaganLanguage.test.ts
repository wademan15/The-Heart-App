import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  SHAGAN_ALPHABET,
  SHAGAN_LOGOGRAMS,
  SHAGAN_NUMERALS,
  encodeDecodeBuffer,
  translateToShagan
} from '../components/alien/shaganLanguage.ts';
import { ALIEN_CODEX } from '../components/alien/alienCodexData.ts';

const ROOT = path.resolve(import.meta.dirname, '..');

function calcChecksum(buf: Buffer): number {
  let sum = 0;
  for (let i = 0; i < buf.length; i += 4) {
    const word =
      ((buf[i] ?? 0) << 24) |
      ((buf[i + 1] ?? 0) << 16) |
      ((buf[i + 2] ?? 0) << 8) |
      (buf[i + 3] ?? 0);
    sum = (sum + (word >>> 0)) >>> 0;
  }
  return sum >>> 0;
}

function lookupCmapFormat4(buf: Buffer, cmapOffset: number, codePoint: number): number {
  const numTables = buf.readUInt16BE(cmapOffset + 2);
  let subOffset = 0;
  for (let i = 0; i < numTables; i++) {
    const recOff = cmapOffset + 4 + i * 8;
    const plat = buf.readUInt16BE(recOff);
    const enc = buf.readUInt16BE(recOff + 2);
    if (plat === 3 && enc === 1) {
      subOffset = cmapOffset + buf.readUInt32BE(recOff + 4);
      break;
    }
  }
  assert.ok(subOffset > 0, 'cmap must contain Windows Unicode BMP subtable (3, 1)');
  assert.equal(buf.readUInt16BE(subOffset), 4, 'cmap subtable must be Format 4');

  const segCountX2 = buf.readUInt16BE(subOffset + 6);
  const segCount = segCountX2 / 2;
  const endCodesOff = subOffset + 14;
  const startCodesOff = endCodesOff + segCountX2 + 2;
  const idDeltasOff = startCodesOff + segCountX2;
  const idRangeOff = idDeltasOff + segCountX2;

  for (let s = 0; s < segCount; s++) {
    const endCode = buf.readUInt16BE(endCodesOff + s * 2);
    const startCode = buf.readUInt16BE(startCodesOff + s * 2);
    if (codePoint >= startCode && codePoint <= endCode) {
      const rangeOffset = buf.readUInt16BE(idRangeOff + s * 2);
      assert.equal(rangeOffset, 0);
      const idDelta = buf.readInt16BE(idDeltasOff + s * 2);
      return (codePoint + idDelta) & 0xffff;
    }
  }
  return 0;
}

test('ShaganCuneiform.ttf binary satisfies TrueType SFNT structure, checksums, and full glyph cmap', () => {
  const fontPath = path.join(ROOT, 'public', 'fonts', 'ShaganCuneiform.ttf');
  assert.ok(fs.existsSync(fontPath), 'public/fonts/ShaganCuneiform.ttf must exist');

  const buf = fs.readFileSync(fontPath);
  assert.ok(buf.length >= 4096 && buf.length <= 45000, `Unexpected font size: ${buf.length} bytes`);
  assert.equal(buf.readUInt32BE(0), 0x00010000, 'sfntVersion must be TrueType 0x00010000');

  const numTables = buf.readUInt16BE(4);
  assert.equal(numTables, 10, 'Expected 10 SFNT tables');

  const tags: string[] = [];
  const tableMap = new Map<string, { offset: number; length: number }>();
  for (let i = 0; i < numTables; i++) {
    const recOff = 12 + i * 16;
    const tag = buf.toString('ascii', recOff, recOff + 4);
    const offset = buf.readUInt32BE(recOff + 8);
    const length = buf.readUInt32BE(recOff + 12);
    tags.push(tag);
    tableMap.set(tag, { offset, length });
  }

  assert.deepEqual(tags, ['OS/2', 'cmap', 'glyf', 'head', 'hhea', 'hmtx', 'loca', 'maxp', 'name', 'post']);

  const head = tableMap.get('head')!;
  assert.equal(buf.readUInt32BE(head.offset + 12), 0x5f0f3cf5, 'head.magicNumber must be 0x5F0F3CF5');
  assert.equal(calcChecksum(buf), 0xb1b0afba, 'Whole-font checksum must equal 0xB1B0AFBA');

  const cmap = tableMap.get('cmap')!;
  for (const logo of SHAGAN_LOGOGRAMS) {
    assert.ok(
      lookupCmapFormat4(buf, cmap.offset, logo.codePoint) > 0,
      `Missing cmap glyph for logogram ${logo.id}`
    );
  }
  for (const letter of SHAGAN_ALPHABET) {
    assert.ok(
      lookupCmapFormat4(buf, cmap.offset, letter.codePoint) > 0,
      `Missing cmap glyph for letter PUA ${letter.letter}`
    );
    assert.ok(
      lookupCmapFormat4(buf, cmap.offset, letter.letter.charCodeAt(0)) > 0,
      `Missing cmap glyph for ASCII ${letter.letter}`
    );
  }
  for (const num of SHAGAN_NUMERALS) {
    assert.ok(
      lookupCmapFormat4(buf, cmap.offset, num.codePoint) > 0,
      `Missing cmap glyph for numeral ${num.digit}`
    );
  }
  for (const divCp of [0xe134, 0xe135, 0xe136, 0xe137]) {
    assert.ok(
      lookupCmapFormat4(buf, cmap.offset, divCp) > 0,
      `Missing cmap glyph for divider U+${divCp.toString(16).toUpperCase()}`
    );
  }
});

test('Shag-An translator produces deterministic Neo-Sumerian inscriptions and preserves decode buffer spacing', () => {
  const sample = translateToShagan('heart breath star gold peace');
  assert.equal(sample.glyphs, translateToShagan('heart breath star gold peace').glyphs);
  assert.ok(sample.glyphs.includes('\uE101'), 'Should encode heart as SHAG (U+E101)');
  assert.ok(sample.glyphs.includes('\uE102'), 'Should encode breath as ZI (U+E102)');
  assert.ok(sample.glyphs.includes('\uE100'), 'Should encode star as AN (U+E100)');
  assert.ok(sample.glyphs.includes('\uE104'), 'Should encode gold as KU (U+E104)');
  assert.ok(sample.glyphs.includes('\uE108'), 'Should encode peace as SILIM (U+E108)');
  assert.ok(sample.transliteration.includes('ŠAG'));
  assert.ok(sample.gloss.includes('peace'));

  // Distinct transmissions across all 5 Chambers
  const chamberOutputs = Object.values(ALIEN_CODEX).map(
    (c) => translateToShagan(c.chamberTransmission).glyphs
  );
  assert.equal(new Set(chamberOutputs).size, 5, 'Each chamber must produce a distinct Shag-An inscription');

  // Decode buffer maintains exact length & whitespace
  const text = 'THE BREATH TIDE LOCKS GOLD';
  const buf = encodeDecodeBuffer(text);
  assert.equal(buf.length, text.length);
  for (let i = 0; i < text.length; i++) {
    if (text[i] === ' ') {
      assert.equal(buf[i], ' ');
    } else {
      const cp = buf[i].codePointAt(0) ?? 0;
      assert.ok(cp >= 0xe100 && cp <= 0xe137, `Decode glyph at ${i} must be in Shag-An range`);
    }
  }
});

test('Alien text modules contain zero legacy wingding symbols and obey Rules of Hooks', () => {
  const wingdingRe = /[◈⟐◌⊹⟡⟁⫼◎∿⌬⟠⌖◬⬡❖〰⚡]/;
  const files = [
    'components/alien/alienCodexData.ts',
    'components/alien/alienTutorialData.ts',
    'components/alien/AlienDecodeText.tsx',
    'components/alien/AlienCodexModal.tsx'
  ];
  for (const rel of files) {
    const content = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    assert.ok(!wingdingRe.test(content), `Found legacy wingding character in ${rel}`);
  }

  const modalSrc = fs.readFileSync(path.join(ROOT, 'components/alien/AlienCodexModal.tsx'), 'utf8');
  const earlyReturnIdx = modalSrc.indexOf('if (!isOpen) return null;');
  assert.ok(earlyReturnIdx > 0, 'Expected early return in AlienCodexModal');
  const afterReturn = modalSrc.slice(earlyReturnIdx);
  assert.ok(
    !/\buse(State|Effect|Memo|Callback|Ref)\s*\(/.test(afterReturn),
    'AlienCodexModal must not invoke React hooks after early return'
  );
});
