import { PX_PER_CM, type DimensionUnit } from '../constants/canvas';
import type { ScaleContext } from '../types/block';
import type { CanvasElement } from '../types/element';

const MIN_SCALE_UNIT = 0.0001;

/** 管段最小實體長度（公尺）：1mm = 0.001m */
export const MIN_PIPE_LENGTH_M = 0.001;
/** 管段最大實體長度（公尺） */
export const MAX_PIPE_LENGTH_M = 500;

/** 依顯示單位回傳最小長度數值（統一對應實體 1mm） */
export function getMinLengthForUnit(unit: DimensionUnit): number {
  if (unit === 'mm') return 1;
  if (unit === 'cm') return 0.1;
  return MIN_PIPE_LENGTH_M;
}

/** 依顯示單位回傳輸入框 step 步進值（統一對應最小單位 1mm） */
export function getStepForUnit(unit: DimensionUnit): number {
  if (unit === 'mm') return 1;
  if (unit === 'cm') return 0.1;
  return 0.001;
}

/** 依顯示單位回傳統一單位標籤（mm / cm / M） */
export function getDimensionUnitLabel(unit: DimensionUnit): string {
  if (unit === 'mm') return 'mm';
  if (unit === 'cm') return 'cm';
  return 'M';
}

/** 公尺 → 指定顯示單位數值 */
export function metersToUnitValue(meters: number, unit: DimensionUnit): number {
  const safeM = Number.isFinite(meters) ? meters : 0;
  if (unit === 'mm') return safeM * 1000;
  if (unit === 'cm') return safeM * 100;
  return safeM;
}

/** 指定顯示單位數值 → 公尺 */
export function unitValueToMeters(value: number, unit: DimensionUnit): number {
  const safe = Number.isFinite(value) ? value : 0;
  if (unit === 'mm') return safe / 1000;
  if (unit === 'cm') return safe / 100;
  return safe;
}

/** 公尺 → 指定顯示單位格式化字串（最小精度 1mm） */
export function formatMetersInUnit(meters: number, unit: DimensionUnit): string {
  const safeM = Math.max(0, Number.isFinite(meters) ? meters : 0);
  if (unit === 'mm') return String(Math.round(safeM * 1000));
  if (unit === 'cm') return (Math.round(safeM * 1000) / 10).toFixed(1);
  const roundedM = Math.round(safeM * 1000) / 1000;
  // 若第三位小數（mm）非 0 顯示 3 位，否則顯示 2 位（例：0.005、0.05、1.20）
  return Math.abs(roundedM * 100 - Math.round(roundedM * 100)) > 1e-6
    ? roundedM.toFixed(3)
    : roundedM.toFixed(2);
}

/** 公尺 → 完整數值＋單位字串（例：50 mm / 5.0 cm / 0.05 M） */
export function formatMetersWithUnit(meters: number, unit: DimensionUnit): string {
  return `${formatMetersInUnit(meters, unit)} ${getDimensionUnitLabel(unit)}`;
}

/** 將畫布 px 依比例尺與顯示單位格式化（最小精度 1mm） */
export function formatPxInUnit(
  px: number,
  unit: DimensionUnit,
  scaleCtx: ScaleContext
): string {
  return formatMetersInUnit(pxToMeters(px, scaleCtx), unit);
}

/** 將畫布 px 依比例尺與顯示單位格式化為完整數值＋單位字串（例：50 mm / 5.0 cm / 0.05 M） */
export function formatPxWithUnit(
  px: number,
  unit: DimensionUnit,
  scaleCtx: ScaleContext
): string {
  return formatMetersWithUnit(pxToMeters(px, scaleCtx), unit);
}

export function escXml(str: unknown): string {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatScaleNumber(val: number): string {
  if (!Number.isFinite(val) || val <= 0) return '1';
  const roundedInt = Math.round(val);
  if (Math.abs(val - roundedInt) < 1e-3) {
    return String(roundedInt);
  }
  return String(Number(val.toFixed(2)));
}

/** 計算工程圖縮小倍率（實際長度 / 畫布長度）：1:1 為 1、1:5 為 5、1:100 為 100 */
export function getScaleRatio(scaleCtx: ScaleContext): number {
  const cm = Math.max(MIN_SCALE_UNIT, Number(scaleCtx.scaleCm) || 1);
  const m = Math.max(MIN_SCALE_UNIT, Number(scaleCtx.scaleM) || 1);
  return (m * 100) / cm;
}

/** 將「畫布 mm ＝ 實際 mm」換算為既有存檔格式 ScaleContext（scaleCm / scaleM） */
export function scaleMmPairToScaleCtx(canvasMm: number, realMm: number): ScaleContext {
  const safeCanvasMm = Math.max(0.01, Number(canvasMm) || 1);
  const safeRealMm = Math.max(0.01, Number(realMm) || 1);
  const ratio = safeRealMm / safeCanvasMm;
  return {
    scaleCm: Number((100 / ratio).toFixed(6)),
    scaleM: 1,
  };
}

/** 將既有 ScaleContext 換算為直覺的「畫布 mm ＝ 實際 mm」數值對 */
export function scaleCtxToMmPair(scaleCtx: ScaleContext): { canvasMm: number; realMm: number } {
  const ratio = getScaleRatio(scaleCtx);
  if (ratio >= 1 - 1e-4) {
    return {
      canvasMm: 1,
      realMm: Number(ratio.toFixed(3)),
    };
  }
  return {
    canvasMm: Number((1 / ratio).toFixed(3)),
    realMm: 1,
  };
}

export function getPxPerMeter(scaleCtx: ScaleContext): number {
  const cm = Math.max(MIN_SCALE_UNIT, Number(scaleCtx.scaleCm) || 1);
  const m = Math.max(MIN_SCALE_UNIT, Number(scaleCtx.scaleM) || 1);
  return (cm / m) * PX_PER_CM;
}

export function getScaleRatioText(scaleCtx: ScaleContext): string {
  const ratio = getScaleRatio(scaleCtx);
  if (ratio >= 1 - 1e-4) {
    return `1 : ${formatScaleNumber(ratio)}`;
  }
  return `${formatScaleNumber(1 / ratio)} : 1`;
}

export function getScaleCompactLabel(scaleCtx: ScaleContext): string {
  const ratio = getScaleRatio(scaleCtx);
  if (ratio >= 1 - 1e-4) {
    const r = formatScaleNumber(ratio);
    return `1:${r} (1mm=${r}mm)`;
  }
  const inv = formatScaleNumber(1 / ratio);
  return `${inv}:1 (${inv}mm=1mm)`;
}

export function pxToMeters(px: number, scaleCtx: ScaleContext): number {
  return px / getPxPerMeter(scaleCtx);
}

export function metersToPx(meters: number, scaleCtx: ScaleContext): number {
  return meters * getPxPerMeter(scaleCtx);
}

export function getPipeHalfPx(
  el: Partial<CanvasElement> | null | undefined,
  isThumb: boolean,
  scaleCtx: ScaleContext
): number {
  if (isThumb) return 32;
  if (el?.omitDraw) return 64;
  const lenM = Math.max(MIN_PIPE_LENGTH_M, Number(el?.lengthM) || 1.0);
  return (lenM * getPxPerMeter(scaleCtx)) / 2;
}
