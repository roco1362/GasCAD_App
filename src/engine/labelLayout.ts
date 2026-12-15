import type { BlockAttributesConfig, BlockDef, ScaleContext } from '../types/block';
import type { CanvasElement, Point } from '../types/element';
import { getPipeAxisGeometry, isBlockResizablePipe } from './connectionTopology';
import {
  getElementLabelColor,
  getElementLabelText,
  localToWorld,
  normalizeReadableLineAngle,
} from './geometry';
import { escXml, getPipeHalfPx } from './scale';

/** 線型圖塊標示文字沿線滑動之相對比例範圍（允許自由滑出端點之外以避開管件與控制點） */
export const LINEAR_LABEL_MIN_RATIO = -10;
export const LINEAR_LABEL_MAX_RATIO = 11;
export const LINEAR_LABEL_DEFAULT_RATIO = 0.5;
export const LINEAR_LABEL_DEFAULT_SIDE: -1 | 1 = -1;
/** 跨線切換上下側時的遲滯帶（px），避免指標緊貼管線中心線時來回抖動 */
export const LINEAR_LABEL_SIDE_HYSTERESIS_PX = 4;
/** 文字與管線外緣間的最小視覺淨空間距（px） */
export const LINEAR_LABEL_CLEARANCE_GAP_PX = 6;
/** 拖曳文字靠近標準貼線位置時的輕微磁吸門檻（px） */
export const LINEAR_LABEL_SNAP_THRESHOLD_PX = 6;

/** 非線性圖塊兩段式引線預設折點偏移量（相對圖塊中心，右上 45°） */
export const DEFAULT_LEADER_ELBOW_OFFSET: Point = { x: 24, y: -24 };
/** 非線性圖塊文字位於水平底線正上方的視覺間距（px） */
export const LEADER_TEXT_ABOVE_GAP_PX = 4;
/** 水平底線最小長度（px） */
export const LEADER_MIN_SHELF_PX = 36;

const SELF_CONTAINED_ANNOTATION_IDS = new Set(['spec_leader', 'gps_of_dp', 'compass_north']);

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function round2(v: number): number {
  return Number(v.toFixed(2));
}

function round4(v: number): number {
  return Number(v.toFixed(4));
}

/** 判斷是否屬於「線型圖塊／線段」（採沿線平行自動翻正與滑動排版） */
export function isLinearLabelElement(
  el: Pick<CanvasElement, 'defId' | 'measureMode'>,
  def: BlockDef | undefined,
  blockMetadata: Record<string, BlockAttributesConfig> = {}
): boolean {
  if (
    el.defId === 'draw_line' ||
    el.defId === 'draw_curve' ||
    el.defId === 'building_line' ||
    el.defId === 'ditch_line'
  ) {
    return true;
  }
  if (!def || def.isFrame || def.isDrawShape) return false;
  if (def.isScalablePipe) return true;
  if (isBlockResizablePipe(def, blockMetadata)) return true;
  if (el.measureMode === 'METER' && !SELF_CONTAINED_ANNOTATION_IDS.has(def.id)) {
    return true;
  }
  return false;
}

/** 判斷是否屬於「非線性零件圖塊」（採兩段式折線引線標示：斜線＋水平線＋文字） */
export function isNonLinearLeaderElement(
  el: Pick<CanvasElement, 'defId' | 'measureMode'>,
  def: BlockDef | undefined,
  blockMetadata: Record<string, BlockAttributesConfig> = {}
): boolean {
  if (!def || def.isFrame || def.isDrawShape) return false;
  if (SELF_CONTAINED_ANNOTATION_IDS.has(def.id)) return false;
  return !isLinearLabelElement(el, def, blockMetadata);
}

/** 估算標示文字渲染寬度（px），用於決定水平引線最小包覆寬度與觸控熱區 */
export function estimateLabelTextWidthPx(labelText: string, fontSize = 12.5): number {
  if (!labelText) return 0;
  let units = 0;
  for (const ch of labelText) {
    if (/[\u2e80-\u9fff\uf900-\ufaff\uff00-\uffef]/.test(ch)) {
      units += 1.02;
    } else if (/[\s\-.:,/|]/.test(ch)) {
      units += 0.42;
    } else {
      units += 0.64;
    }
  }
  return Math.max(fontSize * 1.4, units * fontSize);
}

