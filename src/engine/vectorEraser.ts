import { getDefById } from '../data/blocks';
import type { BlockAttributesConfig, CustomBlockRecord, ScaleContext } from '../types/block';
import type { CanvasElement, Point } from '../types/element';
import {
  evalQuadBezier,
  getDrawCurveMetrics,
  getDrawLineMetrics,
  getElementWorldBounds,
  localToWorld,
} from './geometry';
import { getPolygonElementDimensions, getPolygonLocalVertices } from './polygon';
import { pxToMeters } from './scale';

/** 殘留片段最小長度（px），避免擦除邊緣產生肉眼不可見的碎點 */
const MIN_FRAGMENT_LENGTH_PX = 1.5;
const EPS = 1e-6;

/** 可接受局部圓圈橡皮擦裁剪的繪圖線條類型（文字 draw_text、鎖定物件、圖框與貼圖元件不受影響） */
const ERASABLE_DEF_IDS = new Set([
  'draw_line',
  'draw_curve',
  'draw_freehand',
  'draw_polygon',
  'draw_rect',
  'draw_circle',
]);

export function isErasableDrawElement(el: CanvasElement): boolean {
  if (el.locked) return false;
  return ERASABLE_DEF_IDS.has(el.defId);
}

function lerpPoint(p: Point, q: Point, t: number): Point {
  return {
    x: p.x + (q.x - p.x) * t,
    y: p.y + (q.y - p.y) * t,
  };
}

function clipIntervalByLinearRange(
  tMin: number,
  tMax: number,
  v0: number,
  dv: number,
  lo: number,
  hi: number,
): [number, number] | null {
  if (Math.abs(dv) < 1e-12) {
    return v0 >= lo - 1e-9 && v0 <= hi + 1e-9 ? [tMin, tMax] : null;
  }
  let a = (lo - v0) / dv;
  let b = (hi - v0) / dv;
  if (a > b) {
    const tmp = a;
    a = b;
    b = tmp;
  }
  const nextMin = Math.max(tMin, a);
  const nextMax = Math.min(tMax, b);
  return nextMin <= nextMax ? [nextMin, nextMax] : null;
}

/** 計算線段 PQ 落於圓 (center, radius) 內的參數區間 [t0, t1] ⊆ [0, 1] */
function clipSegmentByDisk(p: Point, q: Point, center: Point, radius: number): [number, number] | null {
  const dx = q.x - p.x;
  const dy = q.y - p.y;
  const fx = p.x - center.x;
  const fy = p.y - center.y;
  const r2 = radius * radius;
  const a = dx * dx + dy * dy;

  if (a < 1e-12) {
    return fx * fx + fy * fy <= r2 ? [0, 1] : null;
  }

  const b = 2 * (fx * dx + fy * dy);
  const c = fx * fx + fy * fy - r2;
  const disc = b * b - 4 * a * c;
  if (disc < 0) return null;

  const sqrtDisc = Math.sqrt(disc);
  const t0 = Math.max(0, (-b - sqrtDisc) / (2 * a));
  const t1 = Math.min(1, (-b + sqrtDisc) / (2 * a));
  return t0 <= t1 ? [t0, t1] : null;
}

/** 計算線段 PQ 落於膠囊中段矩形（沿 capA→capB、半寬 radius）內的參數區間 */
function clipSegmentByOrientedRect(
  p: Point,
  q: Point,
  capA: Point,
  capB: Point,
  radius: number,
): [number, number] | null {
  const abx = capB.x - capA.x;
  const aby = capB.y - capA.y;
  const len = Math.hypot(abx, aby);
  if (len < EPS) return null;

  const ux = abx / len;
  const uy = aby / len;
  const nx = -uy;
  const ny = ux;

  const px = p.x - capA.x;
  const py = p.y - capA.y;
  const dx = q.x - p.x;
  const dy = q.y - p.y;

  const u0 = px * ux + py * uy;
  const du = dx * ux + dy * uy;
  const v0 = px * nx + py * ny;
  const dv = dx * nx + dy * ny;

  const r1 = clipIntervalByLinearRange(0, 1, u0, du, 0, len);
  if (!r1) return null;
  return clipIntervalByLinearRange(r1[0], r1[1], v0, dv, -radius, radius);
}

