import type { ScaleContext } from '../types/block';
import type { CanvasElement, Point } from '../types/element';
import {
  evalQuadBezier,
  getDrawCurveMetrics,
  getDrawLineMetrics,
  localToWorld,
  normalizeReadableLineAngle,
} from './geometry';
import { getPolygonElementDimensions, getPolygonLocalVertices } from './polygon';
import { pxToMeters } from './scale';

const EPS = 1e-8;
const MIN_FRAGMENT_LENGTH_PX = 1.5;
const DEDUP_DIST_PX = 0.75;

/** 僅允許切割幾何線段與多邊形，嚴禁誤切文字標示（draw_text）、圖框與標準零件圖塊 */
const CUTTABLE_GEOMETRY_DEF_IDS = new Set([
  'draw_line',
  'draw_curve',
  'draw_freehand',
  'draw_polygon',
  'draw_rect',
  'draw_circle',
]);

export function isCuttableGeometryElement(el: CanvasElement): boolean {
  if (el.locked) return false;
  return CUTTABLE_GEOMETRY_DEF_IDS.has(el.defId);
}

export interface CutIntersectionPoint {
  x: number;
  y: number;
  elId: string;
}

export interface SegmentIntersection {
  point: Point;
  /** 切割線參數 u ∈ [0, 1] */
  u: number;
  /** 目標線段參數 t ∈ [0, 1] */
  t: number;
}

/** 2D 參數式線段交點計算：切割線 (cutA → cutB) 與目標線段 (segA → segB) */
export function intersectSegmentWithCutLine(
  cutA: Point,
  cutB: Point,
  segA: Point,
  segB: Point
): SegmentIntersection | null {
  const dx = cutB.x - cutA.x;
  const dy = cutB.y - cutA.y;
  const ex = segB.x - segA.x;
  const ey = segB.y - segA.y;
  const denom = dx * ey - dy * ex;
  if (Math.abs(denom) <= EPS) return null;

  const rx = segA.x - cutA.x;
  const ry = segA.y - cutA.y;
  const u = (rx * ey - ry * ex) / denom;
  const t = (rx * dy - ry * dx) / denom;

  if (u < -1e-6 || u > 1 + 1e-6 || t < -1e-6 || t > 1 + 1e-6) {
    return null;
  }

  const clampedT = Math.max(0, Math.min(1, t));
  const clampedU = Math.max(0, Math.min(1, u));
  return {
    point: {
      x: segA.x + clampedT * ex,
      y: segA.y + clampedT * ey,
    },
    u: clampedU,
    t: clampedT,
  };
}

/** 解析直線段 (cutA → cutB) 與圓 (center, radius) 的精準交點 */
export function intersectCircleWithCutLine(
  cutA: Point,
  cutB: Point,
  center: Point,
  radius: number
): Array<{ point: Point; u: number; angleRad: number }> {
  if (radius <= EPS) return [];
  const dx = cutB.x - cutA.x;
  const dy = cutB.y - cutA.y;
  const a = dx * dx + dy * dy;
  if (a <= EPS) return [];

  const fx = cutA.x - center.x;
  const fy = cutA.y - center.y;
  const b = 2 * (fx * dx + fy * dy);
  const c = fx * fx + fy * fy - radius * radius;
  const disc = b * b - 4 * a * c;
  // 相切（disc ≈ 0）不切開圓周
  if (disc <= 1e-4) return [];

  const sqrtDisc = Math.sqrt(disc);
  const roots = [(-b - sqrtDisc) / (2 * a), (-b + sqrtDisc) / (2 * a)];
  const hits: Array<{ point: Point; u: number; angleRad: number }> = [];
  for (const u of roots) {
    if (u < -1e-6 || u > 1 + 1e-6) continue;
    const cu = Math.max(0, Math.min(1, u));
    const px = cutA.x + cu * dx;
    const py = cutA.y + cu * dy;
    let angleRad = Math.atan2(py - center.y, px - center.x);
    if (angleRad < 0) angleRad += Math.PI * 2;
    hits.push({ point: { x: px, y: py }, u: cu, angleRad });
  }
  return hits;
}

function polylineLength(pts: Point[]): number {
  let total = 0;
  for (let i = 1; i < pts.length; i += 1) {
    total += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
  }
  return total;
}

