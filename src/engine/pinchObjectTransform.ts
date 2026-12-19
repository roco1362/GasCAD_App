import { getDefById } from '../data/blocks';
import type { BlockAttributesConfig, CustomBlockRecord, ScaleContext } from '../types/block';
import type { CanvasElement } from '../types/element';
import type { BlockConnectionEdge } from '../types/project';
import {
  collectDownstreamElementsBFS,
  getElementConnectionWorldPoints,
  resolveNearestSixWayAngleForElement,
  snapDragRotationAngle,
} from './connectionTopology';
import { clampElementScale } from './elementScale';
import { getElementLabelPose, getElementScale, getUnionBounds } from './geometry';

export interface MultiTouchObjectTransformResult {
  elements: CanvasElement[];
  changed: boolean;
  scaled: boolean;
  rotated: boolean;
  scalePercent: number | null;
  angleDeg: number | null;
  movedDownstreamIds: string[];
}

/**
 * 計算雙指連線的角度（度，-180～180）
 */
export function getTwoFingerAngleDeg(
  p1: { x: number; y: number },
  p2: { x: number; y: number }
): number {
  return (Math.atan2(p2.y - p1.y, p2.x - p1.x) * 180) / Math.PI;
}

/**
 * 計算兩個角度之間的最短有號角差（-180～180）
 */
export function shortestAngleDeltaDeg(fromDeg: number, toDeg: number): number {
  let diff = ((toDeg - fromDeg) % 360 + 540) % 360 - 180;
  if (diff === -180) diff = 180;
  return diff;
}

/**
 * 貼圖區選取物件雙指「等比例縮放＋旋轉」純函式：
 * - 縮放：僅對開啟 `stretchUnlocked`（且非鎖定／非圖框）之選取物件生效，不限制顏色或 6 屬性；
 * - 旋轉：僅對未開啟 `rotationLocked`（且非鎖定）之選取物件生效；
 *   - 若 `enforceSixWayGuides` 為 true（貼圖區）且物件具接續點，則自動吸附至所有導引線皆符合 6 向的最近合法角度（支援水平管轉至 315°/135° 對齊 45°/225° 斜軸）；
 *   - 否則依 `triAxisLock` 套用三向角度吸附（0/45/90/180/225/270）；
 * - 以手勢起始時選取群組的幾何中心為共同縮放與旋轉基準點；
 * - 若提供 `baseConnections`，同步依各連接點之世界座標位移 `(Δx, Δy)` 平移所吸附的整串非迴路下游分支（保持下游尺寸與角度不變）。
 */