/** 取得線型圖塊目前生效之線寬（px），供法線安全間距計算避免文字壓線 */
export function getEffectiveLinearStrokeWidth(
  el: Pick<CanvasElement, 'defId' | 'strokeWidth' | 'measureMode'>,
  def: BlockDef | undefined,
  blockMetadata: Record<string, BlockAttributesConfig> = {}
): number {
  if (typeof el.strokeWidth === 'number' && Number.isFinite(el.strokeWidth) && el.strokeWidth > 0) {
    return el.strokeWidth;
  }
  if (el.defId === 'building_line' || el.defId === 'ditch_line') return 2.0;
  if (
    def?.isScalablePipe ||
    isBlockResizablePipe(def, blockMetadata) ||
    el.measureMode === 'METER'
  ) {
    return 3.0;
  }
  return 2.2;
}

/**
 * 依線段線寬與文字字級計算不壓線之基線法線偏移量（在旋轉後的文字局部座標系中，+Y 向下）：
 * - side = -1（上側）：文字基線位於線段上緣上方 CLEARANCE_GAP，字形向上延伸不壓線
 * - side = +1（下側）：文字基線再下移 0.78 * fontSize，使字形頂緣距離線段下緣維持對稱淨空
 */
export function computeLinearLabelNormalBaselineY(
  strokeWidth: number,
  fontSize: number,
  side: -1 | 1
): number {
  const sw = Math.max(1, Number.isFinite(strokeWidth) ? strokeWidth : 2.2);
  const fs = Math.max(8, Number.isFinite(fontSize) ? fontSize : 12.5);
  const halfStroke = sw / 2;
  if (side === -1) {
    return round2(-(halfStroke + LINEAR_LABEL_CLEARANCE_GAP_PX));
  }
  return round2(halfStroke + LINEAR_LABEL_CLEARANCE_GAP_PX + fs * 0.78);
}

export interface LinearSegmentWorld {
  p1: Point;
  p2: Point;
  lengthPx: number;
  isCurve: boolean;
  ctrl?: Point;
}

/** 取得線型物件於世界座標下的幾何起終點（完整支援旋轉、鏡像與單軸伸縮管段） */
export function getLinearElementSegment(
  el: CanvasElement,
  def: BlockDef | undefined,
  scaleCtx: ScaleContext = { scaleCm: 1, scaleM: 1 },
  blockMetadata: Record<string, BlockAttributesConfig> = {}
): LinearSegmentWorld {
  if (el.defId === 'draw_line') {
    const p1 = localToWorld(el, el.x1 ?? -40, el.y1 ?? 0);
    const p2 = localToWorld(el, el.x2 ?? 40, el.y2 ?? 0);
    return { p1, p2, lengthPx: Math.hypot(p2.x - p1.x, p2.y - p1.y), isCurve: false };
  }

  if (el.defId === 'draw_curve') {
    const p1 = localToWorld(el, el.x1 ?? -40, el.y1 ?? 0);
    const p2 = localToWorld(el, el.x2 ?? 40, el.y2 ?? 0);
    const ctrl = localToWorld(el, el.cx ?? 0, el.cy ?? -28);
    return { p1, p2, ctrl, lengthPx: Math.hypot(p2.x - p1.x, p2.y - p1.y), isCurve: true };
  }

  const pipeAxis = getPipeAxisGeometry(el, def, scaleCtx, blockMetadata);
  if (pipeAxis) {
    const p1 = localToWorld(el, pipeAxis.scaledLocalA.x, pipeAxis.scaledLocalA.y);
    const p2 = localToWorld(el, pipeAxis.scaledLocalB.x, pipeAxis.scaledLocalB.y);
    return { p1, p2, lengthPx: Math.hypot(p2.x - p1.x, p2.y - p1.y), isCurve: false };
  }

  if (def?.isScalablePipe) {
    const half = getPipeHalfPx(
      {
        lengthM: el.lengthM || def.defaultLengthM || 1,
        omitDraw: Boolean(el.omitDraw ?? def.defaultOmit),
      },
      false,
      scaleCtx
    );
    const p1 = localToWorld(el, -half, 0);
    const p2 = localToWorld(el, half, 0);
    return { p1, p2, lengthPx: Math.hypot(p2.x - p1.x, p2.y - p1.y), isCurve: false };
  }

  if (el.defId === 'building_line' || el.defId === 'ditch_line') {
    const p1 = localToWorld(el, -110, 0);
    const p2 = localToWorld(el, 110, 0);
    return { p1, p2, lengthPx: Math.hypot(p2.x - p1.x, p2.y - p1.y), isCurve: false };
  }

  const half = def?.customBounds ? Math.max(24, def.customBounds.width / 2) : 40;
  const p1 = localToWorld(el, -half, 0);
  const p2 = localToWorld(el, half, 0);
  return { p1, p2, lengthPx: Math.hypot(p2.x - p1.x, p2.y - p1.y), isCurve: false };
}

