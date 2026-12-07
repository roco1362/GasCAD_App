import { describe, expect, it } from 'vitest';
import type { CanvasElement } from '../types/element';
import { getElementWorldBounds, getFreehandLocalBox } from './geometry';
import {
  computeCutIntersections,
  cutElementsAtPoint,
  cutElementsWithLine,
  isCuttableGeometryElement,
} from './lineCutter';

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

  it('橫切矩形產生 2 個交點並切開為上下 2 個獨立連續區段，且重算緊貼邊界框、中心點與實際寬高', () => {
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

    const centersY = res.elements.map((e) => e.y).sort((a, b) => a - b);
    expect(centersY[0]).toBeCloseTo(80, 2);
    expect(centersY[1]).toBeCloseTo(120, 2);

    for (const frag of res.elements) {
      expect(frag.defId).toBe('draw_freehand');
      expect(frag.x).toBeCloseTo(100, 2);
      expect(frag.w).toBeCloseTo(120, 2);
      expect(frag.h).toBeCloseTo(40, 2);
      expect('r' in frag).toBe(false);
      expect('sides' in frag).toBe(false);
      const localBox = getFreehandLocalBox(frag)!;
      expect(localBox.minX).toBeCloseTo(-60, 2);
      expect(localBox.maxX).toBeCloseTo(60, 2);
      expect(localBox.minY).toBeCloseTo(-20, 2);
      expect(localBox.maxY).toBeCloseTo(20, 2);
    }
  });

  it('偏心切割圓形時：各弧段納入真實軸向極值點、寫入緊貼寬高並僅保留 strokeWidth/2 外框緩衝', () => {
    // 圓心 (0, 0)、半徑 50，於 y = 30 水平切開 → 交點 (±40, 30)
    // 小弧段幾何範圍 x ∈ [-40, 40], y ∈ [30, 50] → 新中心 (0, 40), w=80, h=20
    // 大弧段幾何範圍 x ∈ [-50, 50], y ∈ [-50, 30] → 新中心 (0, -10), w=100, h=80
    // 線寬 strokeWidth = 3.5 → 外框緩衝半寬 = 1.75
    const circle = makeEl({ id: 'c_1', defId: 'draw_circle', x: 0, y: 0, r: 50 });
    const preview = computeCutIntersections([circle], { x: -80, y: 30 }, { x: 80, y: 30 });
    expect(preview).toHaveLength(2);

    let seq = 30;
    const res = cutElementsWithLine([circle], { x: -80, y: 30 }, { x: 80, y: 30 }, SCALE, () => `el_${seq++}`);
    expect(res.changed).toBe(true);
    expect(res.cutCount).toBe(2);
    expect(res.elements).toHaveLength(2);

    const byY = [...res.elements].sort((a, b) => a.y - b.y);
    const majorArc = byY[0];
    const minorArc = byY[1];

    // 徹底清除舊圓形外框參數
    expect('r' in minorArc).toBe(false);
    expect('r' in majorArc).toBe(false);

    // 小弧段緊貼包圍盒、新寬高與新中心（含 strokeWidth/2 = 1.75）
    expect(minorArc.x).toBeCloseTo(0, 2);
    expect(minorArc.y).toBeCloseTo(40, 2);
    expect(minorArc.w).toBeCloseTo(80, 1);
    expect(minorArc.h).toBeCloseTo(20, 1);
    const minorWorld = getElementWorldBounds(minorArc, SCALE);
    expect(minorWorld.minX).toBeCloseTo(-41.75, 1);
    expect(minorWorld.maxX).toBeCloseTo(41.75, 1);
    expect(minorWorld.minY).toBeCloseTo(28.25, 1);
    expect(minorWorld.maxY).toBeCloseTo(51.75, 1);
    const minorLocal = getFreehandLocalBox(minorArc)!;
    expect((minorLocal.minX + minorLocal.maxX) / 2).toBeCloseTo(0, 2);
    expect((minorLocal.minY + minorLocal.maxY) / 2).toBeCloseTo(0, 2);

    // 大弧段精準命中 ±50 極值點、新寬高與新中心 (0, -10)
    expect(majorArc.x).toBeCloseTo(0, 2);
    expect(majorArc.y).toBeCloseTo(-10, 2);
    expect(majorArc.w).toBeCloseTo(100, 1);
    expect(majorArc.h).toBeCloseTo(80, 1);
    const majorWorld = getElementWorldBounds(majorArc, SCALE);
    expect(majorWorld.minX).toBeCloseTo(-51.75, 2);
    expect(majorWorld.maxX).toBeCloseTo(51.75, 2);
    expect(majorWorld.minY).toBeCloseTo(-51.75, 2);
    expect(majorWorld.maxY).toBeCloseTo(31.75, 1);
  });

  it('切割二次曲線（draw_curve）後依真實極值點重算緊貼邊界框與中心，並清除舊控制點欄位', () => {
    // 拱形二次曲線：P1=(-60, 0), Ctrl=(0, -80), P2=(60, 0) → 最高點在 t=0.5 為 (0, -40)
    const curve = makeEl({
      id: 'cv_1',
      defId: 'draw_curve',
      x: 0,
      y: 0,
      x1: -60,
      y1: 0,
      x2: 60,
      y2: 0,
      cx: 0,
      cy: -80,
    });
    let seq = 40;
    const res = cutElementsWithLine([curve], { x: 0, y: -100 }, { x: 0, y: 40 }, SCALE, () => `el_${seq++}`);
    expect(res.changed).toBe(true);
    expect(res.elements).toHaveLength(2);

    const leftArc = res.elements.find((e) => e.x < 0)!;
    const rightArc = res.elements.find((e) => e.x > 0)!;
    expect(leftArc).toBeDefined();
    expect(rightArc).toBeDefined();

    expect('cx' in leftArc).toBe(false);
    expect('cy' in leftArc).toBe(false);
    expect(leftArc.x).toBeCloseTo(-30, 1);
    expect(leftArc.y).toBeCloseTo(-20, 1);
    expect(leftArc.w).toBeCloseTo(60, 1);
    expect(leftArc.h).toBeCloseTo(40, 1);
    expect(rightArc.x).toBeCloseTo(30, 1);
    expect(rightArc.y).toBeCloseTo(-20, 1);

    // 含 strokeWidth/2 = 1.75 緩衝
    const leftWorld = getElementWorldBounds(leftArc, SCALE);
    expect(leftWorld.minX).toBeCloseTo(-61.75, 1);
    expect(leftWorld.maxX).toBeCloseTo(1.75, 1);
    expect(leftWorld.minY).toBeCloseTo(-41.75, 1);
    expect(leftWorld.maxY).toBeCloseTo(1.75, 1);
  });

  it('切割屬於群組的圓形為上下半圓時，兩獨立殘片自動解除群組關聯（groupId = null）避免選取外框黏連', () => {
    const groupedCircle = makeEl({
      id: 'grp_c_1',
      defId: 'draw_circle',
      x: 0,
      y: 0,
      r: 50,
      groupId: 'grp_test',
    });
    let seq = 60;
    const res = cutElementsWithLine([groupedCircle], { x: -80, y: 0 }, { x: 80, y: 0 }, SCALE, () => `el_${seq++}`);
    expect(res.changed).toBe(true);
    expect(res.elements).toHaveLength(2);

    const sorted = [...res.elements].sort((a, b) => a.y - b.y);
    expect(sorted[0].groupId).toBeNull();
    expect(sorted[1].groupId).toBeNull();
    expect(sorted[0].y).toBeCloseTo(-25, 1);
    expect(sorted[1].y).toBeCloseTo(25, 1);
    expect(sorted[0].w).toBeCloseTo(100, 1);
    expect(sorted[0].h).toBeCloseTo(50, 1);
    expect(sorted[1].w).toBeCloseTo(100, 1);
    expect(sorted[1].h).toBeCloseTo(50, 1);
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

  it('單擊交點精準切斷（cutElementsAtPoint）可將交會兩線各一分為二，並支援橢圓弧切割', () => {
    const hLine = makeEl({ id: 'h1', defId: 'draw_line', x: 50, y: 40, x1: -100, y1: 0, x2: 100, y2: 0 });
    const vLine = makeEl({ id: 'v1', defId: 'draw_line', x: 20, y: 80, x1: 0, y1: -100, x2: 0, y2: 100 });
    let seq = 100;
    const res = cutElementsAtPoint([hLine, vLine], { x: 20, y: 40 }, 4, SCALE, () => `el_${seq++}`);
    expect(res.changed).toBe(true);
    expect(res.splitElementCount).toBe(2);
    expect(res.elements).toHaveLength(4);

    // 橢圓形橫切後產生上下兩段保留緊貼邊界框之弧線
    const ellipse = makeEl({
      id: 'ep1',
      defId: 'draw_polygon',
      sides: 0,
      x: 0,
      y: 0,
      r: 60,
      w: 120,
      h: 60,
    });
    const epRes = cutElementsWithLine([ellipse], { x: -80, y: 0 }, { x: 80, y: 0 }, SCALE, () => `el_${seq++}`);
    expect(epRes.changed).toBe(true);
    expect(epRes.elements).toHaveLength(2);
    expect(epRes.elements[0].w).toBeCloseTo(120, 0);
    expect(epRes.elements[1].w).toBeCloseTo(120, 0);
  });
});
