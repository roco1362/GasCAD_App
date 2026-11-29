import { PX_PER_CM } from '../constants/canvas';
import type { Point } from '../types/element';

/**
 * 三向角度約束（SVG Y 軸向下）：
 * - 左右水平：0°、180° (-180°)
 * - 上下垂直：-90° (上)、90° (下)
 * - 左下 ↔ 右上：-45° (右上)、135° (左下)
 * 嚴格排除右下 ↔ 左上（45°、-135°）！
 */
export const ALLOWED_TRI_ANGLES = [0, 180, -180, 90, -90, -45, 135] as const;

export interface ConstrainedEndpointResult {
  x: number;
  y: number;
  angleDeg: number;
  distPx: number;
}

export function snapAngleToTriAxis(rawAngleDeg: number): number {
  let best = 0;
  let bestDiff = Infinity;
  for (const cand of ALLOWED_TRI_ANGLES) {
    let diff = Math.abs(rawAngleDeg - cand);
    if (diff > 180) diff = 360 - diff;
    if (diff < bestDiff) {
      bestDiff = diff;
      best = cand;
    }
  }
  return best === -180 ? 180 : best;
}

export function constrainTriAxisEndpoint(
  startPt: Point,
  endPt: Point,
  triAxisLock: boolean,
  stepCm = 0.25
): ConstrainedEndpointResult {
  const dx = endPt.x - startPt.x;
  const dy = endPt.y - startPt.y;
  const rawDist = Math.hypot(dx, dy);
  if (rawDist < 1) {
    return { x: startPt.x, y: startPt.y, angleDeg: 0, distPx: 0 };
  }

  let angleDeg = (Math.atan2(dy, dx) * 180) / Math.PI;
  if (triAxisLock) {
    angleDeg = snapAngleToTriAxis(angleDeg);
  }

  const stepPx = Math.max(0.05, stepCm) * PX_PER_CM;
  const snappedDist = Math.max(stepPx, Math.round(rawDist / stepPx) * stepPx);
  const rad = (angleDeg * Math.PI) / 180;
  return {
    x: startPt.x + Math.cos(rad) * snappedDist,
    y: startPt.y + Math.sin(rad) * snappedDist,
    angleDeg,
    distPx: snappedDist,
  };
}
