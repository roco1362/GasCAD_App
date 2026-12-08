import { getDefById } from '../data/blocks';
import type {
  BlockAttributesConfig,
  BlockDef,
  ConnectionPoint,
  CustomBlockRecord,
  ScaleContext,
} from '../types/block';
import type { CanvasElement, Point } from '../types/element';
import type { BlockConnectionEdge } from '../types/project';
import { getElementLabelPose, localToWorld } from './geometry';
import { metersToPx, pxToMeters } from './scale';

/**
 * 三向圖標準旋轉循環序列（SVG +Y 向下，以直立向上 0° 圖塊為基準）：
 * - 0° (↑) → 45° (↗) → 90° (→) → 180° (↓) → 225° (↙) → 270° (←) → 0° (↑)
 * 依序遞增為畫面順時針（向右轉 ↻），逆序遞減為畫面逆時針（向左轉 ↺）。
 */
export const ISOMETRIC_ANGLES = [0, 45, 90, 180, 225, 270] as const;

/** @deprecated 請改用 ISOMETRIC_ANGLES */
export const TRI_AXIS_ROTATION_ANGLES = ISOMETRIC_ANGLES;

/** 解除三向角度鎖定時的自由旋轉步進角度（度） */
export const FREE_ROTATION_STEP_DEG = 15;

export type RotationDirection = 'cw' | 'ccw';

export interface ResolvedConnectionPointWorld {
  id: string;
  index: number;
  x: number;
  y: number;
  localX: number;
  localY: number;
}

export interface PipeAxisGeometry {
  cpA: ConnectionPoint;
  cpB: ConnectionPoint;
  midLocal: Point;
  baseLengthPx: number;
  targetLengthPx: number;
  scaleFactor: number;
  axisAngleDeg: number;
  unitAxisLocal: Point;
  scaledLocalA: Point;
  scaledLocalB: Point;
  svgInnerTransform: string;
}

export interface TransformPivotInfo {
  kind: 'connection' | 'center';
  cpId?: string;
  worldPt: Point;
}

export interface PipeResizeTopologyResult {
  ok: boolean;
  reason?: 'NOT_RESIZABLE_PIPE' | 'CLOSED_LOOP';
  elements: CanvasElement[];
  movedDownstreamIds: string[];
  fixedEndIndex?: 0 | 1;
  delta?: Point;
  newLengthM?: number;
}

/** 判斷是否為圖塊庫圖塊（排除基礎繪圖圖形與竣工圖框） */
export function isLibraryBlockDef(def: BlockDef | undefined): boolean {
  return Boolean(def && !def.isDrawShape && !def.isFrame);
}

/** 取得圖塊生效中的自製接續點（徹底不採用舊版自動 ports） */
export function getEffectiveConnectionPoints(
  def: BlockDef | undefined,
  blockMetadata: Record<string, BlockAttributesConfig> = {}
): ConnectionPoint[] {
  if (!isLibraryBlockDef(def) || !def) return [];
  const meta = blockMetadata[def.id];
  const raw = meta?.connectionPoints ?? def.connectionPoints ?? [];
  if (!Array.isArray(raw)) return [];
  return raw.filter(
    (cp): cp is ConnectionPoint =>
      Boolean(cp) &&
      typeof cp.id === 'string' &&
      cp.id.length > 0 &&
      Number.isFinite(cp.x) &&
      Number.isFinite(cp.y)
  );
}

/** 判斷圖塊是否勾選為「可變更長度的管子（管段）」且具備 2 個有效接續點 */
export function isBlockResizablePipe(
  def: BlockDef | undefined,
  blockMetadata: Record<string, BlockAttributesConfig> = {}
): boolean {
  if (!isLibraryBlockDef(def) || !def) return false;
  const meta = blockMetadata[def.id];
  const flagged = meta?.isResizablePipe ?? def.isResizablePipe ?? false;
  if (!flagged) return false;
  const cps = getEffectiveConnectionPoints(def, blockMetadata);
  if (cps.length !== 2) return false;
  const baseLen = Math.hypot(cps[1].x - cps[0].x, cps[1].y - cps[0].y);
  return baseLen > 1e-3;
}

