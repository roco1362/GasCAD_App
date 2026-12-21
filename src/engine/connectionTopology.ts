import { getDefById } from '../data/blocks';
import type {
  BlockAttributesConfig,
  BlockDef,
  ConnectionGender,
  ConnectionPoint,
  CustomBlockRecord,
  GuideDirectionAngle,
  ScaleContext,
} from '../types/block';
import type { CanvasElement, Point } from '../types/element';
import type { BlockConnectionEdge } from '../types/project';
import {
  areGuideAnglesCompatible,
  getOppositeGuideAngle,
  isAllowedGuideAngle,
  snapVectorToNearestGuideAngle,
  transformGuideAngle,
} from './connectionGuide';
import { areConnectionGendersCompatible } from './connectionPolarity';
import { getElementLabelPose, localToWorld } from './geometry';
import { MAX_PIPE_LENGTH_M, metersToPx, MIN_PIPE_LENGTH_M, pxToMeters } from './scale';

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
  gender?: ConnectionGender;
  guideAngle?: GuideDirectionAngle | null;
  snappedGuideAngle?: GuideDirectionAngle;
  isGuideValidSixWay?: boolean;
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

/** 雙重保險即時座標重合容差（世界 px；約 0.4mm，兼顧旋轉/縮放浮點誤差與精準貼合判定） */
export const PIPE_COINCIDENCE_TOLERANCE_PX = 1.5;

export interface PipeResizeTopologyResult {
  ok: boolean;
  reason?: 'NOT_RESIZABLE_PIPE' | 'CLOSED_LOOP';
  elements: CanvasElement[];
  /** 經雙重保險合併後應持久保留於畫布狀態之雙向接續紀錄 */
  connections?: BlockConnectionEdge[];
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
  const dx = cps[1].x - cps[0].x;
  const dy = cps[1].y - cps[0].y;
  const baseLengthPx = Math.hypot(dx, dy);
  if (baseLengthPx <= 1e-3) return null;

  const defaultDirB = snapVectorToNearestGuideAngle(dx, dy);
  const defaultDirA = getOppositeGuideAngle(defaultDirB);
  const cpA: ConnectionPoint = {
    ...cps[0],
    gender: cps[0].gender ?? ('male' as const),
    guideAngle: isAllowedGuideAngle(cps[0].guideAngle) ? cps[0].guideAngle : defaultDirA,
  };
  const cpB: ConnectionPoint = {
    ...cps[1],
    gender: cps[1].gender ?? ('male' as const),
    guideAngle: isAllowedGuideAngle(cps[1].guideAngle) ? cps[1].guideAngle : defaultDirB,
  };

  const ux = dx / baseLengthPx;
  const uy = dy / baseLengthPx;
  const midLocal: Point = { x: (cpA.x + cpB.x) / 2, y: (cpA.y + cpB.y) / 2 };
  const lenM = Math.max(MIN_PIPE_LENGTH_M, Number(el.lengthM) || 1);
  const targetLengthPx = Math.max(1, metersToPx(lenM, scaleCtx));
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
  return Math.max(MIN_PIPE_LENGTH_M, Number(meters.toFixed(3)));
}

/**
 * 統一解析圖塊置入畫布時的初始管長（公尺）：
 * 優先序：extraLengthM（含圖塊群繼承預設） → blockMetadata[def.id].defaultLengthM →
 * （可伸縮管段：依兩接續點原始距離按比例尺換算；非可伸縮：def.defaultLengthM ?? 1.0）。
 */
export function resolveInitialBlockLengthM(
  def: BlockDef | undefined,
  scaleCtx: ScaleContext,
  blockMetadata: Record<string, BlockAttributesConfig> = {},
  extraLengthM?: number
): number {
  if (extraLengthM !== undefined && Number.isFinite(extraLengthM)) {
    return extraLengthM;
  }
  const metaLen = def ? blockMetadata[def.id]?.defaultLengthM : undefined;
  if (metaLen !== undefined && Number.isFinite(metaLen)) {
    return metaLen;
  }
  if (isBlockResizablePipe(def, blockMetadata)) {
    return getInitialPipeLengthM(def, scaleCtx, blockMetadata);
  }
  return def?.defaultLengthM ?? 1.0;
}

