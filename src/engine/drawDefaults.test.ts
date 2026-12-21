import { describe, expect, it } from 'vitest';
import {
  DEFAULT_STROKE_DASH_ARRAY,
  FACTORY_DRAW_DEFAULTS,
  formatDashLengthGap,
  normalizeDrawDefaults,
  parseDashLengthGap,
  resolveStrokeDashArray,
  sanitizeStrokeDashArray,
} from '../constants/canvas';
import { DRAW_SHAPE_DEFS } from '../data/blocks/drawShapes';
import type { CanvasElement } from '../types/element';

function makeShape(partial: Partial<CanvasElement> & { defId: string }): CanvasElement {
  return {
    id: 'el_test',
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

describe('繪圖區預設設定與虛線間距輔助函式', () => {
  it('resolveStrokeDashArray：實線回傳 null，舊檔虛線未指定間距時自動相容 6 4，自訂樣式正常生效', () => {
    expect(resolveStrokeDashArray(false, '12 6')).toBe(null);
    expect(resolveStrokeDashArray(true, undefined)).toBe(DEFAULT_STROKE_DASH_ARRAY);
    expect(resolveStrokeDashArray(true, '12 6')).toBe('12 6');
    expect(resolveStrokeDashArray(true, '10 4 2 4')).toBe('10 4 2 4');
    expect(sanitizeStrokeDashArray('abc" onload="alert(1)')).toBe(DEFAULT_STROKE_DASH_ARRAY);
  });

  it('parseDashLengthGap 與 formatDashLengthGap：正確解析實段與間距並辨識四段中心線', () => {
    expect(parseDashLengthGap('12 6')).toEqual({ dashLen: 12, dashGap: 6, isComplex: false });
    expect(parseDashLengthGap('10 4 2 4')).toEqual({ dashLen: 10, dashGap: 4, isComplex: true });
    expect(formatDashLengthGap(8, 5)).toBe('8 5');
    expect(formatDashLengthGap(0.1, 999)).toBe('1 36');
  });

  it('normalizeDrawDefaults：正確保留圓形 sides=0、夾限異常數值並於缺漏欄位回退原廠預設', () => {
    const circlePrefs = normalizeDrawDefaults({
      drawColor: '#1d4ed8',
      strokeWidth: 3.4,
      strokeDash: true,
      strokeDashArray: '10 4 2 4',
      defaultPolygonSides: 0,
      defaultTextColor: '#dc2626',
      defaultTextSize: 22,
      defaultTextFont: 'kai',
      defaultTextWeight: 700,
      triAxisLock: false,
      snapEnabled: false,
      eraserSize: 64,
      defaultDimUnit: 'cm',
    });
    expect(circlePrefs.defaultPolygonSides).toBe(0);
    expect(circlePrefs.strokeDashArray).toBe('10 4 2 4');
    expect(circlePrefs.defaultTextFont).toBe('kai');
    expect(circlePrefs.defaultDimUnit).toBe('cm');

    const sanitized = normalizeDrawDefaults({
      drawColor: 'javascript:alert(1)',
      strokeWidth: 99,
      defaultTextSize: 2,
      defaultTextFont: 'unknown_font',
      defaultTextWeight: 999,
      eraserSize: 500,
      defaultDimUnit: 'km' as 'm',
    });
    expect(sanitized.drawColor).toBe(FACTORY_DRAW_DEFAULTS.drawColor);
    expect(sanitized.strokeWidth).toBe(12);
    expect(sanitized.defaultTextSize).toBe(8);
    expect(sanitized.defaultTextFont).toBe('sans');
    expect(sanitized.defaultTextWeight).toBe(600);
    expect(sanitized.eraserSize).toBe(120);
    expect(FACTORY_DRAW_DEFAULTS.defaultDimUnit).toBe('mm');
    expect(sanitized.defaultDimUnit).toBe('mm');
  });

  it('DRAW_SHAPE_DEFS SVG 輸出：依 strokeDashArray 輸出對應 stroke-dasharray，舊檔與實線相容', () => {
    const scaleCtx = { scaleCm: 1, scaleM: 1 };
    const lineDef = DRAW_SHAPE_DEFS.find((d) => d.id === 'draw_line')!;
    const polyDef = DRAW_SHAPE_DEFS.find((d) => d.id === 'draw_polygon')!;

    const solidSvg = lineDef.renderSvg?.(makeShape({ defId: 'draw_line', strokeDash: false }), false, scaleCtx) || '';
    expect(solidSvg.includes('stroke-dasharray')).toBe(false);

    const legacyDashSvg = lineDef.renderSvg?.(makeShape({ defId: 'draw_line', strokeDash: true }), false, scaleCtx) || '';
    expect(legacyDashSvg.includes('stroke-dasharray="6 4"')).toBe(true);

    const customDashSvg =
      lineDef.renderSvg?.(
        makeShape({ defId: 'draw_line', strokeDash: true, strokeDashArray: '12 6' }),
        false,
        scaleCtx,
      ) || '';
    expect(customDashSvg.includes('stroke-dasharray="12 6"')).toBe(true);

    const centerPolySvg =
      polyDef.renderSvg?.(
        makeShape({
          defId: 'draw_polygon',
          sides: 4,
          w: 80,
          h: 60,
          strokeDash: true,
          strokeDashArray: '10 4 2 4',
        }),
        false,
        scaleCtx,
      ) || '';
    expect(centerPolySvg.includes('stroke-dasharray="10 4 2 4"')).toBe(true);
  });
});