/** 計算可伸縮管段圖塊的單軸伸縮參數（沿兩接續點連線方向縮放，垂直管徑維持 1:1） */
export function getPipeAxisGeometry(
  el: Pick<CanvasElement, 'lengthM'>,
  def: BlockDef | undefined,
  scaleCtx: ScaleContext,
  blockMetadata: Record<string, BlockAttributesConfig> = {}
): PipeAxisGeometry | null {
  if (!isBlockResizablePipe(def, blockMetadata)) return null;
  const cps = getEffectiveConnectionPoints(def, blockMetadata);
  const cpA = cps[0];
  const cpB = cps[1];
  const dx = cpB.x - cpA.x;
  const dy = cpB.y - cpA.y;
  const baseLengthPx = Math.hypot(dx, dy);
  if (baseLengthPx <= 1e-3) return null;

  const ux = dx / baseLengthPx;
  const uy = dy / baseLengthPx;
  const midLocal: Point = { x: (cpA.x + cpB.x) / 2, y: (cpA.y + cpB.y) / 2 };
  const lenM = Math.max(0.05, Number(el.lengthM) || 1);
  const targetLengthPx = Math.max(6, metersToPx(lenM, scaleCtx));
  const scaleFactor = targetLengthPx / baseLengthPx;
  const axisAngleDeg = (Math.atan2(uy, ux) * 180) / Math.PI;
  const halfTarget = targetLengthPx / 2;

  const scaledLocalA: Point = {
    x: midLocal.x - ux * halfTarget,
    y: midLocal.y - uy * halfTarget,
  };
  const scaledLocalB: Point = {
    x: midLocal.x + ux * halfTarget,
    y: midLocal.y + uy * halfTarget,
  };

  const svgInnerTransform =
    Math.abs(scaleFactor - 1) < 1e-5
      ? ''
      : `translate(${midLocal.x.toFixed(3)}, ${midLocal.y.toFixed(3)}) rotate(${axisAngleDeg.toFixed(3)}) scale(${scaleFactor.toFixed(6)}, 1) rotate(${(-axisAngleDeg).toFixed(3)}) translate(${(-midLocal.x).toFixed(3)}, ${(-midLocal.y).toFixed(3)})`;

  return {
    cpA,
    cpB,
    midLocal,
    baseLengthPx,
    targetLengthPx,
    scaleFactor,
    axisAngleDeg,
    unitAxisLocal: { x: ux, y: uy },
    scaledLocalA,
    scaledLocalB,
    svgInnerTransform,
  };
}

/** 計算可伸縮管段剛置入畫布時的預設公尺數（依兩接續點原始距離與比例尺 1:1 換算） */
export function getInitialPipeLengthM(
  def: BlockDef | undefined,
  scaleCtx: ScaleContext,
  blockMetadata: Record<string, BlockAttributesConfig> = {}
): number {
  if (!isBlockResizablePipe(def, blockMetadata)) {
    return def?.defaultLengthM || 1.0;
  }
  const cps = getEffectiveConnectionPoints(def, blockMetadata);
  const baseLengthPx = Math.hypot(cps[1].x - cps[0].x, cps[1].y - cps[0].y);
  const meters = pxToMeters(baseLengthPx, scaleCtx);
  return Math.max(0.05, Number(meters.toFixed(2)));
}