function evalCurvePointAndTangent(
  p1: Point,
  ctrl: Point,
  p2: Point,
  ratio: number
): { anchor: Point; tangent: Point } {
  const u = clamp(ratio, 0, 1);
  const mu = 1 - u;
  const bx = mu * mu * p1.x + 2 * mu * u * ctrl.x + u * u * p2.x;
  const by = mu * mu * p1.y + 2 * mu * u * ctrl.y + u * u * p2.y;
  const tx = 2 * mu * (ctrl.x - p1.x) + 2 * u * (p2.x - ctrl.x);
  const ty = 2 * mu * (ctrl.y - p1.y) + 2 * u * (p2.y - ctrl.y);
  const tLen = Math.hypot(tx, ty);
  const chordLen = Math.hypot(p2.x - p1.x, p2.y - p1.y);
  const ux = tLen > 1e-4 ? tx / tLen : chordLen > 1e-4 ? (p2.x - p1.x) / chordLen : 1;
  const uy = tLen > 1e-4 ? ty / tLen : chordLen > 1e-4 ? (p2.y - p1.y) / chordLen : 0;

  if (ratio < 0 || ratio > 1) {
    const extra = (ratio - u) * Math.max(chordLen, 40);
    return {
      anchor: { x: bx + ux * extra, y: by + uy * extra },
      tangent: { x: ux, y: uy },
    };
  }
  return {
    anchor: { x: bx, y: by },
    tangent: { x: ux, y: uy },
  };
}

export interface LinearLabelLayout {
  x: number;
  y: number;
  angleDeg: number;
  baselineOffsetY: number;
  labelPosRatio: number;
  labelSide: -1 | 1;
  strokeWidth: number;
  fontSize: number;
  unitTangent: Point;
  unitNormal: Point;
  /** 文字視覺中心的世界座標（供點擊熱區定位） */
  textCenterWorld: Point;
  /** 旋轉後文字局部座標中的垂直中心點 Y */
  localCenterY: number;
  segment: LinearSegmentWorld;
}

