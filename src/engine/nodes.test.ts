import { describe, expect, it } from 'vitest';
import type { CanvasElement } from '../types/element';
import { findNearbyAndSnapNode, findNearestNodeOnElement, getElementNodes } from './nodes';

const scaleCtx = { scaleCm: 1, scaleM: 1 };

function makeLine(id: string, x1: number, y1: number, x2: number, y2: number): CanvasElement {
  const cx = (x1 + x2) / 2;
  const cy = (y1 + y2) / 2;
  return {
    id,
    defId: 'draw_line',
    x: cx,
    y: cy,
    angle: 0,
    flipX: false,
    flipY: false,
    locked: false,
    groupId: null,
    material: '',
    diameter: '',
    lengthM: 1,
    omitDraw: false,
    customText: '',
    showLabel: true,
    labelAngle: 0,
    x1: x1 - cx,
    y1: y1 - cy,
    x2: x2 - cx,
    y2: y2 - cy,
  };
}

describe('節點偵測與磁性吸附', () => {
  it('能提取直線的兩個端點與一個中點', () => {
    const line = makeLine('l1', 0, 0, 100, 0);
    const nodes = getElementNodes(line, scaleCtx);
    expect(nodes).toHaveLength(3);
    expect(nodes.filter((n) => n.kind === 'endpoint')).toHaveLength(2);
    expect(nodes.filter((n) => n.kind === 'midpoint')).toHaveLength(1);
    const mid = nodes.find((n) => n.kind === 'midpoint')!;
    expect(mid.x).toBeCloseTo(50);
    expect(mid.y).toBeCloseTo(0);
  });

  it('游標靠近中點時即時回傳中點節點', () => {
    const line = makeLine('l1', 0, 0, 100, 0);
    const nearest = findNearestNodeOnElement(line, { x: 48, y: 3 }, scaleCtx);
    expect(nearest?.kind).toBe('midpoint');
    expect(nearest?.x).toBeCloseTo(50);
  });

  it('按住節點移動靠近其他物件節點時觸發磁性吸附並排除自身', () => {
    const l1 = makeLine('l1', 0, 0, 100, 0);
    const l2 = makeLine('l2', 100, 0, 100, 100);
    const res = findNearbyAndSnapNode(
      { x: 105, y: 4 },
      [l1, l2],
      1.0,
      true,
      scaleCtx,
      [],
      new Set(['l2'])
    );
    expect(res.snap).not.toBeNull();
    expect(res.snap?.elId).toBe('l1');
    expect(res.snap?.x).toBeCloseTo(100);
    expect(res.snap?.y).toBeCloseTo(0);
    expect(res.nearby.length).toBeGreaterThan(0);
  });
});