/** 取得畫布上單一圖塊所有自製接續點的世界座標（管段圖塊自動套用單軸伸縮後端點座標） */
export function getElementConnectionWorldPoints(
  el: CanvasElement,
  def: BlockDef | undefined,
  scaleCtx: ScaleContext,
  blockMetadata: Record<string, BlockAttributesConfig> = {}
): ResolvedConnectionPointWorld[] {
  const pipeGeom = getPipeAxisGeometry(el, def, scaleCtx, blockMetadata);
  const hasPreservedSnapPoints = Array.isArray(el.snapPoints) && el.snapPoints.length > 0;
  const cps = hasPreservedSnapPoints
    ? el.snapPoints!.filter(
        (cp): cp is ConnectionPoint =>
          Boolean(cp) &&
          typeof cp.id === 'string' &&
          cp.id.length > 0 &&
          Number.isFinite(cp.x) &&
          Number.isFinite(cp.y)
      )
    : getEffectiveConnectionPoints(def, blockMetadata);
  if (cps.length === 0) return [];

  if (pipeGeom && !hasPreservedSnapPoints) {
    const wA = localToWorld(el, pipeGeom.scaledLocalA.x, pipeGeom.scaledLocalA.y);
    const wB = localToWorld(el, pipeGeom.scaledLocalB.x, pipeGeom.scaledLocalB.y);
    return [
      {
        id: pipeGeom.cpA.id,
        index: 0,
        x: wA.x,
        y: wA.y,
        localX: pipeGeom.scaledLocalA.x,
        localY: pipeGeom.scaledLocalA.y,
      },
      {
        id: pipeGeom.cpB.id,
        index: 1,
        x: wB.x,
        y: wB.y,
        localX: pipeGeom.scaledLocalB.x,
        localY: pipeGeom.scaledLocalB.y,
      },
    ];
  }

  return cps.map((cp, index) => {
    const w = localToWorld(el, cp.x, cp.y);
    return {
      id: cp.id,
      index,
      x: w.x,
      y: w.y,
      localX: cp.x,
      localY: cp.y,
    };
  });
}

function makeEdgeKey(aEl: string, aCp: string, bEl: string, bCp: string): string {
  const left = `${aEl}::${aCp}`;
  const right = `${bEl}::${bCp}`;
  return left < right ? `${left}<->${right}` : `${right}<->${left}`;
}

/**
 * 依據目前畫布元件實際世界座標，清理無效或已拉開脫離的拓撲邊，
 * 並為 `movedElIds` 與其他元件重合（距離 <= tolerancePx）的接續點建立新接續邊。
 */
export function reconcileConnections(
  elements: CanvasElement[],
  connections: BlockConnectionEdge[],
  customBlocks: CustomBlockRecord[],
  blockMetadata: Record<string, BlockAttributesConfig>,
  scaleCtx: ScaleContext,
  movedElIds?: Set<string>,
  tolerancePx = 2.5
): { connections: BlockConnectionEdge[]; addedCount: number; removedCount: number } {
  const elMap = new Map(elements.map((el) => [el.id, el]));
  const cpWorldByEl = new Map<string, Map<string, ResolvedConnectionPointWorld>>();

  for (const el of elements) {
    const def = getDefById(el.defId, customBlocks);
    const pts = getElementConnectionWorldPoints(el, def, scaleCtx, blockMetadata);
    if (pts.length > 0) {
      cpWorldByEl.set(el.id, new Map(pts.map((p) => [p.id, p])));
    }
  }

  const kept: BlockConnectionEdge[] = [];
  const seenKeys = new Set<string>();
  let removedCount = 0;

  for (const edge of connections) {
    if (edge.fromElId === edge.toElId) {
      removedCount += 1;
      continue;
    }
    if (!elMap.has(edge.fromElId) || !elMap.has(edge.toElId)) {
      removedCount += 1;
      continue;
    }
    const pFrom = cpWorldByEl.get(edge.fromElId)?.get(edge.fromCpId);
    const pTo = cpWorldByEl.get(edge.toElId)?.get(edge.toCpId);
    if (!pFrom || !pTo) {
      removedCount += 1;
      continue;
    }

    const involvesMoved =
      !movedElIds || movedElIds.has(edge.fromElId) || movedElIds.has(edge.toElId);
    if (involvesMoved) {
      const dist = Math.hypot(pFrom.x - pTo.x, pFrom.y - pTo.y);
      if (dist > tolerancePx) {
        removedCount += 1;
        continue;
      }
    }

    const key = makeEdgeKey(edge.fromElId, edge.fromCpId, edge.toElId, edge.toCpId);
    if (seenKeys.has(key)) continue;
    seenKeys.add(key);
    kept.push(edge);
  }

  let addedCount = 0;
  const candidateIds = movedElIds ? Array.from(movedElIds) : elements.map((e) => e.id);

  for (const srcId of candidateIds) {
    const srcPts = cpWorldByEl.get(srcId);
    if (!srcPts) continue;
    for (const srcPt of srcPts.values()) {
      for (const [dstId, dstPts] of cpWorldByEl.entries()) {
        if (dstId === srcId) continue;
        for (const dstPt of dstPts.values()) {
          const dist = Math.hypot(srcPt.x - dstPt.x, srcPt.y - dstPt.y);
          if (dist > tolerancePx) continue;
          const key = makeEdgeKey(srcId, srcPt.id, dstId, dstPt.id);
          if (seenKeys.has(key)) continue;
          seenKeys.add(key);
          kept.push({
            id: `conn_${key}`,
            fromElId: srcId,
            fromCpId: srcPt.id,
            toElId: dstId,
            toCpId: dstPt.id,
          });
          addedCount += 1;
        }
      }
    }
  }

  return { connections: kept, addedCount, removedCount };
}

