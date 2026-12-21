import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SCALE_CM,
  DEFAULT_SCALE_M,
  FACTORY_DRAW_DEFAULTS,
  PX_PER_CM,
  PX_PER_MM,
  SCALE_PRESETS,
} from '../constants/canvas';
import { createBlankProjectPayload } from '../data/demoProjects';
import {
  formatMetersWithUnit,
  formatPxWithUnit,
  getPxPerMeter,
  getScaleCompactLabel,
  getScaleRatio,
  getScaleRatioText,
  scaleCtxToMmPair,
  scaleMmPairToScaleCtx,
} from './scale';

describe('scale: 預設 1mm=1mm 與工程圖比例 1:1 換算', () => {
  it('新建空白專案與預設常數皆為工程圖比例 1:1（1mm=1mm）', () => {
    const defaultCtx = { scaleCm: DEFAULT_SCALE_CM, scaleM: DEFAULT_SCALE_M };
    expect(getScaleRatio(defaultCtx)).toBeCloseTo(1, 5);
    expect(getScaleRatioText(defaultCtx)).toBe('1 : 1');
    expect(getScaleCompactLabel(defaultCtx)).toBe('1:1 (1mm=1mm)');
    expect(getPxPerMeter(defaultCtx)).toBeCloseTo(PX_PER_MM * 1000, 3);
    expect(scaleCtxToMmPair(defaultCtx)).toEqual({ canvasMm: 1, realMm: 1 });

    const blank = createBlankProjectPayload();
    expect(getScaleRatioText({ scaleCm: blank.scaleCm, scaleM: blank.scaleM })).toBe('1 : 1');
    expect(getScaleCompactLabel({ scaleCm: blank.scaleCm, scaleM: blank.scaleM })).toBe(
      '1:1 (1mm=1mm)'
    );
  });

  it('SCALE_PRESETS 以 1:1 (預設) 領頭並與 mm 雙向換算一致', () => {
    expect(SCALE_PRESETS[0].label).toBe('1:1 (預設)');
    expect(SCALE_PRESETS[0].isDefault).toBe(true);
    for (const preset of SCALE_PRESETS) {
      const ctx = scaleMmPairToScaleCtx(preset.canvasMm, preset.realMm);
      expect(getScaleRatio(ctx)).toBeCloseTo(preset.realMm / preset.canvasMm, 4);
      expect(scaleCtxToMmPair(ctx)).toEqual({
        canvasMm: preset.canvasMm,
        realMm: preset.realMm,
      });
    }
  });

  it('完整相容舊專案既有 scaleCm/scaleM 存檔（如 1:5 與 1:100）', () => {
    const legacy1to5 = { scaleCm: 1, scaleM: 0.05 };
    expect(getScaleRatioText(legacy1to5)).toBe('1 : 5');
    expect(getScaleCompactLabel(legacy1to5)).toBe('1:5 (1mm=5mm)');
    expect(scaleCtxToMmPair(legacy1to5)).toEqual({ canvasMm: 1, realMm: 5 });

    const legacy1to100 = { scaleCm: 1, scaleM: 1 };
    expect(getScaleRatioText(legacy1to100)).toBe('1 : 100');
    expect(getScaleCompactLabel(legacy1to100)).toBe('1:100 (1mm=100mm)');
    expect(scaleCtxToMmPair(legacy1to100)).toEqual({ canvasMm: 1, realMm: 100 });
  });

  it('formatPxWithUnit 與 formatMetersWithUnit 對應快速尺寸預設單位（預設 mm）', () => {
    expect(FACTORY_DRAW_DEFAULTS.defaultDimUnit).toBe('mm');

    // 1:1 預設比例尺：圖面 125mm = 實際 125mm = 12.5cm = 0.125M
    const scale1to1 = { scaleCm: DEFAULT_SCALE_CM, scaleM: DEFAULT_SCALE_M };
    expect(formatPxWithUnit(125 * PX_PER_MM, FACTORY_DRAW_DEFAULTS.defaultDimUnit, scale1to1)).toBe(
      '125 mm'
    );
    expect(formatPxWithUnit(125 * PX_PER_MM, 'cm', scale1to1)).toBe('12.5 cm');
    expect(formatPxWithUnit(125 * PX_PER_MM, 'm', scale1to1)).toBe('0.125 M');

    // 1:100 比例尺：圖面 2cm = 實際 2000mm = 200.0cm = 2.00M
    const scale1to100 = { scaleCm: 1, scaleM: 1 };
    expect(formatPxWithUnit(2 * PX_PER_CM, 'mm', scale1to100)).toBe('2000 mm');
    expect(formatPxWithUnit(2 * PX_PER_CM, 'cm', scale1to100)).toBe('200.0 cm');
    expect(formatPxWithUnit(2 * PX_PER_CM, 'm', scale1to100)).toBe('2.00 M');

    expect(formatMetersWithUnit(1.25, 'mm')).toBe('1250 mm');
    expect(formatMetersWithUnit(1.25, 'cm')).toBe('125.0 cm');
    expect(formatMetersWithUnit(1.25, 'm')).toBe('1.25 M');
  });
});