/**
 * 計算線段 PQ 與掃掠橡皮擦膠囊（從 capA 移動至 capB，半徑 radius）的精準重疊參數區間 [t0, t1]。
 * 膠囊為凸集合，故重疊區間必為單一連續區間（若僅相切或未交會則回傳 null）。
 */
export function findSegmentCapsuleOverlap(
  p: Point,
  q: Point,
  capA: Point,
  capB: Point,
  radius: number,
): [number, number] | null {
  if (radius <= 0) return null;

  let minT = Infinity;
  let maxT = -Infinity;
  const merge = (iv: [number, number] | null) => {
    if (!iv) return;
    if (iv[0] < minT) minT = iv[0];
    if (iv[1] > maxT) maxT = iv[1];
  };

  merge(clipSegmentByDisk(p, q, capA, radius));
  if (Math.hypot(capB.x - capA.x, capB.y - capA.y) > EPS) {
    merge(clipSegmentByDisk(p, q, capB, radius));
    merge(clipSegmentByOrientedRect(p, q, capA, capB, radius));
  }

  if (minT === Infinity || maxT - minT <= EPS) return null;
  return [Math.max(0, minT), Math.min(1, maxT)];
}

/** 以膠囊裁剪單一線段 PQ，回傳是否遭裁切與保留在圈外的子線段（0～2 條） */
export function clipSegmentByCapsule(
  p: Point,
  q: Point,
  capA: Point,
  capB: Point,
  radius: number,
): { clipped: boolean; remaining: Array<[Point, Point]> } {
  const overlap = findSegmentCapsuleOverlap(p, q, capA, capB, radius);
  if (!overlap) {
    return { clipped: false, remaining: [[p, q]] };
  }
  const [t0, t1] = overlap;
  const remaining: Array<[Point, Point]> = [];
  if (t0 > EPS) {
    const endA = lerpPoint(p, q, t0);
    if (Math.hypot(endA.x - p.x, endA.y - p.y) >= MIN_FRAGMENT_LENGTH_PX) {
      remaining.push([p, endA]);
    }
  }
  if (t1 < 1 - EPS) {
    const startB = lerpPoint(p, q, t1);
    if (Math.hypot(q.x - startB.x, q.y - startB.y) >= MIN_FRAGMENT_LENGTH_PX) {
      remaining.push([startB, q]);
    }
  }
  return { clipped: true, remaining };
}

function polylineLength(pts: Point[]): number {
  let total = 0;
  for (let i = 1; i < pts.length; i += 1) {
    total += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
  }
  return total;
}

/**
 * 以膠囊裁剪開放或封閉折線（手繪線／曲線取樣／圓形輪廓）：
 * - 未與膠囊相交時直接回傳 clipped: false，維持原物件不變
 * - 封閉折線自動縫合首尾銜接段（例如圓形咬掉一角後仍保持為單一連續 C 型弧線）
 */
export function clipPolylineByCapsule(
  pts: Point[],
  closed: boolean,
  capA: Point,
  capB: Point,
  radius: number,
): { clipped: boolean; polylines: Point[][] } {
  const n = pts.length;
  if (n < 2) return { clipped: false, polylines: [] };

  const segCount = closed ? n : n - 1;
  let anyHit = false;
  const overlaps: Array<[number, number] | null> = new Array(segCount);

  for (let i = 0; i < segCount; i += 1) {
    const s0 = pts[i];
    const s1 = pts[(i + 1) % n];
    const ov = findSegmentCapsuleOverlap(s0, s1, capA, capB, radius);
    overlaps[i] = ov;
    if (ov) anyHit = true;
  }

  if (!anyHit) {
    return { clipped: false, polylines: [] };
  }

  const runs: Point[][] = [];
  let current: Point[] = [];

  const flush = () => {
    if (current.length >= 2) {
      runs.push(current);
    }
    current = [];
  };

  for (let i = 0; i < segCount; i += 1) {
    const s0 = pts[i];
    const s1 = pts[(i + 1) % n];
    const ov = overlaps[i];

    if (!ov) {
      if (current.length === 0) {
        current.push(s0, s1);
      } else {
        current.push(s1);
      }
      continue;
    }

    const [t0, t1] = ov;
    if (t0 > EPS) {
      const cutA = lerpPoint(s0, s1, t0);
      if (current.length === 0) {
        current.push(s0, cutA);
      } else {
        current.push(cutA);
      }
      flush();
    } else {
      flush();
    }

    if (t1 < 1 - EPS) {
      const cutB = lerpPoint(s0, s1, t1);
      current = [cutB, s1];
    }
  }
  flush();

  // 封閉路徑首尾縫合：避免在起點 0° 處被不必要地切成兩段
  if (closed && runs.length >= 2) {
    const first = runs[0];
    const last = runs[runs.length - 1];
    const tailPt = last[last.length - 1];
    const headPt = first[0];
    if (Math.hypot(tailPt.x - headPt.x, tailPt.y - headPt.y) <= 1e-2) {
      runs[0] = [...last, ...first.slice(1)];
      runs.pop();
    }
  }

  const filtered = runs.filter((run) => run.length >= 2 && polylineLength(run) >= MIN_FRAGMENT_LENGTH_PX);
  return { clipped: true, polylines: filtered };
}

