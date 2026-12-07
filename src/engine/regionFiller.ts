import {
  clampFillOpacity,
  clampFillSpacing,
  FILL_HATCH_STROKE_WIDTH,
  FILL_OPACITY_DEFAULT,
  FILL_SPACING_DEFAULT,
  normalizeFillPattern,
} from '../constants/canvas';
import type { CanvasElement, FillPatternType, Point, WorldBounds } from '../types/element';
import { evalQuadBezier, localToWorld } from './geometry';
import { getPolygonElementDimensions, getPolygonLocalVertices } from './polygon';

const DEFAULT_GAP_TOLERANCE = 2.0;
const VERTEX_MERGE_EPS = 0.08;
const PARAM_EPS = 1e-5;
const MIN_FACE_AREA = 4.0;
const MAX_BOUNDARY_SEGMENTS = 4000;

interface RawSegment {
  a: Point;
  b: Point;
  chainId: number;
  isOpenStart: boolean;
  isOpenEnd: boolean;
}

interface OpenEndpoint {
  pt: Point;
  chainId: number;
  segIdx: number;
  isEnd: boolean;
}

export interface DetectedFillRegion {
  x: number;
  y: number;
  contours: Point[][];
  area: number;
  bounds: WorldBounds;
}

export function getFillPatternLabel(pattern?: FillPatternType): string {
  switch (normalizeFillPattern(pattern)) {
    case 'diagonal':
      return '45°斜線';
    case 'crosshatch':
      return '交叉網格';
    default:
      return '半透明純色';
  }
}

export function computePolygonSignedArea(pts: Point[]): number {
  const n = pts.length;
  if (n < 3) return 0;
  let sum = 0;
  for (let i = 0; i < n; i += 1) {
    const a = pts[i];
    const b = pts[(i + 1) % n];
    sum += a.x * b.y - b.x * a.y;
  }
  return sum * 0.5;
}

export function pointInPolygon(pt: Point, poly: Point[]): boolean {
  const n = poly.length;
  if (n < 3) return false;
  let inside = false;
  for (let i = 0, j = n - 1; i < n; j = i, i += 1) {
    const xi = poly[i].x;
    const yi = poly[i].y;
    const xj = poly[j].x;
    const yj = poly[j].y;
    const intersects =
      yi > pt.y !== yj > pt.y &&
      pt.x < ((xj - xi) * (pt.y - yi)) / (yj - yi) + xi;
    if (intersects) inside = !inside;
  }
  return inside;
}

function pointToSegmentClosest(p: Point, a: Point, b: Point): { pt: Point; dist: number; t: number } {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-9) {
    return { pt: { x: a.x, y: a.y }, dist: Math.hypot(p.x - a.x, p.y - a.y), t: 0 };
  }
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / lenSq));
  const qx = a.x + t * dx;
  const qy = a.y + t * dy;
  return { pt: { x: qx, y: qy }, dist: Math.hypot(p.x - qx, p.y - qy), t };
}

function simplifyPolylineRdp(points: Point[], eps: number): Point[] {
  if (points.length <= 2) return points;
  let maxDist = 0;
  let maxIdx = 0;
  const first = points[0];
  const last = points[points.length - 1];
  for (let i = 1; i < points.length - 1; i += 1) {
    const d = pointToSegmentClosest(points[i], first, last).dist;
    if (d > maxDist) {
      maxDist = d;
      maxIdx = i;
    }
  }
  if (maxDist > eps) {
    const left = simplifyPolylineRdp(points.slice(0, maxIdx + 1), eps);
    const right = simplifyPolylineRdp(points.slice(maxIdx), eps);
    return left.slice(0, -1).concat(right);
  }
  return [first, last];
}

function pushPolylineSegments(
  out: RawSegment[],
  pts: Point[],
  closed: boolean,
  chainId: number
): void {
  const clean: Point[] = [];
  for (const p of pts) {
    if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) continue;
    if (clean.length === 0) {
      clean.push(p);
    } else {
      const prev = clean[clean.length - 1];
      if (Math.hypot(p.x - prev.x, p.y - prev.y) > 1e-3) {
        clean.push(p);
      }
    }
  }
  if (clean.length < 2) return;

  const segCount = closed ? clean.length : clean.length - 1;
  for (let i = 0; i < segCount; i += 1) {
    const a = clean[i];
    const b = clean[(i + 1) % clean.length];
    if (Math.hypot(b.x - a.x, b.y - a.y) < 1e-3) continue;
    out.push({
      a,
      b,
      chainId,
      isOpenStart: !closed && i === 0,
      isOpenEnd: !closed && i === segCount - 1,
    });
  }
}