function deduplicatePoints(pts: Point[]): Point[] {
  const out: Point[] = [];
  for (const p of pts) {
    if (!out.some((q) => Math.hypot(q.x - p.x, q.y - p.y) <= DEDUP_DIST_PX)) {
      out.push(p);
    }
  }
  return out;
}

/** 徹底捨棄切割前原物件的舊邊界框、半徑、寬高與控制點殘留欄位 */
function stripLegacyGeometryFields(template: CanvasElement): CanvasElement {
  const next: CanvasElement = { ...template };
  delete next.x1;
  delete next.y1;
  delete next.x2;
  delete next.y2;
  delete next.cx;
  delete next.cy;
  delete next.w;
  delete next.h;
  delete next.r;
  delete next.sides;
  delete next.points;
  delete next.labelLeaderElbow;
  delete next.labelLeaderText;
  return next;
}

/** 遍歷實際保留頂點計算緊貼最小包絡矩形（Tight Bounding Box）與幾何中心 */
export function computeTightBoundsFromPoints(pts: Point[]): {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  centerX: number;
  centerY: number;
} {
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
  return {
    minX,
    minY,
    maxX,
    maxY,
    centerX: (minX + maxX) / 2,
    centerY: (minY + maxY) / 2,
  };
}

/** 取樣二次貝茲曲線並解析納入真實 X/Y 極值點（確保切出弧段的最小包絡矩形零內縮誤差） */
export function sampleQuadBezierWithExtrema(
  p1: Point,
  ctrl: Point,
  p2: Point,
  steps: number
): Point[] {
  const ts: number[] = [];
  for (let i = 0; i <= steps; i += 1) {
    ts.push(i / steps);
  }
  const denomX = p1.x - 2 * ctrl.x + p2.x;
  if (Math.abs(denomX) > 1e-9) {
    const tx = (p1.x - ctrl.x) / denomX;
    if (tx > 1e-6 && tx < 1 - 1e-6) ts.push(tx);
  }
  const denomY = p1.y - 2 * ctrl.y + p2.y;
  if (Math.abs(denomY) > 1e-9) {
    const ty = (p1.y - ctrl.y) / denomY;
    if (ty > 1e-6 && ty < 1 - 1e-6) ts.push(ty);
  }
  ts.sort((a, b) => a - b);

  const sampled: Point[] = [];
  let prevT = -1;
  for (const t of ts) {
    if (t - prevT < 1e-6) continue;
    prevT = t;
    sampled.push(evalQuadBezier(p1, ctrl, p2, t));
  }
  return sampled;
}

function makeLineFragment(
  template: CanvasElement,
  id: string,
  p1: Point,
  p2: Point,
  scaleCtx: ScaleContext,
  detachGroup = false
): CanvasElement {
  const base = stripLegacyGeometryFields(template);
  const bounds = computeTightBoundsFromPoints([p1, p2]);
  const cx = bounds.centerX;
  const cy = bounds.centerY;
  const lenPx = Math.hypot(p2.x - p1.x, p2.y - p1.y);
  const rawDeg = (Math.atan2(p2.y - p1.y, p2.x - p1.x) * 180) / Math.PI;
  return {
    ...base,
    id,
    defId: 'draw_line',
    groupId: detachGroup ? null : base.groupId,
    x: cx,
    y: cy,
    angle: 0,
    flipX: false,
    flipY: false,
    labelAngle: normalizeReadableLineAngle(rawDeg),
    x1: p1.x - cx,
    y1: p1.y - cy,
    x2: p2.x - cx,
    y2: p2.y - cy,
    lengthM: Math.max(0.01, Number(pxToMeters(lenPx, scaleCtx).toFixed(2))),
  };
}

function makePolylineFragment(
  template: CanvasElement,
  id: string,
  worldPts: Point[],
  scaleCtx: ScaleContext,
  detachGroup = false
): CanvasElement {
  if (worldPts.length === 2) {
    return makeLineFragment(template, id, worldPts[0], worldPts[1], scaleCtx, detachGroup);
  }
  const base = stripLegacyGeometryFields(template);
  const bounds = computeTightBoundsFromPoints(worldPts);
  const cx = bounds.centerX;
  const cy = bounds.centerY;
  const tightW = Number((bounds.maxX - bounds.minX).toFixed(2));
  const tightH = Number((bounds.maxY - bounds.minY).toFixed(2));
  const lenPx = polylineLength(worldPts);
  return {
    ...base,
    id,
    defId: 'draw_freehand',
    groupId: detachGroup ? null : base.groupId,
    x: cx,
    y: cy,
    w: tightW,
    h: tightH,
    angle: 0,
    flipX: false,
    flipY: false,
    labelAngle: 0,
    lengthM: Math.max(0.01, Number(pxToMeters(lenPx, scaleCtx).toFixed(2))),
    points: worldPts.map((p) => ({ x: p.x - cx, y: p.y - cy })),
  };
}

