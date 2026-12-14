import { getDefById } from '../data/blocks';
import type { BlockAttributesConfig, CustomBlockRecord, ScaleContext } from '../types/block';
import type { CanvasElement, Point } from '../types/element';
import { extractBlockLocalPrimitives } from './blockGeometryExtractor';
import { getElementConnectionWorldPoints, getPipeAxisGeometry } from './connectionTopology';
import {
  getDrawCurveMetrics,
  getDrawLineMetrics,
  getElementWorldBounds,
  getUnionBounds,
  localToWorld,
} from './geometry';
import { sampleQuadBezierWithExtrema } from './lineCutter';
import { getPolygonElementDimensions, getPolygonLocalVertices } from './polygon';
import { getPipeHalfPx } from './scale';

export interface DragIntersectionPoint {
  x: number;
  y: number;
  kind: 'cross' | 'touch';
}

interface GeomSegment {
  a: Point;
  b: Point;
}

interface GeomCircle {
  center: Point;
  radius: number;
}

interface ElementPrimitives {
  segments: GeomSegment[];
  circles: GeomCircle[];
  points: Point[];
}

function boxesOverlap(
  a: { minX: number; minY: number; maxX: number; maxY: number },
  b: { minX: number; minY: number; maxX: number; maxY: number },
  pad: number
): boolean {
  return (
    a.minX - pad <= b.maxX &&
    a.maxX + pad >= b.minX &&
    a.minY - pad <= b.maxY &&
    a.maxY + pad >= b.minY
  );
}

function pointToSegmentDistance(p: Point, a: Point, b: Point): { dist: number; proj: Point } {
  const abx = b.x - a.x;
  const aby = b.y - a.y;
  const lenSq = abx * abx + aby * aby;
  if (lenSq < 1e-9) {
    return { dist: Math.hypot(p.x - a.x, p.y - a.y), proj: a };
  }
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * abx + (p.y - a.y) * aby) / lenSq));
  const proj = { x: a.x + t * abx, y: a.y + t * aby };
  return { dist: Math.hypot(p.x - proj.x, p.y - proj.y), proj };
}