/**
 * 統一解析圖塊置入畫布時的初始角度（度）：
 * 優先序：extraAngle → blockMetadata[def.id].defaultAngle → def.defaultAngle → 0。
 */
export function resolveInitialBlockAngle(
  def: BlockDef | undefined,
  blockMetadata: Record<string, BlockAttributesConfig> = {},
  extraAngle?: number
): number {
  if (extraAngle !== undefined && Number.isFinite(extraAngle)) {
    return extraAngle;
  }
  const metaAngle = def ? blockMetadata[def.id]?.defaultAngle : undefined;
  if (metaAngle !== undefined && Number.isFinite(metaAngle)) {
    return metaAngle;
  }
  return def?.defaultAngle ?? 0;
}

/**
 * 計算可伸縮管段於目前 `lengthM` 下應同步寫回本體的本地接續點陣列（`el.snapPoints`）：
 * - 兩端管口 A / B 精準同步至單軸伸縮後的 `scaledLocalA` / `scaledLocalB`
 * - 若物件另帶有沿線比例接續點（非 A / B），同步依管軸伸縮比例更新其局部座標
 */
export function computeSyncedPipeSnapPoints(
  el: Pick<CanvasElement, 'lengthM' | 'snapPoints'>,
  def: BlockDef | undefined,
  scaleCtx: ScaleContext,
  blockMetadata: Record<string, BlockAttributesConfig> = {},
  prevLengthM?: number
): ConnectionPoint[] | null {
  const pipeGeom = getPipeAxisGeometry(el, def, scaleCtx, blockMetadata);
  if (!pipeGeom) return null;

  const endA: ConnectionPoint = {
    id: pipeGeom.cpA.id,
    x: Number(pipeGeom.scaledLocalA.x.toFixed(4)),
    y: Number(pipeGeom.scaledLocalA.y.toFixed(4)),
    ...(pipeGeom.cpA.gender ? { gender: pipeGeom.cpA.gender } : {}),
    ...(isAllowedGuideAngle(pipeGeom.cpA.guideAngle) ? { guideAngle: pipeGeom.cpA.guideAngle } : {}),
  };
  const endB: ConnectionPoint = {
    id: pipeGeom.cpB.id,
    x: Number(pipeGeom.scaledLocalB.x.toFixed(4)),
    y: Number(pipeGeom.scaledLocalB.y.toFixed(4)),
    ...(pipeGeom.cpB.gender ? { gender: pipeGeom.cpB.gender } : {}),
    ...(isAllowedGuideAngle(pipeGeom.cpB.guideAngle) ? { guideAngle: pipeGeom.cpB.guideAngle } : {}),
  };

  const extras: ConnectionPoint[] = [];
  if (Array.isArray(el.snapPoints) && el.snapPoints.length > 0) {
    const prevGeom =
      prevLengthM !== undefined
        ? getPipeAxisGeometry({ lengthM: prevLengthM }, def, scaleCtx, blockMetadata)
        : null;
    const oldSpan = prevGeom ? prevGeom.targetLengthPx : pipeGeom.baseLengthPx;
    const axialRatio = oldSpan > 1e-6 ? pipeGeom.targetLengthPx / oldSpan : pipeGeom.scaleFactor;
    const { midLocal, unitAxisLocal } = pipeGeom;
    const nx = -unitAxisLocal.y;
    const ny = unitAxisLocal.x;

    for (const sp of el.snapPoints) {
      if (
        !sp ||
        typeof sp.id !== 'string' ||
        sp.id.length === 0 ||
        !Number.isFinite(sp.x) ||
        !Number.isFinite(sp.y)
      ) {
        continue;
      }
      if (sp.id === endA.id || sp.id === endB.id) continue;
      const rx = sp.x - midLocal.x;
      const ry = sp.y - midLocal.y;
      const axial = rx * unitAxisLocal.x + ry * unitAxisLocal.y;
      const perp = rx * nx + ry * ny;
      const nextAxial = axial * axialRatio;
      extras.push({
        id: sp.id,
        x: Number((midLocal.x + unitAxisLocal.x * nextAxial + nx * perp).toFixed(4)),
        y: Number((midLocal.y + unitAxisLocal.y * nextAxial + ny * perp).toFixed(4)),
        ...(sp.gender ? { gender: sp.gender } : {}),
        ...(isAllowedGuideAngle(sp.guideAngle) ? { guideAngle: sp.guideAngle } : {}),
      });
    }
  }

  return [endA, endB, ...extras];
}

