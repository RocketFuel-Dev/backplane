import assert from 'node:assert/strict';
import { test } from 'node:test';
import { portLabels, textWidth } from '../src/outputs/renderRackDiagram';

/** The rack diagram's patch panel labels fit between their ports (renderRackDiagram.ts). */

const ports = (n: number, name = (i: number) => `Port ${i}`) => Array.from({ length: n }, (_, i) => name(i + 1));

test('a 12-port panel keeps its full port names', () => {
  assert.deepEqual(portLabels(ports(12)), { texts: ports(12), size: 14 });
});

test('a 48-port panel shows its ports as numbers, which fit between their neighbours', () => {
  const { texts, size } = portLabels(ports(48));
  assert.deepEqual(texts.slice(0, 3), ['1', '2', '3']);
  assert.equal(size, 14);
});

test('crowded custom names get smaller until they fit', () => {
  const { texts, size } = portLabels(ports(48, i => `FX${String(i).padStart(2, '0')}-A`));
  assert.equal(texts[0], 'FX01-A');
  assert.ok(size < 14 && textWidth('FX01-A', size, true) <= 29, `size ${size}`);
});