function makeLineFragment(
  template: CanvasElement,
  id: string,
  p1: Point,
  p2: Point,
  scaleCtx: ScaleContext,
): CanvasElement {
  const cx = (p1.x + p2.x) / 2;
  const cy = (p1.y + p2.y) / 2;
  const lenPx = Math.hypot(p2.x - p1.x, p2.y - p1.y);
  return {
    ...template,
    id,
    defId: 'draw_line',
    x: cx,
    y: cy,
    angle: 0,
    flipX: false,
    flipY: false,
    x1: p1.x - cx,
    y1: p1.y - cy,
    x2: p2.x - cx,
    y2: p2.y - cy,
    cx: undefined,
    cy: undefined,
    w: undefined,
    h: undefined,
    r: undefined,
    sides: undefined,
    points: undefined,
    lengthM: Math.max(0.01, Number(pxToMeters(lenPx, scaleCtx).toFixed(2))),
  };
}

function makeFreehandFragment(template: CanvasElement, id: string, worldPts: Point[]): CanvasElement {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of worldPts) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  return {
    ...template,
    id,
    defId: 'draw_freehand',
    x: cx,
    y: cy,
    angle: 0,
    flipX: false,
    flipY: false,
    x1: undefined,
    y1: undefined,
    x2: undefined,
    y2: undefined,
    cx: undefined,
    cy: undefined,
    w: undefined,
    h: undefined,
    r: undefined,
    sides: undefined,
    points: worldPts.map((p) => ({ x: p.x - cx, y: p.y - cy })),
  };
}

function aabbIntersectsCapsule(
  pts: Point[],
  capMinX: number,
  capMaxX: number,
  capMinY: number,
  capMaxY: number,
): boolean {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of pts) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }
  return maxX >= capMinX && minX <= capMaxX && maxY >= capMinY && minY <= capMaxY;
}

export interface EraseCapsuleResult {
  changed: boolean;
  elements: CanvasElement[];
  removedIds: string[];
}

export interface EraseCapsuleOptions {
  customBlocks?: CustomBlockRecord[];
  blockMetadata?: Record<string, BlockAttributesConfig>;
  /** 碰觸未鎖定非圖框圖塊物件時一併擦除（保護 draw_text、鎖定物件與圖框） */
  eraseBlocks?: boolean;
}

function capsuleHitsWorldBounds(
  bounds: { minX: number; minY: number; maxX: number; maxY: number },
  capA: Point,
  capB: Point,
  radius: number
): boolean {
  const expMinX = bounds.minX - radius;
  const expMaxX = bounds.maxX + radius;
  const expMinY = bounds.minY - radius;
  const expMaxY = bounds.maxY + radius;
  // 任一端點直接落入展開包圍盒內
  if (
    (capA.x >= expMinX && capA.x <= expMaxX && capA.y >= expMinY && capA.y <= expMaxY) ||
    (capB.x >= expMinX && capB.x <= expMaxX && capB.y >= expMinY && capB.y <= expMaxY)
  ) {
    return true;
  }
  // 或掃掠線段切過包圍盒四條邊
  const corners: Point[] = [
    { x: bounds.minX, y: bounds.minY },
    { x: bounds.maxX, y: bounds.minY },
    { x: bounds.maxX, y: bounds.maxY },
    { x: bounds.minX, y: bounds.maxY },
  ];
  for (let i = 0; i < 4; i += 1) {
    if (findSegmentCapsuleOverlap(corners[i], corners[(i + 1) % 4], capA, capB, radius)) {
      return true;
    }
  }
  return false;
}