/** 取得畫布上單一圖塊所有自製接續點的世界座標（可伸縮管段一律套用單軸伸縮後新管口座標，不受舊靜態 snapPoints 遮蔽） */
export function getElementConnectionWorldPoints(
  el: CanvasElement,
  def: BlockDef | undefined,
  scaleCtx: ScaleContext,
  blockMetadata: Record<string, BlockAttributesConfig> = {}
): ResolvedConnectionPointWorld[] {
  const toWorldGuideFields = (localGuide: GuideDirectionAngle | undefined) => {
    if (!isAllowedGuideAngle(localGuide)) return {};
    const res = transformGuideAngle(localGuide, el);
    return {
      guideAngle: res.worldGuide,
      snappedGuideAngle: res.snappedWorldGuide,
      isGuideValidSixWay: res.isValidSixWay,
    };
  };

  const pipeGeom = getPipeAxisGeometry(el, def, scaleCtx, blockMetadata);
  if (pipeGeom) {
    const wA = localToWorld(el, pipeGeom.scaledLocalA.x, pipeGeom.scaledLocalA.y);
    const wB = localToWorld(el, pipeGeom.scaledLocalB.x, pipeGeom.scaledLocalB.y);
    const out: ResolvedConnectionPointWorld[] = [
      {
        id: pipeGeom.cpA.id,
        index: 0,
        x: wA.x,
        y: wA.y,
        localX: pipeGeom.scaledLocalA.x,
        localY: pipeGeom.scaledLocalA.y,
        ...(pipeGeom.cpA.gender ? { gender: pipeGeom.cpA.gender } : {}),
        ...toWorldGuideFields(pipeGeom.cpA.guideAngle),
      },
      {
        id: pipeGeom.cpB.id,
        index: 1,
        x: wB.x,
        y: wB.y,
        localX: pipeGeom.scaledLocalB.x,
        localY: pipeGeom.scaledLocalB.y,
        ...(pipeGeom.cpB.gender ? { gender: pipeGeom.cpB.gender } : {}),
        ...toWorldGuideFields(pipeGeom.cpB.guideAngle),
      },
    ];
    if (Array.isArray(el.snapPoints) && el.snapPoints.length > 0) {
      for (const sp of el.snapPoints) {
        if (
          !sp ||
          typeof sp.id !== 'string' ||
          sp.id.length === 0 ||
          !Number.isFinite(sp.x) ||
          !Number.isFinite(sp.y)
        ) {
          continue;
        }
        if (sp.id === pipeGeom.cpA.id || sp.id === pipeGeom.cpB.id) continue;
        const w = localToWorld(el, sp.x, sp.y);
        out.push({
          id: sp.id,
          index: out.length,
          x: w.x,
          y: w.y,
          localX: sp.x,
          localY: sp.y,
          ...(sp.gender ? { gender: sp.gender } : {}),
          ...toWorldGuideFields(sp.guideAngle),
        });
      }
    }
    return out;
  }

  const liveCps = getEffectiveConnectionPoints(def, blockMetadata);
  const hasPreservedSnapPoints = Array.isArray(el.snapPoints) && el.snapPoints.length > 0;
  const cps =
    liveCps.length > 0
      ? liveCps
      : hasPreservedSnapPoints
        ? el.snapPoints!.filter(
            (cp): cp is ConnectionPoint =>
              Boolean(cp) &&
              typeof cp.id === 'string' &&
              cp.id.length > 0 &&
              Number.isFinite(cp.x) &&
              Number.isFinite(cp.y)
          )
        : [];
  if (cps.length === 0) {
    if (def?.isCustom && Array.isArray(def.sourceElements) && def.sourceElements.length > 0) {
      const tagged: Array<{ subIdx: number; cp: ResolvedConnectionPointWorld }> = [];
      for (let subIdx = 0; subIdx < def.sourceElements.length; subIdx += 1) {
        const sub = def.sourceElements[subIdx];
        const subDef = getDefById(sub.defId, undefined);
        const subPts = getElementConnectionWorldPoints(sub, subDef, scaleCtx, blockMetadata);
        for (const sp of subPts) {
          const w = localToWorld(el, sp.x, sp.y);
          const subGuide = isAllowedGuideAngle(sp.guideAngle)
            ? toWorldGuideFields(sp.guideAngle)
            : isAllowedGuideAngle(sp.snappedGuideAngle)
              ? toWorldGuideFields(sp.snappedGuideAngle)
              : {};
          tagged.push({
            subIdx,
            cp: {
              id: `grp_${subIdx}_${sp.id}`,
              index: tagged.length,
              x: w.x,
              y: w.y,
              localX: sp.x,
              localY: sp.y,
              ...(sp.gender ? { gender: sp.gender } : {}),
              ...subGuide,
            },
          });
        }
      }
      const internalIdx = new Set<number>();
      for (let i = 0; i < tagged.length; i += 1) {
        for (let j = i + 1; j < tagged.length; j += 1) {
          if (tagged[i].subIdx === tagged[j].subIdx) continue;
          const d = Math.hypot(
            tagged[i].cp.x - tagged[j].cp.x,
            tagged[i].cp.y - tagged[j].cp.y
          );
          if (d <= 1.0) {
            internalIdx.add(i);
            internalIdx.add(j);
          }
        }
      }
      return tagged
        .filter((_, idx) => !internalIdx.has(idx))
        .map((item, idx) => ({ ...item.cp, index: idx }));
    }
    return [];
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
      ...(cp.gender ? { gender: cp.gender } : {}),
      ...toWorldGuideFields(cp.guideAngle),
    };
  });
}

