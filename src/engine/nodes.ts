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

export interface ObjectEndpointSnapResult {
  /** 拖曳物件上最接近的端點（吸附前世界座標） */
  sourceNode: SnapNode | null;
  /** 靜止物件上被結合的目標端點 */
  targetNode: SnapNode | null;
  /** 套用至移動物件的平移修正量，使最近兩端點精準重合結合 */
  dx: number;
  dy: number;
  /** 周圍亮起提示的鄰近靜止端點 */
  nearby: SnapNode[];
  /** 拖曳物件自身的端點（吸附前座標） */
  movingNodes: SnapNode[];
}

/**
 * 物件對物件「最近兩端點」磁性吸附結合演算法：
 * - 收集移動中物件的所有端點（若無端點則退回中心點）與靜止物件的所有端點
 * - 嚴格只取距離最短且在吸附半徑內的唯一一組（最近兩點）進行端點重合結合
 * - 若無端點對端點命中，再以較窄半徑檢查端點對靜止物件中點（支援三通 T 字接管）
 */
export function findClosestEndpointSnapPair(
  movingElements: CanvasElement[],
  allElements: CanvasElement[],
  zoom: number,
  snapEnabled: boolean,
  scaleCtx: ScaleContext,
  customBlocks: CustomBlockRecord[] = []
): ObjectEndpointSnapResult {
  const safeZoom = Math.max(0.2, zoom);
  const endpointSnapRadius = 18 / safeZoom;
  const midpointSnapRadius = 12 / safeZoom;
  const showRadius = 96 / safeZoom;

  const movingIds = new Set(movingElements.map((el) => el.id));
  const movingEndpoints: SnapNode[] = [];
  for (const mel of movingElements) {
    const nodes = getElementNodes(mel, scaleCtx, customBlocks);
    const eps = nodes.filter((n) => n.kind === 'endpoint');
    if (eps.length > 0) {
      movingEndpoints.push(...eps);
    } else {
      movingEndpoints.push(...nodes);
    }
  }

  if (movingEndpoints.length === 0) {
    return { sourceNode: null, targetNode: null, dx: 0, dy: 0, nearby: [], movingNodes: [] };
  }

  const targetEndpoints: SnapNode[] = [];
  const targetMidpoints: SnapNode[] = [];
  for (const other of allElements) {
    if (movingIds.has(other.id)) continue;
    const nodes = getElementNodes(other, scaleCtx, customBlocks);
    for (const n of nodes) {
      if (n.kind === 'endpoint') targetEndpoints.push(n);
      else targetMidpoints.push(n);
    }
  }

  // 收集距離任一移動端點在 showRadius 內的靜止節點（去重顯示）
  const nearby: SnapNode[] = [];
  const allTargets = [...targetEndpoints, ...targetMidpoints];
  for (const tNode of allTargets) {
    for (const mNode of movingEndpoints) {
      if (Math.hypot(tNode.x - mNode.x, tNode.y - mNode.y) <= showRadius) {
        nearby.push(tNode);
        break;
      }
    }
  }

  if (!snapEnabled) {
    return {
      sourceNode: null,
      targetNode: null,
      dx: 0,
      dy: 0,
      nearby,
      movingNodes: movingEndpoints,
    };
  }

  // 優先尋找「端點 ↔ 端點」最短距離的唯一配對（最近兩點才吸附）
  let bestSource: SnapNode | null = null;
  let bestTarget: SnapNode | null = null;
  let bestDist = endpointSnapRadius;

  for (const mNode of movingEndpoints) {
    for (const tNode of targetEndpoints) {
      const d = Math.hypot(tNode.x - mNode.x, tNode.y - mNode.y);
      if (d < bestDist) {
        bestDist = d;
        bestSource = mNode;
        bestTarget = tNode;
      }
    }
  }

  // 若無任何端點對端點命中，次要允許移動端點吸附至靜止管線中點（例如 T 字分支）
  if (!bestTarget) {
    let bestMidDist = midpointSnapRadius;
    for (const mNode of movingEndpoints) {
      for (const tNode of targetMidpoints) {
        const d = Math.hypot(tNode.x - mNode.x, tNode.y - mNode.y);
        if (d < bestMidDist) {
          bestMidDist = d;
          bestSource = mNode;
          bestTarget = tNode;
        }
      }
    }
  }

  if (bestSource && bestTarget) {
    return {
      sourceNode: bestSource,
      targetNode: bestTarget,
      dx: bestTarget.x - bestSource.x,
      dy: bestTarget.y - bestSource.y,
      nearby,
      movingNodes: movingEndpoints,
    };
  }

  return {
    sourceNode: null,
    targetNode: null,
    dx: 0,
    dy: 0,
    nearby,
    movingNodes: movingEndpoints,
  };
}