/** 計算線型圖塊的平行文字排版幾何（永遠平行於線、自動防倒立、依線寬保持不壓線間距） */
export function computeLinearLabelLayout(
  el: CanvasElement,
  def: BlockDef | undefined,
  scaleCtx: ScaleContext = { scaleCm: 1, scaleM: 1 },
  blockMetadata: Record<string, BlockAttributesConfig> = {}
): LinearLabelLayout {
  const segment = getLinearElementSegment(el, def, scaleCtx, blockMetadata);
  const labelPosRatio =
    typeof el.labelPosRatio === 'number' && Number.isFinite(el.labelPosRatio)
      ? clamp(el.labelPosRatio, LINEAR_LABEL_MIN_RATIO, LINEAR_LABEL_MAX_RATIO)
      : LINEAR_LABEL_DEFAULT_RATIO;
  const labelSide: -1 | 1 = el.labelSide === 1 ? 1 : LINEAR_LABEL_DEFAULT_SIDE;

  let anchor: Point;
  let rawDeg: number;

  if (segment.isCurve && segment.ctrl) {
    const evaluated = evalCurvePointAndTangent(segment.p1, segment.ctrl, segment.p2, labelPosRatio);
    anchor = evaluated.anchor;
    rawDeg = (Math.atan2(evaluated.tangent.y, evaluated.tangent.x) * 180) / Math.PI;
  } else {
    anchor = {
      x: segment.p1.x + labelPosRatio * (segment.p2.x - segment.p1.x),
      y: segment.p1.y + labelPosRatio * (segment.p2.y - segment.p1.y),
    };
    rawDeg =
      segment.lengthPx > 1e-4
        ? (Math.atan2(segment.p2.y - segment.p1.y, segment.p2.x - segment.p1.x) * 180) / Math.PI
        : el.angle || 0;
  }

  const angleDeg =
    el.labelOrientation === 'horizontal' ? 0 : normalizeReadableLineAngle(rawDeg);
  const rad = (angleDeg * Math.PI) / 180;
  const unitTangent: Point = { x: Math.cos(rad), y: Math.sin(rad) };
  const unitNormal: Point = { x: -Math.sin(rad), y: Math.cos(rad) };
  const strokeWidth = getEffectiveLinearStrokeWidth(el, def, blockMetadata);
  const fontSize = el.fontSize || 12.5;
  const defaultBaselineY = computeLinearLabelNormalBaselineY(strokeWidth, fontSize, labelSide);
  const normalOffset =
    typeof el.labelNormalOffsetPx === 'number' && Number.isFinite(el.labelNormalOffsetPx)
      ? el.labelNormalOffsetPx
      : 0;
  const baselineOffsetY = round2(defaultBaselineY + normalOffset);
  const localCenterY = round2(baselineOffsetY - fontSize * 0.38);
  const textCenterWorld: Point = {
    x: anchor.x + unitNormal.x * localCenterY,
    y: anchor.y + unitNormal.y * localCenterY,
  };

  return {
    x: anchor.x,
    y: anchor.y,
    angleDeg,
    baselineOffsetY,
    labelPosRatio,
    labelSide,
    strokeWidth,
    fontSize,
    unitTangent,
    unitNormal,
    textCenterWorld,
    localCenterY,
    segment,
  };
}

export interface LinearLabelGrabOffset {
  alongPx: number;
  normalPx: number;
}

/** 計算拖曳起始點與現行文字中心在線段軸向與法線向上的 2D 抓握偏差（px），避免按下瞬間跳動 */
export function computeLinearLabelGrabOffset(
  pointerWorld: Point,
  el: CanvasElement,
  def: BlockDef | undefined,
  scaleCtx: ScaleContext = { scaleCm: 1, scaleM: 1 },
  blockMetadata: Record<string, BlockAttributesConfig> = {}
): LinearLabelGrabOffset {
  const layout = computeLinearLabelLayout(el, def, scaleCtx, blockMetadata);
  const seg = layout.segment;
  const len = seg.lengthPx;
  const ex = len > 1e-4 ? (seg.p2.x - seg.p1.x) / len : layout.unitTangent.x;
  const ey = len > 1e-4 ? (seg.p2.y - seg.p1.y) / len : layout.unitTangent.y;
  const alongPx = (pointerWorld.x - layout.x) * ex + (pointerWorld.y - layout.y) * ey;
  const normalPx =
    (pointerWorld.x - layout.textCenterWorld.x) * layout.unitNormal.x +
    (pointerWorld.y - layout.textCenterWorld.y) * layout.unitNormal.y;
  return { alongPx, normalPx };
}

/** 計算拖曳起始點與現行文字錨點在線段軸向上的抓握偏差（px），避免按下瞬間跳動 */
export function computeLinearLabelGrabOffsetPx(
  pointerWorld: Point,
  el: CanvasElement,
  def: BlockDef | undefined,
  scaleCtx: ScaleContext = { scaleCm: 1, scaleM: 1 },
  blockMetadata: Record<string, BlockAttributesConfig> = {}
): number {
  return computeLinearLabelGrabOffset(pointerWorld, el, def, scaleCtx, blockMetadata).alongPx;
}

/**
 * 將拖曳指標世界座標投影至線段切線與法線 2D 座標系：
 * - 沿線可自由滑出端點外（`labelPosRatio`），法線方向可自由拉離管線（`labelNormalOffsetPx`）
 * - 當拖回接近標準貼線間距（`< 6px`）時自動輕微磁吸回預設距離（`labelNormalOffsetPx = 0`）
 */
