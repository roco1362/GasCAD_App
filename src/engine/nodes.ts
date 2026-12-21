import { getDefById } from '../data/blocks';
import type {
  BlockAttributesConfig,
  ConnectionGender,
  CustomBlockRecord,
  GuideDirectionAngle,
  ScaleContext,
} from '../types/block';
import type { CanvasElement, Point, SnapNode } from '../types/element';
import {
  areGuideAnglesCompatible,
  isAllowedGuideAngle,
  transformGuideAngle,
} from './connectionGuide';
import {
  areElementGuidesAllValidSixWay,
  getElementConnectionWorldPoints,
  getPipeAxisGeometry,
} from './connectionTopology';
import { areConnectionGendersCompatible } from './connectionPolarity';
import { doElementPrimitivesIntersect } from './dragIntersections';
import { getDrawLineMetrics, localToWorld } from './geometry';
import { getPolygonElementDimensions, getPolygonLocalVertices } from './polygon';
import { getPipeHalfPx } from './scale';

function getPreservedSnapPointNodes(el: CanvasElement): SnapNode[] {
  if (!Array.isArray(el.snapPoints) || el.snapPoints.length === 0) return [];
  const rawNodes: SnapNode[] = [];
  for (const sp of el.snapPoints) {
    if (!sp || typeof sp.id !== 'string' || !Number.isFinite(sp.x) || !Number.isFinite(sp.y)) {
      continue;
    }
    const wp = localToWorld(el, sp.x, sp.y);
    const guideRes = isAllowedGuideAngle(sp.guideAngle)
      ? transformGuideAngle(sp.guideAngle, el)
      : null;
    rawNodes.push({
      x: wp.x,
      y: wp.y,
      kind: 'connection',
      elId: el.id,
      cpId: sp.id,
      ...(sp.gender ? { gender: sp.gender } : {}),
      ...(guideRes ? { guideAngle: guideRes.worldGuide } : {}),
    });
  }
  const allValid = rawNodes.every((n) => n.guideAngle === undefined || n.guideAngle !== null);
  return rawNodes.map((n) => ({ ...n, allGuidesValidSixWay: allValid }));
}

/**
 * 取得單一物件的所有吸附節點：
 * - 基礎繪圖物件（draw_line / draw_curve / draw_rect / draw_circle / draw_polygon / draw_freehand）：保留幾何端點與中點，並優先納入保留之 snapPoints
 * - 繪圖區置入之自訂圖塊群組（hasMaterialAttrs === false 且含 sourceElements）：遞迴掃描所有子圖元端點/中點並納入自製接續點
 * - 貼圖區圖塊（內建與自訂圖塊）：僅回傳使用者自製的 connectionPoints
 */