function extractBoundarySegments(elements: CanvasElement[]): RawSegment[] {
  const segments: RawSegment[] = [];
  let chainId = 1;

  for (const el of elements) {
    if (segments.length >= MAX_BOUNDARY_SEGMENTS) break;
    if (el.defId === 'draw_fill_region' || el.defId === 'draw_text') continue;

    if (el.defId === 'draw_line') {
      const a = localToWorld(el, el.x1 ?? -40, el.y1 ?? 0);
      const b = localToWorld(el, el.x2 ?? 40, el.y2 ?? 0);
      pushPolylineSegments(segments, [a, b], false, chainId++);
      continue;
    }

    if (el.defId === 'draw_curve') {
      const p1 = localToWorld(el, el.x1 ?? -40, el.y1 ?? 0);
      const p2 = localToWorld(el, el.x2 ?? 40, el.y2 ?? 0);
      const ctrl = localToWorld(el, el.cx ?? 0, el.cy ?? -28);
      const estLen = Math.hypot(ctrl.x - p1.x, ctrl.y - p1.y) + Math.hypot(p2.x - ctrl.x, p2.y - ctrl.y);
      const steps = Math.max(12, Math.min(36, Math.ceil(estLen / 8)));
      const pts: Point[] = [];
      for (let i = 0; i <= steps; i += 1) {
        pts.push(evalQuadBezier(p1, ctrl, p2, i / steps));
      }
      pushPolylineSegments(segments, pts, false, chainId++);
      continue;
    }

    if (el.defId === 'draw_freehand' && Array.isArray(el.points) && el.points.length >= 2) {
      let worldPts = el.points.map((p) => localToWorld(el, p.x, p.y));
      if (worldPts.length > 64) {
        worldPts = simplifyPolylineRdp(worldPts, 0.6);
      }
      pushPolylineSegments(segments, worldPts, false, chainId++);
      continue;
    }

    if (el.defId === 'draw_polygon') {
      const dims = getPolygonElementDimensions(el);
      if (dims.sides === 0) {
        const steps = 64;
        const rx = dims.isEllipse ? dims.w / 2 : dims.r;
        const ry = dims.isEllipse ? dims.h / 2 : dims.r;
        const pts: Point[] = [];
        for (let i = 0; i < steps; i += 1) {
          const theta = (i / steps) * Math.PI * 2;
          pts.push(localToWorld(el, Math.cos(theta) * rx, Math.sin(theta) * ry));
        }
        pushPolylineSegments(segments, pts, true, chainId++);
      } else {
        const verts = getPolygonLocalVertices(el).map((v) => localToWorld(el, v.x, v.y));
        pushPolylineSegments(segments, verts, true, chainId++);
      }
      continue;
    }

    if (el.defId === 'draw_rect') {
      const hw = Math.max(4, (el.w || 60) / 2);
      const hh = Math.max(4, (el.h || 40) / 2);
      const pts = [
        localToWorld(el, -hw, -hh),
        localToWorld(el, hw, -hh),
        localToWorld(el, hw, hh),
        localToWorld(el, -hw, hh),
      ];
      pushPolylineSegments(segments, pts, true, chainId++);
      continue;
    }

    if (el.defId === 'draw_circle') {
      const r = Math.max(3, el.r || 24);
      const steps = 64;
      const pts: Point[] = [];
      for (let i = 0; i < steps; i += 1) {
        const theta = (i / steps) * Math.PI * 2;
        pts.push(localToWorld(el, Math.cos(theta) * r, Math.sin(theta) * r));
      }
      pushPolylineSegments(segments, pts, true, chainId++);
    }
  }

  return segments;
}