export function projectPointerOntoLinearLabel(
  pointerWorld: Point,
  el: CanvasElement,
  def: BlockDef | undefined,
  scaleCtx: ScaleContext = { scaleCm: 1, scaleM: 1 },
  blockMetadata: Record<string, BlockAttributesConfig> = {},
  grabOffset: number | LinearLabelGrabOffset = 0
): {
  labelPosRatio: number;
  labelSide: -1 | 1;
  labelNormalOffsetPx: number;
  anchorWorld: Point;
} {
  const grabAlongOffsetPx = typeof grabOffset === 'number' ? grabOffset : grabOffset.alongPx;
  const grabNormalOffsetPx = typeof grabOffset === 'number' ? 0 : grabOffset.normalPx;

  const layout = computeLinearLabelLayout(el, def, scaleCtx, blockMetadata);
  const seg = layout.segment;
  const len = Math.max(1, seg.lengthPx);
  const ex = seg.lengthPx > 1e-4 ? (seg.p2.x - seg.p1.x) / seg.lengthPx : layout.unitTangent.x;
  const ey = seg.lengthPx > 1e-4 ? (seg.p2.y - seg.p1.y) / seg.lengthPx : layout.unitTangent.y;

  const rawAlong =
    (pointerWorld.x - seg.p1.x) * ex + (pointerWorld.y - seg.p1.y) * ey - grabAlongOffsetPx;
  const nextRatio = round4(clamp(rawAlong / len, LINEAR_LABEL_MIN_RATIO, LINEAR_LABEL_MAX_RATIO));

  const anchorWorld: Point =
    seg.isCurve && seg.ctrl
      ? evalCurvePointAndTangent(seg.p1, seg.ctrl, seg.p2, nextRatio).anchor
      : {
          x: seg.p1.x + nextRatio * (seg.p2.x - seg.p1.x),
          y: seg.p1.y + nextRatio * (seg.p2.y - seg.p1.y),
        };

  const rawSignedNormalDist =
    (pointerWorld.x - anchorWorld.x) * layout.unitNormal.x +
    (pointerWorld.y - anchorWorld.y) * layout.unitNormal.y;

  // 若僅傳入純數值（舊版沿線測試相容）或未帶法線抓握偏移時，直接以指標法線側向計算；
  // 2D 拖曳時以文字中心法線位置計算，並在接近標準上/下貼齊位置時輕微吸附
  if (typeof grabOffset === 'number') {
    let nextSide: -1 | 1 = layout.labelSide;
    if (rawSignedNormalDist < -LINEAR_LABEL_SIDE_HYSTERESIS_PX) {
      nextSide = -1;
    } else if (rawSignedNormalDist > LINEAR_LABEL_SIDE_HYSTERESIS_PX) {
      nextSide = 1;
    }
    return {
      labelPosRatio: nextRatio,
      labelSide: nextSide,
      labelNormalOffsetPx: 0,
      anchorWorld,
    };
  }

  const desiredCenterNormal = rawSignedNormalDist - grabNormalOffsetPx;
  const upperDefaultCenter =
    computeLinearLabelNormalBaselineY(layout.strokeWidth, layout.fontSize, -1) -
    layout.fontSize * 0.38;
  const lowerDefaultCenter =
    computeLinearLabelNormalBaselineY(layout.strokeWidth, layout.fontSize, 1) -
    layout.fontSize * 0.38;

  if (Math.abs(desiredCenterNormal - upperDefaultCenter) <= LINEAR_LABEL_SNAP_THRESHOLD_PX) {
    return {
      labelPosRatio: nextRatio,
      labelSide: -1,
      labelNormalOffsetPx: 0,
      anchorWorld,
    };
  }
  if (Math.abs(desiredCenterNormal - lowerDefaultCenter) <= LINEAR_LABEL_SNAP_THRESHOLD_PX) {
    return {
      labelPosRatio: nextRatio,
      labelSide: 1,
      labelNormalOffsetPx: 0,
      anchorWorld,
    };
  }

  const nextSide: -1 | 1 = desiredCenterNormal >= 0 ? 1 : -1;
  const baseCenter = nextSide === -1 ? upperDefaultCenter : lowerDefaultCenter;
  const nextNormalOffset = round2(desiredCenterNormal - baseCenter);

  return {
    labelPosRatio: nextRatio,
    labelSide: nextSide,
    labelNormalOffsetPx: nextNormalOffset,
    anchorWorld,
  };
}

