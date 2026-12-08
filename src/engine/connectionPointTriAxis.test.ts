import { describe, expect, it } from 'vitest';
import {
  ALLOWED_TRI_AXIS_RAY_ANGLES,
  buildTriAxisGuideLines,
  formatTriAxisDistanceMm,
  projectPointToTriAxis,
} from './connectionPointTriAxis';

describe('connectionPointTriAxis', () => {
  const origin = { x: 10, y: 20 };

  it('僅產生三條輔助軸線（水平 0°/180°、垂直 90°/270°、右上左下斜向 45°/225°）', () => {
    const lines = buildTriAxisGuideLines(origin, 1000);
    expect(lines).toHaveLength(3);

    const horiz = lines.find((l) => l.id === 'HORIZONTAL')!;
    expect(horiz.y1).toBeCloseTo(origin.y, 6);
    expect(horiz.y2).toBeCloseTo(origin.y, 6);
    expect(horiz.x2 - horiz.x1).toBeCloseTo(2000, 6);

    const vert = lines.find((l) => l.id === 'VERTICAL')!;
    expect(vert.x1).toBeCloseTo(origin.x, 6);
    expect(vert.x2).toBeCloseTo(origin.x, 6);
    // 90° 向上（y2 < y1），270° 向下（y1 > y2）
    expect(vert.y2).toBeLessThan(origin.y);
    expect(vert.y1).toBeGreaterThan(origin.y);

    const diag = lines.find((l) => l.id === 'DIAGONAL_45')!;
    // 右上 45° (+x, -y) 與左下 225° (-x, +y)：滿足 (x - origin.x) + (y - origin.y) = 0
    expect(diag.x2).toBeGreaterThan(origin.x);
    expect(diag.y2).toBeLessThan(origin.y);
    expect(diag.x1).toBeLessThan(origin.x);
    expect(diag.y1).toBeGreaterThan(origin.y);
    expect(diag.x2 - origin.x + (diag.y2 - origin.y)).toBeCloseTo(0, 6);
    expect(diag.x1 - origin.x + (diag.y1 - origin.y)).toBeCloseTo(0, 6);
  });

  it('水平、垂直、右上 45°、左下 225° 皆可正確正交投影並預設吸附至 1.0 mm 整數倍', () => {
    // 0° 向右
    const r0 = projectPointToTriAxis(origin, { x: 15.4, y: 20.8 });
    expect(r0.axis).toBe('HORIZONTAL');
    expect(r0.rayAngleDeg).toBe(0);
    expect(r0.distanceMm).toBe(5);
    expect(r0.snappedPoint).toEqual({ x: 15, y: 20 });

    // 180° 向左
    const r180 = projectPointToTriAxis(origin, { x: 3.4, y: 19.6 });
    expect(r180.axis).toBe('HORIZONTAL');
    expect(r180.rayAngleDeg).toBe(180);
    expect(r180.distanceMm).toBe(7);
    expect(r180.snappedPoint).toEqual({ x: 3, y: 20 });

    // 90° 向上（SVG -Y）
    const r90 = projectPointToTriAxis(origin, { x: 10.6, y: 12.2 });
    expect(r90.axis).toBe('VERTICAL');
    expect(r90.rayAngleDeg).toBe(90);
    expect(r90.distanceMm).toBe(8);
    expect(r90.snappedPoint).toEqual({ x: 10, y: 12 });

    // 270° 向下（SVG +Y）
    const r270 = projectPointToTriAxis(origin, { x: 9.5, y: 26.7 });
    expect(r270.axis).toBe('VERTICAL');
    expect(r270.rayAngleDeg).toBe(270);
    expect(r270.distanceMm).toBe(7);
    expect(r270.snappedPoint).toEqual({ x: 10, y: 27 });

    // 45° 右上（SVG +X, -Y）：距離約 10 * sqrt(2) ≈ 14.14 → 14 mm
    const r45 = projectPointToTriAxis(origin, { x: 20, y: 10 });
    expect(r45.axis).toBe('DIAGONAL_45');
    expect(r45.rayAngleDeg).toBe(45);
    expect(r45.distanceMm).toBe(14);
    expect(Math.hypot(r45.snappedPoint.x - origin.x, r45.snappedPoint.y - origin.y)).toBeCloseTo(
      14,
      1
    );
    expect(r45.snappedPoint.x).toBeGreaterThan(origin.x);
    expect(r45.snappedPoint.y).toBeLessThan(origin.y);

    // 225° 左下（SVG -X, +Y）：距離約 7 * sqrt(2) ≈ 9.90 → 10 mm
    const r225 = projectPointToTriAxis(origin, { x: 3, y: 27 });
    expect(r225.axis).toBe('DIAGONAL_45');
    expect(r225.rayAngleDeg).toBe(225);
    expect(r225.distanceMm).toBe(10);
    expect(Math.hypot(r225.snappedPoint.x - origin.x, r225.snappedPoint.y - origin.y)).toBeCloseTo(
      10,
      1
    );
    expect(r225.snappedPoint.x).toBeLessThan(origin.x);
    expect(r225.snappedPoint.y).toBeGreaterThan(origin.y);
  });

  it('嚴格禁止吸附 135°（左上）、315°（右下）與 30°/150° 等非三向角度', () => {
    // 135° 左上象限（SVG -X, -Y）：只能吸附至水平 180° 或垂直 90°，絕非 135° 或斜軸
    const topLeftExact = projectPointToTriAxis(origin, { x: 0, y: 10 });
    expect(topLeftExact.axis).not.toBe('DIAGONAL_45');
    expect([180, 90]).toContain(topLeftExact.rayAngleDeg);

    const topLeftBiasUp = projectPointToTriAxis(origin, { x: 4, y: 10 });
    expect(topLeftBiasUp.axis).toBe('VERTICAL');
    expect(topLeftBiasUp.rayAngleDeg).toBe(90);

    const topLeftBiasLeft = projectPointToTriAxis(origin, { x: 0, y: 16 });
    expect(topLeftBiasLeft.axis).toBe('HORIZONTAL');
    expect(topLeftBiasLeft.rayAngleDeg).toBe(180);

    // 315° 右下象限（SVG +X, +Y）：只能吸附至水平 0° 或垂直 270°，絕非 315° 或斜軸
    const bottomRightExact = projectPointToTriAxis(origin, { x: 20, y: 30 });
    expect(bottomRightExact.axis).not.toBe('DIAGONAL_45');
    expect([0, 270]).toContain(bottomRightExact.rayAngleDeg);

    const bottomRightBiasDown = projectPointToTriAxis(origin, { x: 14, y: 30 });
    expect(bottomRightBiasDown.axis).toBe('VERTICAL');
    expect(bottomRightBiasDown.rayAngleDeg).toBe(270);

    // 任意 360° 掃描：輸出角度永遠嚴格落在 6 個允許射線內
    for (let deg = 0; deg < 360; deg += 5) {
      const rad = (deg * Math.PI) / 180;
      const cursor = {
        x: origin.x + Math.cos(rad) * 20,
        y: origin.y - Math.sin(rad) * 20,
      };
      const res = projectPointToTriAxis(origin, cursor);
      expect(ALLOWED_TRI_AXIS_RAY_ANGLES).toContain(res.rayAngleDeg);
    }
  });

  it('支援鍵盤輸入精準距離（含小數如 3.5 mm），覆蓋滑鼠 1.0 mm 整數步進', () => {
    // 沿 45° 右上方向鍵入 3.5 mm
    const res = projectPointToTriAxis(
      origin,
      { x: 22, y: 8 },
      { stepMm: 1, overrideDistanceMm: 3.5 }
    );
    expect(res.axis).toBe('DIAGONAL_45');
    expect(res.rayAngleDeg).toBe(45);
    expect(res.distanceMm).toBe(3.5);
    expect(Math.hypot(res.snappedPoint.x - origin.x, res.snappedPoint.y - origin.y)).toBeCloseTo(
      3.5,
      1
    );

    // 沿 180° 向左方向鍵入 5.2 mm
    const resLeft = projectPointToTriAxis(
      origin,
      { x: 0, y: 20 },
      { stepMm: 1, overrideDistanceMm: 5.2 }
    );
    expect(resLeft.rayAngleDeg).toBe(180);
    expect(resLeft.distanceMm).toBe(5.2);
    expect(resLeft.snappedPoint).toEqual({ x: 4.8, y: 20 });
  });

  it('格式化浮動距離標籤為純距離數值（mm）', () => {
    expect(formatTriAxisDistanceMm(5)).toBe('5.0 mm');
    expect(formatTriAxisDistanceMm(3.5)).toBe('3.5 mm');
    expect(formatTriAxisDistanceMm(0)).toBe('0.0 mm');
  });
});