/** 判斷圖塊所有具導引線設定的接續點在目前世界座標下是否皆符合 6 向之一 */
export function areElementGuidesAllValidSixWay(
  worldPts: ResolvedConnectionPointWorld[]
): boolean {
  return worldPts.every(
    (pt) => pt.isGuideValidSixWay !== false && pt.guideAngle !== null
  );
}

const EIGHT_WAY_CANDIDATE_ANGLES = [0, 45, 90, 135, 180, 225, 270, 315] as const;

/**
 * 在貼圖區中為圖塊尋找「所有接續點導引線皆符合 6 向」的合法旋轉角度：
 * - 若未指定 direction：挑選與 desiredAngleDeg 圓周距離最近的合法角度
 * - 若指定 direction ('cw' | 'ccw')：依該方向挑選下一個合法角度（供旋轉鈕／快捷鍵 R 循環切換）
 */
export function resolveNearestSixWayAngleForElement(
  el: CanvasElement,
  desiredAngleDeg: number,
  customBlocks: CustomBlockRecord[] = [],
  blockMetadata: Record<string, BlockAttributesConfig> = {},
  scaleCtx: ScaleContext = { scaleCm: 1, scaleM: 1 },
  direction?: RotationDirection
): number {
  const def = getDefById(el.defId, customBlocks);
  const basePts = getElementConnectionWorldPoints(el, def, scaleCtx, blockMetadata);
  if (basePts.length === 0) {
    return normalizeAngle360(desiredAngleDeg);
  }

  const desired360 = normalizeAngle360(desiredAngleDeg);
  const candidates: number[] = Array.from(EIGHT_WAY_CANDIDATE_ANGLES);
  if (!candidates.some((a) => Math.abs(a - desired360) < 0.5)) {
    candidates.push(desired360);
    candidates.sort((a, b) => a - b);
  }

  const validAngles = candidates.filter((cand) => {
    const probe: CanvasElement = { ...el, angle: cand };
    const pts = getElementConnectionWorldPoints(probe, def, scaleCtx, blockMetadata);
    return areElementGuidesAllValidSixWay(pts);
  });

  if (validAngles.length === 0) {
    return desired360;
  }

  if (direction === 'cw') {
    const EPS = 0.5;
    for (const cand of validAngles) {
      if (cand > desired360 + EPS) return cand;
    }
    return validAngles[0];
  }

  if (direction === 'ccw') {
    const EPS = 0.5;
    for (let i = validAngles.length - 1; i >= 0; i -= 1) {
      if (validAngles[i] < desired360 - EPS) return validAngles[i];
    }
    return validAngles[validAngles.length - 1];
  }

  let best = validAngles[0];
  let bestDist = Infinity;
  for (const cand of validAngles) {
    const rawDiff = Math.abs(desired360 - cand);
    const circDist = Math.min(rawDiff, 360 - rawDiff);
    if (circDist < bestDist - 1e-6) {
      bestDist = circDist;
      best = cand;
    }
  }
  return best;
}