/** 查詢指定圖塊目前在拓撲圖中所有已接合的接續點 ID（依連線順序去重） */
export function getConnectedCpIdsForElement(
  elId: string,
  connections: BlockConnectionEdge[]
): string[] {
  const out: string[] = [];
  for (const edge of connections) {
    if (edge.fromElId === elId && !out.includes(edge.fromCpId)) {
      out.push(edge.fromCpId);
    } else if (edge.toElId === elId && !out.includes(edge.toCpId)) {
      out.push(edge.toCpId);
    }
  }
  return out;
}

/** 正規化角度至 (-180, 180] */
export function normalizeAngleDeg(deg: number): number {
  let a = deg % 360;
  if (a > 180) a -= 360;
  if (a <= -180) a += 360;
  if (Math.abs(a) < 0.001) a = 0;
  return Number(a.toFixed(2));
}

/** 正規化角度至 [0, 360) */
export function normalizeAngle360(deg: number): number {
  let a = ((deg % 360) + 360) % 360;
  if (Math.abs(a) < 0.001 || Math.abs(a - 360) < 0.001) a = 0;
  return Number(a.toFixed(2));
}

/**
 * 計算三向角度循環鎖定下的下一個標準角度（回傳 [0, 360) 內之標準角）：
 * - direction === 'cw'（向右轉 ↻，畫面順時針）：0° → 45° → 90° → 180° → 225° → 270° → 0°
 * - direction === 'ccw'（向左轉 ↺，畫面逆時針）：0° → 270° → 225° → 180° → 90° → 45° → 0°
 * - 若目前角度不在標準陣列中，自動沿該方向吸附至最接近的下一個標準角度。
 */
export function getNextIsometricAngle(
  currentAngle: number,
  direction: RotationDirection = 'cw'
): number {
  const EPS = 0.5;
  let cur = normalizeAngle360(currentAngle || 0);
  if (cur >= 360 - EPS) cur = 0;

  if (direction === 'cw') {
    for (let i = 0; i < ISOMETRIC_ANGLES.length; i += 1) {
      if (ISOMETRIC_ANGLES[i] > cur + EPS) {
        return ISOMETRIC_ANGLES[i];
      }
    }
    return ISOMETRIC_ANGLES[0];
  }

  for (let i = ISOMETRIC_ANGLES.length - 1; i >= 0; i -= 1) {
    if (ISOMETRIC_ANGLES[i] < cur - EPS) {
      return ISOMETRIC_ANGLES[i];
    }
  }
  return ISOMETRIC_ANGLES[ISOMETRIC_ANGLES.length - 1];
}

