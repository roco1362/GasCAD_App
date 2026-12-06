import { describe, expect, it } from 'vitest';
import type { CanvasElement } from '../types/element';
import { computeDragIntersections } from './dragIntersections';

const SCALE = { scaleCm: 1, scaleM: 1 };

function makeEl(partial: Partial<CanvasElement>): CanvasElement {
  return {
    id: 'el_1',
    defId: 'draw_line',
    x: 0,
    y: 0,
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
    showLabel: false,
    labelAngle: 0,
    ...partial,
  };
}

describe('拖曳物件即時碰撞／接觸交點偵測 (computeDragIntersections)', () => {
  it('水平線段與垂直線段十字交叉時精準回傳交會點座標', () => {
    const moving = makeEl({ id: 'm1', defId: 'draw_line', x: 50, y: 20, x1: -60, y1: 0, x2: 60, y2: 0 });
    const stationary = makeEl({ id: 's1', defId: 'draw_line', x: 30, y: 0, x1: 0, y1: -80, x2: 0, y2: 80 });

    const hits = computeDragIntersections([moving], [moving, stationary], SCALE, 1.0);
    expect(hits).toHaveLength(1);
    expect(hits[0].x).toBeCloseTo(30, 2);
    expect(hits[0].y).toBeCloseTo(20, 2);
    expect(hits[0].kind).toBe('cross');
  });

  it('移動線段與靜止圓形相交時回傳兩個精準圓周交點', () => {
    const moving = makeEl({ id: 'm1', defId: 'draw_line', x: 0, y: 30, x1: -80, y1: 0, x2: 80, y2: 0 });
    const circle = makeEl({ id: 'c1', defId: 'draw_circle', x: 0, y: 0, r: 50 });

    const hits = computeDragIntersections([moving], [moving, circle], SCALE, 1.0);
    expect(hits).toHaveLength(2);
    const xs = hits.map((p) => p.x).sort((a, b) => a - b);
    expect(xs[0]).toBeCloseTo(-40, 1);
    expect(xs[1]).toBeCloseTo(40, 1);
    expect(hits[0].y).toBeCloseTo(30, 1);
  });

  it('兩圓相交或外切時皆能精準偵測交點／切點', () => {
    const c1 = makeEl({ id: 'c1', defId: 'draw_circle', x: 0, y: 0, r: 40 });
    const c2 = makeEl({ id: 'c2', defId: 'draw_circle', x: 80, y: 0, r: 40 });

    const tangentHits = computeDragIntersections([c1], [c1, c2], SCALE, 1.0);
    expect(tangentHits).toHaveLength(1);
    expect(tangentHits[0].x).toBeCloseTo(40, 1);
    expect(tangentHits[0].y).toBeCloseTo(0, 1);
    expect(tangentHits[0].kind).toBe('touch');
  });

  it('線段端點接觸另一物件線段（T 型接觸）或端點對接時即時顯示接觸點', () => {
    const moving = makeEl({ id: 'm1', defId: 'draw_line', x: 40, y: 0, x1: -40, y1: 0, x2: 40, y2: 0 });
    const stationary = makeEl({ id: 's1', defId: 'draw_line', x: 0, y: 0, x1: 0, y1: -50, x2: 0, y2: 50 });

    const hits = computeDragIntersections([moving], [moving, stationary], SCALE, 1.0);
    expect(hits).toHaveLength(1);
    expect(hits[0].x).toBeCloseTo(0, 1);
    expect(hits[0].y).toBeCloseTo(0, 1);
  });

  it('移動線段穿過標準圖塊外框時偵測邊界交點，並排除純文字與背景圖框避免雜訊', () => {
    const moving = makeEl({ id: 'm1', defId: 'draw_line', x: 0, y: 0, x1: -100, y1: 0, x2: 100, y2: 0 });
    const valve = makeEl({ id: 'v1', defId: 'pe_ball_valve', x: 0, y: 0 });
    const textOnly = makeEl({ id: 't1', defId: 'draw_text', x: 0, y: 0, customText: 'PE Ø25' });
    const farLine = makeEl({ id: 'f1', defId: 'draw_line', x: 500, y: 500, x1: -20, y1: 0, x2: 20, y2: 0 });

    const hitsWithValve = computeDragIntersections(
      [moving],
      [moving, valve, textOnly, farLine],
      SCALE,
      1.0
    );
    // 橫貫閥件外框左右兩邊，產生 2 個交點
    expect(hitsWithValve.length).toBeGreaterThanOrEqual(2);

    // 僅與純文字重疊時不產生雜訊交點
    const hitsWithTextOnly = computeDragIntersections([moving], [moving, textOnly], SCALE, 1.0);
    expect(hitsWithTextOnly).toHaveLength(0);
  });
});