function makeEdgeKey(aEl: string, aCp: string, bEl: string, bCp: string): string {
  const left = `${aEl}::${aCp}`;
  const right = `${bEl}::${bCp}`;
  return left < right ? `${left}<->${right}` : `${right}<->${left}`;
}

/** 收集所有已建立接續連線之端點鍵（format: `${elId}::${cpId}`） */
export function buildOccupiedCpKeys(connections: BlockConnectionEdge[]): Set<string> {
  const keys = new Set<string>();
  for (const edge of connections) {
    keys.add(`${edge.fromElId}::${edge.fromCpId}`);
    keys.add(`${edge.toElId}::${edge.toCpId}`);
  }
  return keys;
}

/**
 * 雙重保險合併有效拓撲連線（供管段變長與固定端判定共用）：
 * 1. 保險層一：保留既有的持久化雙向接續紀錄（`connections`）中雙方物件與接續點皆存在之連線；
/**
 * 純即時幾何距離判定（廢除歷史靜態 occupied / connections 依賴）：
 * 即時比對畫布所有物件接續點的世界座標，凡距離 <= `tolerancePx`（預設 1.5px）且極性相容者
 * 才視為「已連接（佔用）」；一旦使用者手動拉開或改接，分開的點位立即自動恢復為空閒。
 */
export function buildLiveGeometricConnections(
  elements: CanvasElement[],
  customBlocks: CustomBlockRecord[],
  blockMetadata: Record<string, BlockAttributesConfig>,
  scaleCtx: ScaleContext,
  tolerancePx = PIPE_COINCIDENCE_TOLERANCE_PX
): BlockConnectionEdge[] {
  const cpWorldByEl = new Map<string, ResolvedConnectionPointWorld[]>();

  for (const el of elements) {
    const def = getDefById(el.defId, customBlocks);
    const pts = getElementConnectionWorldPoints(el, def, scaleCtx, blockMetadata);
    if (pts.length > 0) {
      cpWorldByEl.set(el.id, pts);
    }
  }

  const liveEdges: BlockConnectionEdge[] = [];
  const seenKeys = new Set<string>();
  const entries = Array.from(cpWorldByEl.entries());

  for (let i = 0; i < entries.length; i += 1) {
    const [elAId, ptsA] = entries[i];
    if (!areElementGuidesAllValidSixWay(ptsA)) continue;
    for (let j = i + 1; j < entries.length; j += 1) {
      const [elBId, ptsB] = entries[j];
      if (!areElementGuidesAllValidSixWay(ptsB)) continue;
      for (const ptA of ptsA) {
        for (const ptB of ptsB) {
          if (!areConnectionGendersCompatible(ptA.gender, ptB.gender)) continue;
          if (!areGuideAnglesCompatible(ptA.guideAngle, ptB.guideAngle)) continue;
          if (Math.hypot(ptA.x - ptB.x, ptA.y - ptB.y) > tolerancePx) continue;
          const key = makeEdgeKey(elAId, ptA.id, elBId, ptB.id);
          if (seenKeys.has(key)) continue;
          seenKeys.add(key);
          liveEdges.push({
            id: `conn_${key}`,
            fromElId: elAId,
            fromCpId: ptA.id,
            toElId: elBId,
            toCpId: ptB.id,
          });
        }
      }
    }
  }

  return liveEdges;
}

