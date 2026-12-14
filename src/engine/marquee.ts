import { getDefById } from '../data/blocks';
import type { BlockAttributesConfig, CustomBlockRecord, ScaleContext } from '../types/block';
import type { CanvasElement, Point, WorldBounds } from '../types/element';
import type { MarqueeMode } from '../types/interaction';
import { getElementConnectionWorldPoints } from './connectionTopology';
import { evalQuadBezier, getElementWorldBounds, localToWorld } from './geometry';
import { getPolygonLocalVertices } from './polygon';
import { pointInPolygon } from './regionFiller';
import { getPipeHalfPx } from './scale';

export interface MarqueeRect {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  mode: MarqueeMode;
}

export function buildMarqueeRect(start: Point, current: Point): MarqueeRect {
  const mode: MarqueeMode = current.x >= start.x ? 'WINDOW' : 'CROSSING';
  return {
    minX: Math.min(start.x, current.x),
    minY: Math.min(start.y, current.y),
    maxX: Math.max(start.x, current.x),
    maxY: Math.max(start.y, current.y),
    mode,
  };
}

function pointInBox(p: Point, box: WorldBounds): boolean {
  return p.x >= box.minX && p.x <= box.maxX && p.y >= box.minY && p.y <= box.maxY;
}

function segmentsIntersect(a: Point, b: Point, c: Point, d: Point): boolean {
  const ccw = (p1: Point, p2: Point, p3: Point) =>
    (p3.y - p1.y) * (p2.x - p1.x) > (p2.y - p1.y) * (p3.x - p1.x);
  return ccw(a, c, d) !== ccw(b, c, d) && ccw(a, b, c) !== ccw(a, b, d);
}

function segmentIntersectsBox(p1: Point, p2: Point, box: WorldBounds): boolean {
  if (pointInBox(p1, box) || pointInBox(p2, box)) return true;
  const tl: Point = { x: box.minX, y: box.minY };
  const tr: Point = { x: box.maxX, y: box.minY };
  const br: Point = { x: box.maxX, y: box.maxY };
  const bl: Point = { x: box.minX, y: box.maxY };
  return (
    segmentsIntersect(p1, p2, tl, tr) ||
    segmentsIntersect(p1, p2, tr, br) ||
    segmentsIntersect(p1, p2, br, bl) ||
    segmentsIntersect(p1, p2, bl, tl)
  );
}

export function selectElementsByMarquee(
  elements: CanvasElement[],
  marquee: MarqueeRect,
  scaleCtx: ScaleContext,
  customBlocks: CustomBlockRecord[] = []
): string[] {
  const box: WorldBounds = {
    minX: marquee.minX,
    minY: marquee.minY,
    maxX: marquee.maxX,
    maxY: marquee.maxY,
  };

  const hits: string[] = [];

  for (const el of elements) {
    const def = getDefById(el.defId, customBlocks);
    const eb = getElementWorldBounds(el, scaleCtx, customBlocks);

    if (marquee.mode === 'WINDOW') {
      // AutoCAD 藍框窗選（左往右）：完全包覆於選框內才選取
      const contained =
        eb.minX >= box.minX && eb.maxX <= box.maxX && eb.minY >= box.minY && eb.maxY <= box.maxY;
      if (contained) hits.push(el.id);
    } else {
      // AutoCAD 綠框交錯框選（右往左）：邊界相交即選取（斜線、曲線、多邊形與直管做精準線段相交判定）
      const boxesOverlap =
        eb.minX <= box.maxX && eb.maxX >= box.minX && eb.minY <= box.maxY && eb.maxY >= box.minY;
      if (!boxesOverlap) continue;

      if (el.defId === 'draw_line') {
        const p1 = localToWorld(el, el.x1 ?? -40, el.y1 ?? 0);
        const p2 = localToWorld(el, el.x2 ?? 40, el.y2 ?? 0);
        if (segmentIntersectsBox(p1, p2, box)) hits.push(el.id);
      } else if (el.defId === 'draw_curve') {
        const p1 = localToWorld(el, el.x1 ?? -40, el.y1 ?? 0);
        const p2 = localToWorld(el, el.x2 ?? 40, el.y2 ?? 0);
        const ctrl = localToWorld(el, el.cx ?? 0, el.cy ?? -28);
        const steps = 16;
        let prev = p1;
        let touched = false;
        for (let i = 1; i <= steps; i += 1) {
          const cur = evalQuadBezier(p1, ctrl, p2, i / steps);
          if (segmentIntersectsBox(prev, cur, box)) {
            touched = true;
            break;
          }
          prev = cur;
        }
        if (touched) hits.push(el.id);
      } else if (el.defId === 'draw_polygon') {
        const verts = getPolygonLocalVertices(el);
        if (verts.length >= 3) {
          const worldVerts = verts.map((v) => localToWorld(el, v.x, v.y));
          let touched = false;
          for (let i = 0; i < worldVerts.length; i += 1) {
            const a = worldVerts[i];
            const b = worldVerts[(i + 1) % worldVerts.length];
            if (segmentIntersectsBox(a, b, box)) {
              touched = true;
              break;
            }
          }
          if (touched) hits.push(el.id);
        } else {
          hits.push(el.id);
        }
      } else if (el.defId === 'draw_fill_region' && Array.isArray(el.fillContours) && el.fillContours.length > 0) {
        const outer = el.fillContours[0].map((v) => localToWorld(el, v.x, v.y));
        const holes = el.fillContours.slice(1).map((ring) => ring.map((v) => localToWorld(el, v.x, v.y)));
        let touched = false;
        // 1. 任一輪廓邊段與選框相交或落於選框內
        for (const ring of [outer, ...holes]) {
          for (let i = 0; i < ring.length; i += 1) {
            if (segmentIntersectsBox(ring[i], ring[(i + 1) % ring.length], box)) {
              touched = true;
              break;
            }
          }
          if (touched) break;
        }
        // 2. 選框中心落在填色區域內（且不在洞口內）
        if (!touched) {
          const boxCenter = { x: (box.minX + box.maxX) * 0.5, y: (box.minY + box.maxY) * 0.5 };
          if (pointInPolygon(boxCenter, outer) && !holes.some((h) => pointInPolygon(boxCenter, h))) {
            touched = true;
          }
        }
        if (touched) hits.push(el.id);
      } else if (def?.isScalablePipe) {
        const half = getPipeHalfPx(el, false, scaleCtx);
        const p1 = localToWorld(el, -half, 0);
        const p2 = localToWorld(el, half, 0);
        if (segmentIntersectsBox(p1, p2, box)) hits.push(el.id);
      } else if (def?.isFrame) {
        // 交錯框選時，除非圖框外框邊線與選框相交，避免誤把背景圖框整張框進來
        const tl: Point = { x: eb.minX, y: eb.minY };
        const tr: Point = { x: eb.maxX, y: eb.minY };
        const br: Point = { x: eb.maxX, y: eb.maxY };
        const bl: Point = { x: eb.minX, y: eb.maxY };
        if (
          segmentIntersectsBox(tl, tr, box) ||
          segmentIntersectsBox(tr, br, box) ||
          segmentIntersectsBox(br, bl, box) ||
          segmentIntersectsBox(bl, tl, box)
        ) {
          hits.push(el.id);
        }
      } else {
        hits.push(el.id);
      }
    }
  }

  return hits;
}

