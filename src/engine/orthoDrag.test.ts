import { describe, expect, it } from 'vitest';
import { CANVAS_SIZES, PX_PER_CM, PX_PER_MM } from '../constants/canvas';
import type { CanvasElement } from '../types/element';
import {
  computeOrthoLockedDelta,
  formatOrthoDistance,
  formatOrthoDragBadgeText,
  getArrowKeyNudgeDelta,
  getSelectionBoundsCenter,
  isPointInsideSelectionBounds,
} from './orthoDrag';

describe('鍵盤 1mm 定點微動與滑鼠 Shift 正交拖曳鎖定', () => {
  it('PX_PER_MM 精準對應紙張實體 1mm，且與 A4/A3 紙張尺寸常數完全一致', () => {
    expect(PX_PER_MM).toBeCloseTo(PX_PER_CM / 10, 6);
    expect(Math.round(CANVAS_SIZES.A4.mmWidth * PX_PER_MM)).toBe(CANVAS_SIZES.A4.width);
    expect(Math.round(CANVAS_SIZES.A4.mmHeight * PX_PER_MM)).toBe(CANVAS_SIZES.A4.height);
    expect(Math.round(CANVAS_SIZES.A3.mmWidth * PX_PER_MM)).toBe(CANVAS_SIZES.A3.width);
    expect(Math.round(CANVAS_SIZES.A3.mmHeight * PX_PER_MM)).toBe(CANVAS_SIZES.A3.height);
  });

  it('方向鍵微動精準輸出上下左右各 1mm 圖面固定位移，非方向鍵回傳 null', () => {
    expect(getArrowKeyNudgeDelta('ArrowUp')).toEqual({ dx: 0, dy: -PX_PER_MM });
    expect(getArrowKeyNudgeDelta('ArrowDown')).toEqual({ dx: 0, dy: PX_PER_MM });
    expect(getArrowKeyNudgeDelta('ArrowLeft')).toEqual({ dx: -PX_PER_MM, dy: 0 });
    expect(getArrowKeyNudgeDelta('ArrowRight')).toEqual({ dx: PX_PER_MM, dy: 0 });
    expect(getArrowKeyNudgeDelta('Enter')).toBeNull();
    expect(getArrowKeyNudgeDelta('a')).toBeNull();
  });

  it('Shift 正交鎖定依 |dx| >= |dy| 鎖定水平（dy=0）或垂直（dx=0）', () => {
    // 水平位移較大 → 鎖定水平，Y 座標嚴格維持起始值（dy === 0）
    expect(computeOrthoLockedDelta(42.5, -18)).toEqual({
      axis: 'X',
      dx: 42.5,
      dy: 0,
      distancePx: 42.5,
    });

    // |dx| === |dy| 邊界條件 → 依規格鎖定水平（|dx| >= |dy|）
    expect(computeOrthoLockedDelta(-25, 25)).toEqual({
      axis: 'X',
      dx: -25,
      dy: 0,
      distancePx: 25,
    });

    // 垂直位移較大 → 鎖定垂直，X 座標嚴格維持起始值（dx === 0）
    expect(computeOrthoLockedDelta(12, -64.2)).toEqual({
      axis: 'Y',
      dx: 0,
      dy: -64.2,
      distancePx: 64.2,
    });
  });

  it('依專案比例尺與預設單位（m / cm / mm）精準格式化正交移動距離標籤', () => {
    // 預設比例尺 1:100（1cm = 1m）→ 移動 2cm 圖面距離 = 2.00 m
    const scale100 = { scaleCm: 1, scaleM: 1 };
    expect(formatOrthoDistance(2 * PX_PER_CM, scale100, 'm')).toBe('2.00 m');
    expect(formatOrthoDistance(2 * PX_PER_CM, scale100, 'cm')).toBe('200.0 cm');
    expect(formatOrthoDistance(2 * PX_PER_CM, scale100, 'mm')).toBe('2000 mm');

    // 比例尺 1:50（2cm = 1m）→ 移動 2cm 圖面距離 = 1.00 m
    const scale50 = { scaleCm: 2, scaleM: 1 };
    expect(formatOrthoDragBadgeText('X', 2 * PX_PER_CM, scale50, 'm')).toBe('↔ 1.00 m');
    expect(formatOrthoDragBadgeText('Y', 1 * PX_PER_CM, scale50, 'cm')).toBe('↕ 50.0 cm');

    // 比例尺 1:200（0.5cm = 1m）→ 移動 1cm 圖面距離 = 2.00 m
    const scale200 = { scaleCm: 0.5, scaleM: 1 };
    expect(formatOrthoDragBadgeText('Y', 1 * PX_PER_CM, scale200, 'm')).toBe('↕ 2.00 m');
  });

  it('能精準計算單選與多選物件外框包圍盒（Bounding Box）的幾何中心點', () => {
    const base: Omit<CanvasElement, 'id' | 'x' | 'y' | 'w' | 'h'> = {
      defId: 'draw_rect',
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
    };
    const r1: CanvasElement = { ...base, id: 'r1', x: 0, y: 0, w: 40, h: 20 }; // [-20, 20] x [-10, 10]
    const r2: CanvasElement = { ...base, id: 'r2', x: 100, y: 60, w: 40, h: 20 }; // [80, 120] x [50, 70]

    expect(getSelectionBoundsCenter([], { scaleCm: 1, scaleM: 1 })).toBeNull();
    const singleCenter = getSelectionBoundsCenter([r1], { scaleCm: 1, scaleM: 1 });
    expect(singleCenter?.x).toBeCloseTo(0, 2);
    expect(singleCenter?.y).toBeCloseTo(0, 2);

    // 聯集包圍盒 [-20, 120] x [-10, 70] → 幾何中心 (50, 30)
    const multiCenter = getSelectionBoundsCenter([r1, r2], { scaleCm: 1, scaleM: 1 });
    expect(multiCenter?.x).toBeCloseTo(50, 2);
    expect(multiCenter?.y).toBeCloseTo(30, 2);
  });

  it('點擊在中空圓形／切割弧線／多選外框內部時優先判定命中選取區，空白畫布則回傳 false', () => {
    const sc = { scaleCm: 1, scaleM: 1 };
    const common: Omit<CanvasElement, 'id' | 'defId' | 'x' | 'y'> = {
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
    };
    const hollowCircle: CanvasElement = { ...common, id: 'c1', defId: 'draw_circle', x: 100, y: 100, r: 50 };
    const cutArc: CanvasElement = {
      ...common,
      id: 'arc1',
      defId: 'draw_freehand',
      x: 0,
      y: 25,
      points: [
        { x: -50, y: -25 },
        { x: 0, y: 25 },
        { x: 50, y: -25 },
      ],
    };

    // 點擊中空圓形正中心（十字虛線中心點）→ 命中選取區
    expect(isPointInsideSelectionBounds({ x: 100, y: 100 }, [hollowCircle], sc, 1)).toBe(true);
    // 點擊中空圓形外遠處空白畫布 → 未命中
    expect(isPointInsideSelectionBounds({ x: 250, y: 100 }, [hollowCircle], sc, 1)).toBe(false);
    // 點擊切割下半圓弧包圍盒中心 (0, 25) → 命中選取區
    expect(isPointInsideSelectionBounds({ x: 0, y: 25 }, [cutArc], sc, 1)).toBe(true);
    // 多選聯集包圍盒中央空隙 → 命中選取區
    expect(isPointInsideSelectionBounds({ x: 50, y: 60 }, [hollowCircle, cutArc], sc, 1)).toBe(true);
  });
});

