import { describe, expect, it } from 'vitest';
import type { CanvasElement } from '../types/element';
import {
  findClosestEndpointSnapPair,
  findNearbyAndSnapNode,
  findNearestNodeOnElement,
  getElementNodes,
} from './nodes';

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

  it('單物件拖曳靠近另一物件時，嚴格以距離最短的最近兩端點吸附結合', () => {
    // 靜止線段 l1: (0,0) -> (100,0)
    const l1 = makeLine('l1', 0, 0, 100, 0);
    // 移動線段 l2: 左端點 (106, 4) 距 l1 右端點 (100,0) 約 7.2px；右端點在 (206, 4)
    const l2 = makeLine('l2', 106, 4, 206, 4);

    const res = findClosestEndpointSnapPair([l2], [l1, l2], 1.0, true, scaleCtx);
    expect(res.sourceNode).not.toBeNull();
    expect(res.targetNode).not.toBeNull();
    expect(res.sourceNode!.x).toBeCloseTo(106);
    expect(res.sourceNode!.y).toBeCloseTo(4);
    expect(res.targetNode!.x).toBeCloseTo(100);
    expect(res.targetNode!.y).toBeCloseTo(0);
    // 套用 dx, dy 後，兩端點完全重合結合於 (100, 0)
    expect(res.sourceNode!.x + res.dx).toBeCloseTo(100);
    expect(res.sourceNode!.y + res.dy).toBeCloseTo(0);
  });

  it('多個端點同時在半徑內時，僅吸附距離最近的那一組兩點', () => {
    // 兩個靜止端點：(100, 0) 距離 12px、(100, 15) 距離 3px
    const targetFar = makeLine('far', 0, 0, 100, 0);
    const targetNear = makeLine('near', 0, 15, 100, 15);
    const moving = makeLine('m', 103, 15, 203, 15);

    const res = findClosestEndpointSnapPair(
      [moving],
      [targetFar, targetNear, moving],
      1.0,
      true,
      scaleCtx
    );
    expect(res.targetNode?.elId).toBe('near');
    expect(res.dx).toBeCloseTo(-3);
    expect(res.dy).toBeCloseTo(0);
  });

  it('群組多物件整體移動時，排除群組內部端點並以外圍最近端點結合靜止物件', () => {
    const stationary = makeLine('s1', 0, 0, 100, 0);
    // 群組由 g1 + g2 組成，g1 右端 (180, 0) 接 g2 左端 (180, 0)
    // g1 左端 (105, -5) 靠近 stationary 右端 (100, 0)（距離 ~7.07px）
    const g1 = makeLine('g1', 105, -5, 180, -5);
    const g2 = makeLine('g2', 180, -5, 180, 75);

    const res = findClosestEndpointSnapPair(
      [g1, g2],
      [stationary, g1, g2],
      1.0,
      true,
      scaleCtx
    );
    expect(res.targetNode?.elId).toBe('s1');
    expect(res.sourceNode?.elId).toBe('g1');
    expect(res.dx).toBeCloseTo(-5);
    expect(res.dy).toBeCloseTo(5);
    expect(res.nearbyMoving.length).toBeGreaterThan(0);
  });

  it('框選多物件移動時，框內任一物件的中點接近別的物件端點或中點時亦會顯示並吸附結合', () => {
    // 靜止水平線段 s1: (0,0)->(100,0)，中點在 (50, 0)
    const stationary = makeLine('s1', 0, 0, 100, 0);
    // 框選內有兩個物件：g1 離得很遠，g2 的中點在 (53, 4)，最靠近 s1 的中點 (50, 0)
    const g1 = makeLine('g1', 300, 300, 400, 300);
    const g2 = makeLine('g2', 53, -46, 53, 54); // 垂直線，中點 (53, 4)

    const res = findClosestEndpointSnapPair(
      [g1, g2],
      [stationary, g1, g2],
      1.0,
      true,
      scaleCtx
    );
    expect(res.sourceNode?.elId).toBe('g2');
    expect(res.sourceNode?.kind).toBe('midpoint');
    expect(res.targetNode?.elId).toBe('s1');
    expect(res.targetNode?.kind).toBe('midpoint');
    expect(res.dx).toBeCloseTo(-3);
    expect(res.dy).toBeCloseTo(-4);
    expect(res.nearbyMoving.some((n) => n.elId === 'g2' && n.kind === 'midpoint')).toBe(true);
  });

  it('切割後的下半圓弧（非等距採樣點）應精準回傳兩端點與真實弧長中點而非陣列索引中點', () => {
    // 模擬下半圓弧（圓心原為 (0,0), r=50 → 切割後原點重設為 (0,25)）
    // 右象限採 20 段、左象限採 10 段（刻意讓陣列索引中點偏移至 x ≈ +19.1），
    // 驗證 getElementNodes 以累積弧長計算的中點仍精準落在底部正中央 (0, 50)
    const angles: number[] = [];
    for (let i = 0; i < 20; i++) angles.push((i / 20) * (Math.PI / 2));
    for (let i = 0; i <= 10; i++) angles.push(Math.PI / 2 + (i / 10) * (Math.PI / 2));
    const points = angles.map((a) => ({
      x: 50 * Math.cos(a),
      y: 50 * Math.sin(a) - 25,
    }));
    const lowerArc: CanvasElement = {
      ...makeLine('arc_lower', 0, 0, 1, 0),
      defId: 'draw_freehand',
      x: 0,
      y: 25,
      w: 100,
      h: 50,
      points,
    };

    const nodes = getElementNodes(lowerArc, scaleCtx);
    const endpoints = nodes.filter((n) => n.kind === 'endpoint');
    const midpoints = nodes.filter((n) => n.kind === 'midpoint');

    expect(endpoints.some((n) => Math.abs(n.x - 50) < 0.1 && Math.abs(n.y - 0) < 0.1)).toBe(true);
    expect(endpoints.some((n) => Math.abs(n.x + 50) < 0.1 && Math.abs(n.y - 0) < 0.1)).toBe(true);
    expect(midpoints).toHaveLength(1);
    expect(midpoints[0].x).toBeCloseTo(0, 1);
    expect(midpoints[0].y).toBeCloseTo(50, 1);
  });

  it('切割後的 U 字形矩形殘片應同時輸出切口兩端點、兩個直角轉折端點與精準中點', () => {
    // U 字形頂部殘片：世界座標 (40,100) -> (40,60) -> (160,60) -> (160,100)
    // 中心 (100, 80) → 局部座標 (-60,20), (-60,-20), (60,-20), (60,20)
    const uShape: CanvasElement = {
      ...makeLine('rect_top', 0, 0, 1, 0),
      defId: 'draw_freehand',
      x: 100,
      y: 80,
      w: 120,
      h: 40,
      points: [
        { x: -60, y: 20 },
        { x: -60, y: -20 },
        { x: 60, y: -20 },
        { x: 60, y: 20 },
      ],
    };

    const nodes = getElementNodes(uShape, scaleCtx);
    const endpoints = nodes.filter((n) => n.kind === 'endpoint');
    const midpoints = nodes.filter((n) => n.kind === 'midpoint');

    expect(endpoints).toHaveLength(4);
    expect(endpoints.some((n) => Math.abs(n.x - 40) < 0.1 && Math.abs(n.y - 100) < 0.1)).toBe(true);
    expect(endpoints.some((n) => Math.abs(n.x - 40) < 0.1 && Math.abs(n.y - 60) < 0.1)).toBe(true);
    expect(endpoints.some((n) => Math.abs(n.x - 160) < 0.1 && Math.abs(n.y - 60) < 0.1)).toBe(true);
    expect(endpoints.some((n) => Math.abs(n.x - 160) < 0.1 && Math.abs(n.y - 100) < 0.1)).toBe(true);

    // 總長 = 40 + 120 + 40 = 200 → 弧長中點在頂邊正中 (100, 60)
    expect(midpoints).toHaveLength(1);
    expect(midpoints[0].x).toBeCloseTo(100, 2);
    expect(midpoints[0].y).toBeCloseTo(60, 2);
  });
});