export interface LeaderLabelLayout {
  anchorWorld: Point;
  elbowOffset: Point;
  elbowWorld: Point;
  textOffset: Point;
  shelfEndOffset: Point;
  shelfEndWorld: Point;
  /** 1 = 水平線向右延伸；-1 = 水平線向左延伸 */
  direction: 1 | -1;
  textX: number;
  textBaselineY: number;
  textAnchor: 'start' | 'end';
  fontSize: number;
  estimatedTextWidth: number;
  /** 文字與底線區域的點擊包圍盒（世界座標，供拖曳熱區使用） */
  textHitRect: { x: number; y: number; width: number; height: number };
}

/**
 * 計算非線性圖塊的兩段式折線引線幾何（固定起點 O → 斜線至折點 K → 嚴格水平線至末端 E，文字置於水平線正上方）
 */
export function computeLeaderLabelLayout(
  el: Pick<CanvasElement, 'x' | 'y' | 'fontSize' | 'labelLeaderElbow' | 'labelLeaderText'>,
  labelText: string
): LeaderLabelLayout {
  const fontSize = el.fontSize || 12.5;
  const estimatedTextWidth = estimateLabelTextWidthPx(labelText, fontSize);
  const minShelfLen = Math.max(LEADER_MIN_SHELF_PX, estimatedTextWidth + 10);

  const rawElbow = el.labelLeaderElbow;
  const elbowOffset: Point =
    rawElbow && Number.isFinite(rawElbow.x) && Number.isFinite(rawElbow.y)
      ? { x: rawElbow.x, y: rawElbow.y }
      : { ...DEFAULT_LEADER_ELBOW_OFFSET };

  const rawText = el.labelLeaderText;
  const textOffset: Point =
    rawText && Number.isFinite(rawText.x) && Number.isFinite(rawText.y)
      ? { x: rawText.x, y: elbowOffset.y }
      : { x: elbowOffset.x + minShelfLen, y: elbowOffset.y };

  const direction: 1 | -1 = textOffset.x >= elbowOffset.x ? 1 : -1;
  const shelfLen = Math.max(minShelfLen, Math.abs(textOffset.x - elbowOffset.x));
  const shelfEndOffset: Point = {
    x: round2(elbowOffset.x + direction * shelfLen),
    y: round2(elbowOffset.y),
  };

  const anchorWorld: Point = { x: el.x, y: el.y };
  const elbowWorld: Point = {
    x: round2(el.x + elbowOffset.x),
    y: round2(el.y + elbowOffset.y),
  };
  const shelfEndWorld: Point = {
    x: round2(el.x + shelfEndOffset.x),
    y: round2(el.y + shelfEndOffset.y),
  };

  // 文字對齊於水平底線正上方（向右延伸時末端靠右對齊、向左延伸時末端靠左對齊，拖曳末端手把時文字 1:1 跟手）
  const textX = direction === 1 ? round2(shelfEndWorld.x - 3) : round2(shelfEndWorld.x + 3);
  const textAnchor: 'start' | 'end' = direction === 1 ? 'end' : 'start';
  const textBaselineY = round2(elbowWorld.y - LEADER_TEXT_ABOVE_GAP_PX);

  const hitMinX = Math.min(elbowWorld.x, shelfEndWorld.x) - 4;
  const hitMaxX = Math.max(elbowWorld.x, shelfEndWorld.x) + 4;
  const hitHeight = Math.max(22, fontSize + 12);
  const textHitRect = {
    x: hitMinX,
    y: elbowWorld.y - hitHeight + 4,
    width: Math.max(28, hitMaxX - hitMinX),
    height: hitHeight,
  };

  return {
    anchorWorld,
    elbowOffset,
    elbowWorld,
    textOffset,
    shelfEndOffset,
    shelfEndWorld,
    direction,
    textX,
    textBaselineY,
    textAnchor,
    fontSize,
    estimatedTextWidth,
    textHitRect,
  };
}

