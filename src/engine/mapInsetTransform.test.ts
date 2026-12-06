import { describe, expect, it } from 'vitest';
import {
  computeCompassAngleFromPointer,
  createDefaultMapAnnotationPin,
  formatOfDpLine,
  getMapCompassCenter,
  mapLocalToPaperPoint,
  normalizeCompassAngle,
  paperDeltaToMapLocalDelta,
  paperToMapLocalPoint,
  renderMapCompassSvg,
  renderMapInsetAnnotationsSvg,
} from './mapInsetTransform';

describe('出圖區位置略圖 360° 旋轉矩陣、指北針與多組 OF/DP 標註', () => {
  it('360° 指北針拖曳角度正確對應正北 0°、東 90°、南 180°、西 270°', () => {
    const center = { x: 100, y: 100 };
    expect(computeCompassAngleFromPointer(center, { x: 100, y: 60 })).toBe(0);
    expect(computeCompassAngleFromPointer(center, { x: 140, y: 100 })).toBe(90);
    expect(computeCompassAngleFromPointer(center, { x: 100, y: 140 })).toBe(180);
    expect(computeCompassAngleFromPointer(center, { x: 60, y: 100 })).toBe(270);
    expect(normalizeCompassAngle(-45)).toBe(315);
    expect(normalizeCompassAngle(405)).toBe(45);
  });

  it('正向與反向旋轉矩陣在任意角度下完全互逆，且位移向量正確轉換', () => {
    const mapCenter = { x: -200, y: -300 };
    const local = { x: 35, y: -42 };
    for (const deg of [0, 37, 90, 180, 245, 315]) {
      const paper = mapLocalToPaperPoint(local, mapCenter, deg);
      const back = paperToMapLocalPoint(paper, mapCenter, deg);
      expect(back.x).toBeCloseTo(local.x, 4);
      expect(back.y).toBeCloseTo(local.y, 4);
    }

    // 旋轉 90° 時，紙張向右平移 (+10, 0) 對應本地座標 (0, -10)
    const dLocal = paperDeltaToMapLocalDelta({ x: 10, y: 0 }, 90);
    expect(dLocal.x).toBeCloseTo(0, 4);
    expect(dLocal.y).toBeCloseTo(-10, 4);
  });

  it('支援建立多組定位標記並於出圖 SVG 產生紅色水滴點、藍色基準線與反向補償正向 OF/DP 文字', () => {
    const pin1 = createDefaultMapAnnotationPin(0);
    const pin2 = createDefaultMapAnnotationPin(1);
    expect(pin1.id).not.toBe(pin2.id);
    expect(formatOfDpLine('OF', '1.8')).toBe('OF:1.8');
    expect(formatOfDpLine('DP', 'DP:0.6')).toBe('DP:0.6');

    const svg = renderMapInsetAnnotationsSvg([pin1, pin2], 180);
    expect(svg).toContain('#2563eb');
    expect(svg).toContain('#dc2626');
    expect(svg).toContain('OF:1.1');
    expect(svg).toContain('DP:0.2');
    expect(svg).toContain('rotate(-180.0)');

    const compassCenter = getMapCompassCenter({ x: -300, y: -400, width: 280, height: 280 });
    expect(compassCenter).toEqual({ x: -272, y: -92 });
    const compassSvg = renderMapCompassSvg(compassCenter, 135);
    expect(compassSvg).toContain('rotate(135.0)');
    expect(compassSvg).toContain('135°');
  });
});
