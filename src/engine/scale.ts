import { PX_PER_CM } from '../constants/canvas';
import type { ScaleContext } from '../types/block';
import type { CanvasElement } from '../types/element';

export function escXml(str: unknown): string {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function getPxPerMeter(scaleCtx: ScaleContext): number {
  const cm = Math.max(0.01, Number(scaleCtx.scaleCm) || 1);
  const m = Math.max(0.01, Number(scaleCtx.scaleM) || 1);
  return (cm / m) * PX_PER_CM;
}

export function getScaleRatioText(scaleCtx: ScaleContext): string {
  const cm = Math.max(0.01, Number(scaleCtx.scaleCm) || 1);
  const m = Math.max(0.01, Number(scaleCtx.scaleM) || 1);
  const ratio = Math.round((m * 100) / cm);
  return `1 : ${ratio}`;
}

export function getScaleCompactLabel(scaleCtx: ScaleContext): string {
  const cm = Math.max(0.01, Number(scaleCtx.scaleCm) || 1);
  const m = Math.max(0.01, Number(scaleCtx.scaleM) || 1);
  const ratio = Math.round((m * 100) / cm);
  return `1:${ratio} (${cm}cm=${m}m)`;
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