/** 將開放折線（手繪／曲線取樣）於與切割線相交之所有精確交點處切開為多段獨立折線 */
function splitOpenPolyline(
  pts: Point[],
  cutA: Point,
  cutB: Point
): { hits: Point[]; segments: Point[][] } {
  if (pts.length < 2) return { hits: [], segments: [] };
  const hits: Point[] = [];
  const segments: Point[][] = [];
  let current: Point[] = [pts[0]];

  for (let i = 0; i < pts.length - 1; i += 1) {
    const a = pts[i];
    const b = pts[i + 1];
    const hit = intersectSegmentWithCutLine(cutA, cutB, a, b);
    if (hit) {
      const distFromStart = Math.hypot(hit.point.x - a.x, hit.point.y - a.y);
      const distFromEnd = Math.hypot(hit.point.x - b.x, hit.point.y - b.y);
      // 略過僅觸及整條折線極端起點或終點的退化點
      const isGlobalStart = i === 0 && distFromStart < MIN_FRAGMENT_LENGTH_PX;
      const isGlobalEnd = i === pts.length - 2 && distFromEnd < MIN_FRAGMENT_LENGTH_PX;
      if (!isGlobalStart && !isGlobalEnd) {
        hits.push(hit.point);
        if (Math.hypot(hit.point.x - current[current.length - 1].x, hit.point.y - current[current.length - 1].y) > 0.2) {
          current.push(hit.point);
        }
        if (current.length >= 2 && polylineLength(current) >= MIN_FRAGMENT_LENGTH_PX) {
          segments.push(current);
        }
        current = [hit.point];
      }
    }
    if (Math.hypot(b.x - current[current.length - 1].x, b.y - current[current.length - 1].y) > 0.2) {
      current.push(b);
    }
  }

  if (current.length >= 2 && polylineLength(current) >= MIN_FRAGMENT_LENGTH_PX) {
    segments.push(current);
  }

  const dedupHits = deduplicatePoints(hits);
  if (dedupHits.length === 0) {
    return { hits: [], segments: [] };
  }
  return { hits: dedupHits, segments };
}

/**
 * 將封閉多邊形／矩形在所有紅色交點處切開為連續獨立區段（方式 B，方案 A）：
 * - 例：一刀橫切矩形（左、右共 2 處交點）→ 切出「上 U 型獨立區段」與「下 U 型獨立區段」
 * - 僅切到 1 條邊（1 處交點）→ 於該交點切開為 1 條開放折線
 */
