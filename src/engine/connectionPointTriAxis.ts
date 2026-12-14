import type { Point } from '../types/element';

/**
 * 設定接續點編輯視窗專用「三向選點」軸向定義（SVG 畫布 Y 軸向下）：
 * 嚴格限定以下三組軸線（共 6 個射線方向）：
 * 1. 水平軸：0°（向右，+X）與 180°（向左，-X）
 * 2. 垂直軸：90°（向上，-Y）與 270°（向下，+Y）
 * 3. 斜向軸：45°（右上，+X/-Y）與 225°（左下，-X/+Y）
 *
 * 嚴格禁止 135°（左上）、315°（右下）與 30°/150° 等其他角度。
 */
export type TriAxisId = 'HORIZONTAL' | 'VERTICAL' | 'DIAGONAL_45';

export type TriAxisRayAngleDeg = 0 | 45 | 90 | 180 | 225 | 270;

export const ALLOWED_TRI_AXIS_RAY_ANGLES: readonly TriAxisRayAngleDeg[] = [
  0,
  45,
  90,
  180,
  225,
  270,
] as const;

export interface TriAxisDefinition {
  id: TriAxisId;
  /** 該軸正向單位向量（SVG 座標系，Y 向下） */
  ux: number;
  uy: number;
  positiveAngleDeg: TriAxisRayAngleDeg;
  negativeAngleDeg: TriAxisRayAngleDeg;
}

const SQRT1_2 = Math.SQRT1_2;

export const CONNECTION_POINT_TRI_AXES: readonly TriAxisDefinition[] = [
  {
    id: 'HORIZONTAL',
    ux: 1,
    uy: 0,
    positiveAngleDeg: 0,
    negativeAngleDeg: 180,
  },
  {
    id: 'VERTICAL',
    ux: 0,
    uy: -1,
    positiveAngleDeg: 90,
    negativeAngleDeg: 270,
  },
  {
    id: 'DIAGONAL_45',
    ux: SQRT1_2,
    uy: -SQRT1_2,
    positiveAngleDeg: 45,
    negativeAngleDeg: 225,
  },
] as const;

export interface TriAxisNudgeDirection {
  id: 'UP' | 'DOWN' | 'LEFT' | 'RIGHT' | 'UP_RIGHT' | 'DOWN_LEFT';
  symbol: string;
  label: string;
  angleDeg: TriAxisRayAngleDeg;
  dx: number;
  dy: number;
}

/** 六向 1mm 微調方向定義（嚴格沿用三向選點 0°/180°、90°/270°、45°/225° 三組主軸線） */
export const TRI_AXIS_NUDGE_DIRECTIONS: readonly TriAxisNudgeDirection[] = [
  { id: 'UP', symbol: '↑', label: '垂直向上 (90°)', angleDeg: 90, dx: 0, dy: -1 },
  { id: 'DOWN', symbol: '↓', label: '垂直向下 (270°)', angleDeg: 270, dx: 0, dy: 1 },
  { id: 'LEFT', symbol: '←', label: '水平向左 (180°)', angleDeg: 180, dx: -1, dy: 0 },
  { id: 'RIGHT', symbol: '→', label: '水平向右 (0°)', angleDeg: 0, dx: 1, dy: 0 },
  { id: 'UP_RIGHT', symbol: '↗', label: '右上斜向 (45°)', angleDeg: 45, dx: SQRT1_2, dy: -SQRT1_2 },
  { id: 'DOWN_LEFT', symbol: '↙', label: '左下斜向 (225°)', angleDeg: 225, dx: -SQRT1_2, dy: SQRT1_2 },
] as const;

export function nudgePointAlongDelta(pt: Point, dx: number, dy: number, stepMm = 1): Point {
  return {
    x: Number((pt.x + dx * stepMm).toFixed(2)),
    y: Number((pt.y + dy * stepMm).toFixed(2)),
  };
}

