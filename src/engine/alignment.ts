import { getDefById } from '../data/blocks';
import type { BlockAttributesConfig, CustomBlockRecord, ScaleContext } from '../types/block';
import type { CanvasElement, WorldBounds } from '../types/element';
import { getElementWorldBounds } from './geometry';

export type ObjectAlignAction =
  | 'left'
  | 'centerX'
  | 'right'
  | 'top'
  | 'centerY'
  | 'bottom'
  | 'distributeH'
  | 'distributeV';

interface AlignUnit {
  elementIds: string[];
  bounds: WorldBounds;
  width: number;
  height: number;
  cx: number;
  cy: number;
}

const EPS = 1e-4;

function buildAlignUnits(
  elements: CanvasElement[],
  selectedIds: string[],
  scaleCtx: ScaleContext,
  customBlocks: CustomBlockRecord[] = [],
  blockMetadata: Record<string, BlockAttributesConfig> = {}
): AlignUnit[] {
  if (selectedIds.length === 0) return [];
  const selSet = new Set(selectedIds);

  // 先展開同群組的已選物件，並把每個群組視為單一對齊單位（任一成員被鎖定或為圖框則略過該群組）
  const groupBuckets = new Map<string, CanvasElement[]>();
  const standalone: CanvasElement[] = [];

  for (const el of elements) {
    if (!selSet.has(el.id)) continue;
    if (el.groupId) {
      const bucket = groupBuckets.get(el.groupId);
      if (bucket) bucket.push(el);
      else groupBuckets.set(el.groupId, [el]);
    } else {
      standalone.push(el);
    }
  }

  const units: AlignUnit[] = [];

  for (const el of standalone) {
    if (el.locked) continue;
    const def = getDefById(el.defId, customBlocks);
    if (def?.isFrame) continue;
    const bounds = getElementWorldBounds(el, scaleCtx, customBlocks, blockMetadata);
    units.push({
      elementIds: [el.id],
      bounds,
      width: Math.max(0, bounds.maxX - bounds.minX),
      height: Math.max(0, bounds.maxY - bounds.minY),
      cx: (bounds.minX + bounds.maxX) / 2,
      cy: (bounds.minY + bounds.maxY) / 2,
    });
  }

  for (const [, members] of groupBuckets) {
    // 取得該群組在畫布中的所有成員，確保不拆散群組
    const groupId = members[0].groupId;
    const allGroupMembers = elements.filter((item) => item.groupId === groupId);
    const hasBlocked = allGroupMembers.some(
      (item) => item.locked || Boolean(getDefById(item.defId, customBlocks)?.isFrame)
    );
    if (hasBlocked || allGroupMembers.length === 0) continue;

    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const item of allGroupMembers) {
      const b = getElementWorldBounds(item, scaleCtx, customBlocks, blockMetadata);
      if (b.minX < minX) minX = b.minX;
      if (b.minY < minY) minY = b.minY;
      if (b.maxX > maxX) maxX = b.maxX;
      if (b.maxY > maxY) maxY = b.maxY;
    }
    if (!Number.isFinite(minX) || !Number.isFinite(minY)) continue;
    units.push({
      elementIds: allGroupMembers.map((item) => item.id),
      bounds: { minX, minY, maxX, maxY },
      width: Math.max(0, maxX - minX),
      height: Math.max(0, maxY - minY),
      cx: (minX + maxX) / 2,
      cy: (minY + maxY) / 2,
    });
  }

  return units;
}

/**
 * 計算目前選取項目中可參與對齊／均分的未鎖定獨立單位數（同群組計為 1 單位）。
 */
export function countAlignableUnits(
  elements: CanvasElement[],
  selectedIds: string[],
  customBlocks: CustomBlockRecord[] = []
): number {
  if (selectedIds.length === 0) return 0;
  const selSet = new Set(selectedIds);
  const seenGroups = new Set<string>();
  let count = 0;

  for (const el of elements) {
    if (!selSet.has(el.id)) continue;
    if (el.groupId) {
      if (seenGroups.has(el.groupId)) continue;
      seenGroups.add(el.groupId);
      const members = elements.filter((item) => item.groupId === el.groupId);
      const hasBlocked = members.some(
        (item) => item.locked || Boolean(getDefById(item.defId, customBlocks)?.isFrame)
      );
      if (!hasBlocked && members.length > 0) count += 1;
    } else {
      if (el.locked) continue;
      if (getDefById(el.defId, customBlocks)?.isFrame) continue;
      count += 1;
    }
  }
  return count;
}

/**
 * 計算多選物件 6 向對齊與水平／垂直等距均分的位移量表（elementId -> { dx, dy }）。
 * - 6 向對齊至少需 2 個可移動單位；水平／垂直均分至少需 3 個可移動單位。
 * - 均分策略：若總跨度 >= 各單位尺寸總和則採「等間距留白」；若物件本身已重疊則退回「等中心距」。
 */