function splitClosedPolygon(
  worldVerts: Point[],
  cutA: Point,
  cutB: Point
): { hits: Point[]; segments: Point[][] } {
  const n = worldVerts.length;
  if (n < 3) return { hits: [], segments: [] };

  const ring: Array<{ pt: Point; isCut: boolean }> = [];
  const rawHits: Point[] = [];

  for (let i = 0; i < n; i += 1) {
    const v1 = worldVerts[i];
    const v2 = worldVerts[(i + 1) % n];

    // 加入起點頂點（若前一條邊末尾已在該頂點打過切割標記則不重複加入）
    if (
      ring.length === 0 ||
      Math.hypot(ring[ring.length - 1].pt.x - v1.x, ring[ring.length - 1].pt.y - v1.y) > 0.25
    ) {
      ring.push({ pt: v1, isCut: false });
    }

    const hit = intersectSegmentWithCutLine(cutA, cutB, v1, v2);
    if (hit) {
      rawHits.push(hit.point);
      const d1 = Math.hypot(hit.point.x - v1.x, hit.point.y - v1.y);
      const d2 = Math.hypot(hit.point.x - v2.x, hit.point.y - v2.y);
      if (d1 <= 0.5) {
        ring[ring.length - 1].isCut = true;
      } else if (d2 <= 0.5) {
        // 將於下一邊開頭或首點標記
        if (i === n - 1 && ring.length > 0) {
          ring[0].isCut = true;
        } else {
          ring.push({ pt: v2, isCut: true });
        }
      } else {
        ring.push({ pt: hit.point, isCut: true });
      }
    }
  }

  // 若末尾點與首點重合（因交點恰落於 V0），合併標記
  if (
    ring.length > 1 &&
    Math.hypot(ring[ring.length - 1].pt.x - ring[0].pt.x, ring[ring.length - 1].pt.y - ring[0].pt.y) <= 0.5
  ) {
    ring[0].isCut = ring[0].isCut || ring[ring.length - 1].isCut;
    ring.pop();
  }

  const cutIndices: number[] = [];
  for (let i = 0; i < ring.length; i += 1) {
    if (ring[i].isCut) cutIndices.push(i);
  }

  const dedupHits = deduplicatePoints(rawHits);
  if (cutIndices.length === 0 || dedupHits.length === 0) {
    return { hits: [], segments: [] };
  }

  const segments: Point[][] = [];
  const m = ring.length;

  if (cutIndices.length === 1) {
    // 單一交點：自交點繞一圈回到交點成為單一開放折線
    const startIdx = cutIndices[0];
    const pts: Point[] = [];
    for (let step = 0; step <= m; step += 1) {
      pts.push(ring[(startIdx + step) % m].pt);
    }
    if (polylineLength(pts) >= MIN_FRAGMENT_LENGTH_PX) {
      segments.push(pts);
    }
    return { hits: dedupHits, segments };
  }

  // 2 處以上交點：每對相鄰交點間切成 1 個連續獨立區段
  for (let k = 0; k < cutIndices.length; k += 1) {
    const startIdx = cutIndices[k];
    const endIdx = cutIndices[(k + 1) % cutIndices.length];
    const pts: Point[] = [ring[startIdx].pt];
    let idx = startIdx;
    let guard = 0;
    while (idx !== endIdx && guard <= m) {
      idx = (idx + 1) % m;
      pts.push(ring[idx].pt);
      guard += 1;
    }
    if (pts.length >= 2 && polylineLength(pts) >= MIN_FRAGMENT_LENGTH_PX) {
      segments.push(pts);
    }
  }

  return { hits: dedupHits, segments };
}

/** 將圓形於交點角度處切開為獨立平滑弧段折線（強制納入區間內真實軸向極值角，確保最小邊界框精準無內縮） */
function splitCircleAtAngles(center: Point, radius: number, anglesRad: number[]): Point[][] {
  if (anglesRad.length === 0) return [];
  const sorted = [...anglesRad].sort((a, b) => a - b);
  const arcs: Point[][] = [];

  const buildArc = (startRad: number, endRad: number): Point[] => {
    let sweep = endRad - startRad;
    if (sweep <= 0) sweep += Math.PI * 2;
    const arcLen = sweep * radius;
    const steps = Math.max(8, Math.min(96, Math.ceil(arcLen / 4)));
    const sampleAngles: number[] = [];
    for (let i = 0; i <= steps; i += 1) {
      sampleAngles.push(startRad + (sweep * i) / steps);
    }
    // 納入弧段起訖角之間的真實軸向極值角（k * π/2），確保圓弧外切邊界點 100% 精確
    const quarterPi = Math.PI / 2;
    const endUnwrapped = startRad + sweep;
    const firstK = Math.floor(startRad / quarterPi) + 1;
    for (let k = firstK; k * quarterPi < endUnwrapped - 1e-6; k += 1) {
      const a = k * quarterPi;
      if (a > startRad + 1e-6 && a < endUnwrapped - 1e-6) {
        sampleAngles.push(a);
      }
    }
    sampleAngles.sort((a, b) => a - b);

    const pts: Point[] = [];
    let prevAngle = -Infinity;
    for (const a of sampleAngles) {
      if (a - prevAngle < 1e-6) continue;
      prevAngle = a;
      pts.push({ x: center.x + Math.cos(a) * radius, y: center.y + Math.sin(a) * radius });
    }
    return pts;
  };

  if (sorted.length === 1) {
    const pts = buildArc(sorted[0], sorted[0] + Math.PI * 2);
    if (polylineLength(pts) >= MIN_FRAGMENT_LENGTH_PX) arcs.push(pts);
    return arcs;
  }

  for (let i = 0; i < sorted.length; i += 1) {
    const a0 = sorted[i];
    const a1 = sorted[(i + 1) % sorted.length];
    const pts = buildArc(a0, a1);
    if (polylineLength(pts) >= MIN_FRAGMENT_LENGTH_PX) arcs.push(pts);
  }
  return arcs;
}

