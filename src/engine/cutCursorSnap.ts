import type { DeviceMode, DeviceSnapProfile } from '../constants/deviceProfiles';
import { getDefById } from '../data/blocks';
import type { BlockAttributesConfig, CustomBlockRecord, ScaleContext } from '../types/block';
import type { CanvasElement, Point, SnapNode } from '../types/element';
import {
  getDrawCurveMetrics,
  getDrawLineMetrics,
  getElementScale,
  getElementWorldBounds,
  localToWorld,
} from './geometry';
import { findGridSnapPoint, type GridSnapConfig } from './gridSnap';
import {
  intersectCircleWithCutLine,
  intersectSegmentWithCutLine,
  sampleQuadBezierWithExtrema,
} from './lineCutter';
import { findNearbyAndSnapNode } from './nodes';
import { getPolygonElementDimensions, getPolygonLocalVertices } from './polygon';

/** iPhone／行動觸控模式切割游標防手指遮擋之固定 Y 軸向上偏移量（螢幕像素 px） */
export const CUT_MOBILE_TOUCH_OFFSET_Y = 45;

/**
 * 計算拉線切割工具（Knife Tool）的螢幕空間原始座標：
 * - 僅於 mobile 模式且輸入來源為 touch 時，固定向上偏移 45px（screenY - 45）避免指腹遮擋
 * - 電腦桌面模式（desktop）或非觸控輸入（滑鼠／觸控筆）維持 0px 偏移，緊跟指標尖端
 * - 起點（pointerdown）、拖曳（pointermove）與放開（pointerup）皆共用同一偏移公式，確保 100% 重合無跳動
 */
export function applyCutTouchScreenOffset(
  rawScreen: Point,
  options: {
    deviceMode: DeviceMode;
    pointerType: string;
    rectWidth?: number;
    rectHeight?: number;
  }
): Point {
  const offsetY =
    options.deviceMode === 'mobile' && options.pointerType === 'touch'
      ? CUT_MOBILE_TOUCH_OFFSET_Y
      : 0;
  const x =
    typeof options.rectWidth === 'number' && options.rectWidth > 16
      ? Math.max(8, Math.min(options.rectWidth - 8, rawScreen.x))
      : rawScreen.x;
  const shiftedY = rawScreen.y - offsetY;
  const y =
    typeof options.rectHeight === 'number' && options.rectHeight > 16
      ? Math.max(8, Math.min(options.rectHeight - 8, shiftedY))
      : shiftedY;
  return { x, y };
}

export type CutSnapKind =
  | 'endpoint'
  | 'midpoint'
  | 'connection'
  | 'intersection'
  | 'nearest'
  | 'grid';

export interface CutCursorSnapResult {
  /** 吸附後世界座標（未吸附時保持 rawWorld） */
  point: Point;
  /** 是否成功吸附任一目標 */
  snapped: boolean;
  /** 吸附目標類型 */
  kind: CutSnapKind | null;
  /** 精簡中文類型標籤（供切割工具列與視覺提示使用） */
  label: string;
  /** 游標附近亮起提示的鄰近節點（端點／中點／接續點） */
  nearbyNodes: SnapNode[];
  /** 若命中既有物件節點，回傳該節點 */
  snapNode: SnapNode | null;
}

interface NearbySegment {
  elId: string;
  segIdx: number;
  segCount: number;
  closed: boolean;
  a: Point;
  b: Point;
}

interface NearbyCircle {
  elId: string;
  center: Point;
  radius: number;
}

const SNAP_KIND_LABELS: Record<CutSnapKind, string> = {
  endpoint: '端點',
  midpoint: '中點',
  connection: '接續點',
  intersection: '交點',
  nearest: '線上',
  grid: '網點',
};

function pointInExpandedBox(
  pt: Point,
  minX: number,
  minY: number,
  maxX: number,
  maxY: number,
  pad: number
): boolean {
  return (
    pt.x >= minX - pad &&
    pt.x <= maxX + pad &&
    pt.y >= minY - pad &&
    pt.y <= maxY + pad
  );
}