function extractElementPrimitives(
  el: CanvasElement,
  scaleCtx: ScaleContext,
  customBlocks: CustomBlockRecord[],
  blockMetadata: Record<string, BlockAttributesConfig>
): ElementPrimitives | null {
  const def = getDefById(el.defId, customBlocks);
  // 排除背景大圖框與純文字標示，避免在圖框內拖曳產生雜訊交點
  if (!def || def.isFrame || el.defId === 'draw_text') return null;

  const segments: GeomSegment[] = [];
  const circles: GeomCircle[] = [];
  const points: Point[] = [];

  if (el.defId === 'draw_line') {
    const m = getDrawLineMetrics(el);
    segments.push({ a: m.p1, b: m.p2 });
    points.push(m.p1, m.p2);
    return { segments, circles, points };
  }

  if (el.defId === 'draw_curve') {
    const m = getDrawCurveMetrics(el);
    const steps = Math.max(16, Math.min(48, Math.ceil(m.arcLengthPx / 8)));
    const pts = sampleQuadBezierWithExtrema(m.p1, m.ctrl, m.p2, steps);
    for (let i = 0; i < pts.length - 1; i += 1) {
      segments.push({ a: pts[i], b: pts[i + 1] });
    }
    points.push(m.p1, m.p2);
    return { segments, circles, points };
  }

  if (el.defId === 'draw_freehand' && Array.isArray(el.points) && el.points.length >= 2) {
    const worldPts = el.points.map((p) => localToWorld(el, p.x, p.y));
    for (let i = 0; i < worldPts.length - 1; i += 1) {
      segments.push({ a: worldPts[i], b: worldPts[i + 1] });
    }
    points.push(worldPts[0], worldPts[worldPts.length - 1]);
    return { segments, circles, points };
  }

  if (el.defId === 'draw_polygon' || el.defId === 'draw_rect' || el.defId === 'draw_circle') {
    const dims = getPolygonElementDimensions(el);
    if (dims.sides === 0) {
      circles.push({ center: { x: el.x, y: el.y }, radius: dims.r });
    } else {
      const verts = getPolygonLocalVertices(el).map((p) => localToWorld(el, p.x, p.y));
      for (let i = 0; i < verts.length; i += 1) {
        segments.push({ a: verts[i], b: verts[(i + 1) % verts.length] });
        points.push(verts[i]);
      }
    }
    return { segments, circles, points };
  }

  if (def.isScalablePipe) {
    const half = getPipeHalfPx(el, false, scaleCtx);
    const p1 = localToWorld(el, -half, 0);
    const p2 = localToWorld(el, half, 0);
    segments.push({ a: p1, b: p2 });
    points.push(p1, p2);
    for (const cp of getElementConnectionWorldPoints(el, def, scaleCtx, blockMetadata)) {
      points.push({ x: cp.x, y: cp.y });
    }
    return { segments, circles, points };
  }

  const pipeGeom = getPipeAxisGeometry(el, def, scaleCtx, blockMetadata);
  if (pipeGeom) {
    const p1 = localToWorld(el, pipeGeom.scaledLocalA.x, pipeGeom.scaledLocalA.y);
    const p2 = localToWorld(el, pipeGeom.scaledLocalB.x, pipeGeom.scaledLocalB.y);
    segments.push({ a: p1, b: p2 });
    points.push(p1, p2);
    for (const cp of getElementConnectionWorldPoints(el, def, scaleCtx, blockMetadata)) {
      points.push({ x: cp.x, y: cp.y });
    }
    return { segments, circles, points };
  }

  // 一般內建圖塊與自訂圖塊：優先提取內部真實線段與圓周幾何（避免用外接矩形誤判凹陷接續點相交）
  const localPrims = extractBlockLocalPrimitives(def, scaleCtx);
  for (const s of localPrims.segments) {
    segments.push({
      a: localToWorld(el, s.a.x, s.a.y),
      b: localToWorld(el, s.b.x, s.b.y),
    });
  }
  const elScale = el.scale || 1;
  for (const c of localPrims.circles) {
    circles.push({
      center: localToWorld(el, c.center.x, c.center.y),
      radius: c.radius * elScale,
    });
  }
  if (segments.length === 0 && circles.length === 0) {
    const b = getElementWorldBounds(el, scaleCtx, customBlocks, blockMetadata);
    const c0: Point = { x: b.minX, y: b.minY };
    const c1: Point = { x: b.maxX, y: b.minY };
    const c2: Point = { x: b.maxX, y: b.maxY };
    const c3: Point = { x: b.minX, y: b.maxY };
    segments.push({ a: c0, b: c1 }, { a: c1, b: c2 }, { a: c2, b: c3 }, { a: c3, b: c0 });
  }
  for (const cp of getElementConnectionWorldPoints(el, def, scaleCtx, blockMetadata)) {
    points.push({ x: cp.x, y: cp.y });
  }
  return { segments, circles, points };
}