function addGapBridges(segments: RawSegment[], gapTolerance: number): Array<{ a: Point; b: Point }> {
  const result: Array<{ a: Point; b: Point }> = segments.map((s) => ({ a: s.a, b: s.b }));
  if (gapTolerance <= 0) return result;

  const openEndpoints: OpenEndpoint[] = [];
  for (let i = 0; i < segments.length; i += 1) {
    const s = segments[i];
    if (s.isOpenStart) {
      openEndpoints.push({ pt: s.a, chainId: s.chainId, segIdx: i, isEnd: false });
    }
    if (s.isOpenEnd) {
      openEndpoints.push({ pt: s.b, chainId: s.chainId, segIdx: i, isEnd: true });
    }
  }

  // 統計每條 chain 的段數，避免單條直線自己頭尾相連，但允許折線（>=3段）微縫自動閉合
  const chainSegCounts = new Map<number, number>();
  for (const s of segments) {
    chainSegCounts.set(s.chainId, (chainSegCounts.get(s.chainId) || 0) + 1);
  }

  const bridgedSet = new Set<number>();

  // 1. 開放端點對開放端點的微縫彌合
  for (let i = 0; i < openEndpoints.length; i += 1) {
    const epA = openEndpoints[i];
    let bestJ = -1;
    let bestDist = gapTolerance;
    for (let j = i + 1; j < openEndpoints.length; j += 1) {
      const epB = openEndpoints[j];
      if (epA.chainId === epB.chainId && (chainSegCounts.get(epA.chainId) || 0) < 3) continue;
      const d = Math.hypot(epA.pt.x - epB.pt.x, epA.pt.y - epB.pt.y);
      if (d <= bestDist) {
        bestDist = d;
        bestJ = j;
      }
    }
    if (bestJ >= 0) {
      if (bestDist > 1e-4) {
        result.push({ a: epA.pt, b: openEndpoints[bestJ].pt });
      }
      bridgedSet.add(i);
      bridgedSet.add(bestJ);
    }
  }

  // 2. 開放端點對他條線段中段的 T 型接點微縫彌合
  for (let i = 0; i < openEndpoints.length; i += 1) {
    if (bridgedSet.has(i)) continue;
    const ep = openEndpoints[i];
    let bestPt: Point | null = null;
    let bestDist = gapTolerance;
    for (let sIdx = 0; sIdx < segments.length; sIdx += 1) {
      const seg = segments[sIdx];
      if (sIdx === ep.segIdx) continue;
      if (seg.chainId === ep.chainId && Math.abs(sIdx - ep.segIdx) <= 1) continue;
      const minX = Math.min(seg.a.x, seg.b.x) - gapTolerance;
      const maxX = Math.max(seg.a.x, seg.b.x) + gapTolerance;
      const minY = Math.min(seg.a.y, seg.b.y) - gapTolerance;
      const maxY = Math.max(seg.a.y, seg.b.y) + gapTolerance;
      if (ep.pt.x < minX || ep.pt.x > maxX || ep.pt.y < minY || ep.pt.y > maxY) continue;
      const proj = pointToSegmentClosest(ep.pt, seg.a, seg.b);
      if (proj.dist <= bestDist) {
        bestDist = proj.dist;
        bestPt = proj.pt;
      }
    }
    if (bestPt && bestDist > 1e-4) {
      result.push({ a: ep.pt, b: bestPt });
    }
  }

  return result;
}