function closestPointOnSegment(pt: Point, a: Point, b: Point): { point: Point; dist: number } {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq <= 1e-10) {
    return { point: a, dist: Math.hypot(pt.x - a.x, pt.y - a.y) };
  }
  const t = Math.max(0, Math.min(1, ((pt.x - a.x) * dx + (pt.y - a.y) * dy) / lenSq));
  const px = a.x + t * dx;
  const py = a.y + t * dy;
  return { point: { x: px, y: py }, dist: Math.hypot(pt.x - px, pt.y - py) };
}

function closestPointOnCircle(
  pt: Point,
  center: Point,
  radius: number
): { point: Point; dist: number } | null {
  if (radius <= 1e-6) return null;
  const dx = pt.x - center.x;
  const dy = pt.y - center.y;
  const d = Math.hypot(dx, dy);
  if (d <= 1e-6) return null;
  const px = center.x + (dx / d) * radius;
  const py = center.y + (dy / d) * radius;
  return { point: { x: px, y: py }, dist: Math.abs(d - radius) };
}

function intersectTwoCircles(
  c1: Point,
  r1: number,
  c2: Point,
  r2: number
): Point[] {
  const dx = c2.x - c1.x;
  const dy = c2.y - c1.y;
  const d = Math.hypot(dx, dy);
  if (d <= 1e-6 || d > r1 + r2 + 1e-4 || d < Math.abs(r1 - r2) - 1e-4) {
    return [];
  }
  const a = (r1 * r1 - r2 * r2 + d * d) / (2 * d);
  const hSq = Math.max(0, r1 * r1 - a * a);
  const h = Math.sqrt(hSq);
  const mx = c1.x + (a * dx) / d;
  const my = c1.y + (a * dy) / d;
  if (h <= 1e-4) {
    return [{ x: mx, y: my }];
  }
  const rx = (-dy * h) / d;
  const ry = (dx * h) / d;
  return [
    { x: mx + rx, y: my + ry },
    { x: mx - rx, y: my - ry },
  ];
}

function areAdjacentSegments(s1: NearbySegment, s2: NearbySegment): boolean {
  if (s1.elId !== s2.elId) return false;
  const diff = Math.abs(s1.segIdx - s2.segIdx);
  if (diff <= 1) return true;
  if (s1.closed && s1.segCount >= 3 && diff === s1.segCount - 1) return true;
  return false;
}

