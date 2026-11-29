import { describe, expect, it } from 'vitest';
import { constrainTriAxisEndpoint, snapAngleToTriAxis } from './triAxis';

describe('三向角度限制（僅左右、上下、左下↔右上，排除右下↔左上）', () => {
  it('將所有 360° 角度正確吸附至允許的 6 個方向', () => {
    // 左右
    expect(snapAngleToTriAxis(5)).toBe(0);
    expect(snapAngleToTriAxis(-10)).toBe(0);
    expect(snapAngleToTriAxis(175)).toBe(180);
    expect(snapAngleToTriAxis(-175)).toBe(180);

    // 上下
    expect(snapAngleToTriAxis(85)).toBe(90);
    expect(snapAngleToTriAxis(-85)).toBe(-90);

    // 左下 ↔ 右上（-45° 與 135°）
    expect(snapAngleToTriAxis(-42)).toBe(-45);
    expect(snapAngleToTriAxis(132)).toBe(135);
  });

  it('嚴格排除右下 (45°) 與左上 (-135°) 方向', () => {
    for (let deg = -180; deg <= 180; deg += 5) {
      const snapped = snapAngleToTriAxis(deg);
      expect(snapped).not.toBe(45);
      expect(snapped).not.toBe(-135);
      expect([0, 180, 90, -90, -45, 135]).toContain(snapped);
    }
  });

  it('往右下 45° 拖曳時不產生 45° 線段，而是吸附至水平或垂直', () => {
    const res = constrainTriAxisEndpoint({ x: 0, y: 0 }, { x: 100, y: 100 }, true);
    expect([0, 90]).toContain(res.angleDeg);
  });

  it('往右上 -45° 拖曳時精準鎖定於 -45°', () => {
    const res = constrainTriAxisEndpoint({ x: 0, y: 0 }, { x: 100, y: -100 }, true);
    expect(res.angleDeg).toBe(-45);
    expect(res.x).toBeGreaterThan(0);
    expect(res.y).toBeLessThan(0);
  });
});