export function getElementNodes(
  el: CanvasElement,
  scaleCtx: ScaleContext,
  customBlocks: CustomBlockRecord[] = [],
  blockMetadata: Record<string, BlockAttributesConfig> = {}
): SnapNode[] {
  const def = getDefById(el.defId, customBlocks);
  if (!def || def.isFrame) return [];

  const preservedSnapNodes = getPreservedSnapPointNodes(el);

  if (el.defId === 'draw_line') {
    const p1 = localToWorld(el, el.x1 ?? -40, el.y1 ?? 0);
    const p2 = localToWorld(el, el.x2 ?? 40, el.y2 ?? 0);
    return [
      ...preservedSnapNodes,
      { x: p1.x, y: p1.y, kind: 'endpoint', elId: el.id },
      { x: p2.x, y: p2.y, kind: 'endpoint', elId: el.id },
      { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2, kind: 'midpoint', elId: el.id },
    ];
  }

  if (el.defId === 'draw_curve') {
    const p1 = localToWorld(el, el.x1 ?? -40, el.y1 ?? 0);
    const p2 = localToWorld(el, el.x2 ?? 40, el.y2 ?? 0);
    const ctrl = localToWorld(el, el.cx ?? 0, el.cy ?? -28);
    const mid = {
      x: 0.25 * p1.x + 0.5 * ctrl.x + 0.25 * p2.x,
      y: 0.25 * p1.y + 0.5 * ctrl.y + 0.25 * p2.y,
    };
    return [
      ...preservedSnapNodes,
      { x: p1.x, y: p1.y, kind: 'endpoint', elId: el.id },
      { x: p2.x, y: p2.y, kind: 'endpoint', elId: el.id },
      { x: mid.x, y: mid.y, kind: 'midpoint', elId: el.id },
    ];
  }

  if (el.defId === 'draw_polygon') {
    const dims = getPolygonElementDimensions(el);
    if (dims.sides === 0 || dims.sides > 16) {
      const r = dims.r;
      return [
        ...preservedSnapNodes,
        { ...localToWorld(el, 0, 0), kind: 'midpoint', elId: el.id },
        { ...localToWorld(el, r, 0), kind: 'endpoint', elId: el.id },
        { ...localToWorld(el, -r, 0), kind: 'endpoint', elId: el.id },
        { ...localToWorld(el, 0, r), kind: 'endpoint', elId: el.id },
        { ...localToWorld(el, 0, -r), kind: 'endpoint', elId: el.id },
      ];
    }
    const verts = getPolygonLocalVertices(el);
    const out: SnapNode[] = [
      ...preservedSnapNodes,
      ...verts.map((v) => ({
        ...localToWorld(el, v.x, v.y),
        kind: 'endpoint' as const,
        elId: el.id,
      })),
    ];
    out.push({ ...localToWorld(el, 0, 0), kind: 'midpoint', elId: el.id });
    return out;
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
    return [
      ...preservedSnapNodes,
      ...pts.map((p) => ({ ...localToWorld(el, p.lx, p.ly), kind: p.kind, elId: el.id })),
    ];
  }

  if (el.defId === 'draw_circle') {
    const r = el.r || 24;
    return [
      ...preservedSnapNodes,
      { ...localToWorld(el, 0, 0), kind: 'midpoint', elId: el.id },
      { ...localToWorld(el, r, 0), kind: 'endpoint', elId: el.id },
      { ...localToWorld(el, -r, 0), kind: 'endpoint', elId: el.id },
      { ...localToWorld(el, 0, r), kind: 'endpoint', elId: el.id },
      { ...localToWorld(el, 0, -r), kind: 'endpoint', elId: el.id },
    ];
  }

  if (el.defId === 'draw_freehand' && Array.isArray(el.points) && el.points.length >= 2) {
    const worldPts = el.points.map((p) => localToWorld(el, p.x, p.y));
    const first = worldPts[0];
    const last = worldPts[worldPts.length - 1];
    const out: SnapNode[] = [
      ...preservedSnapNodes,
      { x: first.x, y: first.y, kind: 'endpoint', elId: el.id },
      { x: last.x, y: last.y, kind: 'endpoint', elId: el.id },
    ];

    // 偵測折線內的明顯轉角頂點（如矩形／多邊形切開後的角點，轉角 > 20°），補齊端點鎖點
    const CORNER_COS_THRESHOLD = Math.cos((20 * Math.PI) / 180);
    for (let i = 1; i < worldPts.length - 1; i += 1) {
      const prev = worldPts[i - 1];
      const cur = worldPts[i];
      const next = worldPts[i + 1];
      const v1x = cur.x - prev.x;
      const v1y = cur.y - prev.y;
      const v2x = next.x - cur.x;
      const v2y = next.y - cur.y;
      const l1 = Math.hypot(v1x, v1y);
      const l2 = Math.hypot(v2x, v2y);
      if (l1 < 2 || l2 < 2) continue;
      const cosTheta = (v1x * v2x + v1y * v2y) / (l1 * l2);
      if (cosTheta < CORNER_COS_THRESHOLD) {
        out.push({ x: cur.x, y: cur.y, kind: 'endpoint', elId: el.id });
      }
    }

    // 依真實累積弧長計算二分中點（確保圓弧與多邊形切段中點 100% 精準，不受點位分布不均偏移）
    let totalLen = 0;
    const segLens: number[] = [];
    for (let i = 0; i < worldPts.length - 1; i += 1) {
      const segLen = Math.hypot(
        worldPts[i + 1].x - worldPts[i].x,
        worldPts[i + 1].y - worldPts[i].y
      );
      segLens.push(segLen);
      totalLen += segLen;
    }

    let midPt: Point = worldPts[Math.floor(worldPts.length / 2)];
    if (totalLen > 1e-6) {
      const halfLen = totalLen / 2;
      let acc = 0;
      for (let i = 0; i < segLens.length; i += 1) {
        const segLen = segLens[i];
        if (acc + segLen >= halfLen && segLen > 1e-6) {
          const ratio = (halfLen - acc) / segLen;
          midPt = {
            x: worldPts[i].x + (worldPts[i + 1].x - worldPts[i].x) * ratio,
            y: worldPts[i].y + (worldPts[i + 1].y - worldPts[i].y) * ratio,
          };
          break;
        }
        acc += segLen;
      }
    }
    out.push({ x: midPt.x, y: midPt.y, kind: 'midpoint', elId: el.id });
    return out;
  }

  if (def.isDrawShape) return preservedSnapNodes;

  // 連接點優先（自製接續點或保留的 snapPoints）
  const worldCps = getElementConnectionWorldPoints(el, def, scaleCtx, blockMetadata);
  const allGuidesValidSixWay = areElementGuidesAllValidSixWay(worldCps);
  const connectionNodes: SnapNode[] =
    worldCps.length > 0
      ? worldCps.map((cp) => ({
          x: cp.x,
          y: cp.y,
          kind: 'connection',
          elId: el.id,
          cpId: cp.id,
          ...(cp.gender ? { gender: cp.gender } : {}),
          ...(cp.guideAngle !== undefined ? { guideAngle: cp.guideAngle } : {}),
          allGuidesValidSixWay,
        }))
      : preservedSnapNodes;

  // 繪圖區純幾何化後之自訂圖塊群組：遞迴遍歷內部 sourceElements 提取端點與中點，
  // 並自動過濾掉群組內部成員之間已相接（距離 <= 1.5px）的內部接點，只保留對外出口
  if (
    el.hasMaterialAttrs === false &&
    def.isCustom &&
    Array.isArray(def.sourceElements) &&
    def.sourceElements.length > 0
  ) {
    const taggedNodes: Array<{ subIdx: number; node: SnapNode }> = [];
    for (let subIdx = 0; subIdx < def.sourceElements.length; subIdx += 1) {
      const sub = def.sourceElements[subIdx];
      const localNodes = getElementNodes(sub, scaleCtx, customBlocks, blockMetadata);
      for (const ln of localNodes) {
        const wp = localToWorld(el, ln.x, ln.y);
        taggedNodes.push({
          subIdx,
          node: {
            ...ln,
            x: wp.x,
            y: wp.y,
            elId: el.id,
          },
        });
      }
    }
    const internalIndices = new Set<number>();
    for (let i = 0; i < taggedNodes.length; i += 1) {
      for (let j = i + 1; j < taggedNodes.length; j += 1) {
        if (taggedNodes[i].subIdx === taggedNodes[j].subIdx) continue;
        const d = Math.hypot(
          taggedNodes[i].node.x - taggedNodes[j].node.x,
          taggedNodes[i].node.y - taggedNodes[j].node.y
        );
        if (d <= 1.5) {
          internalIndices.add(i);
          internalIndices.add(j);
        }
      }
    }
    const externalSubNodes = taggedNodes
      .filter((_, idx) => !internalIndices.has(idx))
      .map((item) => item.node);
    return [...connectionNodes, ...externalSubNodes];
  }

  return connectionNodes;
}