/**
 * 依據目前畫布元件實際世界座標與既有連線紀錄，產生完整拓撲邊：
 * 1. 保險層一：保留仍然存在於 `elements` 的既有 `connections`（即使尚未重新對齊）。
 * 2. 保險層二：即時比對畫布所有物件接續點的世界座標，凡距離 <= `tolerancePx`（預設 1.5px ≈ 0.4mm）且極性相容者
 *    自動補齊為相連管件，確保微調貼齊或舊檔載入之黏附管件在管段變長時絕不脫落。
 */
export function buildEffectiveConnectionsForTopology(
  elements: CanvasElement[],
  connections: BlockConnectionEdge[],
  customBlocks: CustomBlockRecord[],
  blockMetadata: Record<string, BlockAttributesConfig>,
  scaleCtx: ScaleContext,
  tolerancePx = PIPE_COINCIDENCE_TOLERANCE_PX
): BlockConnectionEdge[] {
  const elMap = new Map(elements.map((el) => [el.id, el]));
  const cpWorldByEl = new Map<string, ResolvedConnectionPointWorld[]>();
  const cpSetByEl = new Map<string, Set<string>>();

  for (const el of elements) {
    const def = getDefById(el.defId, customBlocks);
    const pts = getElementConnectionWorldPoints(el, def, scaleCtx, blockMetadata);
    if (pts.length > 0) {
      cpWorldByEl.set(el.id, pts);
      cpSetByEl.set(el.id, new Set(pts.map((p) => p.id)));
    }
  }

  const merged: BlockConnectionEdge[] = [];
  const seenKeys = new Set<string>();

  for (const edge of connections) {
    if (edge.fromElId === edge.toElId) continue;
    if (!elMap.has(edge.fromElId) || !elMap.has(edge.toElId)) continue;
    const fromSet = cpSetByEl.get(edge.fromElId);
    const toSet = cpSetByEl.get(edge.toElId);
    if (!fromSet?.has(edge.fromCpId) || !toSet?.has(edge.toCpId)) continue;
    const key = makeEdgeKey(edge.fromElId, edge.fromCpId, edge.toElId, edge.toCpId);
    if (seenKeys.has(key)) continue;
    seenKeys.add(key);
    merged.push(edge);
  }

  const entries = Array.from(cpWorldByEl.entries());
  for (let i = 0; i < entries.length; i += 1) {
    const [elAId, ptsA] = entries[i];
    if (!areElementGuidesAllValidSixWay(ptsA)) continue;
    for (let j = i + 1; j < entries.length; j += 1) {
      const [elBId, ptsB] = entries[j];
      if (!areElementGuidesAllValidSixWay(ptsB)) continue;
      for (const ptA of ptsA) {
        for (const ptB of ptsB) {
          if (!areConnectionGendersCompatible(ptA.gender, ptB.gender)) continue;
          if (!areGuideAnglesCompatible(ptA.guideAngle, ptB.guideAngle)) continue;
          if (Math.hypot(ptA.x - ptB.x, ptA.y - ptB.y) > tolerancePx) continue;
          const key = makeEdgeKey(elAId, ptA.id, elBId, ptB.id);
          if (seenKeys.has(key)) continue;
          seenKeys.add(key);
          merged.push({
            id: `conn_${key}`,
            fromElId: elAId,
            fromCpId: ptA.id,
            toElId: elBId,
            toCpId: ptB.id,
          });
        }
      }
    }
  }

  return merged;
}

