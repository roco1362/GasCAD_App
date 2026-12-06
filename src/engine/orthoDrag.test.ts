import { describe, expect, it } from 'vitest';
import { CANVAS_SIZES, PX_PER_CM, PX_PER_MM } from '../constants/canvas';
import {
  computeOrthoLockedDelta,
  formatOrthoDistance,
  formatOrthoDragBadgeText,
  getArrowKeyNudgeDelta,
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
});