export interface NearestNodeResult extends SnapNode {
  dist: number;
}

export function findNearestNodeOnElement(
  el: CanvasElement,
  worldPt: Point,
  scaleCtx: ScaleContext,
  customBlocks: CustomBlockRecord[] = [],
  blockMetadata: Record<string, BlockAttributesConfig> = {}
): NearestNodeResult | null {
  const nodes = getElementNodes(el, scaleCtx, customBlocks, blockMetadata);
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

export interface NodeSnapRadiusOptions {
  /** 節點磁性吸附半徑（螢幕 px，自動依 zoom 換算） */
  snapRadiusPx?: number;
  /** 鄰近節點輔助亮起半徑（螢幕 px，自動依 zoom 換算） */
  showRadiusPx?: number;
  /** 端點／接續點優先於中點的微小加權補償（螢幕 px） */
  midpointTiePenaltyPx?: number;
  /** 已被佔用的接續點鍵集合（`${elId}::${cpId}`），拖曳吸附時略過 */
  occupiedCpKeys?: Set<string>;
  /** 拖曳端點之極性（提供時，findNearbyAndSnapNode 僅吸附相反極性之接續點） */
  sourceGender?: ConnectionGender;
  /** 拖曳端點之世界導引方向（提供時，findNearbyAndSnapNode 僅吸附對向共線之接續點） */
  sourceGuideAngle?: GuideDirectionAngle | null;
  /** 拖曳端點所屬圖塊所有導引線是否皆符合 6 向 */
  sourceAllGuidesValidSixWay?: boolean;
  /** 是否強制執行 6 向導引線對齊檢查（貼圖區為 true，繪圖區等其他區為 false；預設 true） */
  enforceSixWayGuides?: boolean;
}

function canNodesSnap(
  mNode: SnapNode,
  tNode: SnapNode,
  occupiedCpKeys?: Set<string>,
  enforceSixWayGuides = true
): boolean {
  if (occupiedCpKeys) {
    if (mNode.kind === 'connection' && mNode.cpId && occupiedCpKeys.has(`${mNode.elId}::${mNode.cpId}`)) {
      return false;
    }
    if (tNode.kind === 'connection' && tNode.cpId && occupiedCpKeys.has(`${tNode.elId}::${tNode.cpId}`)) {
      return false;
    }
  }
  if (mNode.kind === 'connection' && tNode.kind === 'connection') {
    if (!areConnectionGendersCompatible(mNode.gender, tNode.gender)) return false;
    if (enforceSixWayGuides) {
      if (mNode.allGuidesValidSixWay === false || tNode.allGuidesValidSixWay === false) return false;
      if (!areGuideAnglesCompatible(mNode.guideAngle, tNode.guideAngle)) return false;
    }
    return true;
  }
  return true;
}

export function findNearbyAndSnapNode(
  worldPt: Point,
  elements: CanvasElement[],
  zoom: number,
  snapEnabled: boolean,
  scaleCtx: ScaleContext,
  customBlocks: CustomBlockRecord[] = [],
  excludeIds: Set<string> = new Set(),
  blockMetadata: Record<string, BlockAttributesConfig> = {},
  snapOpts?: NodeSnapRadiusOptions
): NearbySnapResult {
  const safeZoom = Math.max(0.2, zoom);
  const snapRadius = (snapOpts?.snapRadiusPx ?? 18) / safeZoom;
  const showRadius = (snapOpts?.showRadiusPx ?? 96) / safeZoom;
  const enforceSixWay = snapOpts?.enforceSixWayGuides !== false;

  let bestSnap: SnapNode | null = null;
  let bestSnapScore = Infinity;
  const nearby: SnapNode[] = [];

  for (const other of elements) {
    if (excludeIds.has(other.id)) continue;
    const nodes = getElementNodes(other, scaleCtx, customBlocks, blockMetadata);
    for (const n of nodes) {
      if (n.kind === 'connection') {
        if (
          snapOpts?.occupiedCpKeys &&
          n.cpId &&
          snapOpts.occupiedCpKeys.has(`${n.elId}::${n.cpId}`)
        ) {
          continue;
        }
        if (
          snapOpts?.sourceGender &&
          !areConnectionGendersCompatible(snapOpts.sourceGender, n.gender)
        ) {
          continue;
        }
        if (enforceSixWay) {
          if (snapOpts?.sourceAllGuidesValidSixWay === false || n.allGuidesValidSixWay === false) {
            continue;
          }
          if (
            snapOpts?.sourceGuideAngle !== undefined &&
            !areGuideAnglesCompatible(snapOpts.sourceGuideAngle, n.guideAngle)
          ) {
            continue;
          }
        }
      }
      const d = Math.hypot(n.x - worldPt.x, n.y - worldPt.y);
      if (d <= showRadius) nearby.push(n);
      if (snapEnabled && d < snapRadius) {
        const tiePenalty =
          n.kind === 'connection'
            ? 0
            : n.kind === 'endpoint'
              ? 0.5 / safeZoom
              : 1.5 / safeZoom;
        const score = d + tiePenalty;
        if (score < bestSnapScore) {
          bestSnapScore = score;
          bestSnap = n;
        }
      }
    }
  }

  return { snap: bestSnap, nearby };
}

export interface ObjectEndpointSnapResult {
  /** 拖曳物件上最接近的節點（接續點、端點或中點，吸附前世界座標） */
  sourceNode: SnapNode | null;
  /** 靜止物件上被結合的目標節點（接續點、端點或中點） */
  targetNode: SnapNode | null;
  /** 套用至移動物件的平移修正量，使最近兩節點精準重合結合 */
  dx: number;
  dy: number;
  /** 周圍亮起提示的鄰近靜止節點 */
  nearby: SnapNode[];
  /** 拖曳物件自身靠近別的物件而亮起提示的節點（已加上吸附偏移後座標） */
  nearbyMoving: SnapNode[];
  /** 拖曳物件自身的全部節點（吸附前座標） */
  movingNodes: SnapNode[];
}

/**
 * 單物件或框選群組移動時的「最近兩節點（接續點／端點／中點）」磁性吸附結合演算法：
 * - 掃描框內每一個移動物件的所有可用節點，與靜止物件的節點配對
 * - 嚴格只取距離最短且在吸附半徑內的唯一一組（最近兩點）進行座標重合結合
 * - 同步回傳雙方靠近的節點供畫布即時亮起提示
 */
export function findClosestEndpointSnapPair(
  movingElements: CanvasElement[],
  allElements: CanvasElement[],
  zoom: number,
  snapEnabled: boolean,
  scaleCtx: ScaleContext,
  customBlocks: CustomBlockRecord[] = [],
  blockMetadata: Record<string, BlockAttributesConfig> = {},
  snapOpts?: NodeSnapRadiusOptions
): ObjectEndpointSnapResult {
  const safeZoom = Math.max(0.2, zoom);
  const snapRadius = (snapOpts?.snapRadiusPx ?? 20) / safeZoom;
  const showRadius = (snapOpts?.showRadiusPx ?? 110) / safeZoom;
  const midpointTiePenalty = (snapOpts?.midpointTiePenaltyPx ?? 1.5) / safeZoom;

  const movingIds = new Set(movingElements.map((el) => el.id));
  const movingNodes: SnapNode[] = [];
  for (const mel of movingElements) {
    const nodes = getElementNodes(mel, scaleCtx, customBlocks, blockMetadata);
    movingNodes.push(...nodes);
  }

  if (movingNodes.length === 0) {
    return {
      sourceNode: null,
      targetNode: null,
      dx: 0,
      dy: 0,
      nearby: [],
      nearbyMoving: [],
      movingNodes: [],
    };
  }

  const targetNodes: SnapNode[] = [];
  for (const other of allElements) {
    if (movingIds.has(other.id)) continue;
    const nodes = getElementNodes(other, scaleCtx, customBlocks, blockMetadata);
    targetNodes.push(...nodes);
  }

  // 收集雙方彼此接近（<= showRadius）且極性／空閒相容的靜止節點與移動節點
  const occupiedCpKeys = snapOpts?.occupiedCpKeys;
  const enforceSixWay = snapOpts?.enforceSixWayGuides !== false;
  const nearby: SnapNode[] = [];
  const rawNearbyMoving: SnapNode[] = [];

  for (const tNode of targetNodes) {
    for (const mNode of movingNodes) {
      if (!canNodesSnap(mNode, tNode, occupiedCpKeys, enforceSixWay)) continue;
      if (Math.hypot(tNode.x - mNode.x, tNode.y - mNode.y) <= showRadius) {
        nearby.push(tNode);
        break;
      }
    }
  }

  for (const mNode of movingNodes) {
    for (const tNode of targetNodes) {
      if (!canNodesSnap(mNode, tNode, occupiedCpKeys, enforceSixWay)) continue;
      if (Math.hypot(tNode.x - mNode.x, tNode.y - mNode.y) <= showRadius) {
        rawNearbyMoving.push(mNode);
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
      nearbyMoving: rawNearbyMoving,
      movingNodes,
    };
  }

  // 掃描所有「移動端點/中點 ↔ 靜止端點/中點」相容組合，依歐氏距離由近到遠排序並檢查無實際線段交叉
  const candidates: Array<{ mNode: SnapNode; tNode: SnapNode; score: number }> = [];
  for (const mNode of movingNodes) {
    for (const tNode of targetNodes) {
      if (!canNodesSnap(mNode, tNode, occupiedCpKeys, enforceSixWay)) continue;
      const d = Math.hypot(tNode.x - mNode.x, tNode.y - mNode.y);
      if (d >= snapRadius) continue;
      const penalty =
        (mNode.kind === 'midpoint' ? midpointTiePenalty : 0) +
        (tNode.kind === 'midpoint' ? midpointTiePenalty : 0);
      candidates.push({ mNode, tNode, score: d + penalty });
    }
  }
  candidates.sort((a, b) => a.score - b.score);

  const stationaryEls = allElements.filter((el) => !movingIds.has(el.id));
  let bestSource: SnapNode | null = null;
  let bestTarget: SnapNode | null = null;
  let fallbackSource: SnapNode | null = null;
  let fallbackTarget: SnapNode | null = null;

  for (const cand of candidates) {
    if (cand.mNode.kind === 'connection' && cand.tNode.kind === 'connection') {
      if (!fallbackSource) {
        fallbackSource = cand.mNode;
        fallbackTarget = cand.tNode;
      }
      const dx = cand.tNode.x - cand.mNode.x;
      const dy = cand.tNode.y - cand.mNode.y;
      let hasCollision = false;
      for (const mel of movingElements) {
        const shiftedEl = { ...mel, x: mel.x + dx, y: mel.y + dy };
        for (const sel of stationaryEls) {
          if (
            doElementPrimitivesIntersect(
              shiftedEl,
              sel,
              scaleCtx,
              customBlocks,
              blockMetadata,
              {
                ignoreNearPoint: { x: cand.tNode.x, y: cand.tNode.y },
                ignoreRadiusPx: 2.5,
                touchEps: 0.5,
              }
            )
          ) {
            hasCollision = true;
            break;
          }
        }
        if (hasCollision) break;
      }
      if (hasCollision) continue;
    }
    bestSource = cand.mNode;
    bestTarget = cand.tNode;
    break;
  }

  // 與 computeBlockPlacement 保持一致：無碰撞候選優先；若所有合法公母／導引候選皆穿過外框（如閥箱／圓筒內部接點），回退吸附最近合法點
  if ((!bestSource || !bestTarget) && fallbackSource && fallbackTarget) {
    bestSource = fallbackSource;
    bestTarget = fallbackTarget;
  }

  // 次優先：當未命中點對點吸附時，支援雙向「母（female）接續點 ↔ 繪圖線段／直管段」吸附與沿線滑動對位
  if (!bestSource || !bestTarget) {
    const extractSnappableLineSegments = (
      els: CanvasElement[]
    ): Array<{ a: Point; b: Point; elId: string }> => {
      const segs: Array<{ a: Point; b: Point; elId: string }> = [];
      for (const el of els) {
        const def = getDefById(el.defId, customBlocks);
        if (!def || def.isFrame) continue;
        if (el.defId === 'draw_line') {
          const m = getDrawLineMetrics(el);
          segs.push({ a: m.p1, b: m.p2, elId: el.id });
          continue;
        }
        const pipeGeom = getPipeAxisGeometry(el, def, scaleCtx, blockMetadata);
        if (pipeGeom) {
          const p1 = localToWorld(el, pipeGeom.scaledLocalA.x, pipeGeom.scaledLocalA.y);
          const p2 = localToWorld(el, pipeGeom.scaledLocalB.x, pipeGeom.scaledLocalB.y);
          segs.push({ a: p1, b: p2, elId: el.id });
          continue;
        }
        if (def.isScalablePipe) {
          const half = getPipeHalfPx(el, false, scaleCtx);
          const p1 = localToWorld(el, -half, 0);
          const p2 = localToWorld(el, half, 0);
          segs.push({ a: p1, b: p2, elId: el.id });
        }
      }
      return segs;
    };

    const isFreeFemaleConnection = (n: SnapNode): boolean =>
      n.kind === 'connection' &&
      n.gender === 'female' &&
      !(occupiedCpKeys && n.cpId && occupiedCpKeys.has(`${n.elId}::${n.cpId}`));

    const lineCandidates: Array<{
      sourceNode: SnapNode;
      targetNode: SnapNode;
      ignoreNearPoint: Point;
      dist: number;
    }> = [];

    // 方向 1：移動中的空閒母點 → 吸附至靜止的線段／直管段
    const freeFemaleMovingNodes = movingNodes.filter(isFreeFemaleConnection);
    if (freeFemaleMovingNodes.length > 0) {
      const targetLineSegs = extractSnappableLineSegments(stationaryEls);
      for (const mNode of freeFemaleMovingNodes) {
        for (const seg of targetLineSegs) {
          const sdx = seg.b.x - seg.a.x;
          const sdy = seg.b.y - seg.a.y;
          const lenSq = sdx * sdx + sdy * sdy;
          if (lenSq <= 1e-6) continue;
          const t = Math.max(
            0,
            Math.min(1, ((mNode.x - seg.a.x) * sdx + (mNode.y - seg.a.y) * sdy) / lenSq)
          );
          const proj = { x: seg.a.x + t * sdx, y: seg.a.y + t * sdy };
          const dist = Math.hypot(proj.x - mNode.x, proj.y - mNode.y);
          if (dist < snapRadius) {
            lineCandidates.push({
              sourceNode: mNode,
              targetNode: {
                x: proj.x,
                y: proj.y,
                kind: 'endpoint',
                elId: seg.elId,
                onLine: true,
              },
              ignoreNearPoint: proj,
              dist,
            });
          }
        }
      }
    }

    // 方向 2：移動中的線段／直管段 → 吸附至靜止的空閒母點
    const freeFemaleTargetNodes = targetNodes.filter(isFreeFemaleConnection);
    if (freeFemaleTargetNodes.length > 0) {
      const movingLineSegs = extractSnappableLineSegments(movingElements);
      for (const seg of movingLineSegs) {
        const sdx = seg.b.x - seg.a.x;
        const sdy = seg.b.y - seg.a.y;
        const lenSq = sdx * sdx + sdy * sdy;
        if (lenSq <= 1e-6) continue;
        for (const tNode of freeFemaleTargetNodes) {
          const t = Math.max(
            0,
            Math.min(1, ((tNode.x - seg.a.x) * sdx + (tNode.y - seg.a.y) * sdy) / lenSq)
          );
          const proj = { x: seg.a.x + t * sdx, y: seg.a.y + t * sdy };
          const dist = Math.hypot(tNode.x - proj.x, tNode.y - proj.y);
          if (dist < snapRadius) {
            lineCandidates.push({
              sourceNode: {
                x: proj.x,
                y: proj.y,
                kind: 'endpoint',
                elId: seg.elId,
                onLine: true,
              },
              targetNode: {
                ...tNode,
                onLine: true,
              },
              ignoreNearPoint: { x: tNode.x, y: tNode.y },
              dist,
            });
          }
        }
      }
    }

    if (lineCandidates.length > 0) {
      lineCandidates.sort((a, b) => a.dist - b.dist);

      let fallbackLineSource: SnapNode | null = null;
      let fallbackLineTarget: SnapNode | null = null;
      for (const cand of lineCandidates) {
        if (!fallbackLineSource) {
          fallbackLineSource = cand.sourceNode;
          fallbackLineTarget = cand.targetNode;
        }
        const dx = cand.targetNode.x - cand.sourceNode.x;
        const dy = cand.targetNode.y - cand.sourceNode.y;
        let hasCollision = false;
        for (const mel of movingElements) {
          const shiftedEl = { ...mel, x: mel.x + dx, y: mel.y + dy };
          for (const sel of stationaryEls) {
            if (
              doElementPrimitivesIntersect(
                shiftedEl,
                sel,
                scaleCtx,
                customBlocks,
                blockMetadata,
                {
                  ignoreNearPoint: cand.ignoreNearPoint,
                  ignoreRadiusPx: 4,
                  touchEps: 0.5,
                }
              )
            ) {
              hasCollision = true;
              break;
            }
          }
          if (hasCollision) break;
        }
        if (hasCollision) continue;

        bestSource = cand.sourceNode;
        bestTarget = cand.targetNode;
        break;
      }
      if ((!bestSource || !bestTarget) && fallbackLineSource && fallbackLineTarget) {
        bestSource = fallbackLineSource;
        bestTarget = fallbackLineTarget;
      }
    }
  }

  if (bestSource && bestTarget) {
    const dx = bestTarget.x - bestSource.x;
    const dy = bestTarget.y - bestSource.y;
    const shiftedMoving = rawNearbyMoving.map((n) => ({ ...n, x: n.x + dx, y: n.y + dy }));
    return {
      sourceNode: bestSource,
      targetNode: bestTarget,
      dx,
      dy,
      nearby,
      nearbyMoving: shiftedMoving,
      movingNodes,
    };
  }

  return {
    sourceNode: null,
    targetNode: null,
    dx: 0,
    dy: 0,
    nearby,
    nearbyMoving: rawNearbyMoving,
    movingNodes,
  };
}