/**
 * 以掃掠圓形橡皮擦（從 capA 移動至 capB，世界座標半徑 radius）對畫布物件列表進行局部向量裁剪：
 * - 圓圈內的幾何線段／多邊形局部消失、圓圈外精準保留
 * - 啟用 eraseBlocks 時，碰觸未鎖定非圖框圖塊整件擦除
 * - draw_text（文字物件）、locked 物件與圖框（isFrame）永遠受保護不受影響
 */
export function eraseElementsWithCapsule(
  elements: CanvasElement[],
  capA: Point,
  capB: Point,
  worldRadius: number,
  scaleCtx: ScaleContext,
  allocId: () => string,
  options: EraseCapsuleOptions = {},
): EraseCapsuleResult {
  if (worldRadius <= 0 || elements.length === 0) {
    return { changed: false, elements, removedIds: [] };
  }

  const pad = worldRadius + 2;
  const capMinX = Math.min(capA.x, capB.x) - pad;
  const capMaxX = Math.max(capA.x, capB.x) + pad;
  const capMinY = Math.min(capA.y, capB.y) - pad;
  const capMaxY = Math.max(capA.y, capB.y) + pad;
  const eraseBlocks = Boolean(options.eraseBlocks);
  const customBlocks = options.customBlocks ?? [];
  const blockMetadata = options.blockMetadata ?? {};

  let changed = false;
  const nextElements: CanvasElement[] = [];
  const removedIds: string[] = [];

  for (const el of elements) {
    if (!isErasableDrawElement(el)) {
      if (eraseBlocks && !el.locked && el.defId !== 'draw_text') {
        const def = getDefById(el.defId, customBlocks);
        if (def && !def.isFrame && !def.isDrawShape) {
          const bounds = getElementWorldBounds(el, scaleCtx, customBlocks, blockMetadata);
          if (capsuleHitsWorldBounds(bounds, capA, capB, worldRadius)) {
            changed = true;
            removedIds.push(el.id);
            continue;
          }
        }
      }
      nextElements.push(el);
      continue;
    }

    // 1. 直線（draw_line）：精準切割為 0～2 條獨立 draw_line
    if (el.defId === 'draw_line') {
      const m = getDrawLineMetrics(el);
      if (!aabbIntersectsCapsule([m.p1, m.p2], capMinX, capMaxX, capMinY, capMaxY)) {
        nextElements.push(el);
        continue;
      }
      const res = clipSegmentByCapsule(m.p1, m.p2, capA, capB, worldRadius);
      if (!res.clipped) {
        nextElements.push(el);
        continue;
      }
      changed = true;
      if (res.remaining.length === 0) {
        removedIds.push(el.id);
      } else {
        res.remaining.forEach(([s1, s2], idx) => {
          const fragId = idx === 0 ? el.id : allocId();
          nextElements.push(makeLineFragment(el, fragId, s1, s2, scaleCtx));
        });
      }
      continue;
    }

    // 2. 手繪線條（draw_freehand）：裁掉圈內子線段並拆成獨立折線
    if (el.defId === 'draw_freehand' && Array.isArray(el.points) && el.points.length >= 2) {
      const worldPts = el.points.map((p) => localToWorld(el, p.x, p.y));
      if (!aabbIntersectsCapsule(worldPts, capMinX, capMaxX, capMinY, capMaxY)) {
        nextElements.push(el);
        continue;
      }
      const res = clipPolylineByCapsule(worldPts, false, capA, capB, worldRadius);
      if (!res.clipped) {
        nextElements.push(el);
        continue;
      }
      changed = true;
      if (res.polylines.length === 0) {
        removedIds.push(el.id);
      } else {
        res.polylines.forEach((pts, idx) => {
          const fragId = idx === 0 ? el.id : allocId();
          nextElements.push(makeFreehandFragment(el, fragId, pts));
        });
      }
      continue;
    }

    // 3. 曲線（draw_curve）：高密度取樣後裁掉圈內段，圈外保留平滑向量段
    if (el.defId === 'draw_curve') {
      const m = getDrawCurveMetrics(el);
      if (!aabbIntersectsCapsule([m.p1, m.ctrl, m.p2], capMinX, capMaxX, capMinY, capMaxY)) {
        nextElements.push(el);
        continue;
      }
      const steps = Math.max(24, Math.min(120, Math.ceil(m.arcLengthPx / 4)));
      const sampled: Point[] = [];
      for (let i = 0; i <= steps; i += 1) {
        sampled.push(evalQuadBezier(m.p1, m.ctrl, m.p2, i / steps));
      }
      const res = clipPolylineByCapsule(sampled, false, capA, capB, worldRadius);
      if (!res.clipped) {
        nextElements.push(el);
        continue;
      }
      changed = true;
      if (res.polylines.length === 0) {
        removedIds.push(el.id);
      } else {
        res.polylines.forEach((pts, idx) => {
          const fragId = idx === 0 ? el.id : allocId();
          nextElements.push(makeFreehandFragment(el, fragId, pts));
        });
      }
      continue;
    }

    // 4. 多邊形／矩形／圓形（draw_polygon / draw_rect / draw_circle）
    if (el.defId === 'draw_polygon' || el.defId === 'draw_rect' || el.defId === 'draw_circle') {
      const dims = getPolygonElementDimensions(el);

      // 4a. 圓形（sides === 0 或 draw_circle）：僅對圓周線條裁剪，在圓內空白滑動不會誤刪
      if (dims.sides === 0) {
        const r = dims.r;
        if (
          el.x + r < capMinX ||
          el.x - r > capMaxX ||
          el.y + r < capMinY ||
          el.y - r > capMaxY
        ) {
          nextElements.push(el);
          continue;
        }
        const steps = Math.max(48, Math.min(180, Math.ceil((2 * Math.PI * r) / 4)));
        const ring: Point[] = [];
        for (let i = 0; i < steps; i += 1) {
          const rad = (i * 2 * Math.PI) / steps;
          ring.push({ x: el.x + Math.cos(rad) * r, y: el.y + Math.sin(rad) * r });
        }
        const res = clipPolylineByCapsule(ring, true, capA, capB, worldRadius);
        if (!res.clipped) {
          nextElements.push(el);
          continue;
        }
        changed = true;
        if (res.polylines.length === 0) {
          removedIds.push(el.id);
        } else {
          res.polylines.forEach((pts, idx) => {
            const fragId = idx === 0 ? el.id : allocId();
            nextElements.push(makeFreehandFragment(el, fragId, pts));
          });
        }
        continue;
      }

      // 4b. 多邊形／矩形（sides >= 3）：先做外框快速排除
      const localVerts = getPolygonLocalVertices(el);
      const worldVerts = localVerts.map((p) => localToWorld(el, p.x, p.y));
      if (
        worldVerts.length < 3 ||
        !aabbIntersectsCapsule(worldVerts, capMinX, capMaxX, capMinY, capMaxY)
      ) {
        nextElements.push(el);
        continue;
      }

      // 高邊數近似圓形（sides > 12）以連續折線保留，避免拆出大量微小直線
      if (dims.sides > 12) {
        const res = clipPolylineByCapsule(worldVerts, true, capA, capB, worldRadius);
        if (!res.clipped) {
          nextElements.push(el);
          continue;
        }
        changed = true;
        if (res.polylines.length === 0) {
          removedIds.push(el.id);
        } else {
          res.polylines.forEach((pts, idx) => {
            const fragId = idx === 0 ? el.id : allocId();
            nextElements.push(makeFreehandFragment(el, fragId, pts));
          });
        }
        continue;
      }

      // 3～12 邊形（三角形／矩形／六邊形等）：保留各邊為獨立可編輯 draw_line 直線
      let anyEdgeClipped = false;
      const survivingEdges: Array<[Point, Point]> = [];
      for (let i = 0; i < worldVerts.length; i += 1) {
        const v1 = worldVerts[i];
        const v2 = worldVerts[(i + 1) % worldVerts.length];
        const edgeRes = clipSegmentByCapsule(v1, v2, capA, capB, worldRadius);
        if (edgeRes.clipped) anyEdgeClipped = true;
        for (const seg of edgeRes.remaining) {
          survivingEdges.push(seg);
        }
      }

      if (!anyEdgeClipped) {
        nextElements.push(el);
        continue;
      }

      changed = true;
      if (survivingEdges.length === 0) {
        removedIds.push(el.id);
      } else {
        survivingEdges.forEach(([s1, s2], idx) => {
          const fragId = idx === 0 ? el.id : allocId();
          nextElements.push(makeLineFragment(el, fragId, s1, s2, scaleCtx));
        });
      }
      continue;
    }

    nextElements.push(el);
  }

  return {
    changed,
    elements: changed ? nextElements : elements,
    removedIds,
  };
}