function intersectSegments(
  s1: GeomSegment,
  s2: GeomSegment,
  touchEps: number
): DragIntersectionPoint[] {
  const { a: p1, b: p2 } = s1;
  const { a: p3, b: p4 } = s2;

  // 快速線段包圍盒排斥
  if (
    Math.max(p1.x, p2.x) + touchEps < Math.min(p3.x, p4.x) ||
    Math.max(p3.x, p4.x) + touchEps < Math.min(p1.x, p2.x) ||
    Math.max(p1.y, p2.y) + touchEps < Math.min(p3.y, p4.y) ||
    Math.max(p3.y, p4.y) + touchEps < Math.min(p1.y, p2.y)
  ) {
    return [];
  }

  const dx1 = p2.x - p1.x;
  const dy1 = p2.y - p1.y;
  const dx2 = p4.x - p3.x;
  const dy2 = p4.y - p3.y;
  const denom = dx1 * dy2 - dy1 * dx2;

  if (Math.abs(denom) > 1e-6) {
    const t = ((p3.x - p1.x) * dy2 - (p3.y - p1.y) * dx2) / denom;
    const u = ((p3.x - p1.x) * dy1 - (p3.y - p1.y) * dx1) / denom;
    if (t >= -1e-4 && t <= 1 + 1e-4 && u >= -1e-4 && u <= 1 + 1e-4) {
      return [{ x: p1.x + t * dx1, y: p1.y + t * dy1, kind: 'cross' }];
    }
  }

  // 非直接穿叉時檢查端點 T 型接觸或共線貼合（容差 touchEps）
  const touches: DragIntersectionPoint[] = [];
  const checkPtOnSeg = (pt: Point, a: Point, b: Point) => {
    const res = pointToSegmentDistance(pt, a, b);
    if (res.dist <= touchEps) {
      touches.push({ x: res.proj.x, y: res.proj.y, kind: 'touch' });
    }
  };
  checkPtOnSeg(p1, p3, p4);
  checkPtOnSeg(p2, p3, p4);
  checkPtOnSeg(p3, p1, p2);
  checkPtOnSeg(p4, p1, p2);
  return touches;
}

function intersectSegmentCircle(
  seg: GeomSegment,
  circle: GeomCircle,
  touchEps: number
): DragIntersectionPoint[] {
  const { a, b } = seg;
  const { center, radius } = circle;
  if (radius <= 1e-4) return [];

  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const fx = a.x - center.x;
  const fy = a.y - center.y;
  const A = dx * dx + dy * dy;
  if (A < 1e-9) return [];

  const B = 2 * (fx * dx + fy * dy);
  const C = fx * fx + fy * fy - radius * radius;
  const disc = B * B - 4 * A * C;

  const out: DragIntersectionPoint[] = [];
  if (disc >= 0) {
    const sqrtD = Math.sqrt(disc);
    const ts = disc < 1e-6 ? [-B / (2 * A)] : [(-B - sqrtD) / (2 * A), (-B + sqrtD) / (2 * A)];
    for (const t of ts) {
      if (t >= -1e-4 && t <= 1 + 1e-4) {
        const clampedT = Math.max(0, Math.min(1, t));
        out.push({ x: a.x + clampedT * dx, y: a.y + clampedT * dy, kind: 'cross' });
      }
    }
  } else {
    // 檢查線段相切／擦邊接觸（距離圓周 <= touchEps）
    const { dist, proj } = pointToSegmentDistance(center, a, b);
    if (Math.abs(dist - radius) <= touchEps) {
      const vx = proj.x - center.x;
      const vy = proj.y - center.y;
      const vLen = Math.hypot(vx, vy);
      if (vLen > 1e-6) {
        out.push({
          x: center.x + (vx / vLen) * radius,
          y: center.y + (vy / vLen) * radius,
          kind: 'touch',
        });
      }
    }
  }
  return out;
}

