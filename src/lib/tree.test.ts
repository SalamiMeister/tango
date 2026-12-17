import { describe, expect, it } from 'vitest';
import { growth, MAX_FLOWERS, stageOf, treeShape, treeView } from './tree';

describe('Sakura-Bäumchen', () => {
  it('wächst mit der Zahl gelernter Wörter, ausgewachsen bei ~1700', () => {
    expect(growth(0)).toBe(0);
    expect(growth(10)).toBeGreaterThan(growth(1));
    expect(growth(100)).toBeGreaterThan(growth(10));
    expect(growth(1700)).toBe(1);
    expect(growth(5000)).toBe(1);
  });

  it('Stufen', () => {
    expect(stageOf(0).name).toBe('Samenkorn');
    expect(stageOf(12)).toMatchObject({ name: 'Setzling', next: 30 });
    expect(stageOf(2000).next).toBeUndefined();
  });

  it('beim Wachsen bleibt die Form gleich – es kommen nur Äste dazu', () => {
    const small = treeShape(growth(40));
    const big = treeShape(growth(400));
    expect(big.branches.length).toBeGreaterThan(small.branches.length);
    // Stamm zeigt in dieselbe Richtung
    const dir = (b: (typeof small.branches)[0]) => Math.atan2(b.x2 - b.x1, b.y1 - b.y2);
    expect(dir(big.branches[0])).toBeCloseTo(dir(small.branches[0]), 5);
    // gleiche Form bei gleichem Wachstum (fest vorbestimmt)
    expect(treeShape(growth(40))).toEqual(small);
  });

  it('jedes gelernte Wort eine Knospe, sichere blühen; neue Vokabeln in der Liste zählen nicht', () => {
    const v = treeView(20, 5);
    expect(v.flowers).toBe(20);
    expect(v.blossoms).toBe(5);
    expect(treeView(0, 0).flowers).toBe(0);
    // sehr viele Wörter: begrenzt, Anteil der Blüten bleibt
    const many = treeView(1500, 750);
    expect(many.flowers).toBeLessThanOrEqual(MAX_FLOWERS);
    expect(many.blossoms / many.flowers).toBeCloseTo(0.5, 1);
    // eine sichere zeigt immer mindestens eine Blüte
    expect(treeView(400, 1).blossoms).toBe(1);
  });
});