/** 計算切割線 (cutA → cutB) 與畫布上所有可切割幾何線段／多邊形之即時交點預覽（紅點） */
export function computeCutIntersections(
  elements: CanvasElement[],
  cutA: Point,
  cutB: Point
): CutIntersectionPoint[] {
  if (Math.hypot(cutB.x - cutA.x, cutB.y - cutA.y) < 2) return [];
  const allHits: CutIntersectionPoint[] = [];

  for (const el of elements) {
    if (!isCuttableGeometryElement(el)) continue;

    if (el.defId === 'draw_line') {
      const m = getDrawLineMetrics(el);
      const hit = intersectSegmentWithCutLine(cutA, cutB, m.p1, m.p2);
      if (
        hit &&
        Math.hypot(hit.point.x - m.p1.x, hit.point.y - m.p1.y) >= MIN_FRAGMENT_LENGTH_PX &&
        Math.hypot(hit.point.x - m.p2.x, hit.point.y - m.p2.y) >= MIN_FRAGMENT_LENGTH_PX
      ) {
        allHits.push({ x: hit.point.x, y: hit.point.y, elId: el.id });
      }
      continue;
    }

    if (el.defId === 'draw_freehand' && Array.isArray(el.points) && el.points.length >= 2) {
      const worldPts = el.points.map((p) => localToWorld(el, p.x, p.y));
      const res = splitOpenPolyline(worldPts, cutA, cutB);
      for (const h of res.hits) {
        allHits.push({ x: h.x, y: h.y, elId: el.id });
      }
      continue;
    }

    if (el.defId === 'draw_curve') {
      const m = getDrawCurveMetrics(el);
      const steps = Math.max(28, Math.min(120, Math.ceil(m.arcLengthPx / 3)));
      const sampled = sampleQuadBezierWithExtrema(m.p1, m.ctrl, m.p2, steps);
      const res = splitOpenPolyline(sampled, cutA, cutB);
      for (const h of res.hits) {
        allHits.push({ x: h.x, y: h.y, elId: el.id });
      }
      continue;
    }

    if (el.defId === 'draw_polygon' || el.defId === 'draw_rect' || el.defId === 'draw_circle') {
      const dims = getPolygonElementDimensions(el);
      if (dims.sides === 0) {
        const hits = intersectCircleWithCutLine(cutA, cutB, { x: el.x, y: el.y }, dims.r);
        for (const h of hits) {
          allHits.push({ x: h.point.x, y: h.point.y, elId: el.id });
        }
      } else {
        const worldVerts = getPolygonLocalVertices(el).map((p) => localToWorld(el, p.x, p.y));
        const res = splitClosedPolygon(worldVerts, cutA, cutB);
        for (const h of res.hits) {
          allHits.push({ x: h.x, y: h.y, elId: el.id });
        }
      }
    }
  }

  return allHits;
}

export interface CutLineResult {
  changed: boolean;
  elements: CanvasElement[];
  cutCount: number;
  splitElementCount: number;
}

/**
 * 以拉線切割線 (cutA → cutB) 精準切開所有相交之幾何線段與多邊形：
 * - 完整保留原本的線寬、顏色、虛線與群組屬性
 * - 嚴格跳過文字標示（draw_text）、鎖定物件、圖框與標準零件圖塊
 */
