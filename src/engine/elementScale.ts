import { getBlockSvgContent, getDefById } from '../data/blocks';
import type { BlockAttributesConfig, CustomBlockRecord, ScaleContext } from '../types/block';
import type { CanvasElement } from '../types/element';
import {
  extractVisibleSvgColors,
  getColorRoleFromColors,
  type ElementColorRole,
} from './elementColor';
import { getElementScale, getUnionBounds } from './geometry';

export const MIN_ELEMENT_SCALE = 0.1;
export const MAX_ELEMENT_SCALE = 10.0;
export const OBJECT_WHEEL_ZOOM_STEP = 5;

export function clampElementScale(rawScale: number): number {
  if (!Number.isFinite(rawScale) || rawScale <= 0) return 1;
  const clamped = Math.max(MIN_ELEMENT_SCALE, Math.min(MAX_ELEMENT_SCALE, rawScale));
  return Number(clamped.toFixed(4));
}

/** 取得單一畫布物件的實際顏色語意角色（NEW=紅・新設 / EXISTING=藍・既設 / OTHER=其他） */
export function getElementColorRole(
  el: CanvasElement,
  scaleCtx: ScaleContext,
  customBlocks: CustomBlockRecord[] = []
): ElementColorRole {
  const def = getDefById(el.defId, customBlocks);
  if (!def || el.defId === 'draw_fill_region') return 'OTHER';
  const svg = getBlockSvgContent(def, el, false, scaleCtx);
  const colors = extractVisibleSvgColors(svg);
  return getColorRoleFromColors(colors);
}

/**
 * 判斷目前選取的所有物件是否皆為「可等比例縮放之非紅・新設物件」：
 * - 不可為空、不可含圖框（isFrame）、不可全鎖定
 * - 單選或多選群組內「每一個物件」顏色皆不可為 NEW（紅色・新設）
 */
export function areSelectedElementsScalableNonRed(
  selectedElements: CanvasElement[],
  scaleCtx: ScaleContext,
  customBlocks: CustomBlockRecord[] = [],
  allowRedScale = false
): boolean {
  if (selectedElements.length === 0) return false;
  let hasUnlocked = false;
  for (const el of selectedElements) {
    const def = getDefById(el.defId, customBlocks);
    if (!def || def.isFrame) return false;
    if (!el.locked) hasUnlocked = true;
    if (!allowRedScale && getElementColorRole(el, scaleCtx, customBlocks) === 'NEW') {
      return false;
    }
  }
  return hasUnlocked;
}

/**
 * 以選取物件（或整體多選包圍盒）的幾何中心為基準，對目標非紅物件進行等比例放大或縮小：
 * - mode === 'factor'：以當前個別縮放倍率乘以 value
 * - mode === 'percent'：以百分比（例：150 → 1.5 倍）套用，依首個可移動物件目前倍率換算整體縮放比，維持群組相對比例
 */
export function computeScaledElements(
  allElements: CanvasElement[],
  targetIds: string[],
  mode: 'factor' | 'percent',
  value: number,
  scaleCtx: ScaleContext,
  customBlocks: CustomBlockRecord[] = [],
  blockMetadata: Record<string, BlockAttributesConfig> = {},
  allowRedScale = false
): { elements: CanvasElement[]; changed: boolean; leadScalePercent: number } {
  const idSet = new Set(targetIds);
  const targets = allElements.filter((el) => idSet.has(el.id) && !el.locked);
  if (targets.length === 0 || !Number.isFinite(value) || value <= 0) {
    return { elements: allElements, changed: false, leadScalePercent: 100 };
  }

  // 安全防線：貼圖區群組內若混有任何紅色新設物件或圖框，禁止縮放（繪圖區純幾何不受限）
  if (!areSelectedElementsScalableNonRed(targets, scaleCtx, customBlocks, allowRedScale)) {
    return { elements: allElements, changed: false, leadScalePercent: 100 };
  }

  const bounds = getUnionBounds(targets, scaleCtx, customBlocks, blockMetadata);
  const centerX = bounds ? (bounds.minX + bounds.maxX) / 2 : targets[0].x;
  const centerY = bounds ? (bounds.minY + bounds.maxY) / 2 : targets[0].y;

  const leadPrevScale = getElementScale(targets[0]);
  const desiredRatio =
    mode === 'factor' ? value : clampElementScale(value / 100) / leadPrevScale;

  if (!Number.isFinite(desiredRatio) || Math.abs(desiredRatio - 1) < 1e-6) {
    return {
      elements: allElements,
      changed: false,
      leadScalePercent: Math.round(leadPrevScale * 100),
    };
  }

  // 先算出受限於 20%～500% 邊界的實際可用縮放比，避免多選物件到達上下限時彼此位移比例失真
  let effectiveRatio = desiredRatio;
  for (const el of targets) {
    const prevScale = getElementScale(el);
    const nextScale = clampElementScale(prevScale * effectiveRatio);
    const clampedRatio = nextScale / prevScale;
    if (desiredRatio > 1) {
      effectiveRatio = Math.min(effectiveRatio, clampedRatio);
    } else {
      effectiveRatio = Math.max(effectiveRatio, clampedRatio);
    }
  }

  if (Math.abs(effectiveRatio - 1) < 1e-5) {
    return {
      elements: allElements,
      changed: false,
      leadScalePercent: Math.round(leadPrevScale * 100),
    };
  }

  let changed = false;
  const nextElements = allElements.map((el) => {
    if (!idSet.has(el.id) || el.locked) return el;
    const prevScale = getElementScale(el);
    const nextScale = clampElementScale(prevScale * effectiveRatio);
    const nextX = centerX + (el.x - centerX) * effectiveRatio;
    const nextY = centerY + (el.y - centerY) * effectiveRatio;
    if (
      Math.abs(nextScale - prevScale) < 1e-5 &&
      Math.abs(nextX - el.x) < 1e-4 &&
      Math.abs(nextY - el.y) < 1e-4
    ) {
      return el;
    }
    changed = true;
    const patch: CanvasElement = {
      ...el,
      x: Number(nextX.toFixed(2)),
      y: Number(nextY.toFixed(2)),
    };
    if (Math.abs(nextScale - 1) < 1e-4) {
      delete patch.scale;
    } else {
      patch.scale = nextScale;
    }
    return patch;
  });

  const updatedLead = nextElements.find((el) => el.id === targets[0].id);
  return {
    elements: nextElements,
    changed,
    leadScalePercent: Math.round(getElementScale(updatedLead) * 100),
  };
}
