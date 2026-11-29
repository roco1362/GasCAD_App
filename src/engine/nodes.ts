import { getDefById } from '../data/blocks';
import type { CustomBlockRecord, ScaleContext } from '../types/block';
import type { CanvasElement, Point, SnapNode } from '../types/element';
import { localToWorld } from './geometry';
import { getPipeHalfPx } from './scale';

/** 取得單一物件的所有節點（端點 endpoint + 中點 midpoint） */
export function getElementNodes(
  el: CanvasElement,
  scaleCtx: ScaleContext,
  customBlocks: CustomBlockRecord[] = []
): SnapNode[] {
  const def = getDefById(el.defId, customBlocks);
  if (!def || def.isFrame) return [];

  if (el.defId === 'draw_line') {
    const p1 = localToWorld(el, el.x1 ?? -40, el.y1 ?? 0);
    const p2 = localToWorld(el, el.x2 ?? 40, el.y2 ?? 0);
    return [
      { x: p1.x, y: p1.y, kind: 'endpoint', elId: el.id },
      { x: p2.x, y: p2.y, kind: 'endpoint', elId: el.id },
      { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2, kind: 'midpoint', elId: el.id },
    ];
  }

  if (el.defId === 'draw_rect') {
    const hw = (el.w || 60) / 2;
    const hh = (el.h || 40) / 2;
    const pts: Array<{ lx: number; ly: number; kind: 'endpoint' | 'midpoint' }> = [
      { lx: -hw, ly: -hh, kind: 'endpoint' },
      { lx: hw, ly: -hh, kind: 'endpoint' },
      { lx: hw, ly: hh, kind: 'endpoint' },
      { lx: -hw, ly: hh, kind: 'endpoint' },
      { lx: 0, ly: -hh, kind: 'midpoint' },
      { lx: hw, ly: 0, kind: 'midpoint' },
      { lx: 0, ly: hh, kind: 'midpoint' },
      { lx: -hw, ly: 0, kind: 'midpoint' },
      { lx: 0, ly: 0, kind: 'midpoint' },
    ];
    return pts.map((p) => ({ ...localToWorld(el, p.lx, p.ly), kind: p.kind, elId: el.id }));
  }

  if (el.defId === 'draw_circle') {
    const r = el.r || 24;
    return [
      { ...localToWorld(el, 0, 0), kind: 'midpoint', elId: el.id },
      { ...localToWorld(el, r, 0), kind: 'endpoint', elId: el.id },
      { ...localToWorld(el, -r, 0), kind: 'endpoint', elId: el.id },
      { ...localToWorld(el, 0, r), kind: 'endpoint', elId: el.id },
      { ...localToWorld(el, 0, -r), kind: 'endpoint', elId: el.id },
    ];
  }

  if (el.defId === 'draw_freehand' && Array.isArray(el.points) && el.points.length >= 2) {
    const first = el.points[0];
    const mid = el.points[Math.floor(el.points.length / 2)];
    const last = el.points[el.points.length - 1];
    return [
      { ...localToWorld(el, first.x, first.y), kind: 'endpoint', elId: el.id },
      { ...localToWorld(el, last.x, last.y), kind: 'endpoint', elId: el.id },
      { ...localToWorld(el, mid.x, mid.y), kind: 'midpoint', elId: el.id },
    ];
  }

  if (def.isScalablePipe) {
    const half = getPipeHalfPx(el, false, scaleCtx);
    return [
      { ...localToWorld(el, -half, 0), kind: 'endpoint', elId: el.id },
      { ...localToWorld(el, half, 0), kind: 'endpoint', elId: el.id },
      { ...localToWorld(el, 0, 0), kind: 'midpoint', elId: el.id },
    ];
  }

  const nodes: SnapNode[] = (def.ports || []).map((p) => ({
    ...localToWorld(el, p.x, p.y),
    kind: 'endpoint',
    elId: el.id,
  }));
  nodes.push({ ...localToWorld(el, 0, 0), kind: 'midpoint', elId: el.id });
  return nodes;
}

export interface NearestNodeResult extends SnapNode {
  dist: number;
}

export function findNearestNodeOnElement(
  el: CanvasElement,
  worldPt: Point,
  scaleCtx: ScaleContext,
  customBlocks: CustomBlockRecord[] = []
): NearestNodeResult | null {
  const nodes = getElementNodes(el, scaleCtx, customBlocks);
  if (nodes.length === 0) return null;
  let best: SnapNode | null = null;
  let bestDist = Infinity;
  for (const n of nodes) {
    const d = Math.hypot(n.x - worldPt.x, n.y - worldPt.y);
    if (d < bestDist) {
      bestDist = d;
      best = n;
    }
  }
  return best ? { ...best, dist: bestDist } : null;
}

export interface NearbySnapResult {
  snap: SnapNode | null;
  nearby: SnapNode[];
}

export function findNearbyAndSnapNode(
  worldPt: Point,
  elements: CanvasElement[],
  zoom: number,
  snapEnabled: boolean,
  scaleCtx: ScaleContext,
  customBlocks: CustomBlockRecord[] = [],
  excludeIds: Set<string> = new Set()
): NearbySnapResult {
  const safeZoom = Math.max(0.2, zoom);
  const snapRadius = 18 / safeZoom;
  const showRadius = 96 / safeZoom;

  let bestSnap: SnapNode | null = null;
  let bestSnapDist = snapRadius;
  const nearby: SnapNode[] = [];

  for (const other of elements) {
    if (excludeIds.has(other.id)) continue;
    const nodes = getElementNodes(other, scaleCtx, customBlocks);
    for (const n of nodes) {
      const d = Math.hypot(n.x - worldPt.x, n.y - worldPt.y);
      if (d <= showRadius) nearby.push(n);
      if (snapEnabled && d < bestSnapDist) {
        bestSnapDist = d;
        bestSnap = n;
      }
    }
  }

  return { snap: bestSnap, nearby };
}