/**
 * 不規則套索多邊形選取（Freehand Lasso Selection）：
 * - 將軌跡首尾自動連成閉合多邊形，以 Ray-Casting（pointInPolygon）檢查物件中心點、
 *   對外接續點或關鍵端點是否落於套索多邊形內部，避免誤選旁邊擦邊的無關管線。
 * - 背景圖框（isFrame）需四個角點皆被完整包覆才選取，防止在圖框內圈選時誤選整張圖框。
 */
export function selectElementsByLasso(
  elements: CanvasElement[],
  lassoPoints: Point[],
  scaleCtx: ScaleContext,
  customBlocks: CustomBlockRecord[] = [],
  blockMetadata: Record<string, BlockAttributesConfig> = {}
): string[] {
  if (lassoPoints.length < 3) return [];

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of lassoPoints) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }

  const hits: string[] = [];

  for (const el of elements) {
    const def = getDefById(el.defId, customBlocks);
    const eb = getElementWorldBounds(el, scaleCtx, customBlocks);
    if (eb.maxX < minX || eb.minX > maxX || eb.maxY < minY || eb.minY > maxY) {
      continue;
    }

    if (def?.isFrame) {
      const corners: Point[] = [
        { x: eb.minX, y: eb.minY },
        { x: eb.maxX, y: eb.minY },
        { x: eb.maxX, y: eb.maxY },
        { x: eb.minX, y: eb.maxY },
      ];
      if (corners.every((c) => pointInPolygon(c, lassoPoints))) {
        hits.push(el.id);
      }
      continue;
    }

    const candidatePts: Point[] = [
      { x: (eb.minX + eb.maxX) * 0.5, y: (eb.minY + eb.maxY) * 0.5 },
      { x: el.x, y: el.y },
    ];

    const cps = getElementConnectionWorldPoints(el, def, scaleCtx, blockMetadata);
    for (const cp of cps) {
      candidatePts.push({ x: cp.x, y: cp.y });
    }

    if (el.defId === 'draw_line') {
      candidatePts.push(localToWorld(el, el.x1 ?? -40, el.y1 ?? 0));
      candidatePts.push(localToWorld(el, el.x2 ?? 40, el.y2 ?? 0));
    } else if (el.defId === 'draw_curve') {
      const p1 = localToWorld(el, el.x1 ?? -40, el.y1 ?? 0);
      const p2 = localToWorld(el, el.x2 ?? 40, el.y2 ?? 0);
      const ctrl = localToWorld(el, el.cx ?? 0, el.cy ?? -28);
      candidatePts.push(p1, p2, evalQuadBezier(p1, ctrl, p2, 0.5));
    } else if (el.defId === 'draw_polygon') {
      const verts = getPolygonLocalVertices(el);
      for (const v of verts) {
        candidatePts.push(localToWorld(el, v.x, v.y));
      }
    } else if (
      el.defId === 'draw_fill_region' &&
      Array.isArray(el.fillContours) &&
      el.fillContours.length > 0
    ) {
      for (const v of el.fillContours[0]) {
        candidatePts.push(localToWorld(el, v.x, v.y));
      }
    } else if (def?.isScalablePipe) {
      const half = getPipeHalfPx(el, false, scaleCtx);
      candidatePts.push(localToWorld(el, -half, 0), localToWorld(el, half, 0));
    }

    if (candidatePts.some((pt) => pointInPolygon(pt, lassoPoints))) {
      hits.push(el.id);
    }
  }

  return hits;
}