function recordSegmentIntersections(
  segA: { a: Point; b: Point },
  segB: { a: Point; b: Point },
  splitsA: number[],
  splitsB: number[]
): void {
  const rx = segA.b.x - segA.a.x;
  const ry = segA.b.y - segA.a.y;
  const sx = segB.b.x - segB.a.x;
  const sy = segB.b.y - segB.a.y;
  const rxs = rx * sy - ry * sx;
  const qpx = segB.a.x - segA.a.x;
  const qpy = segB.a.y - segA.a.y;
  const qpxr = qpx * ry - qpy * rx;

  const rLenSq = rx * rx + ry * ry;
  const sLenSq = sx * sx + sy * sy;
  if (rLenSq < 1e-9 || sLenSq < 1e-9) return;

  if (Math.abs(rxs) < 1e-7 * Math.sqrt(rLenSq * sLenSq)) {
    // 平行或共線：若共線重疊，互相把對方的端點投影作為切分點
    const perpDist = Math.abs(qpxr) / Math.sqrt(rLenSq);
    if (perpDist > 0.08) return;
    const t0 = ((segB.a.x - segA.a.x) * rx + (segB.a.y - segA.a.y) * ry) / rLenSq;
    const t1 = ((segB.b.x - segA.a.x) * rx + (segB.b.y - segA.a.y) * ry) / rLenSq;
    if (t0 > PARAM_EPS && t0 < 1 - PARAM_EPS) splitsA.push(t0);
    if (t1 > PARAM_EPS && t1 < 1 - PARAM_EPS) splitsA.push(t1);

    const u0 = ((segA.a.x - segB.a.x) * sx + (segA.a.y - segB.a.y) * sy) / sLenSq;
    const u1 = ((segA.b.x - segB.a.x) * sx + (segA.b.y - segB.a.y) * sy) / sLenSq;
    if (u0 > PARAM_EPS && u0 < 1 - PARAM_EPS) splitsB.push(u0);
    if (u1 > PARAM_EPS && u1 < 1 - PARAM_EPS) splitsB.push(u1);
    return;
  }

  const t = (qpx * sy - qpy * sx) / rxs;
  const u = qpxr / rxs;

  if (t >= -PARAM_EPS && t <= 1 + PARAM_EPS && u >= -PARAM_EPS && u <= 1 + PARAM_EPS) {
    const ct = Math.max(0, Math.min(1, t));
    const cu = Math.max(0, Math.min(1, u));
    if (ct > PARAM_EPS && ct < 1 - PARAM_EPS) splitsA.push(ct);
    if (cu > PARAM_EPS && cu < 1 - PARAM_EPS) splitsB.push(cu);
  }
}

function cleanCollinearVertices(pts: Point[]): Point[] {
  if (pts.length <= 3) return pts;
  const out: Point[] = [];
  const n = pts.length;
  for (let i = 0; i < n; i += 1) {
    const prev = pts[(i - 1 + n) % n];
    const curr = pts[i];
    const next = pts[(i + 1) % n];
    const v1x = curr.x - prev.x;
    const v1y = curr.y - prev.y;
    const v2x = next.x - curr.x;
    const v2y = next.y - curr.y;
    const l1 = Math.hypot(v1x, v1y);
    const l2 = Math.hypot(v2x, v2y);
    if (l1 < 1e-4 || l2 < 1e-4) continue;
    const cross = Math.abs(v1x * v2y - v1y * v2x) / (l1 * l2);
    const dot = (v1x * v2x + v1y * v2y) / (l1 * l2);
    // 僅移除幾乎共線且同向的中間點，保留尖角與折返點
    if (cross < 1e-3 && dot > 0.999) continue;
    out.push(curr);
  }
  return out.length >= 3 ? out : pts;
}

function getContourBounds(pts: Point[]): WorldBounds {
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
  return { minX, minY, maxX, maxY };
}

function isPointOnPolygonEdge(pt: Point, poly: Point[], eps = 0.05): boolean {
  for (let i = 0; i < poly.length; i += 1) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    if (pointToSegmentClosest(pt, a, b).dist <= eps) return true;
  }
  return false;
}

function findInteriorProbePoint(poly: Point[]): Point {
  const b = getContourBounds(poly);
  const center = { x: (b.minX + b.maxX) * 0.5, y: (b.minY + b.maxY) * 0.5 };
  if (pointInPolygon(center, poly) && !isPointOnPolygonEdge(center, poly)) {
    return center;
  }
  // 回退：找一條邊中點往內側微移或取任一頂點
  for (let i = 0; i < poly.length; i += 1) {
    const a = poly[i];
    const c = poly[(i + 1) % poly.length];
    const mx = (a.x + c.x) * 0.5;
    const my = (a.y + c.y) * 0.5;
    const dx = c.x - a.x;
    const dy = c.y - a.y;
    const len = Math.hypot(dx, dy);
    if (len < 1e-3) continue;
    const nx = -dy / len;
    const ny = dx / len;
    for (const sign of [1, -1]) {
      const probe = { x: mx + nx * sign * 0.25, y: my + ny * sign * 0.25 };
      if (pointInPolygon(probe, poly) && !isPointOnPolygonEdge(probe, poly)) {
        return probe;
      }
    }
  }
  return poly[0];
}

