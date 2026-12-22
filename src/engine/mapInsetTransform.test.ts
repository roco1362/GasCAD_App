import { describe, expect, it } from 'vitest';
import { PX_PER_CM } from '../constants/canvas';
import {
  BUILTIN_COMPASS_STYLES,
  DEFAULT_COMPASS_DIAMETER_CM,
  getCompassRadiusPx,
  isAllowedCompassFile,
  normalizeCompassDiameterCm,
} from './compassLibrary';
import {
  computeCompassAngleFromPointer,
  computePinAngleFromMapPoint,
  computePinStemLengthFromMapPoint,
  createDefaultMapAnnotationPin,
  formatOfDpLine,
  getMapCompassCenter,
  mapLocalToPaperPoint,
  normalizeCompassAngle,
  paperDeltaToMapLocalDelta,
  paperToMapLocalPoint,
  renderMapCompassSvg,
  renderMapInsetAnnotationsSvg,
  resolveMapPinGeometry,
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

  it('一體化定位標記（紅空心圓 + 可拉伸紅線 + 藍基準線）拉伸紅線時上下圖形不變形、整體可 360° 旋轉且文字維持正向', () => {
    const pin = {
      ...createDefaultMapAnnotationPin(0),
      x: 10,
      y: 20,
      ofValue: '3.1',
      dpValue: '1.55',
      stemLength: 18,
      angle: 0,
    };

    const gShort = resolveMapPinGeometry(pin, 0);
    const gLong = resolveMapPinGeometry({ ...pin, stemLength: 60 }, 0);
    // 拉伸紅線後，上方紅圓半徑與線寬、下方藍線寬度與線寬、文字字級皆完全不變
    expect(gLong.circleR).toBe(gShort.circleR);
    expect(gLong.circleStroke).toBe(gShort.circleStroke);
    expect(gLong.barHalfWidth).toBe(gShort.barHalfWidth);
    expect(gLong.barStroke).toBe(gShort.barStroke);
    expect(gLong.fontSize).toBe(gShort.fontSize);
    expect(gLong.barY - gShort.barY).toBeCloseTo(42, 4);

    // 沿軸向投影計算紅線拉伸長度（0° 向下、90° 向左）
    expect(computePinStemLengthFromMapPoint(pin, { x: 10, y: 20 + 7.5 + 45 })).toBeCloseTo(45, 1);
    const pin90 = { ...pin, angle: 90 };
    expect(computePinStemLengthFromMapPoint(pin90, { x: 10 - (7.5 + 32), y: 20 })).toBeCloseTo(32, 1);

    // 頂端旋轉把手計算角度
    expect(computePinAngleFromMapPoint(pin, { x: 10, y: 0 })).toBe(0);
    expect(computePinAngleFromMapPoint(pin, { x: 30, y: 20 })).toBe(90);
    expect(computePinAngleFromMapPoint(pin, { x: 10, y: 40 })).toBe(180);
    expect(computePinAngleFromMapPoint(pin, { x: -10, y: 20 })).toBe(270);

    // SVG 輸出包含空心紅圓（fill="none"）、藍基準線、整體旋轉與反向正向文字
    const svg = renderMapInsetAnnotationsSvg([{ ...pin, angle: 45, stemLength: 50 }], 180);
    expect(svg).toContain('fill="none"');
    expect(svg).toContain('#dc2626');
    expect(svg).toContain('#2563eb');
    expect(svg).toContain('rotate(45.0)');
    expect(svg).toContain('rotate(-180.0)');
    expect(svg).toContain('OF:3.1');
    expect(svg).toContain('DP:1.55');
  });

  it('指北針預設放大至直徑 4 cm、支援 5 款內建樣式、自訂圖檔匯入、自訂拖移位置與選填匯出角度字', () => {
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

    // 預設直徑 4.0 cm -> 半徑 2 * PX_PER_CM (~75.59 px)
    expect(DEFAULT_COMPASS_DIAMETER_CM).toBe(4.0);
    expect(getCompassRadiusPx()).toBeCloseTo(2 * PX_PER_CM, 4);
    expect(normalizeCompassDiameterCm(1.0)).toBe(2.0);
    expect(normalizeCompassDiameterCm(9.5)).toBe(6.0);

    const mapClip = { x: -300, y: -400, width: 280, height: 280 };
    const compassCenter = getMapCompassCenter(mapClip);
    expect(compassCenter.x).toBeCloseTo(-300 + 2 * PX_PER_CM + 4, 1);
    expect(compassCenter.y).toBeCloseTo(-120 + 2 * PX_PER_CM + 8, 1);

    // 版型自訂位置優先採用
    expect(getMapCompassCenter(mapClip, 4, { x: 120, y: -50 })).toEqual({ x: 120, y: -50 });

    // 匯出預設不印出角度文字，開啟 showAngleLabel 才印出
    const compassSvgNoLabel = renderMapCompassSvg(compassCenter, 135);
    expect(compassSvgNoLabel).toContain('rotate(135.0)');
    expect(compassSvgNoLabel).not.toContain('135°');

    const compassSvgWithLabel = renderMapCompassSvg(compassCenter, 135, {
      styleId: 'cad_black',
      showAngleLabel: true,
    });
    expect(compassSvgWithLabel).toContain('rotate(135.0)');
    expect(compassSvgWithLabel).toContain('135°');

    // 全部 5 款內建指北針皆可正常渲染
    expect(BUILTIN_COMPASS_STYLES).toHaveLength(5);
    for (const style of BUILTIN_COMPASS_STYLES) {
      const rendered = renderMapCompassSvg(compassCenter, 45, { styleId: style.id });
      expect(rendered).toContain('rotate(45.0)');
    }

    // 自訂匯入圖檔依 4 cm 直徑渲染並旋轉
    const customSvg = renderMapCompassSvg(compassCenter, 67.5, {
      styleId: 'custom_compass_demo',
      customDataUrl: 'data:image/png;base64,AAAA',
    });
    expect(customSvg).toContain('data:image/png;base64,AAAA');
    expect(customSvg).toContain('rotate(67.5)');
    expect(customSvg).toContain(`width="${(4 * PX_PER_CM).toFixed(2)}"`);

    // 允許 SVG/PNG/JPG/WebP 匯入，拒絕不支援格式
    expect(isAllowedCompassFile({ name: 'north.svg', type: 'image/svg+xml' })).toBe(true);
    expect(isAllowedCompassFile({ name: 'north.png', type: 'image/png' })).toBe(true);
    expect(isAllowedCompassFile({ name: 'north.webp', type: 'image/webp' })).toBe(true);
    expect(isAllowedCompassFile({ name: 'north.pdf', type: 'application/pdf' })).toBe(false);
  });
});
