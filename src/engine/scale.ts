import { PX_PER_CM } from '../constants/canvas';
import type { ScaleContext } from '../types/block';
import type { CanvasElement } from '../types/element';

const MIN_SCALE_UNIT = 0.0001;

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
  const lenM = Math.max(0.05, Number(el?.lengthM) || 1.0);
  return (lenM * getPxPerMeter(scaleCtx)) / 2;
}
