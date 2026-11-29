import { getDefById } from '../data/blocks';
import type { BlockDef, CustomBlockRecord, ScaleContext } from '../types/block';
import type { CanvasElement, Point, WorldBounds } from '../types/element';
import type { ProjectPayload } from '../types/project';
import { getPipeHalfPx } from './scale';

export function localToWorld(el: CanvasElement, lx: number, ly: number): Point {
  const sx = el.flipX ? -1 : 1;
  const sy = el.flipY ? -1 : 1;
  const px = lx * sx;
  const py = ly * sy;
  const rad = ((el.angle || 0) * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  return {
    x: el.x + px * cos - py * sin,
    y: el.y + px * sin + py * cos,
  };
}

export function getElementTransformAttr(el: CanvasElement): string {
  const sx = el.flipX ? -1 : 1;
  const sy = el.flipY ? -1 : 1;
  return `translate(${el.x.toFixed(2)}, ${el.y.toFixed(2)}) rotate(${(el.angle || 0).toFixed(2)}) scale(${sx}, ${sy})`;
}

export function getElementWorldBounds(
  el: CanvasElement,
  scaleCtx: ScaleContext,
  customBlocks: CustomBlockRecord[] = []
): WorldBounds {
  const def = getDefById(el.defId, customBlocks);
  if (!def) {
    return { minX: el.x - 20, minY: el.y - 20, maxX: el.x + 20, maxY: el.y + 20 };
  }

  if (def.isFrame) {
    return { minX: el.x - 360, minY: el.y - 520, maxX: el.x + 360, maxY: el.y + 520 };
  }

  let localCorners: Point[] = [];

  if (el.defId === 'draw_line') {
    const x1 = el.x1 ?? -40;
    const y1 = el.y1 ?? 0;
    const x2 = el.x2 ?? 40;
    const y2 = el.y2 ?? 0;
    localCorners = [
      { x: x1, y: y1 },
      { x: x2, y: y2 },
    ];
  } else if (el.defId === 'draw_freehand' && el.points && el.points.length > 0) {
    localCorners = el.points;
  } else if (el.defId === 'draw_rect') {
    const hw = (el.w || 60) / 2;
    const hh = (el.h || 40) / 2;
    localCorners = [
      { x: -hw, y: -hh },
      { x: hw, y: -hh },
      { x: hw, y: hh },
      { x: -hw, y: hh },
    ];
  } else if (el.defId === 'draw_circle') {
    const r = el.r || 24;
    return { minX: el.x - r, minY: el.y - r, maxX: el.x + r, maxY: el.y + r };
  } else if (el.defId === 'draw_text') {
    const approxW = Math.max(40, (el.customText?.length || 4) * (el.fontSize || 14) * 0.7);
    const approxH = (el.fontSize || 14) * 1.4;
    localCorners = [
      { x: -approxW / 2, y: -approxH / 2 },
      { x: approxW / 2, y: -approxH / 2 },
      { x: approxW / 2, y: approxH / 2 },
      { x: -approxW / 2, y: approxH / 2 },
    ];
  } else if (def.isScalablePipe) {
    const half = getPipeHalfPx(el, false, scaleCtx);
    localCorners = [
      { x: -half, y: -10 },
      { x: half, y: -10 },
      { x: half, y: 10 },
      { x: -half, y: 10 },
    ];
  } else if (def.isCustom && def.customBounds) {
    const hw = def.customBounds.width / 2;
    const hh = def.customBounds.height / 2;
    localCorners = [
      { x: -hw, y: -hh },
      { x: hw, y: -hh },
      { x: hw, y: hh },
      { x: -hw, y: hh },
    ];
  } else {
    const hw = el.defId === 'building_line' || el.defId === 'ditch_line' ? 110 : 28;
    const hh = el.defId === 'valve_box_small' ? 32 : 24;
    localCorners = [
      { x: -hw, y: -hh },
      { x: hw, y: -hh },
      { x: hw, y: hh },
      { x: -hw, y: hh },
    ];
  }

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const pt of localCorners) {
    const wp = localToWorld(el, pt.x, pt.y);
    if (wp.x < minX) minX = wp.x;
    if (wp.y < minY) minY = wp.y;
    if (wp.x > maxX) maxX = wp.x;
    if (wp.y > maxY) maxY = wp.y;
  }

  // 確保極細水平或垂直線仍有基本包圍厚度
  if (maxX - minX < 8) {
    minX -= 4;
    maxX += 4;
  }
  if (maxY - minY < 8) {
    minY -= 4;
    maxY += 4;
  }

  return { minX, minY, maxX, maxY };
}

export function getUnionBounds(
  elements: CanvasElement[],
  scaleCtx: ScaleContext,
  customBlocks: CustomBlockRecord[] = []
): WorldBounds | null {
  if (elements.length === 0) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const el of elements) {
    const b = getElementWorldBounds(el, scaleCtx, customBlocks);
    if (b.minX < minX) minX = b.minX;
    if (b.minY < minY) minY = b.minY;
    if (b.maxX > maxX) maxX = b.maxX;
    if (b.maxY > maxY) maxY = b.maxY;
  }

  return { minX, minY, maxX, maxY };
}

export function getElementLabelText(el: CanvasElement, def: BlockDef | undefined): string {
  if (!def || def.isFrame || def.isDrawShape) return '';
  if (['building_line', 'ditch_line', 'spec_leader', 'gps_of_dp', 'compass_north'].includes(def.id)) {
    return '';
  }
  if (el.customText && el.customText.trim() !== '') {
    return el.customText.trim();
  }
  if (def.isScalablePipe) {
    const parts = [el.material, el.diameter, `${Number(el.lengthM || 1).toFixed(2).replace(/\.00$/, '')}M`].filter(Boolean);
    return parts.join(' ');
  }
  if (el.material || el.diameter) {
    return [el.material, el.diameter].filter(Boolean).join(' ');
  }
  return '';
}

export function computePayloadPipeTotal(payload: ProjectPayload, customBlocks: CustomBlockRecord[] = []): number {
  let total = 0;
  for (const el of payload.elements || []) {
    const def = getDefById(el.defId, customBlocks);
    if (def?.isScalablePipe) {
      total += Number(el.lengthM) || 0;
    }
  }
  return total;
}

export function formatShortDate(iso: string): string {
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    const hh = String(d.getHours()).padStart(2, '0');
    const mm = String(d.getMinutes()).padStart(2, '0');
    return `${y}/${m}/${day} ${hh}:${mm}`;
  } catch {
    return '';
  }
}
