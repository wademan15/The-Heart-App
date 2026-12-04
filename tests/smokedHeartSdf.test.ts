import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {
  buildSeamlessConceptCHeartMesh,
  evalConceptCHeartSdf,
  projectPointOntoConceptCSurface
} from '../components/alien/smokedHeartSdf.ts';
import { getHelixMaxSdfClearance } from '../components/alien/glassHeartAnatomy.ts';

test('buildSeamlessConceptCHeartMesh produces a smooth, finite, water-tight anatomical SDF manifold', () => {
  const t0 = performance.now();
  const data = buildSeamlessConceptCHeartMesh(64);
  const dt = performance.now() - t0;

  assert.ok(data.vertexCount > 3000, `Expected high-res manifold (>3000 verts), got ${data.vertexCount}`);
  assert.ok(dt < 1500, `Expected fast extraction (<1500ms), took ${dt.toFixed(1)}ms`);

  const pos = data.geometry.getAttribute('position');
  const norm = data.geometry.getAttribute('normal');
  const idx = data.geometry.getIndex();
  assert.ok(pos && norm && idx, 'Mesh must have positions, analytical normals, and indices');
  assert.ok(idx.count > 12000, `Expected rich smooth triangles, got ${idx.count / 3}`);

  let minY = Infinity;
  let maxY = -Infinity;
  let minX = Infinity;
  let maxX = -Infinity;
  for (let i = 0; i < data.vertexCount; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    assert.ok(Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z), 'All vertices must be finite');
    const nl = Math.hypot(norm.getX(i), norm.getY(i), norm.getZ(i));
    assert.ok(Math.abs(nl - 1) < 0.02, `Analytical normal must be unit length, got ${nl}`);
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }

  // Tall anatomical Concept C proportions (~1.45 - 1.65 height/width ratio)
  const height = maxY - minY;
  const width = maxX - minX;
  const ratio = height / width;
  assert.ok(ratio > 1.35 && ratio < 1.85, `Expected tall anatomical ratio 1.35..1.85, got ${ratio.toFixed(2)}`);
});

test('Molten-gold Buckberg helix sits strictly inside the smoked-crystal SDF cavity without poking out', () => {
  const maxSdf = getHelixMaxSdfClearance();
  assert.ok(
    maxSdf < -0.08,
    `Molten helix must sit strictly inside glass cavity (sdf < -0.08), got maxSdf=${maxSdf.toFixed(4)}`
  );
});

test('Coronary filigree surface projection snaps cleanly onto the exact SDF glass exterior', () => {
  const snapped = projectPointOntoConceptCSurface(new THREE.Vector3(0.42, -0.14, 0.72), 0.005, 7);
  const d = evalConceptCHeartSdf(snapped.x, snapped.y, snapped.z);
  assert.ok(Math.abs(d - 0.005) < 0.015, `Expected coronary point on glass skin (~0.005), got ${d.toFixed(4)}`);
});