/** 計算指定旋轉方向由 fromAngle 轉至 toAngle 的有號角度差（順時針恆正、逆時針恆負） */
export function computeDirectionalDeltaDeg(
  fromAngle: number,
  toAngle: number,
  direction: RotationDirection
): number {
  const from360 = normalizeAngle360(fromAngle || 0);
  const to360 = normalizeAngle360(toAngle || 0);
  if (direction === 'cw') {
    const diff = (to360 - from360 + 360) % 360;
    return diff < 0.001 ? 0 : Number(diff.toFixed(2));
  }
  const diff = (from360 - to360 + 360) % 360;
  return diff < 0.001 ? 0 : -Number(diff.toFixed(2));
}

/** 計算三向旋轉按鈕／快捷鍵 R 的下一個三向角度（預設順時針） */
export function getNextTriAxisAngle(
  currentAngle: number,
  direction: RotationDirection = 'cw'
): number {
  return getNextIsometricAngle(currentAngle, direction);
}

/** 尋找單一圖塊變換（旋轉／翻轉）時的智慧軸心：已接合則取接合點世界座標，否則取幾何中心 */
export function findTransformPivotForElement(
  el: CanvasElement,
  connections: BlockConnectionEdge[],
  customBlocks: CustomBlockRecord[],
  blockMetadata: Record<string, BlockAttributesConfig>,
  scaleCtx: ScaleContext
): TransformPivotInfo {
  const def = getDefById(el.defId, customBlocks);
  const worldPts = getElementConnectionWorldPoints(el, def, scaleCtx, blockMetadata);
  if (worldPts.length > 0) {
    const connectedCpIds = getConnectedCpIdsForElement(el.id, connections);
    for (const cpId of connectedCpIds) {
      const found = worldPts.find((p) => p.id === cpId);
      if (found) {
        return {
          kind: 'connection',
          cpId: found.id,
          worldPt: { x: found.x, y: found.y },
        };
      }
    }
  }
  return {
    kind: 'center',
    worldPt: { x: el.x, y: el.y },
  };
}

/** 套用角度／翻轉變換並以智慧軸心進行平移補償（確保已接合點世界座標完全不動） */
export function applyElementTransformWithPivot(
  el: CanvasElement,
  nextPose: { angle: number; flipX: boolean; flipY: boolean },
  pivot: TransformPivotInfo,
  customBlocks: CustomBlockRecord[],
  blockMetadata: Record<string, BlockAttributesConfig>,
  scaleCtx: ScaleContext
): CanvasElement {
  const def = getDefById(el.defId, customBlocks);
  const nextEl: CanvasElement = {
    ...el,
    angle: normalizeAngleDeg(nextPose.angle),
    flipX: nextPose.flipX,
    flipY: nextPose.flipY,
  };

  if (pivot.kind === 'connection' && pivot.cpId) {
    const afterPts = getElementConnectionWorldPoints(nextEl, def, scaleCtx, blockMetadata);
    const afterPivot = afterPts.find((p) => p.id === pivot.cpId);
    if (afterPivot) {
      nextEl.x = Number((nextEl.x + (pivot.worldPt.x - afterPivot.x)).toFixed(4));
      nextEl.y = Number((nextEl.y + (pivot.worldPt.y - afterPivot.y)).toFixed(4));
    }
  }

  nextEl.labelAngle = getElementLabelPose(nextEl, def).angleDeg;
  return nextEl;
}