export function cutElementsWithLine(
  elements: CanvasElement[],
  cutA: Point,
  cutB: Point,
  scaleCtx: ScaleContext,
  allocId: () => string
): CutLineResult {
  if (Math.hypot(cutB.x - cutA.x, cutB.y - cutA.y) < 2 || elements.length === 0) {
    return { changed: false, elements, cutCount: 0, splitElementCount: 0 };
  }

  let changed = false;
  let cutCount = 0;
  let splitElementCount = 0;
  const nextElements: CanvasElement[] = [];

  for (const el of elements) {
    if (!isCuttableGeometryElement(el)) {
      nextElements.push(el);
      continue;
    }

    // 1. 直線（draw_line）→ 精準切為 2 條獨立 draw_line
    if (el.defId === 'draw_line') {
      const m = getDrawLineMetrics(el);
      const hit = intersectSegmentWithCutLine(cutA, cutB, m.p1, m.p2);
      if (
        !hit ||
        Math.hypot(hit.point.x - m.p1.x, hit.point.y - m.p1.y) < MIN_FRAGMENT_LENGTH_PX ||
        Math.hypot(hit.point.x - m.p2.x, hit.point.y - m.p2.y) < MIN_FRAGMENT_LENGTH_PX
      ) {
        nextElements.push(el);
        continue;
      }
      changed = true;
      cutCount += 1;
      splitElementCount += 1;
      nextElements.push(makeLineFragment(el, el.id, m.p1, hit.point, scaleCtx, true));
      nextElements.push(makeLineFragment(el, allocId(), hit.point, m.p2, scaleCtx, true));
      continue;
    }

    // 2. 手繪折線（draw_freehand）→ 於交點處切為獨立折線段
    if (el.defId === 'draw_freehand' && Array.isArray(el.points) && el.points.length >= 2) {
      const worldPts = el.points.map((p) => localToWorld(el, p.x, p.y));
      const res = splitOpenPolyline(worldPts, cutA, cutB);
      if (res.hits.length === 0 || res.segments.length === 0) {
        nextElements.push(el);
        continue;
      }
      changed = true;
      cutCount += res.hits.length;
      splitElementCount += 1;
      const detachGroup = res.segments.length > 1;
      res.segments.forEach((seg, idx) => {
        const fragId = idx === 0 ? el.id : allocId();
        nextElements.push(makePolylineFragment(el, fragId, seg, scaleCtx, detachGroup));
      });
      continue;
    }

    // 3. 二次曲線（draw_curve）→ 於交點處切為獨立平滑曲線段
    if (el.defId === 'draw_curve') {
      const m = getDrawCurveMetrics(el);
      const steps = Math.max(28, Math.min(120, Math.ceil(m.arcLengthPx / 3)));
      const sampled = sampleQuadBezierWithExtrema(m.p1, m.ctrl, m.p2, steps);
      const res = splitOpenPolyline(sampled, cutA, cutB);
      if (res.hits.length === 0 || res.segments.length === 0) {
        nextElements.push(el);
        continue;
      }
      changed = true;
      cutCount += res.hits.length;
      splitElementCount += 1;
      const detachGroup = res.segments.length > 1;
      res.segments.forEach((seg, idx) => {
        const fragId = idx === 0 ? el.id : allocId();
        nextElements.push(makePolylineFragment(el, fragId, seg, scaleCtx, detachGroup));
      });
      continue;
    }

    // 4. 多邊形／矩形／圓形（draw_polygon / draw_rect / draw_circle）
    if (el.defId === 'draw_polygon' || el.defId === 'draw_rect' || el.defId === 'draw_circle') {
      const dims = getPolygonElementDimensions(el);

      if (dims.sides === 0) {
        if (dims.isEllipse) {
          const rx = dims.w / 2;
          const ry = dims.h / 2;
          const steps = 64;
          const ellipsePts: Point[] = [];
          for (let i = 0; i < steps; i += 1) {
            const rad = (i * 2 * Math.PI) / steps;
            ellipsePts.push(localToWorld(el, Math.cos(rad) * rx, Math.sin(rad) * ry));
          }
          const res = splitClosedPolygon(ellipsePts, cutA, cutB);
          if (res.hits.length === 0 || res.segments.length === 0) {
            nextElements.push(el);
            continue;
          }
          changed = true;
          cutCount += res.hits.length;
          splitElementCount += 1;
          const detachGroup = res.segments.length > 1;
          res.segments.forEach((seg, idx) => {
            const fragId = idx === 0 ? el.id : allocId();
            nextElements.push(makePolylineFragment(el, fragId, seg, scaleCtx, detachGroup));
          });
          continue;
        }
        const hits = intersectCircleWithCutLine(cutA, cutB, { x: el.x, y: el.y }, dims.r);
        if (hits.length === 0) {
          nextElements.push(el);
          continue;
        }
        const arcs = splitCircleAtAngles(
          { x: el.x, y: el.y },
          dims.r,
          hits.map((h) => h.angleRad)
        );
        if (arcs.length === 0) {
          nextElements.push(el);
          continue;
        }
        changed = true;
        cutCount += hits.length;
        splitElementCount += 1;
        const detachGroup = arcs.length > 1;
        arcs.forEach((arc, idx) => {
          const fragId = idx === 0 ? el.id : allocId();
          nextElements.push(makePolylineFragment(el, fragId, arc, scaleCtx, detachGroup));
        });
        continue;
      }

      const worldVerts = getPolygonLocalVertices(el).map((p) => localToWorld(el, p.x, p.y));
      const res = splitClosedPolygon(worldVerts, cutA, cutB);
      if (res.hits.length === 0 || res.segments.length === 0) {
        nextElements.push(el);
        continue;
      }
      changed = true;
      cutCount += res.hits.length;
      splitElementCount += 1;
      const detachGroup = res.segments.length > 1;
      res.segments.forEach((seg, idx) => {
        const fragId = idx === 0 ? el.id : allocId();
        nextElements.push(makePolylineFragment(el, fragId, seg, scaleCtx, detachGroup));
      });
      continue;
    }

    nextElements.push(el);
  }

  return {
    changed,
    elements: changed ? nextElements : elements,
    cutCount,
    splitElementCount,
  };
}