/** 收集游標附近（擴大包圍盒內）之幾何線段與圓周原語，供交點與線上最近點磁吸使用 */
function collectNearbyGeometryPrimitives(
  rawWorld: Point,
  elements: CanvasElement[],
  searchRadius: number,
  scaleCtx: ScaleContext,
  customBlocks: CustomBlockRecord[],
  blockMetadata: Record<string, BlockAttributesConfig>
): { segments: NearbySegment[]; circles: NearbyCircle[] } {
  const segments: NearbySegment[] = [];
  const circles: NearbyCircle[] = [];

  const pushSegmentIfNear = (
    elId: string,
    segIdx: number,
    segCount: number,
    closed: boolean,
    a: Point,
    b: Point
  ) => {
    const minX = Math.min(a.x, b.x);
    const maxX = Math.max(a.x, b.x);
    const minY = Math.min(a.y, b.y);
    const maxY = Math.max(a.y, b.y);
    if (!pointInExpandedBox(rawWorld, minX, minY, maxX, maxY, searchRadius)) return;
    segments.push({ elId, segIdx, segCount, closed, a, b });
  };

  const collectFromElement = (el: CanvasElement, parentEl?: CanvasElement) => {
    const mapPt = (pt: Point): Point => (parentEl ? localToWorld(parentEl, pt.x, pt.y) : pt);

    if (
      !parentEl &&
      el.hasMaterialAttrs === false
    ) {
      const def = getDefById(el.defId, customBlocks);
      if (def?.isCustom && Array.isArray(def.sourceElements) && def.sourceElements.length > 0) {
        const eb = getElementWorldBounds(el, scaleCtx, customBlocks, blockMetadata);
        if (!pointInExpandedBox(rawWorld, eb.minX, eb.minY, eb.maxX, eb.maxY, searchRadius + 4)) {
          return;
        }
        for (const sub of def.sourceElements) {
          collectFromElement(sub, el);
        }
        return;
      }
    }

    if (
      el.defId !== 'draw_line' &&
      el.defId !== 'draw_curve' &&
      el.defId !== 'draw_freehand' &&
      el.defId !== 'draw_polygon' &&
      el.defId !== 'draw_rect' &&
      el.defId !== 'draw_circle'
    ) {
      return;
    }

    if (!parentEl) {
      const eb = getElementWorldBounds(el, scaleCtx, customBlocks, blockMetadata);
      if (!pointInExpandedBox(rawWorld, eb.minX, eb.minY, eb.maxX, eb.maxY, searchRadius + 4)) {
        return;
      }
    }

    const ownerId = parentEl ? parentEl.id : el.id;

    if (el.defId === 'draw_line') {
      const m = getDrawLineMetrics(el);
      pushSegmentIfNear(ownerId, 0, 1, false, mapPt(m.p1), mapPt(m.p2));
      return;
    }

    if (el.defId === 'draw_curve') {
      const m = getDrawCurveMetrics(el);
      const steps = Math.max(20, Math.min(80, Math.ceil(m.arcLengthPx / 5)));
      const pts = sampleQuadBezierWithExtrema(m.p1, m.ctrl, m.p2, steps);
      const count = pts.length - 1;
      for (let i = 0; i < count; i += 1) {
        pushSegmentIfNear(ownerId, i, count, false, mapPt(pts[i]), mapPt(pts[i + 1]));
      }
      return;
    }

    if (el.defId === 'draw_freehand' && Array.isArray(el.points) && el.points.length >= 2) {
      const worldPts = el.points.map((p) => mapPt(localToWorld(el, p.x, p.y)));
      const count = worldPts.length - 1;
      for (let i = 0; i < count; i += 1) {
        pushSegmentIfNear(ownerId, i, count, false, worldPts[i], worldPts[i + 1]);
      }
      return;
    }

    if (el.defId === 'draw_polygon' || el.defId === 'draw_rect' || el.defId === 'draw_circle') {
      const dims = getPolygonElementDimensions(el);
      if (dims.sides === 0) {
        if (dims.isEllipse) {
          const rx = dims.w / 2;
          const ry = dims.h / 2;
          const steps = 36;
          const pts: Point[] = [];
          for (let i = 0; i < steps; i += 1) {
            const rad = (i * 2 * Math.PI) / steps;
            pts.push(mapPt(localToWorld(el, Math.cos(rad) * rx, Math.sin(rad) * ry)));
          }
          for (let i = 0; i < steps; i += 1) {
            pushSegmentIfNear(ownerId, i, steps, true, pts[i], pts[(i + 1) % steps]);
          }
        } else {
          const center = mapPt({ x: el.x, y: el.y });
          const radius = dims.r * (parentEl ? getElementScale(parentEl) : 1);
          const dCenter = Math.hypot(rawWorld.x - center.x, rawWorld.y - center.y);
          if (Math.abs(dCenter - radius) <= searchRadius + 4) {
            circles.push({ elId: ownerId, center, radius });
          }
        }
      } else {
        const worldVerts = getPolygonLocalVertices(el).map((p) => mapPt(localToWorld(el, p.x, p.y)));
        const n = worldVerts.length;
        for (let i = 0; i < n; i += 1) {
          pushSegmentIfNear(ownerId, i, n, true, worldVerts[i], worldVerts[(i + 1) % n]);
        }
      }
    }
  };

  for (const el of elements) {
    collectFromElement(el);
  }

  return { segments, circles };
}