export function computeElementAlignmentOffsets(
  elements: CanvasElement[],
  selectedIds: string[],
  action: ObjectAlignAction,
  scaleCtx: ScaleContext,
  customBlocks: CustomBlockRecord[] = [],
  blockMetadata: Record<string, BlockAttributesConfig> = {}
): Map<string, { dx: number; dy: number }> {
  const offsets = new Map<string, { dx: number; dy: number }>();
  const units = buildAlignUnits(elements, selectedIds, scaleCtx, customBlocks, blockMetadata);
  if (units.length < 2) return offsets;

  const pushUnitDelta = (unit: AlignUnit, dx: number, dy: number) => {
    const rx = Math.abs(dx) < EPS ? 0 : Math.round(dx * 1000) / 1000;
    const ry = Math.abs(dy) < EPS ? 0 : Math.round(dy * 1000) / 1000;
    if (rx === 0 && ry === 0) return;
    for (const id of unit.elementIds) {
      offsets.set(id, { dx: rx, dy: ry });
    }
  };

  if (action === 'left') {
    const targetMinX = Math.min(...units.map((u) => u.bounds.minX));
    for (const u of units) pushUnitDelta(u, targetMinX - u.bounds.minX, 0);
    return offsets;
  }

  if (action === 'right') {
    const targetMaxX = Math.max(...units.map((u) => u.bounds.maxX));
    for (const u of units) pushUnitDelta(u, targetMaxX - u.bounds.maxX, 0);
    return offsets;
  }

  if (action === 'centerX') {
    const minX = Math.min(...units.map((u) => u.bounds.minX));
    const maxX = Math.max(...units.map((u) => u.bounds.maxX));
    const targetCx = (minX + maxX) / 2;
    for (const u of units) pushUnitDelta(u, targetCx - u.cx, 0);
    return offsets;
  }

  if (action === 'top') {
    const targetMinY = Math.min(...units.map((u) => u.bounds.minY));
    for (const u of units) pushUnitDelta(u, 0, targetMinY - u.bounds.minY);
    return offsets;
  }

  if (action === 'bottom') {
    const targetMaxY = Math.max(...units.map((u) => u.bounds.maxY));
    for (const u of units) pushUnitDelta(u, 0, targetMaxY - u.bounds.maxY);
    return offsets;
  }

  if (action === 'centerY') {
    const minY = Math.min(...units.map((u) => u.bounds.minY));
    const maxY = Math.max(...units.map((u) => u.bounds.maxY));
    const targetCy = (minY + maxY) / 2;
    for (const u of units) pushUnitDelta(u, 0, targetCy - u.cy);
    return offsets;
  }

  if (action === 'distributeH') {
    if (units.length < 3) return offsets;
    const sorted = [...units].sort((a, b) => a.cx - b.cx || a.bounds.minX - b.bounds.minX);
    const first = sorted[0];
    const last = sorted[sorted.length - 1];
    const totalW = sorted.reduce((acc, u) => acc + u.width, 0);
    const span = last.bounds.maxX - first.bounds.minX;
    if (span >= totalW - EPS) {
      const gap = (span - totalW) / (sorted.length - 1);
      let cursor = first.bounds.minX + first.width + gap;
      for (let i = 1; i < sorted.length - 1; i += 1) {
        const u = sorted[i];
        pushUnitDelta(u, cursor - u.bounds.minX, 0);
        cursor += u.width + gap;
      }
    } else {
      const step = (last.cx - first.cx) / (sorted.length - 1);
      for (let i = 1; i < sorted.length - 1; i += 1) {
        const u = sorted[i];
        const targetCx = first.cx + step * i;
        pushUnitDelta(u, targetCx - u.cx, 0);
      }
    }
    return offsets;
  }

  if (action === 'distributeV') {
    if (units.length < 3) return offsets;
    const sorted = [...units].sort((a, b) => a.cy - b.cy || a.bounds.minY - b.bounds.minY);
    const first = sorted[0];
    const last = sorted[sorted.length - 1];
    const totalH = sorted.reduce((acc, u) => acc + u.height, 0);
    const span = last.bounds.maxY - first.bounds.minY;
    if (span >= totalH - EPS) {
      const gap = (span - totalH) / (sorted.length - 1);
      let cursor = first.bounds.minY + first.height + gap;
      for (let i = 1; i < sorted.length - 1; i += 1) {
        const u = sorted[i];
        pushUnitDelta(u, 0, cursor - u.bounds.minY);
        cursor += u.height + gap;
      }
    } else {
      const step = (last.cy - first.cy) / (sorted.length - 1);
      for (let i = 1; i < sorted.length - 1; i += 1) {
        const u = sorted[i];
        const targetCy = first.cy + step * i;
        pushUnitDelta(u, 0, targetCy - u.cy);
      }
    }
    return offsets;
  }

  return offsets;
}
