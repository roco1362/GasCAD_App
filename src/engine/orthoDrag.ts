import { PX_PER_MM, type DimensionUnit } from '../constants/canvas';
import type { BlockAttributesConfig, CustomBlockRecord, ScaleContext } from '../types/block';
import type { CanvasElement, Point } from '../types/element';
import { getElementWorldBounds, getUnionBounds } from './geometry';
import { pxToMeters } from './scale';

export type OrthoLockAxis = 'X' | 'Y';

export interface OrthoDragResult {
  axis: OrthoLockAxis;
  dx: number;
  dy: number;
  distancePx: number;
}

/**
 * 計算選取物件（單一或多選）外框包圍盒（Bounding Box）之幾何中心點 (centerX, centerY)。
 */
export function getSelectionBoundsCenter(
  elements: CanvasElement[],
  scaleCtx: ScaleContext,
  customBlocks: CustomBlockRecord[] = [],
  blockMetadata: Record<string, BlockAttributesConfig> = {}
): Point | null {
  if (elements.length === 0) return null;
  const bounds = getUnionBounds(elements, scaleCtx, customBlocks, blockMetadata);
  if (!bounds) return null;
  return {
    x: (bounds.minX + bounds.maxX) / 2,
    y: (bounds.minY + bounds.maxY) / 2,
  };
}

/**
 * 判斷世界座標點是否落在目前選取物件的任一外框包圍盒內（或多選聯集外框內），
 * 供 Shift 正交拖曳優先命中中空圖形（圓形、矩形、切割弧線、圖塊透明中心）而不誤觸框選。
 */
export function isPointInsideSelectionBounds(
  worldPt: Point,
  selectedElements: CanvasElement[],
  scaleCtx: ScaleContext,
  zoom: number,
  customBlocks: CustomBlockRecord[] = [],
  blockMetadata: Record<string, BlockAttributesConfig> = {}
): boolean {
  if (selectedElements.length === 0) return false;
  const pad = 8 / Math.max(0.25, zoom);

  for (const el of selectedElements) {
    const b = getElementWorldBounds(el, scaleCtx, customBlocks, blockMetadata);
    if (
      worldPt.x >= b.minX - pad &&
      worldPt.x <= b.maxX + pad &&
      worldPt.y >= b.minY - pad &&
      worldPt.y <= b.maxY + pad
    ) {
      return true;
    }
  }

  if (selectedElements.length >= 2) {
    const union = getUnionBounds(selectedElements, scaleCtx, customBlocks, blockMetadata);
    if (
      union &&
      worldPt.x >= union.minX - pad &&
      worldPt.x <= union.maxX + pad &&
      worldPt.y >= union.minY - pad &&
      worldPt.y <= union.maxY + pad
    ) {
      return true;
    }
  }

  return false;
}

/**
 * 鍵盤方向鍵「畫布圖面 1mm」固定微動位移量（世界座標 px，不隨比例尺與縮放倍率改變）。
 */
export function getArrowKeyNudgeDelta(key: string): { dx: number; dy: number } | null {
  switch (key) {
    case 'ArrowUp':
      return { dx: 0, dy: -PX_PER_MM };
    case 'ArrowDown':
      return { dx: 0, dy: PX_PER_MM };
    case 'ArrowLeft':
      return { dx: -PX_PER_MM, dy: 0 };
    case 'ArrowRight':
      return { dx: PX_PER_MM, dy: 0 };
    default:
      return null;
  }
}

/**
 * 滑鼠拖曳物件且按住 Shift 鍵時的正交軸向鎖定：
 * - |dx| >= |dy|：鎖定左右水平移動（dy 強制為 0）
 * - |dy| > |dx|：鎖定上下垂直移動（dx 強制為 0）
 */
export function computeOrthoLockedDelta(rawDx: number, rawDy: number): OrthoDragResult {
  const absX = Math.abs(rawDx);
  const absY = Math.abs(rawDy);
  if (absX >= absY) {
    return {
      axis: 'X',
      dx: rawDx,
      dy: 0,
      distancePx: absX,
    };
  }
  return {
    axis: 'Y',
    dx: 0,
    dy: rawDy,
    distancePx: absY,
  };
}

/**
 * 依據專案目前比例尺（scaleCm / scaleM）與預設單位（m / cm / mm）格式化位移距離。
 */
export function formatOrthoDistance(
  distancePx: number,
  scaleCtx: ScaleContext,
  unit: DimensionUnit = 'm'
): string {
  const safePx = Number.isFinite(distancePx) ? Math.abs(distancePx) : 0;
  const meters = pxToMeters(safePx, scaleCtx);
  if (unit === 'cm') {
    return `${(meters * 100).toFixed(1)} cm`;
  }
  if (unit === 'mm') {
    return `${Math.round(meters * 1000)} mm`;
  }
  return `${meters.toFixed(2)} m`;
}

/**
 * 組合 Shift 正交拖曳游標旁浮動標籤文字（例：↔ 1.25 m / ↕ 80.0 cm）。
 */
export function formatOrthoDragBadgeText(
  axis: OrthoLockAxis,
  distancePx: number,
  scaleCtx: ScaleContext,
  unit: DimensionUnit = 'm'
): string {
  const arrow = axis === 'X' ? '↔' : '↕';
  return `${arrow} ${formatOrthoDistance(distancePx, scaleCtx, unit)}`;
}