export function applyMultiTouchObjectTransform(params: {
  baseElements: CanvasElement[];
  selectedIds: string[];
  scaleFactor: number;
  deltaAngleDeg: number;
  triAxisLock: boolean;
  scaleCtx: ScaleContext;
  customBlocks?: CustomBlockRecord[];
  blockMetadata?: Record<string, BlockAttributesConfig>;
  baseConnections?: BlockConnectionEdge[];
  enforceSixWayGuides?: boolean;
}): MultiTouchObjectTransformResult {
  const {
    baseElements,
    selectedIds,
    scaleFactor,
    deltaAngleDeg,
    triAxisLock,
    scaleCtx,
    customBlocks = [],
    blockMetadata = {},
    baseConnections = [],
    enforceSixWayGuides = false,
  } = params;

  const resolveTargetAngle = (el: CanvasElement, rawAngleDeg: number): number => {
    if (enforceSixWayGuides) {
      const def = getDefById(el.defId, customBlocks);
      const pts = getElementConnectionWorldPoints(el, def, scaleCtx, blockMetadata);
      if (pts.length > 0) {
        return resolveNearestSixWayAngleForElement(
          el,
          rawAngleDeg,
          customBlocks,
          blockMetadata,
          scaleCtx
        );
      }
    }
    return snapDragRotationAngle(rawAngleDeg, triAxisLock);
  };

  const selSet = new Set(selectedIds);
  const selectedTargets = baseElements.filter((el) => selSet.has(el.id) && !el.locked);
  if (selectedTargets.length === 0) {
    return {
      elements: baseElements,
      changed: false,
      scaled: false,
      rotated: false,
      scalePercent: null,
      angleDeg: null,
      movedDownstreamIds: [],
    };
  }

  const union = getUnionBounds(selectedTargets, scaleCtx, customBlocks, blockMetadata);
  const cx = union ? (union.minX + union.maxX) / 2 : selectedTargets[0].x;
  const cy = union ? (union.minY + union.maxY) / 2 : selectedTargets[0].y;

  // 1. 計算可縮放目標（stretchUnlocked === true 且非圖框）與邊界夾緊後之有效縮放倍率
  const scalableTargets = selectedTargets.filter((el) => {
    const def = getDefById(el.defId, customBlocks);
    return Boolean(el.stretchUnlocked) && Boolean(def && !def.isFrame);
  });
  const scalableIds = new Set(scalableTargets.map((el) => el.id));

  let effectiveScaleRatio = 1;
  if (scalableTargets.length > 0 && Number.isFinite(scaleFactor) && scaleFactor > 0) {
    effectiveScaleRatio = scaleFactor;
    for (const el of scalableTargets) {
      const prevScale = getElementScale(el);
      const nextScale = clampElementScale(prevScale * effectiveScaleRatio);
      const clampedRatio = nextScale / prevScale;
      if (scaleFactor > 1) {
        effectiveScaleRatio = Math.min(effectiveScaleRatio, clampedRatio);
      } else {
        effectiveScaleRatio = Math.max(effectiveScaleRatio, clampedRatio);
      }
    }
  }
  const hasScaleChange = scalableIds.size > 0 && Math.abs(effectiveScaleRatio - 1) >= 1e-4;

  // 2. 計算可旋轉目標（!rotationLocked）與吸附後之有效角度變化
  const rotatableTargets = selectedTargets.filter((el) => !el.rotationLocked);
  const rotatableIds = new Set(rotatableTargets.map((el) => el.id));

  let appliedDeltaDeg = 0;
  let leadFinalAngle: number | null = null;
  if (rotatableTargets.length > 0 && Number.isFinite(deltaAngleDeg)) {
    const leadRot = rotatableTargets[0];
    const rawTarget = (leadRot.angle || 0) + deltaAngleDeg;
    const snappedTarget = resolveTargetAngle(leadRot, rawTarget);
    leadFinalAngle = snappedTarget;
    appliedDeltaDeg = shortestAngleDeltaDeg(leadRot.angle || 0, snappedTarget);
  }
  const hasRotateChange = rotatableIds.size > 0 && Math.abs(appliedDeltaDeg) >= 0.01;

  if (!hasScaleChange && !hasRotateChange) {
    return {
      elements: baseElements,
      changed: false,
      scaled: false,
      rotated: false,
      scalePercent:
        scalableTargets.length > 0 ? Math.round(getElementScale(scalableTargets[0]) * 100) : null,
      angleDeg: rotatableTargets.length > 0 ? Math.round(rotatableTargets[0].angle || 0) : null,
      movedDownstreamIds: [],
    };
  }

  const rad = (appliedDeltaDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);

  let changed = false;
  const transformedById = new Map<string, CanvasElement>();
  let nextElements = baseElements.map((el) => {
    if (!selSet.has(el.id) || el.locked) return el;
    const canScaleEl = hasScaleChange && scalableIds.has(el.id);
    const canRotateEl = hasRotateChange && rotatableIds.has(el.id);
    if (!canScaleEl && !canRotateEl) return el;

    let rx = el.x - cx;
    let ry = el.y - cy;

    if (canScaleEl) {
      rx *= effectiveScaleRatio;
      ry *= effectiveScaleRatio;
    }
    if (canRotateEl) {
      const nx = rx * cos - ry * sin;
      const ny = rx * sin + ry * cos;
      rx = nx;
      ry = ny;
    }

    const nextEl: CanvasElement = {
      ...el,
      x: Number((cx + rx).toFixed(2)),
      y: Number((cy + ry).toFixed(2)),
    };

    if (canScaleEl) {
      const nextScale = clampElementScale(getElementScale(el) * effectiveScaleRatio);
      if (Math.abs(nextScale - 1) < 1e-4) {
        delete nextEl.scale;
      } else {
        nextEl.scale = nextScale;
      }
    }

    if (canRotateEl) {
      const nextAngle = resolveTargetAngle(el, (el.angle || 0) + appliedDeltaDeg);
      nextEl.angle = nextAngle;
      nextEl.labelAngle = getElementLabelPose(nextEl, getDefById(nextEl.defId, customBlocks)).angleDeg;
    }

    changed = true;
    transformedById.set(el.id, nextEl);
    return nextEl;
  });

  // 3. 依各連接點世界座標位移，同步平移對應的非迴路下游分支（保持下游尺寸與角度不變）
  const downstreamDeltaMap = new Map<string, { dx: number; dy: number }>();
  if (changed && baseConnections.length > 0) {
    for (const oldEl of selectedTargets) {
      const newEl = transformedById.get(oldEl.id);
      if (!newEl) continue;
      const def = getDefById(oldEl.defId, customBlocks);
      const oldCps = getElementConnectionWorldPoints(oldEl, def, scaleCtx, blockMetadata);
      const newCps = getElementConnectionWorldPoints(newEl, def, scaleCtx, blockMetadata);
      for (const oldCp of oldCps) {
        const newCp = newCps.find((cp) => cp.id === oldCp.id);
        if (!newCp) continue;
        const dx = newCp.x - oldCp.x;
        const dy = newCp.y - oldCp.y;
        if (Math.hypot(dx, dy) < 1e-4) continue;
        const { hasLoop, downstreamIds } = collectDownstreamElementsBFS(
          oldEl.id,
          oldCp.id,
          baseConnections
        );
        if (hasLoop) continue;
        for (const dsId of downstreamIds) {
          if (selSet.has(dsId) || downstreamDeltaMap.has(dsId)) continue;
          downstreamDeltaMap.set(dsId, { dx, dy });
        }
      }
    }
  }

  const movedDownstreamIds: string[] = [];
  if (downstreamDeltaMap.size > 0) {
    nextElements = nextElements.map((el) => {
      const delta = downstreamDeltaMap.get(el.id);
      if (!delta || el.locked) return el;
      movedDownstreamIds.push(el.id);
      return {
        ...el,
        x: Number((el.x + delta.dx).toFixed(2)),
        y: Number((el.y + delta.dy).toFixed(2)),
      };
    });
  }

  const leadScaledEl =
    scalableTargets.length > 0
      ? nextElements.find((el) => el.id === scalableTargets[0].id)
      : undefined;

  return {
    elements: nextElements,
    changed,
    scaled: hasScaleChange,
    rotated: hasRotateChange,
    scalePercent: leadScaledEl ? Math.round(getElementScale(leadScaledEl) * 100) : null,
    angleDeg: hasRotateChange ? leadFinalAngle : null,
    movedDownstreamIds,
  };
}