/** 判斷可伸縮管段目前鎖定的固定端索引（0 = 起點 A，1 = 終點 B） */
export function resolvePipeFixedEndIndex(
  el: CanvasElement,
  connections: BlockConnectionEdge[],
  cpAId: string,
  cpBId: string
): { fixedEndIndex: 0 | 1; connectedA: boolean; connectedB: boolean; canToggleAnchor: boolean } {
  const connectedIds = new Set(getConnectedCpIdsForElement(el.id, connections));
  const connectedA = connectedIds.has(cpAId);
  const connectedB = connectedIds.has(cpBId);

  if (connectedA && !connectedB) {
    return { fixedEndIndex: 0, connectedA, connectedB, canToggleAnchor: false };
  }
  if (!connectedA && connectedB) {
    return { fixedEndIndex: 1, connectedA, connectedB, canToggleAnchor: false };
  }
  const preferred: 0 | 1 = el.pipeFixedEnd === 1 ? 1 : 0;
  return { fixedEndIndex: preferred, connectedA, connectedB, canToggleAnchor: true };
}

/**
 * 透過 BFS 從管段的「可動端（movingCpId）」往外走訪接續拓撲圖，
 * 收集所有直接與間接連接於下游的圖塊 ID；若走訪路徑繞回管段自身（固定端），回報封閉迴路衝突。
 */
export function collectDownstreamElementsBFS(
  pipeElId: string,
  movingCpId: string,
  connections: BlockConnectionEdge[]
): { hasLoop: boolean; downstreamIds: Set<string> } {
  // 建立無向鄰接表：elementId -> Array<{ neighborElId, viaSelfCpId }>
  const adj = new Map<string, Array<{ neighborElId: string; viaSelfCpId: string }>>();
  const pushAdj = (elId: string, neighborElId: string, viaSelfCpId: string) => {
    const list = adj.get(elId);
    if (list) list.push({ neighborElId, viaSelfCpId });
    else adj.set(elId, [{ neighborElId, viaSelfCpId }]);
  };

  for (const edge of connections) {
    if (edge.fromElId === edge.toElId) continue;
    pushAdj(edge.fromElId, edge.toElId, edge.fromCpId);
    pushAdj(edge.toElId, edge.fromElId, edge.toCpId);
  }

  const downstreamIds = new Set<string>();
  const queue: string[] = [];

  // 第一步：僅從管段的「可動端（movingCpId）」出發
  const startNeighbors = adj.get(pipeElId) || [];
  for (const n of startNeighbors) {
    if (n.viaSelfCpId !== movingCpId) continue;
    if (n.neighborElId === pipeElId) {
      return { hasLoop: true, downstreamIds };
    }
    if (!downstreamIds.has(n.neighborElId)) {
      downstreamIds.add(n.neighborElId);
      queue.push(n.neighborElId);
    }
  }

  let head = 0;
  while (head < queue.length) {
    const curId = queue[head++];
    const neighbors = adj.get(curId) || [];
    for (const n of neighbors) {
      if (n.neighborElId === pipeElId) {
        // 檢查這條回到 pipeElId 的邊是否連到「非可動端（即固定端）」
        const backToFixed = connections.some(
          (e) =>
            (e.fromElId === curId && e.toElId === pipeElId && e.toCpId !== movingCpId) ||
            (e.toElId === curId && e.fromElId === pipeElId && e.fromCpId !== movingCpId)
        );
        if (backToFixed) {
          return { hasLoop: true, downstreamIds };
        }
        continue;
      }
      if (!downstreamIds.has(n.neighborElId)) {
        downstreamIds.add(n.neighborElId);
        queue.push(n.neighborElId);
      }
    }
  }

  return { hasLoop: false, downstreamIds };
}

/**
 * 管段圖塊變更尺寸（公尺數與可選角度）並同步推移整串下游圖塊：
 * - 固定端世界座標完全不動
 * - 可動端沿管軸更新至新世界座標 B_new，計算位移 ΔP = B_new - B_old
 * - 下游 BFS 走訪出的整串圖塊同步平行推移 ΔP，所有接續點保持 100% 緊密接合不脫落
 * - 若形成封閉迴路則阻止變形並回傳 CLOSED_LOOP
 */