function intersectCircles(
  c1: GeomCircle,
  c2: GeomCircle,
  touchEps: number
): DragIntersectionPoint[] {
  const dx = c2.center.x - c1.center.x;
  const dy = c2.center.y - c1.center.y;
  const d = Math.hypot(dx, dy);
  if (d < 1e-6) return [];

  const sumR = c1.radius + c2.radius;
  const diffR = Math.abs(c1.radius - c2.radius);

  // 兩圓相離超過容差或內含超過容差
  if (d > sumR + touchEps || d < diffR - touchEps) return [];

  // 外切或內切接觸
  if (Math.abs(d - sumR) <= touchEps || Math.abs(d - diffR) <= touchEps) {
    const sign = d < c1.radius ? (c1.radius >= c2.radius ? 1 : -1) : 1;
    const ux = dx / d;
    const uy = dy / d;
    return [
      {
        x: c1.center.x + sign * ux * c1.radius,
        y: c1.center.y + sign * uy * c1.radius,
        kind: 'touch',
      },
    ];
  }

  const a = (c1.radius * c1.radius - c2.radius * c2.radius + d * d) / (2 * d);
  const hSq = Math.max(0, c1.radius * c1.radius - a * a);
  const h = Math.sqrt(hSq);
  const mx = c1.center.x + (a * dx) / d;
  const my = c1.center.y + (a * dy) / d;

  if (h < 1e-4) {
    return [{ x: mx, y: my, kind: 'touch' }];
  }
  const rx = (-dy * h) / d;
  const ry = (dx * h) / d;
  return [
    { x: mx + rx, y: my + ry, kind: 'cross' },
    { x: mx - rx, y: my - ry, kind: 'cross' },
  ];
}

/**
 * 即時偵測拖曳中物件與畫布上其他未選取物件（管線、幾何線段／圓弧／多邊形、圖塊外框與接續點）的交會與接觸點。
 * 內建寬階段包圍盒過濾、鄰近點去重合併與數量上限保護，確保拖曳維持流暢。
 */
export function computeDragIntersections(
  movingElements: CanvasElement[],
  allElements: CanvasElement[],
  scaleCtx: ScaleContext,
  zoom: number,
  customBlocks: CustomBlockRecord[] = [],
  blockMetadata: Record<string, BlockAttributesConfig> = {},
  maxPoints = 24
): DragIntersectionPoint[] {
  if (movingElements.length === 0 || allElements.length <= movingElements.length) return [];

  const invZoom = 1 / Math.max(0.25, zoom);
  const touchEps = Math.min(3.5, Math.max(1.2, 2.2 * invZoom));
  const dedupEps = Math.max(2.5, 4.5 * invZoom);

  const movingUnion = getUnionBounds(movingElements, scaleCtx, customBlocks, blockMetadata);
  if (!movingUnion) return [];

  const movingIds = new Set(movingElements.map((e) => e.id));
  const movingPrims: ElementPrimitives[] = [];
  for (const el of movingElements) {
    const prim = extractElementPrimitives(el, scaleCtx, customBlocks, blockMetadata);
    if (prim) movingPrims.push(prim);
  }
  if (movingPrims.length === 0) return [];

  const stationaryPrims: ElementPrimitives[] = [];
  for (const el of allElements) {
    if (movingIds.has(el.id)) continue;
    const def = getDefById(el.defId, customBlocks);
    if (!def || def.isFrame || el.defId === 'draw_text') continue;

    const eb = getElementWorldBounds(el, scaleCtx, customBlocks, blockMetadata);
    if (!boxesOverlap(movingUnion, eb, touchEps + 2)) continue;

    const prim = extractElementPrimitives(el, scaleCtx, customBlocks, blockMetadata);
    if (prim) stationaryPrims.push(prim);
  }
  if (stationaryPrims.length === 0) return [];

  const results: DragIntersectionPoint[] = [];
  const pushUnique = (pt: DragIntersectionPoint) => {
    if (!Number.isFinite(pt.x) || !Number.isFinite(pt.y)) return;
    for (const existing of results) {
      if (Math.hypot(existing.x - pt.x, existing.y - pt.y) <= dedupEps) {
        if (pt.kind === 'cross') existing.kind = 'cross';
        return;
      }
    }
    if (results.length < maxPoints) {
      results.push(pt);
    }
  };

  for (const mp of movingPrims) {
    for (const sp of stationaryPrims) {
      // 1. 線段 ↔ 線段
      for (const ms of mp.segments) {
        for (const ss of sp.segments) {
          for (const hit of intersectSegments(ms, ss, touchEps)) {
            pushUnique(hit);
            if (results.length >= maxPoints) return results;
          }
        }
      }

      // 2. 移動線段 ↔ 靜止圓周
      for (const ms of mp.segments) {
        for (const sc of sp.circles) {
          for (const hit of intersectSegmentCircle(ms, sc, touchEps)) {
            pushUnique(hit);
            if (results.length >= maxPoints) return results;
          }
        }
      }

      // 3. 移動圓周 ↔ 靜止線段
      for (const mc of mp.circles) {
        for (const ss of sp.segments) {
          for (const hit of intersectSegmentCircle(ss, mc, touchEps)) {
            pushUnique(hit);
            if (results.length >= maxPoints) return results;
          }
        }
      }

      // 4. 移動圓周 ↔ 靜止圓周
      for (const mc of mp.circles) {
        for (const sc of sp.circles) {
          for (const hit of intersectCircles(mc, sc, touchEps)) {
            pushUnique(hit);
            if (results.length >= maxPoints) return results;
          }
        }
      }

      // 5. 端點／接續點直接接觸
      for (const p1 of mp.points) {
        for (const p2 of sp.points) {
          if (Math.hypot(p1.x - p2.x, p1.y - p2.y) <= touchEps) {
            pushUnique({
              x: (p1.x + p2.x) / 2,
              y: (p1.y + p2.y) / 2,
              kind: 'touch',
            });
            if (results.length >= maxPoints) return results;
          }
        }
      }
    }
  }

  return results;
}