function closestPointOnSegDist(p: Point, a: Point, b: Point): { point: Point; dist: number; t: number } {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  if (len2 <= EPS) return { point: { ...a }, dist: Math.hypot(p.x - a.x, p.y - a.y), t: 0 };
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2));
  const cx = a.x + t * dx;
  const cy = a.y + t * dy;
  return { point: { x: cx, y: cy }, dist: Math.hypot(p.x - cx, p.y - cy), t };
}

function splitOpenPolylineAtPoint(
  pts: Point[],
  pt: Point,
  tolerancePx: number
): [Point[], Point[]] | null {
  if (pts.length < 2) return null;
  let bestIdx = -1;
  let bestDist = tolerancePx;
  let bestPt: Point | null = null;
  for (let i = 0; i < pts.length - 1; i += 1) {
    const res = closestPointOnSegDist(pt, pts[i], pts[i + 1]);
    if (res.dist < bestDist) {
      bestDist = res.dist;
      bestIdx = i;
      bestPt = res.point;
    }
  }
  if (bestIdx < 0 || !bestPt) return null;
  const partA = [...pts.slice(0, bestIdx + 1), bestPt];
  const partB = [bestPt, ...pts.slice(bestIdx + 1)];
  if (polylineLength(partA) < MIN_FRAGMENT_LENGTH_PX || polylineLength(partB) < MIN_FRAGMENT_LENGTH_PX) {
    return null;
  }
  return [partA, partB];
}

function openClosedLoopAtPoint(
  verts: Point[],
  pt: Point,
  tolerancePx: number
): Point[] | null {
  if (verts.length < 3) return null;
  let bestIdx = -1;
  let bestDist = tolerancePx;
  let bestPt: Point | null = null;
  const n = verts.length;
  for (let i = 0; i < n; i += 1) {
    const res = closestPointOnSegDist(pt, verts[i], verts[(i + 1) % n]);
    if (res.dist < bestDist) {
      bestDist = res.dist;
      bestIdx = i;
      bestPt = res.point;
    }
  }
  if (bestIdx < 0 || !bestPt) return null;
  const out: Point[] = [bestPt];
  for (let k = 1; k <= n; k += 1) {
    out.push(verts[(bestIdx + k) % n]);
  }
  out.push(bestPt);
  return polylineLength(out) >= MIN_FRAGMENT_LENGTH_PX ? out : null;
}

/**
 * 單擊精準切斷（交點或線上最近點）：
 * - 將通過該座標點的所有可切割線段／弧段一分為二（閉合圖形則於該點切開成連續弧段）
 * - 保留原本幾何屬性並重算最小選取邊界框
 */