export interface TriAxisGuideLine {
  id: TriAxisId;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export interface TriAxisProjectionOptions {
  /** 沿軸吸附步進（mm），預設 1.0 mm 整數倍；設為 0 則連續自由精度 */
  stepMm?: number;
  /** 使用者透過鍵盤輸入的精準距離（mm）；若為非負有限數字則優先採用此距離 */
  overrideDistanceMm?: number | null;
}

export interface TriAxisProjectionResult {
  axis: TriAxisId;
  /** 吸附射線的標準數學角度（0°=右, 90°=上, 45°=右上, 180°=左, 225°=左下, 270°=下） */
  rayAngleDeg: TriAxisRayAngleDeg;
  /** 吸附後的最終接續點座標（SVG 本地座標，1 unit = 1 mm） */
  snappedPoint: Point;
  /** 預覽點與參考點之間沿該虛線的實際直線距離（mm） */
  distanceMm: number;
  /** 未步進量化前的原始正交投影距離（mm） */
  rawDistanceMm: number;
  /** 游標到該條軸線的垂直距離（mm） */
  perpDistanceMm: number;
  /** 實際射線方向單位向量（已乘上正負號） */
  unitVector: Point;
}

/**
 * 以參考點為中心，產生穿透畫布可視範圍的三條輔助虛線端點（嚴格僅包含 0°/180°、90°/270°、45°/225°）。
 */
export function buildTriAxisGuideLines(origin: Point, span: number): TriAxisGuideLine[] {
  const safeSpan = Math.max(100, Math.abs(span));
  return CONNECTION_POINT_TRI_AXES.map((axis) => ({
    id: axis.id,
    x1: origin.x - axis.ux * safeSpan,
    y1: origin.y - axis.uy * safeSpan,
    x2: origin.x + axis.ux * safeSpan,
    y2: origin.y + axis.uy * safeSpan,
  }));
}

/**
 * 將游標座標正交投影到距離最近的三向輔助軸線上（嚴格排除 135°/315° 與 30°/150°）。
 */
export function projectPointToTriAxis(
  origin: Point,
  cursor: Point,
  options: TriAxisProjectionOptions = {}
): TriAxisProjectionResult {
  const dx = cursor.x - origin.x;
  const dy = cursor.y - origin.y;

  let bestAxis: TriAxisDefinition = CONNECTION_POINT_TRI_AXES[0];
  let bestPerp = Infinity;
  let bestSignedProj = 0;

  for (const axis of CONNECTION_POINT_TRI_AXES) {
    // 沿單位向量的有號正交投影長度 t = v · u
    const signedProj = dx * axis.ux + dy * axis.uy;
    // 點到直線的垂直距離 = |v × u|
    const perpDist = Math.abs(dx * axis.uy - dy * axis.ux);
    if (perpDist < bestPerp - 1e-9) {
      bestPerp = perpDist;
      bestAxis = axis;
      bestSignedProj = signedProj;
    }
  }

  const sign = bestSignedProj >= 0 ? 1 : -1;
  const rawDistanceMm = Math.abs(bestSignedProj);
  const stepMm = options.stepMm ?? 1;
  const override = options.overrideDistanceMm;

  let distanceMm: number;
  if (override !== null && override !== undefined && Number.isFinite(override) && override >= 0) {
    distanceMm = Number(Math.abs(override).toFixed(2));
  } else if (stepMm > 0) {
    distanceMm = Number((Math.round(rawDistanceMm / stepMm) * stepMm).toFixed(2));
  } else {
    distanceMm = Number(rawDistanceMm.toFixed(2));
  }

  const unitX = bestAxis.ux * sign;
  const unitY = bestAxis.uy * sign;
  const snappedPoint: Point = {
    x: Number((origin.x + unitX * distanceMm).toFixed(2)),
    y: Number((origin.y + unitY * distanceMm).toFixed(2)),
  };

  return {
    axis: bestAxis.id,
    rayAngleDeg: sign >= 0 ? bestAxis.positiveAngleDeg : bestAxis.negativeAngleDeg,
    snappedPoint,
    distanceMm,
    rawDistanceMm,
    perpDistanceMm: bestPerp,
    unitVector: { x: unitX, y: unitY },
  };
}

/**
 * 格式化游標旁即時浮動距離標籤（純距離數值，例：5.0 mm）。
 */
export function formatTriAxisDistanceMm(distanceMm: number): string {
  const safe = Number.isFinite(distanceMm) ? Math.abs(distanceMm) : 0;
  return `${safe.toFixed(1)} mm`;
}