/**
 * 純向量平面分割封閉區域偵測（Planar Arrangement + Half-Edge Face Tracing）：
 * - 支援多線／曲線／手繪線／多邊形／圓形／橢圓交錯圍成的任意封閉區域
 * - 內建微小端點容差（預設 2px）自動彌合手繪微縫
 * - 自動辨識並挖空內部孤島洞口（evenodd 複合輪廓）
 */
export function findEnclosedRegionAtPoint(
  clickPt: Point,
  elements: CanvasElement[],
  options?: { gapTolerance?: number }
): DetectedFillRegion | null {
  const gapTolerance = options?.gapTolerance ?? DEFAULT_GAP_TOLERANCE;
  const rawSegs = extractBoundarySegments(elements);
  if (rawSegs.length < 3) return null;

  const baseSegments = addGapBridges(rawSegs, gapTolerance);
  const n = baseSegments.length;
  const aabbs = baseSegments.map((s) => ({
    minX: Math.min(s.a.x, s.b.x) - 1e-3,
    maxX: Math.max(s.a.x, s.b.x) + 1e-3,
    minY: Math.min(s.a.y, s.b.y) - 1e-3,
    maxY: Math.max(s.a.y, s.b.y) + 1e-3,
  }));

  const splitParams: number[][] = Array.from({ length: n }, () => [0, 1]);

  for (let i = 0; i < n; i += 1) {
    const bi = aabbs[i];
    for (let j = i + 1; j < n; j += 1) {
      const bj = aabbs[j];
      if (bi.maxX < bj.minX || bj.maxX < bi.minX || bi.maxY < bj.minY || bj.maxY < bi.minY) {
        continue;
      }
      recordSegmentIntersections(baseSegments[i], baseSegments[j], splitParams[i], splitParams[j]);
    }
  }

  // 空間雜湊合併相近頂點
  const vertices: Point[] = [];
  const cellSize = 0.5;
  const grid = new Map<string, number[]>();

  const getOrAddVertex = (pt: Point): number => {
    const gx = Math.floor(pt.x / cellSize);
    const gy = Math.floor(pt.y / cellSize);
    for (let dx = -1; dx <= 1; dx += 1) {
      for (let dy = -1; dy <= 1; dy += 1) {
        const key = `${gx + dx},${gy + dy}`;
        const bucket = grid.get(key);
        if (!bucket) continue;
        for (const vid of bucket) {
          const v = vertices[vid];
          if (Math.hypot(v.x - pt.x, v.y - pt.y) <= VERTEX_MERGE_EPS) {
            return vid;
          }
        }
      }
    }
    const id = vertices.length;
    vertices.push({ x: pt.x, y: pt.y });
    const key = `${gx},${gy}`;
    const bucket = grid.get(key);
    if (bucket) bucket.push(id);
    else grid.set(key, [id]);
    return id;
  };

  // 建立無向邊集合
  const edgeKeySet = new Set<string>();
  const adjacency: Set<number>[] = [];

  const ensureAdj = (v: number) => {
    while (adjacency.length <= v) adjacency.push(new Set());
  };

  for (let i = 0; i < n; i += 1) {
    const seg = baseSegments[i];
    const params = splitParams[i].sort((a, b) => a - b);
    const uniqueParams: number[] = [params[0]];
    for (let k = 1; k < params.length; k += 1) {
      if (params[k] - uniqueParams[uniqueParams.length - 1] > PARAM_EPS) {
        uniqueParams.push(params[k]);
      }
    }
    for (let k = 0; k < uniqueParams.length - 1; k += 1) {
      const t0 = uniqueParams[k];
      const t1 = uniqueParams[k + 1];
      const p0 = {
        x: seg.a.x + (seg.b.x - seg.a.x) * t0,
        y: seg.a.y + (seg.b.y - seg.a.y) * t0,
      };
      const p1 = {
        x: seg.a.x + (seg.b.x - seg.a.x) * t1,
        y: seg.a.y + (seg.b.y - seg.a.y) * t1,
      };
      const u = getOrAddVertex(p0);
      const v = getOrAddVertex(p1);
      if (u === v) continue;
      const eKey = u < v ? `${u},${v}` : `${v},${u}`;
      if (edgeKeySet.has(eKey)) continue;
      edgeKeySet.add(eKey);
      ensureAdj(Math.max(u, v));
      adjacency[u].add(v);
      adjacency[v].add(u);
    }
  }

  // 迭代剪除所有懸空死端（degree <= 1）
  const queue: number[] = [];
  for (let v = 0; v < adjacency.length; v += 1) {
    if (adjacency[v].size === 1) queue.push(v);
  }
  while (queue.length > 0) {
    const v = queue.pop()!;
    if (adjacency[v].size !== 1) continue;
    const [nb] = adjacency[v];
    adjacency[v].delete(nb);
    adjacency[nb].delete(v);
    if (adjacency[nb].size === 1) {
      queue.push(nb);
    }
  }

  // 計算連通分量 ID
  const compOf = new Int32Array(adjacency.length).fill(-1);
  let compCount = 0;
  for (let v = 0; v < adjacency.length; v += 1) {
    if (adjacency[v].size === 0 || compOf[v] !== -1) continue;
    const cid = compCount++;
    const stack = [v];
    compOf[v] = cid;
    while (stack.length > 0) {
      const cur = stack.pop()!;
      for (const nb of adjacency[cur]) {
        if (compOf[nb] === -1) {
          compOf[nb] = cid;
          stack.push(nb);
        }
      }
    }
  }

  // 建立有向半邊並依每個頂點的出邊角度遞增排序
  interface HalfEdge {
    id: number;
    from: number;
    to: number;
    angle: number;
    twinId: number;
  }

  const halfEdges: HalfEdge[] = [];
  const outgoing: number[][] = Array.from({ length: adjacency.length }, () => []);

  for (let u = 0; u < adjacency.length; u += 1) {
    for (const v of adjacency[u]) {
      if (u >= v) continue;
      const id1 = halfEdges.length;
      const id2 = id1 + 1;
      const a1 = Math.atan2(vertices[v].y - vertices[u].y, vertices[v].x - vertices[u].x);
      const a2 = Math.atan2(vertices[u].y - vertices[v].y, vertices[u].x - vertices[v].x);
      halfEdges.push({ id: id1, from: u, to: v, angle: a1, twinId: id2 });
      halfEdges.push({ id: id2, from: v, to: u, angle: a2, twinId: id1 });
      outgoing[u].push(id1);
      outgoing[v].push(id2);
    }
  }

  if (halfEdges.length === 0) return null;

  const halfPosInOutgoing = new Int32Array(halfEdges.length);
  for (let u = 0; u < outgoing.length; u += 1) {
    const list = outgoing[u];
    list.sort((a, b) => halfEdges[a].angle - halfEdges[b].angle);
    for (let idx = 0; idx < list.length; idx += 1) {
      halfPosInOutgoing[list[idx]] = idx;
    }
  }

  // 追蹤所有半邊循環（面）
  interface TracedFace {
    points: Point[];
    signedArea: number;
    compId: number;
    bounds: WorldBounds;
  }

  const visited = new Uint8Array(halfEdges.length);
  const positiveFaces: TracedFace[] = [];
  const negativeCycles: TracedFace[] = [];

  for (let startId = 0; startId < halfEdges.length; startId += 1) {
    if (visited[startId]) continue;
    const cyclePts: Point[] = [];
    let curr = startId;
    let steps = 0;
    const maxSteps = halfEdges.length + 2;
    let valid = true;

    while (!visited[curr]) {
      visited[curr] = 1;
      const he = halfEdges[curr];
      cyclePts.push(vertices[he.from]);
      const destOut = outgoing[he.to];
      const deg = destOut.length;
      if (deg === 0) {
        valid = false;
        break;
      }
      const twinPos = halfPosInOutgoing[he.twinId];
      curr = destOut[(twinPos - 1 + deg) % deg];
      steps += 1;
      if (steps > maxSteps) {
        valid = false;
        break;
      }
    }

    if (!valid || curr !== startId || cyclePts.length < 3) continue;

    const area = computePolygonSignedArea(cyclePts);
    if (Math.abs(area) < MIN_FACE_AREA) continue;

    const face: TracedFace = {
      points: cyclePts,
      signedArea: area,
      compId: compOf[halfEdges[startId].from],
      bounds: getContourBounds(cyclePts),
    };

    if (area > 0) positiveFaces.push(face);
    else negativeCycles.push(face);
  }

  // 尋找包含 clickPt 且面積最小的正面積封閉面
  let bestFace: TracedFace | null = null;
  for (const face of positiveFaces) {
    const b = face.bounds;
    if (clickPt.x < b.minX || clickPt.x > b.maxX || clickPt.y < b.minY || clickPt.y > b.maxY) {
      continue;
    }
    if (!pointInPolygon(clickPt, face.points)) continue;
    if (!bestFace || face.signedArea < bestFace.signedArea) {
      bestFace = face;
    }
  }

  if (!bestFace) return null;

  // 偵測位於 bestFace 內部的獨立孤島外輪廓（洞口），搭配 evenodd 精準挖空
  const candidateHoles: Array<{ face: TracedFace; probe: Point }> = [];
  for (const neg of negativeCycles) {
    if (neg.compId === bestFace.compId) continue;
    const nb = neg.bounds;
    const fb = bestFace.bounds;
    if (nb.minX < fb.minX - 0.1 || nb.maxX > fb.maxX + 0.1 || nb.minY < fb.minY - 0.1 || nb.maxY > fb.maxY + 0.1) {
      continue;
    }
    if (Math.abs(neg.signedArea) >= bestFace.signedArea) continue;
    // 若 clickPt 本身落在這個孤島內部，代表這不是洞口（不應扣掉點擊處）
    if (pointInPolygon(clickPt, neg.points)) continue;
    const probe = findInteriorProbePoint(neg.points);
    if (!pointInPolygon(probe, bestFace.points)) continue;
    candidateHoles.push({ face: neg, probe });
  }

  // 僅保留最外層洞口（排除巢狀在另一個洞口內部的子孤島）
  const topLevelHoles: Point[][] = [];
  for (let i = 0; i < candidateHoles.length; i += 1) {
    const hole = candidateHoles[i];
    let nested = false;
    for (let j = 0; j < candidateHoles.length; j += 1) {
      if (i === j) continue;
      const other = candidateHoles[j];
      if (Math.abs(other.face.signedArea) <= Math.abs(hole.face.signedArea)) continue;
      if (pointInPolygon(hole.probe, other.face.points)) {
        nested = true;
        break;
      }
    }
    if (!nested) {
      topLevelHoles.push(cleanCollinearVertices(hole.face.points));
    }
  }

  const outerRing = cleanCollinearVertices(bestFace.points);
  const bounds = getContourBounds(outerRing);
  const cx = (bounds.minX + bounds.maxX) * 0.5;
  const cy = (bounds.minY + bounds.maxY) * 0.5;

  const toLocal = (ring: Point[]): Point[] =>
    ring.map((p) => ({
      x: Math.round((p.x - cx) * 100) / 100,
      y: Math.round((p.y - cy) * 100) / 100,
    }));

  const contours: Point[][] = [toLocal(outerRing), ...topLevelHoles.map(toLocal)];

  let netArea = Math.abs(computePolygonSignedArea(outerRing));
  for (const hole of topLevelHoles) {
    netArea -= Math.abs(computePolygonSignedArea(hole));
  }

  return {
    x: Math.round(cx * 100) / 100,
    y: Math.round(cy * 100) / 100,
    contours,
    area: Math.max(MIN_FACE_AREA, netArea),
    bounds,
  };
}