/**
 * 依據目前畫布元件實際世界座標，清理無效或已拉開脫離的拓撲邊，
 * 並為 `movedElIds` 與其他元件重合（距離 <= tolerancePx）且極性相容的接續點建立新接續邊。
 */
export function reconcileConnections(
  elements: CanvasElement[],
  connections: BlockConnectionEdge[],
  customBlocks: CustomBlockRecord[],
  blockMetadata: Record<string, BlockAttributesConfig>,
  scaleCtx: ScaleContext,
  movedElIds?: Set<string>,
  tolerancePx = 2.5,
  enforceSixWayGuides = true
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
    const srcList = Array.from(srcPts.values());
    if (enforceSixWayGuides && !areElementGuidesAllValidSixWay(srcList)) continue;
    for (const srcPt of srcList) {
      for (const [dstId, dstPts] of cpWorldByEl.entries()) {
        if (dstId === srcId) continue;
        const dstList = Array.from(dstPts.values());
        if (enforceSixWayGuides && !areElementGuidesAllValidSixWay(dstList)) continue;
        for (const dstPt of dstList) {
          if (!areConnectionGendersCompatible(srcPt.gender, dstPt.gender)) continue;
          if (enforceSixWayGuides && !areGuideAnglesCompatible(srcPt.guideAngle, dstPt.guideAngle)) continue;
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

/**
 * 將觸控拖曳旋轉角度依三向鎖定狀態吸附：
 * - triAxisLock === true：以圓周最短角距吸附至最近的 ISOMETRIC_ANGLES（0° / 45° / 90° / 180° / 225° / 270°）
 * - triAxisLock === false：正規化至 [0, 360) 並以 1° 為單位平滑自由旋轉
 */
export function snapDragRotationAngle(rawDeg: number, triAxisLock: boolean): number {
  const norm = normalizeAngle360(rawDeg || 0);
  if (!triAxisLock) {
    const rounded = Math.round(norm) % 360;
    return rounded < 0 ? rounded + 360 : rounded;
  }
  let best: number = ISOMETRIC_ANGLES[0];
  let bestDist = Infinity;
  for (const candidate of ISOMETRIC_ANGLES) {
    const rawDiff = Math.abs(norm - candidate);
    const circDist = Math.min(rawDiff, 360 - rawDiff);
    if (circDist < bestDist) {
      bestDist = circDist;
      best = candidate;
    }
  }
  return best;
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
 * 結合「持久化接續邊 + 即時世界座標重合（1.5px）」判定可伸縮管段目前之固定端與錨點狀態，
 * 供畫布端點把手顯示與浮動列「固定 A/B」按鈕與實際變長運算 100% 保持一致。
 */
export function resolvePipeAnchorWithCoincidence(
  el: CanvasElement,
  elements: CanvasElement[],
  connections: BlockConnectionEdge[],
  customBlocks: CustomBlockRecord[],
  blockMetadata: Record<string, BlockAttributesConfig>,
  scaleCtx: ScaleContext,
  tolerancePx = PIPE_COINCIDENCE_TOLERANCE_PX
): {
  fixedEndIndex: 0 | 1;
  connectedA: boolean;
  connectedB: boolean;
  canToggleAnchor: boolean;
  effectiveConnections: BlockConnectionEdge[];
} | null {
  const def = getDefById(el.defId, customBlocks);
  if (!isBlockResizablePipe(def, blockMetadata)) return null;
  const worldCps = getElementConnectionWorldPoints(el, def, scaleCtx, blockMetadata);
  if (worldCps.length < 2) return null;
  const effectiveConnections = buildEffectiveConnectionsForTopology(
    elements,
    connections,
    customBlocks,
    blockMetadata,
    scaleCtx,
    tolerancePx
  );
  const anchorInfo = resolvePipeFixedEndIndex(
    el,
    effectiveConnections,
    worldCps[0].id,
    worldCps[1].id
  );
  return {
    ...anchorInfo,
    effectiveConnections,
  };
}

/**
 * 管段圖塊變更尺寸（公尺數與可選角度）並同步推移整串下游圖塊（核心不可覆蓋幾何規則）：
 * - 雙重保險：變長前合併「持久化雙向接續紀錄」與「即時世界座標重合（<= 1.5px）」建立完整拓撲圖
 * - 固定端世界座標完全不動，絕不斷開既有接續關係
 * - 本體活動端接續點與沿線比例接續點即時同步寫回 `nextPipe.snapPoints`
 * - 可動端沿管軸更新至新世界座標 B_new，計算位移 ΔP = B_new - B_old
 * - 下游 BFS 走訪出的整串連通圖塊（排除固定端一側）同步平行推移 ΔP，所有接續點保持 100% 緊密黏附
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
    return { ok: false, reason: 'NOT_RESIZABLE_PIPE', elements, connections, movedDownstreamIds: [] };
  }
  const def = getDefById(pipeEl.defId, customBlocks);
  if (!isBlockResizablePipe(def, blockMetadata)) {
    return { ok: false, reason: 'NOT_RESIZABLE_PIPE', elements, connections, movedDownstreamIds: [] };
  }

  const oldWorldPts = getElementConnectionWorldPoints(pipeEl, def, scaleCtx, blockMetadata);
  if (oldWorldPts.length < 2) {
    return { ok: false, reason: 'NOT_RESIZABLE_PIPE', elements, connections, movedDownstreamIds: [] };
  }

  // 雙重保險：合併既有持久化接續邊 + 即時世界座標重合（<= 2.5px），確保門型管路上下游連動不遺漏
  const effectiveConnections = buildEffectiveConnectionsForTopology(
    elements,
    connections,
    customBlocks,
    blockMetadata,
    scaleCtx,
    2.5
  );

  const anchorInfo = resolvePipeFixedEndIndex(
    pipeEl,
    effectiveConnections,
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
    effectiveConnections
  );
  if (hasLoop) {
    return {
      ok: false,
      reason: 'CLOSED_LOOP',
      elements,
      connections: effectiveConnections,
      movedDownstreamIds: [],
      fixedEndIndex,
    };
  }

  const clampedLengthM = Math.max(
    MIN_PIPE_LENGTH_M,
    Math.min(MAX_PIPE_LENGTH_M, Number(newLengthM) || MIN_PIPE_LENGTH_M)
  );
  const candidatePipe: CanvasElement = {
    ...pipeEl,
    lengthM: clampedLengthM,
    omitDraw: false,
    ...(options.newAngleDeg !== undefined ? { angle: normalizeAngleDeg(options.newAngleDeg) } : {}),
  };

  // 同步更新管段本體的 snapPoints 至伸縮後的新管口與沿線比例座標
  const syncedSnapPoints = computeSyncedPipeSnapPoints(
    candidatePipe,
    def,
    scaleCtx,
    blockMetadata,
    pipeEl.lengthM
  );
  if (syncedSnapPoints) {
    candidatePipe.snapPoints = syncedSnapPoints;
  }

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
      const itemDef = getDefById(item.defId, customBlocks);
      const itemSyncedSnap =
        Array.isArray(item.snapPoints) &&
        item.snapPoints.length > 0 &&
        isBlockResizablePipe(itemDef, blockMetadata)
          ? computeSyncedPipeSnapPoints(item, itemDef, scaleCtx, blockMetadata, item.lengthM)
          : null;
      return {
        ...item,
        x: Number((item.x + delta.x).toFixed(4)),
        y: Number((item.y + delta.y).toFixed(4)),
        ...(itemSyncedSnap ? { snapPoints: itemSyncedSnap } : {}),
      };
    }
    return item;
  });

  return {
    ok: true,
    elements: nextElements,
    connections: effectiveConnections,
    movedDownstreamIds: Array.from(downstreamIds),
    fixedEndIndex,
    delta,
    newLengthM: clampedLengthM,
  };
}