export function computePipeResizeWithTopology(
  pipeElId: string,
  newLengthM: number,
  options: { forcedFixedEnd?: 0 | 1; newAngleDeg?: number },
  elements: CanvasElement[],
  connections: BlockConnectionEdge[],
  customBlocks: CustomBlockRecord[],
  blockMetadata: Record<string, BlockAttributesConfig>,
  scaleCtx: ScaleContext
): PipeResizeTopologyResult {
  const pipeEl = elements.find((e) => e.id === pipeElId);
  if (!pipeEl) {
    return { ok: false, reason: 'NOT_RESIZABLE_PIPE', elements, movedDownstreamIds: [] };
  }
  const def = getDefById(pipeEl.defId, customBlocks);
  if (!isBlockResizablePipe(def, blockMetadata)) {
    return { ok: false, reason: 'NOT_RESIZABLE_PIPE', elements, movedDownstreamIds: [] };
  }

  const oldWorldPts = getElementConnectionWorldPoints(pipeEl, def, scaleCtx, blockMetadata);
  if (oldWorldPts.length !== 2) {
    return { ok: false, reason: 'NOT_RESIZABLE_PIPE', elements, movedDownstreamIds: [] };
  }

  const anchorInfo = resolvePipeFixedEndIndex(
    pipeEl,
    connections,
    oldWorldPts[0].id,
    oldWorldPts[1].id
  );
  const fixedEndIndex: 0 | 1 =
    options.forcedFixedEnd !== undefined ? options.forcedFixedEnd : anchorInfo.fixedEndIndex;
  const movingEndIndex: 0 | 1 = fixedEndIndex === 0 ? 1 : 0;

  const fixedPtOld = oldWorldPts[fixedEndIndex];
  const movingPtOld = oldWorldPts[movingEndIndex];

  const { hasLoop, downstreamIds } = collectDownstreamElementsBFS(
    pipeEl.id,
    movingPtOld.id,
    connections
  );
  if (hasLoop) {
    return {
      ok: false,
      reason: 'CLOSED_LOOP',
      elements,
      movedDownstreamIds: [],
      fixedEndIndex,
    };
  }

  const clampedLengthM = Math.max(0.05, Math.min(500, Number(newLengthM) || 0.05));
  const candidatePipe: CanvasElement = {
    ...pipeEl,
    lengthM: clampedLengthM,
    omitDraw: false,
    ...(options.newAngleDeg !== undefined ? { angle: normalizeAngleDeg(options.newAngleDeg) } : {}),
  };

  const afterPtsRaw = getElementConnectionWorldPoints(candidatePipe, def, scaleCtx, blockMetadata);
  const fixedPtAfterRaw = afterPtsRaw[fixedEndIndex];
  const movingPtAfterRaw = afterPtsRaw[movingEndIndex];

  // 平移補償使固定端世界座標完全保持原位不動
  const shiftX = fixedPtOld.x - fixedPtAfterRaw.x;
  const shiftY = fixedPtOld.y - fixedPtAfterRaw.y;

  const nextPipe: CanvasElement = {
    ...candidatePipe,
    x: Number((candidatePipe.x + shiftX).toFixed(4)),
    y: Number((candidatePipe.y + shiftY).toFixed(4)),
  };
  nextPipe.labelAngle = getElementLabelPose(nextPipe, def).angleDeg;

  const movingPtNew: Point = {
    x: movingPtAfterRaw.x + shiftX,
    y: movingPtAfterRaw.y + shiftY,
  };
  const delta: Point = {
    x: Number((movingPtNew.x - movingPtOld.x).toFixed(4)),
    y: Number((movingPtNew.y - movingPtOld.y).toFixed(4)),
  };

  const nextElements = elements.map((item) => {
    if (item.id === pipeEl.id) return nextPipe;
    if (downstreamIds.has(item.id)) {
      return {
        ...item,
        x: Number((item.x + delta.x).toFixed(4)),
        y: Number((item.y + delta.y).toFixed(4)),
      };
    }
    return item;
  });

  return {
    ok: true,
    elements: nextElements,
    movedDownstreamIds: Array.from(downstreamIds),
    fixedEndIndex,
    delta,
    newLengthM: clampedLengthM,
  };
}