/** 檢查既有填色面是否與新偵測區域為同一個封閉幾何（避免於同區域重複疊加多層填色塊） */
export function isSameFillRegionGeometry(
  existing: CanvasElement,
  detected: DetectedFillRegion
): boolean {
  if (existing.defId !== 'draw_fill_region' || existing.locked) return false;
  if (!Array.isArray(existing.fillContours) || existing.fillContours.length === 0) return false;
  if (Math.abs(existing.angle || 0) > 0.1 || existing.flipX || existing.flipY) return false;
  if (Math.abs((existing.scale ?? 1) - 1) > 0.01) return false;
  if (existing.fillContours.length !== detected.contours.length) return false;
  if (Math.hypot(existing.x - detected.x, existing.y - detected.y) > 2.5) return false;

  const worldOuter = existing.fillContours[0].map((p) => ({
    x: existing.x + p.x,
    y: existing.y + p.y,
  }));
  const eb = getContourBounds(worldOuter);
  const db = detected.bounds;
  if (
    Math.abs(eb.minX - db.minX) > 2.5 ||
    Math.abs(eb.maxX - db.maxX) > 2.5 ||
    Math.abs(eb.minY - db.minY) > 2.5 ||
    Math.abs(eb.maxY - db.maxY) > 2.5
  ) {
    return false;
  }

  const existArea = Math.abs(computePolygonSignedArea(worldOuter));
  const detOuterArea = Math.abs(computePolygonSignedArea(detected.contours[0]));
  const diffRatio = Math.abs(existArea - detOuterArea) / Math.max(1, detOuterArea);
  return diffRatio <= 0.03;
}

