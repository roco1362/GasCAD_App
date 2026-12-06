import { describe, expect, it } from 'vitest';
import type { CanvasElement } from '../types/element';
import { computeCutIntersections, cutElementsWithLine, isCuttableGeometryElement } from './lineCutter';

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
    strokeColor: '#dc2626',
    strokeWidth: 3.5,
    strokeDash: true,
    strokeDashArray: '6 4',
    ...partial,
  };
}

describe('拉線交點切割演算法（方式 B）', () => {
  it('精準切開直線為兩條獨立直線，並完整保留原線寬、顏色與虛線屬性', () => {
    const line = makeEl({ id: 'line_1', defId: 'draw_line', x: 0, y: 0, x1: -100, y1: 0, x2: 100, y2: 0 });
    const preview = computeCutIntersections([line], { x: 20, y: -50 }, { x: 20, y: 50 });
    expect(preview).toHaveLength(1);
    expect(preview[0].x).toBeCloseTo(20, 2);
    expect(preview[0].y).toBeCloseTo(0, 2);

    let seq = 10;
    const res = cutElementsWithLine([line], { x: 20, y: -50 }, { x: 20, y: 50 }, SCALE, () => `el_${seq++}`);
    expect(res.changed).toBe(true);
    expect(res.cutCount).toBe(1);
    expect(res.elements).toHaveLength(2);
    expect(res.elements[0].defId).toBe('draw_line');
    expect(res.elements[1].defId).toBe('draw_line');
    expect(res.elements[0].strokeWidth).toBe(3.5);
    expect(res.elements[1].strokeColor).toBe('#dc2626');
    expect(res.elements[1].strokeDash).toBe(true);
    expect(res.elements[1].strokeDashArray).toBe('6 4');
  });

  it('橫切矩形產生 2 個交點並切開為上下 2 個獨立連續區段', () => {
    const rect = makeEl({ id: 'rect_1', defId: 'draw_rect', x: 100, y: 100, w: 120, h: 80 });
    const preview = computeCutIntersections([rect], { x: 0, y: 100 }, { x: 200, y: 100 });
    expect(preview).toHaveLength(2);

    let seq = 20;
    const res = cutElementsWithLine([rect], { x: 0, y: 100 }, { x: 200, y: 100 }, SCALE, () => `el_${seq++}`);
    expect(res.changed).toBe(true);
    expect(res.cutCount).toBe(2);
    expect(res.elements).toHaveLength(2);
    expect(res.elements[0].strokeWidth).toBe(3.5);
    expect(res.elements[1].strokeColor).toBe('#dc2626');
  });

  it('切割圓形於精準交點處切開為 2 段獨立圓弧', () => {
    const circle = makeEl({ id: 'c_1', defId: 'draw_circle', x: 0, y: 0, r: 50 });
    const preview = computeCutIntersections([circle], { x: -80, y: 0 }, { x: 80, y: 0 });
    expect(preview).toHaveLength(2);

    let seq = 30;
    const res = cutElementsWithLine([circle], { x: -80, y: 0 }, { x: 80, y: 0 }, SCALE, () => `el_${seq++}`);
    expect(res.changed).toBe(true);
    expect(res.cutCount).toBe(2);
    expect(res.elements).toHaveLength(2);
  });

  it('嚴格保護文字標示、鎖定物件與標準零件圖塊不被誤切', () => {
    const textEl = makeEl({ id: 'txt_1', defId: 'draw_text', customText: 'PE Ø25-3.0' });
    const valveEl = makeEl({ id: 'val_1', defId: 'pe_ball_valve' });
    const pipeBlock = makeEl({ id: 'pipe_1', defId: 'pe_pipe_iso' });
    const lockedLine = makeEl({ id: 'lock_1', defId: 'draw_line', x1: -80, y1: 0, x2: 80, y2: 0, locked: true });

    expect(isCuttableGeometryElement(textEl)).toBe(false);
    expect(isCuttableGeometryElement(valveEl)).toBe(false);
    expect(isCuttableGeometryElement(pipeBlock)).toBe(false);
    expect(isCuttableGeometryElement(lockedLine)).toBe(false);

    const els = [textEl, valveEl, pipeBlock, lockedLine];
    expect(computeCutIntersections(els, { x: 0, y: -60 }, { x: 0, y: 60 })).toHaveLength(0);
    const res = cutElementsWithLine(els, { x: 0, y: -60 }, { x: 0, y: 60 }, SCALE, () => 'unused');
    expect(res.changed).toBe(false);
    expect(res.elements).toEqual(els);
  });
});
