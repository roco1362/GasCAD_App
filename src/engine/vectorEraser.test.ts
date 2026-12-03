import { describe, expect, it } from 'vitest';
import type { CanvasElement } from '../types/element';
import { getDrawLineMetrics } from './geometry';
import {
  clipPolylineByCapsule,
  clipSegmentByCapsule,
  eraseElementsWithCapsule,
} from './vectorEraser';

const SCALE = { scaleCm: 1, scaleM: 1 };

function makeEl(partial: Partial<CanvasElement> & { id: string; defId: string }): CanvasElement {
  return {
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
    strokeColor: '#dc2626',
    strokeWidth: 2.2,
    strokeDash: false,
    ...partial,
  };
}

describe('局部圓圈向量橡皮擦引擎（vectorEraser）', () => {
  it('直線中段被圓圈穿過時，精準切成兩條 draw_line，圈內消失、圈外完整保留', () => {
    const line = makeEl({
      id: 'el_1',
      defId: 'draw_line',
      x: 0,
      y: 0,
      x1: -100,
      y1: 0,
      x2: 100,
      y2: 0,
      strokeColor: '#1d4ed8',
      strokeWidth: 3,
      strokeDash: true,
    });
    let seq = 10;
    const res = eraseElementsWithCapsule([line], { x: 0, y: 0 }, { x: 0, y: 0 }, 20, SCALE, () => `el_${++seq}`);

    expect(res.changed).toBe(true);
    expect(res.removedIds.length).toBe(0);
    expect(res.elements.length).toBe(2);
    expect(res.elements[0].defId).toBe('draw_line');
    expect(res.elements[1].defId).toBe('draw_line');
    expect(res.elements[0].strokeColor).toBe('#1d4ed8');
    expect(res.elements[1].strokeDash).toBe(true);

    const m0 = getDrawLineMetrics(res.elements[0]);
    const m1 = getDrawLineMetrics(res.elements[1]);
    expect(Math.round(m0.p1.x)).toBe(-100);
    expect(Math.round(m0.p2.x)).toBe(-20);
    expect(Math.round(m1.p1.x)).toBe(20);
    expect(Math.round(m1.p2.x)).toBe(100);
  });

  it('快速滑動掃掠膠囊（capA → capB）不會跳過細線，能精準切開穿過的線段', () => {
    const res = clipSegmentByCapsule(
      { x: -100, y: 0 },
      { x: 100, y: 0 },
      { x: 0, y: -120 },
      { x: 0, y: 120 },
      15,
    );
    expect(res.clipped).toBe(true);
    expect(res.remaining.length).toBe(2);
    expect(Math.round(res.remaining[0][1].x)).toBe(-15);
    expect(Math.round(res.remaining[1][0].x)).toBe(15);
  });

  it('文字物件（draw_text）與已鎖定線段（locked: true）完全不受橡皮擦影響', () => {
    const textEl = makeEl({
      id: 'txt_1',
      defId: 'draw_text',
      x: 0,
      y: 0,
      customText: '既設 PE 50',
      fontSize: 16,
      strokeColor: '#0f172a',
    });
    const lockedLine = makeEl({
      id: 'line_locked',
      defId: 'draw_line',
      x: 0,
      y: 0,
      x1: -50,
      y1: 0,
      x2: 50,
      y2: 0,
      locked: true,
    });

    const res = eraseElementsWithCapsule(
      [textEl, lockedLine],
      { x: -10, y: 0 },
      { x: 10, y: 0 },
      40,
      SCALE,
      () => 'unused',
    );
    expect(res.changed).toBe(false);
    expect(res.elements.length).toBe(2);
    expect(res.elements[0]).toBe(textEl);
    expect(res.elements[1]).toBe(lockedLine);
  });

  it('多邊形（矩形）：在空心內部滑動不誤擦；擦掉下緣中段時保留其餘三邊與兩側殘留段為 draw_line', () => {
    const rect = makeEl({
      id: 'poly_1',
      defId: 'draw_polygon',
      sides: 4,
      w: 120,
      h: 80,
      x: 0,
      y: 0,
    });

    // 1. 在矩形空心正中央滑動（半徑 15，距離邊界 >= 25）→ 不應觸發任何變更
    const miss = eraseElementsWithCapsule([rect], { x: 0, y: 0 }, { x: 5, y: 0 }, 15, SCALE, () => 'x');
    expect(miss.changed).toBe(false);
    expect(miss.elements[0]).toBe(rect);

    // 2. 擦掉底邊 y = 40 的中段 x ∈ [-15, 15] → 剩下 3 條完整邊 + 底邊左右 2 條 = 5 條 draw_line
    let seq = 1;
    const hit = eraseElementsWithCapsule([rect], { x: 0, y: 40 }, { x: 0, y: 40 }, 15, SCALE, () => `seg_${++seq}`);
    expect(hit.changed).toBe(true);
    expect(hit.elements.length).toBe(5);
    expect(hit.elements.every((e) => e.defId === 'draw_line')).toBe(true);
  });

  it('圓形（draw_polygon sides=0）：圓內空白不誤擦；咬掉底緣一角時自動縫合為單一連續 C 型弧線', () => {
    const circle = makeEl({
      id: 'circ_1',
      defId: 'draw_polygon',
      sides: 0,
      r: 60,
      x: 0,
      y: 0,
    });

    // 圓內中心移動不碰圓周 → 不變
    const miss = eraseElementsWithCapsule([circle], { x: 0, y: 0 }, { x: 10, y: 0 }, 20, SCALE, () => 'x');
    expect(miss.changed).toBe(false);

    // 咬掉底緣 (0, 60) → 首尾自動縫合為 1 條連續 draw_freehand 開放弧線
    let seq = 1;
    const hit = eraseElementsWithCapsule([circle], { x: 0, y: 60 }, { x: 0, y: 60 }, 18, SCALE, () => `arc_${++seq}`);
    expect(hit.changed).toBe(true);
    expect(hit.elements.length).toBe(1);
    expect(hit.elements[0].defId).toBe('draw_freehand');
    expect((hit.elements[0].points || []).length).toBeGreaterThan(20);
  });

  it('曲線（draw_curve）與手繪線（draw_freehand）穿過中段後拆分為兩段圈外平滑路徑', () => {
    const curve = makeEl({
      id: 'curve_1',
      defId: 'draw_curve',
      x: 0,
      y: 0,
      x1: -80,
      y1: 20,
      x2: 80,
      y2: 20,
      cx: 0,
      cy: -60,
    });
    let seq = 1;
    // 貝茲曲線中點 t=0.5 落在 (0, -20)
    const curveRes = eraseElementsWithCapsule(
      [curve],
      { x: 0, y: -20 },
      { x: 0, y: -20 },
      18,
      SCALE,
      () => `c_${++seq}`,
    );
    expect(curveRes.changed).toBe(true);
    expect(curveRes.elements.length).toBe(2);
    expect(curveRes.elements[0].defId).toBe('draw_freehand');
    expect(curveRes.elements[1].defId).toBe('draw_freehand');

    const polyRes = clipPolylineByCapsule(
      [
        { x: -60, y: 0 },
        { x: 0, y: 0 },
        { x: 60, y: 0 },
      ],
      false,
      { x: 0, y: 0 },
      { x: 0, y: 0 },
      15,
    );
    expect(polyRes.clipped).toBe(true);
    expect(polyRes.polylines.length).toBe(2);
  });

  it('整段線段完全包覆在橡皮擦圓內時徹底移除並回報 removedIds', () => {
    const shortLine = makeEl({
      id: 'short_1',
      defId: 'draw_line',
      x: 0,
      y: 0,
      x1: -10,
      y1: 0,
      x2: 10,
      y2: 0,
    });
    const res = eraseElementsWithCapsule([shortLine], { x: 0, y: 0 }, { x: 0, y: 0 }, 30, SCALE, () => 'x');
    expect(res.changed).toBe(true);
    expect(res.elements.length).toBe(0);
    expect(res.removedIds).toEqual(['short_1']);
  });
});