/** 將局部輪廓點列轉為 SVG path `d` 字串 */
export function buildFillContoursPathD(contours?: Point[][]): string {
  if (!Array.isArray(contours) || contours.length === 0) {
    return 'M -24 -18 L 24 -18 L 24 18 L -24 18 Z';
  }
  const parts: string[] = [];
  for (const ring of contours) {
    if (!Array.isArray(ring) || ring.length < 3) continue;
    const cmds = ring.map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`);
    parts.push(`${cmds.join(' ')} Z`);
  }
  return parts.length > 0 ? parts.join(' ') : 'M -24 -18 L 24 -18 L 24 18 L -24 18 Z';
}

function sanitizeIdFragment(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9_-]/g, '_');
}

/**
 * 渲染封閉區域填色面物件的自包含向量 SVG：
 * - 嚴格依輪廓 path 搭配 evenodd 裁切，絕不超出封閉邊界，亦不繪製額外外框線（避免與管線重疊）
 * - diagonal（45°斜線）與 crosshatch（45°與-45°交叉網格）使用 SVG <pattern> 搭配 1.1px 細線，
 *   任意縮放皆保持銳利向量線條，且畫布／出圖區／SVG／PNG／PDF／自訂圖塊共用一致渲染
 */
export function renderFillRegionSvg(
  el: Partial<CanvasElement> | null | undefined,
  isThumb = false
): string {
  const d = buildFillContoursPathD(el?.fillContours);
  const col = (el?.strokeColor || '#dc2626').trim();
  const pattern = normalizeFillPattern(el?.fillPattern);
  const spacing = clampFillSpacing(el?.fillSpacing ?? FILL_SPACING_DEFAULT);
  const opacity = clampFillOpacity(el?.fillOpacity ?? FILL_OPACITY_DEFAULT);
  const opStr = opacity.toFixed(2);

  if (pattern === 'solid') {
    return `<path d="${d}" fill="${col}" fill-opacity="${opStr}" fill-rule="evenodd" stroke="none" />`;
  }

  const safeId = sanitizeIdFragment(el?.id || 'preview');
  const colKey = sanitizeIdFragment(col);
  const spKey = String(spacing).replace('.', '_');
  const opKey = String(Math.round(opacity * 100));
  const patId = `gascad-hatch-${isThumb ? 't' : 'c'}-${safeId}-${pattern}-${spKey}-${colKey}-${opKey}`;

  const sStr = spacing.toFixed(2);
  const halfStr = (spacing * 0.5).toFixed(2);
  const extStr = (spacing + 1).toFixed(2);
  const swStr = FILL_HATCH_STROKE_WIDTH.toFixed(1);

  const hatchLines =
    pattern === 'crosshatch'
      ? `<line x1="${halfStr}" y1="-1" x2="${halfStr}" y2="${extStr}" stroke="${col}" stroke-width="${swStr}" stroke-opacity="${opStr}" />
         <line x1="-1" y1="${halfStr}" x2="${extStr}" y2="${halfStr}" stroke="${col}" stroke-width="${swStr}" stroke-opacity="${opStr}" />`
      : `<line x1="${halfStr}" y1="-1" x2="${halfStr}" y2="${extStr}" stroke="${col}" stroke-width="${swStr}" stroke-opacity="${opStr}" />`;

  return `
    <defs>
      <pattern id="${patId}" width="${sStr}" height="${sStr}" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
        ${hatchLines}
      </pattern>
    </defs>
    <path d="${d}" fill="transparent" fill-rule="evenodd" stroke="none" />
    <path d="${d}" fill="url(#${patId})" fill-rule="evenodd" stroke="none" />
  `;
}