/**
 * 拉線切割工具（方式 B）專用全套游標磁吸解析器：
 * - 輸入獨立的「原始游標世界座標（rawWorld）」，輸出「吸附後座標（Snapped）」與目標類型，確保微滑不黏滯
 * - 嚴格權重順序：
 *   1. 端點／多邊形頂點／接續點 ＞ 中點（復用畫布既有 findNearbyAndSnapNode）
 *   2. 線段／幾何交點（線↔線、線↔圓、圓↔圓）
 *   3. 線上最近點（線段／圓周／曲線／折線上）
 *   4. 背景網點（復用畫布既有 findGridSnapPoint）
 */
export function resolveCutCursorSnap(
  rawWorld: Point,
  elements: CanvasElement[],
  options: {
    zoom: number;
    snapEnabled: boolean;
    scaleCtx: ScaleContext;
    gridCfg: GridSnapConfig;
    customBlocks?: CustomBlockRecord[];
    blockMetadata?: Record<string, BlockAttributesConfig>;
    /** 依目前偵測裝置（mobile / desktop）注入對應磁吸半徑設定 */
    snapProfile?: Partial<DeviceSnapProfile>;
    /** 略過線上最近點（供畫線／測量工具使用嚴格三層級：端點 ＞ 交點 ＞ 網格交點） */
    skipNearest?: boolean;
  }
): CutCursorSnapResult {
  const {
    zoom,
    skipNearest = false,
    snapEnabled,
    scaleCtx,
    gridCfg,
    customBlocks = [],
    blockMetadata = {},
    snapProfile,
  } = options;
  const safeZoom = Math.max(0.2, zoom);
  const nodeSnapPx = snapProfile?.cutNodeSnapRadiusPx ?? 18;
  const intersectionSnapPx = snapProfile?.cutIntersectionSnapRadiusPx ?? 18;
  const nearestSnapPx = snapProfile?.cutNearestSnapRadiusPx ?? 12;
  const showRadiusPx = snapProfile?.nearbyShowRadiusPx ?? 96;
  const midpointPenaltyPx = snapProfile?.midpointTiePenaltyPx ?? 2.5;

  const nodeSnapRadius = nodeSnapPx / safeZoom;
  const intersectionSnapRadius = intersectionSnapPx / safeZoom;
  const nearestSnapRadius = nearestSnapPx / safeZoom;
  const midpointTiePenalty = midpointPenaltyPx / safeZoom;

  // 1. 呼叫畫布既有節點磁吸引擎（端點／頂點／中點／接續點）
  const nodeRes = findNearbyAndSnapNode(
    rawWorld,
    elements,
    zoom,
    snapEnabled,
    scaleCtx,
    customBlocks,
    new Set(),
    blockMetadata,
    { snapRadiusPx: nodeSnapPx, showRadiusPx }
  );

  if (snapEnabled) {
    let bestNode: SnapNode | null = null;
    let bestNodeScore = Infinity;
    for (const n of nodeRes.nearby) {
      const d = Math.hypot(n.x - rawWorld.x, n.y - rawWorld.y);
      if (d >= nodeSnapRadius) continue;
      const score = d + (n.kind === 'midpoint' ? midpointTiePenalty : 0);
      if (score < bestNodeScore) {
        bestNodeScore = score;
        bestNode = n;
      }
    }
    const chosenNode = bestNode ?? nodeRes.snap;
    if (chosenNode) {
      const kind: CutSnapKind = chosenNode.kind;
      return {
        point: { x: chosenNode.x, y: chosenNode.y },
        snapped: true,
        kind,
        label: SNAP_KIND_LABELS[kind],
        nearbyNodes: nodeRes.nearby,
        snapNode: chosenNode,
      };
    }

    // 2. 線段／多邊形邊／圓周／折線交點磁吸
    const { segments, circles } = collectNearbyGeometryPrimitives(
      rawWorld,
      elements,
      Math.max(intersectionSnapRadius, nearestSnapRadius),
      scaleCtx,
      customBlocks,
      blockMetadata
    );

    let bestIntersection: Point | null = null;
    let bestInterDist = intersectionSnapRadius;

    // 2a. 線段 ↔ 線段交點
    for (let i = 0; i < segments.length; i += 1) {
      const s1 = segments[i];
      for (let j = i + 1; j < segments.length; j += 1) {
        const s2 = segments[j];
        if (areAdjacentSegments(s1, s2)) continue;
        const hit = intersectSegmentWithCutLine(s1.a, s1.b, s2.a, s2.b);
        if (!hit) continue;
        const d = Math.hypot(hit.point.x - rawWorld.x, hit.point.y - rawWorld.y);
        if (d < bestInterDist) {
          bestInterDist = d;
          bestIntersection = hit.point;
        }
      }
    }

    // 2b. 線段 ↔ 圓周交點
    for (const seg of segments) {
      for (const cir of circles) {
        if (seg.elId === cir.elId) continue;
        const hits = intersectCircleWithCutLine(seg.a, seg.b, cir.center, cir.radius);
        for (const h of hits) {
          const d = Math.hypot(h.point.x - rawWorld.x, h.point.y - rawWorld.y);
          if (d < bestInterDist) {
            bestInterDist = d;
            bestIntersection = h.point;
          }
        }
      }
    }

    // 2c. 圓周 ↔ 圓周交點
    for (let i = 0; i < circles.length; i += 1) {
      for (let j = i + 1; j < circles.length; j += 1) {
        const hits = intersectTwoCircles(
          circles[i].center,
          circles[i].radius,
          circles[j].center,
          circles[j].radius
        );
        for (const pt of hits) {
          const d = Math.hypot(pt.x - rawWorld.x, pt.y - rawWorld.y);
          if (d < bestInterDist) {
            bestInterDist = d;
            bestIntersection = pt;
          }
        }
      }
    }

    if (bestIntersection) {
      return {
        point: bestIntersection,
        snapped: true,
        kind: 'intersection',
        label: SNAP_KIND_LABELS.intersection,
        nearbyNodes: nodeRes.nearby,
        snapNode: null,
      };
    }

    // 3. 線上最近點（線段／多邊形邊／曲線／折線／圓周）
    if (!skipNearest) {
      let bestNearest: Point | null = null;
      let bestNearestDist = nearestSnapRadius;

      for (const seg of segments) {
        const res = closestPointOnSegment(rawWorld, seg.a, seg.b);
        if (res.dist < bestNearestDist) {
          bestNearestDist = res.dist;
          bestNearest = res.point;
        }
      }

      for (const cir of circles) {
        const res = closestPointOnCircle(rawWorld, cir.center, cir.radius);
        if (res && res.dist < bestNearestDist) {
          bestNearestDist = res.dist;
          bestNearest = res.point;
        }
      }

      if (bestNearest) {
        return {
          point: bestNearest,
          snapped: true,
          kind: 'nearest',
          label: SNAP_KIND_LABELS.nearest,
          nearbyNodes: nodeRes.nearby,
          snapNode: null,
        };
      }
    }
  }

  // 4. 背景網點磁吸（復用畫布既有 findGridSnapPoint，尊重 showGrid 與目前網格樣式）
  const effectiveGridCfg: GridSnapConfig =
    gridCfg.snapRadiusPx !== undefined || snapProfile?.gridSnapRadiusPx === undefined
      ? gridCfg
      : { ...gridCfg, snapRadiusPx: snapProfile.gridSnapRadiusPx };
  const gridSnap = findGridSnapPoint(rawWorld, effectiveGridCfg);
  if (gridSnap) {
    return {
      point: { x: gridSnap.x, y: gridSnap.y },
      snapped: true,
      kind: 'grid',
      label: SNAP_KIND_LABELS.grid,
      nearbyNodes: nodeRes.nearby,
      snapNode: null,
    };
  }

  return {
    point: rawWorld,
    snapped: false,
    kind: null,
    label: '',
    nearbyNodes: nodeRes.nearby,
    snapNode: null,
  };
}