export interface PrimitivesIntersectOptions {
  /** 正在對接的吸附點世界座標（此點周圍極小容差內的端點接觸視為合法連接，不判定為相交） */
  ignoreNearPoint?: Point;
  ignoreRadiusPx?: number;
  touchEps?: number;
}

/**
 * 以兩物件內部「真實線段／圓周幾何圖元」判斷是否發生交叉或重疊（嚴禁使用外接矩形誤判）：
 * - 僅當真實線段／圓周發生交叉（`cross`）且距離正在對接的吸附點超過容差時，才判定為相交碰撞。
 */
export function doElementPrimitivesIntersect(
  elA: CanvasElement,
  elB: CanvasElement,
  scaleCtx: ScaleContext,
  customBlocks: CustomBlockRecord[] = [],
  blockMetadata: Record<string, BlockAttributesConfig> = {},
  options: PrimitivesIntersectOptions = {}
): boolean {
  const touchEps = options.touchEps ?? 0.5;
  const ignorePt = options.ignoreNearPoint;
  const ignoreRadius = options.ignoreRadiusPx ?? 2.5;

  const primA = extractElementPrimitives(elA, scaleCtx, customBlocks, blockMetadata);
  const primB = extractElementPrimitives(elB, scaleCtx, customBlocks, blockMetadata);
  if (!primA || !primB) return false;

  const isIgnoredContact = (hit: DragIntersectionPoint): boolean => {
    if (hit.kind === 'touch' && !ignorePt) return false;
    if (ignorePt && Math.hypot(hit.x - ignorePt.x, hit.y - ignorePt.y) <= ignoreRadius) {
      return true;
    }
    return hit.kind === 'touch';
  };

  for (const sa of primA.segments) {
    for (const sb of primB.segments) {
      for (const hit of intersectSegments(sa, sb, touchEps)) {
        if (!isIgnoredContact(hit)) return true;
      }
    }
    for (const cb of primB.circles) {
      for (const hit of intersectSegmentCircle(sa, cb, touchEps)) {
        if (!isIgnoredContact(hit)) return true;
      }
    }
  }

  for (const ca of primA.circles) {
    for (const sb of primB.segments) {
      for (const hit of intersectSegmentCircle(sb, ca, touchEps)) {
        if (!isIgnoredContact(hit)) return true;
      }
    }
    for (const cb of primB.circles) {
      for (const hit of intersectCircles(ca, cb, touchEps)) {
        if (!isIgnoredContact(hit)) return true;
      }
    }
  }

  return false;
}