/** 拖曳中間「折點」控制點：自由移動斜線折點，並同步水平段 Y 軸以維持第二段嚴格水平 */
export function updateLeaderElbowFromPointer(
  pointerWorld: Point,
  el: Pick<CanvasElement, 'x' | 'y' | 'fontSize' | 'labelLeaderElbow' | 'labelLeaderText'>,
  labelText: string
): { labelLeaderElbow: Point; labelLeaderText: Point } {
  const prev = computeLeaderLabelLayout(el, labelText);
  const nextElbow: Point = {
    x: round2(pointerWorld.x - el.x),
    y: round2(pointerWorld.y - el.y),
  };
  const nextText: Point = {
    x: round2(prev.shelfEndOffset.x),
    y: nextElbow.y,
  };
  return {
    labelLeaderElbow: nextElbow,
    labelLeaderText: nextText,
  };
}

/** 拖曳末端「文字位置」控制點：自由左右翻轉延伸方向並同步折點 Y 軸維持水平 */
export function updateLeaderTextFromPointer(
  pointerWorld: Point,
  el: Pick<CanvasElement, 'x' | 'y' | 'fontSize' | 'labelLeaderElbow' | 'labelLeaderText'>,
  labelText: string
): { labelLeaderElbow: Point; labelLeaderText: Point } {
  const prev = computeLeaderLabelLayout(el, labelText);
  const nextText: Point = {
    x: round2(pointerWorld.x - el.x),
    y: round2(pointerWorld.y - el.y),
  };
  const nextElbow: Point = {
    x: round2(prev.elbowOffset.x),
    y: nextText.y,
  };
  return {
    labelLeaderElbow: nextElbow,
    labelLeaderText: nextText,
  };
}

/**
 * 產生圖塊文字標示（含線型平行排版與非線性兩段式折線引線）之純 SVG 字串，
 * 供出圖區預覽（outputComposer）與 PNG／SVG／PDF 匯出（exporter）共用，確保所見即所得。
 */
export function renderElementLabelAndLeaderSvg(
  el: CanvasElement,
  def: BlockDef | undefined,
  scaleCtx: ScaleContext = { scaleCm: 1, scaleM: 1 },
  blockMetadata: Record<string, BlockAttributesConfig> = {}
): string {
  if (el.showLabel !== true || !def) return '';
  const label = getElementLabelText(el, def, scaleCtx);
  if (!label) return '';
  const color = getElementLabelColor(el);
  const fontSize = el.fontSize || 12.5;
  const fontFamily = "'Noto Sans TC','Inter',sans-serif";

  if (isNonLinearLeaderElement(el, def, blockMetadata)) {
    const ld = computeLeaderLabelLayout(el, label);
    const pts = `${ld.anchorWorld.x.toFixed(1)},${ld.anchorWorld.y.toFixed(1)} ${ld.elbowWorld.x.toFixed(1)},${ld.elbowWorld.y.toFixed(1)} ${ld.shelfEndWorld.x.toFixed(1)},${ld.shelfEndWorld.y.toFixed(1)}`;
    return `<g class="el-label-leader">
            <circle cx="${ld.anchorWorld.x.toFixed(1)}" cy="${ld.anchorWorld.y.toFixed(1)}" r="2.2" fill="${color}" />
            <polyline points="${pts}" fill="none" stroke="${color}" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round" />
            <text x="${ld.textX.toFixed(1)}" y="${ld.textBaselineY.toFixed(1)}" text-anchor="${ld.textAnchor}" font-size="${fontSize}" fill="${color}" font-weight="600" font-family="${fontFamily}">${escXml(label)}</text>
          </g>`;
  }

  const linear = computeLinearLabelLayout(el, def, scaleCtx, blockMetadata);
  return `<g transform="translate(${linear.x.toFixed(1)}, ${linear.y.toFixed(1)}) rotate(${linear.angleDeg.toFixed(2)})">
            <text x="0" y="${linear.baselineOffsetY}" text-anchor="middle" font-size="${fontSize}" fill="${color}" font-weight="600" font-family="${fontFamily}">${escXml(label)}</text>
          </g>`;
}