export function cutElementsAtPoint(
  elements: CanvasElement[],
  pt: Point,
  tolerancePx: number,
  scaleCtx: ScaleContext,
  allocId: () => string
): CutLineResult {
  if (elements.length === 0) {
    return { changed: false, elements, cutCount: 0, splitElementCount: 0 };
  }

  let changed = false;
  let splitElementCount = 0;
  const nextElements: CanvasElement[] = [];

  for (const el of elements) {
    if (!isCuttableGeometryElement(el)) {
      nextElements.push(el);
      continue;
    }

    if (el.defId === 'draw_line') {
      const m = getDrawLineMetrics(el);
      const res = closestPointOnSegDist(pt, m.p1, m.p2);
      if (
        res.dist <= tolerancePx &&
        Math.hypot(res.point.x - m.p1.x, res.point.y - m.p1.y) >= MIN_FRAGMENT_LENGTH_PX &&
        Math.hypot(res.point.x - m.p2.x, res.point.y - m.p2.y) >= MIN_FRAGMENT_LENGTH_PX
      ) {
        changed = true;
        splitElementCount += 1;
        nextElements.push(makeLineFragment(el, el.id, m.p1, res.point, scaleCtx, true));
        nextElements.push(makeLineFragment(el, allocId(), res.point, m.p2, scaleCtx, true));
        continue;
      }
      nextElements.push(el);
      continue;
    }

    if (el.defId === 'draw_freehand' && Array.isArray(el.points) && el.points.length >= 2) {
      const worldPts = el.points.map((p) => localToWorld(el, p.x, p.y));
      const parts = splitOpenPolylineAtPoint(worldPts, pt, tolerancePx);
      if (parts) {
        changed = true;
        splitElementCount += 1;
        nextElements.push(makePolylineFragment(el, el.id, parts[0], scaleCtx, true));
        nextElements.push(makePolylineFragment(el, allocId(), parts[1], scaleCtx, true));
        continue;
      }
      nextElements.push(el);
      continue;
    }

    if (el.defId === 'draw_curve') {
      const m = getDrawCurveMetrics(el);
      const steps = Math.max(28, Math.min(120, Math.ceil(m.arcLengthPx / 3)));
      const sampled = sampleQuadBezierWithExtrema(m.p1, m.ctrl, m.p2, steps);
      const parts = splitOpenPolylineAtPoint(sampled, pt, tolerancePx);
      if (parts) {
        changed = true;
        splitElementCount += 1;
        nextElements.push(makePolylineFragment(el, el.id, parts[0], scaleCtx, true));
        nextElements.push(makePolylineFragment(el, allocId(), parts[1], scaleCtx, true));
        continue;
      }
      nextElements.push(el);
      continue;
    }

    if (el.defId === 'draw_polygon' || el.defId === 'draw_rect' || el.defId === 'draw_circle') {
      const dims = getPolygonElementDimensions(el);
      if (dims.sides === 0) {
        if (dims.isEllipse) {
          const rx = dims.w / 2;
          const ry = dims.h / 2;
          const steps = 64;
          const ellipsePts: Point[] = [];
          for (let i = 0; i < steps; i += 1) {
            const rad = (i * 2 * Math.PI) / steps;
            ellipsePts.push(localToWorld(el, Math.cos(rad) * rx, Math.sin(rad) * ry));
          }
          const opened = openClosedLoopAtPoint(ellipsePts, pt, tolerancePx);
          if (opened) {
            changed = true;
            splitElementCount += 1;
            nextElements.push(makePolylineFragment(el, el.id, opened, scaleCtx, false));
            continue;
          }
        } else {
          const distToCir = Math.abs(Math.hypot(pt.x - el.x, pt.y - el.y) - dims.r);
          if (distToCir <= tolerancePx) {
            let angleRad = Math.atan2(pt.y - el.y, pt.x - el.x);
            if (angleRad < 0) angleRad += Math.PI * 2;
            const arcs = splitCircleAtAngles({ x: el.x, y: el.y }, dims.r, [angleRad]);
            if (arcs.length > 0) {
              changed = true;
              splitElementCount += 1;
              nextElements.push(makePolylineFragment(el, el.id, arcs[0], scaleCtx, false));
              continue;
            }
          }
        }
        nextElements.push(el);
        continue;
      }

      const worldVerts = getPolygonLocalVertices(el).map((p) => localToWorld(el, p.x, p.y));
      const opened = openClosedLoopAtPoint(worldVerts, pt, tolerancePx);
      if (opened) {
        changed = true;
        splitElementCount += 1;
        nextElements.push(makePolylineFragment(el, el.id, opened, scaleCtx, false));
        continue;
      }
      nextElements.push(el);
      continue;
    }

    nextElements.push(el);
  }

  return {
    changed,
    elements: changed ? nextElements : elements,
    cutCount: changed ? 1 : 0,
    splitElementCount,
  };
}
