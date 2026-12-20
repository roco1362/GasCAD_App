import { getDefById } from '../data/blocks';
import type {
  BlockAttributesConfig,
  CustomBlockRecord,
  ScaleContext,
} from '../types/block';
import type { CanvasElement, Point } from '../types/element';
import { isBlockResizablePipe } from './connectionTopology';
import { areSelectedElementsScalableNonRed, clampElementScale } from './elementScale';
import {
  getElementLabelPose,
  getElementScale,
  getUnionBounds,
  localToWorld,
} from './geometry';
import {
  getPolygonElementDimensions,
  getPolygonLocalVertices,
} from './polygon';
import { MAX_PIPE_LENGTH_M, MIN_PIPE_LENGTH_M, pxToMeters } from './scale';

function round2(n: number): number {
  return Number(n.toFixed(2));
}

function normalizeAngleDeg(deg: number): number {
  let a = deg % 360;
  if (a > 180) a -= 360;
  if (a <= -180) a += 360;
  if (Math.abs(a) < 0.001) a = 0;
  return round2(a);
}

function transformLeaderOffset(
  offset: Point | undefined,
  el: Pick<CanvasElement, 'angle' | 'flipX' | 'flipY' | 'scale'>
): Point | undefined {
  if (!offset) return undefined;
  const sx = el.flipX ? -1 : 1;
  const sy = el.flipY ? -1 : 1;
  const s = getElementScale(el);
  const px = offset.x * sx * s;
  const py = offset.y * sy * s;
  const rad = ((el.angle || 0) * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  return {
    x: round2(px * cos - py * sin),
    y: round2(px * sin + py * cos),
  };
}

function transformSnapPoints(
  el: CanvasElement,
  nextX: number,
  nextY: number
): CanvasElement['snapPoints'] {
  if (!Array.isArray(el.snapPoints) || el.snapPoints.length === 0) return el.snapPoints;
  return el.snapPoints.map((sp) => {
    const wp = localToWorld(el, sp.x, sp.y);
    return {
      id: sp.id,
      x: round2(wp.x - nextX),
      y: round2(wp.y - nextY),
    };
  });
}

function bakeElementGeometryInner(
  el: CanvasElement,
  scaleCtx: ScaleContext,
  customBlocks: CustomBlockRecord[] = [],
  blockMetadata: Record<string, BlockAttributesConfig> = {}
): CanvasElement {
  const def = getDefById(el.defId, customBlocks);
  if (!def || def.isFrame) return el;

  const elScale = getElementScale(el);
  const normAngle = normalizeAngleDeg(el.angle || 0);
  const hasScale = Math.abs(elScale - 1) > 1e-4;
  const hasRotOrFlip =
    Math.abs(normAngle) > 0.001 || Boolean(el.flipX) || Boolean(el.flipY);

  if (el.defId === 'draw_line') {
    if (!hasScale && !hasRotOrFlip && el.scale === undefined) return el;
    const wp1 = localToWorld(el, el.x1 ?? -40, el.y1 ?? 0);
    const wp2 = localToWorld(el, el.x2 ?? 40, el.y2 ?? 0);
    const cx = (wp1.x + wp2.x) / 2;
    const cy = (wp1.y + wp2.y) / 2;
    const lenPx = Math.hypot(wp2.x - wp1.x, wp2.y - wp1.y);
    const next: CanvasElement = {
      ...el,
      x: round2(cx),
      y: round2(cy),
      angle: 0,
      flipX: false,
      flipY: false,
      x1: round2(wp1.x - cx),
      y1: round2(wp1.y - cy),
      x2: round2(wp2.x - cx),
      y2: round2(wp2.y - cy),
      lengthM: Math.max(0.01, round2(pxToMeters(lenPx, scaleCtx))),
      labelLeaderElbow: transformLeaderOffset(el.labelLeaderElbow, el),
      labelLeaderText: transformLeaderOffset(el.labelLeaderText, el),
    };
    delete next.scale;
    next.labelAngle = getElementLabelPose(next, def).angleDeg;
    return next;
  }

  if (el.defId === 'draw_curve') {
    if (!hasScale && !hasRotOrFlip && el.scale === undefined) return el;
    const wp1 = localToWorld(el, el.x1 ?? -40, el.y1 ?? 0);
    const wp2 = localToWorld(el, el.x2 ?? 40, el.y2 ?? 0);
    const wpc = localToWorld(el, el.cx ?? 0, el.cy ?? -28);
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (let i = 0; i <= 16; i += 1) {
      const t = i / 16;
      const mt = 1 - t;
      const sx = mt * mt * wp1.x + 2 * mt * t * wpc.x + t * t * wp2.x;
      const sy = mt * mt * wp1.y + 2 * mt * t * wpc.y + t * t * wp2.y;
      if (sx < minX) minX = sx;
      if (sx > maxX) maxX = sx;
      if (sy < minY) minY = sy;
      if (sy > maxY) maxY = sy;
    }
    const cx = (minX + maxX) / 2;
    const cy = (minY + maxY) / 2;
    const next: CanvasElement = {
      ...el,
      x: round2(cx),
      y: round2(cy),
      angle: 0,
      flipX: false,
      flipY: false,
      x1: round2(wp1.x - cx),
      y1: round2(wp1.y - cy),
      x2: round2(wp2.x - cx),
      y2: round2(wp2.y - cy),
      cx: round2(wpc.x - cx),
      cy: round2(wpc.y - cy),
      labelLeaderElbow: transformLeaderOffset(el.labelLeaderElbow, el),
      labelLeaderText: transformLeaderOffset(el.labelLeaderText, el),
    };
    delete next.scale;
    next.labelAngle = getElementLabelPose(next, def).angleDeg;
    return next;
  }

  if (
    el.defId === 'draw_freehand' &&
    Array.isArray(el.points) &&
    el.points.length > 0
  ) {
    if (!hasScale && !hasRotOrFlip && el.scale === undefined) return el;
    const wPts = el.points.map((pt) => localToWorld(el, pt.x, pt.y));
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const p of wPts) {
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.y > maxY) maxY = p.y;
    }
    const cx = (minX + maxX) / 2;
    const cy = (minY + maxY) / 2;
    const next: CanvasElement = {
      ...el,
      x: round2(cx),
      y: round2(cy),
      angle: 0,
      flipX: false,
      flipY: false,
      points: wPts.map((p) => ({ x: round2(p.x - cx), y: round2(p.y - cy) })),
      labelLeaderElbow: transformLeaderOffset(el.labelLeaderElbow, el),
      labelLeaderText: transformLeaderOffset(el.labelLeaderText, el),
    };
    delete next.scale;
    next.labelAngle = getElementLabelPose(next, def).angleDeg;
    return next;
  }

  if (
    el.defId === 'draw_fill_region' &&
    Array.isArray(el.fillContours) &&
    el.fillContours.length > 0
  ) {
    if (!hasScale && !hasRotOrFlip && el.scale === undefined) return el;
    const wRings = el.fillContours.map((ring) =>
      ring.map((pt) => localToWorld(el, pt.x, pt.y))
    );
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const ring of wRings) {
      for (const p of ring) {
        if (p.x < minX) minX = p.x;
        if (p.x > maxX) maxX = p.x;
        if (p.y < minY) minY = p.y;
        if (p.y > maxY) maxY = p.y;
      }
    }
    const cx = (minX + maxX) / 2;
    const cy = (minY + maxY) / 2;
    const next: CanvasElement = {
      ...el,
      x: round2(cx),
      y: round2(cy),
      angle: 0,
      flipX: false,
      flipY: false,
      fillContours: wRings.map((ring) =>
        ring.map((p) => ({ x: round2(p.x - cx), y: round2(p.y - cy) }))
      ),
    };
    delete next.scale;
    return next;
  }

  if (el.defId === 'draw_circle') {
    if (!hasScale && !hasRotOrFlip && el.scale === undefined) return el;
    const next: CanvasElement = {
      ...el,
      r: round2(Math.max(6, (el.r || 24) * elScale)),
      angle: 0,
      flipX: false,
      flipY: false,
      labelLeaderElbow: transformLeaderOffset(el.labelLeaderElbow, el),
      labelLeaderText: transformLeaderOffset(el.labelLeaderText, el),
    };
    delete next.scale;
    next.labelAngle = getElementLabelPose(next, def).angleDeg;
    return next;
  }

  if (el.defId === 'draw_rect' || el.defId === 'draw_polygon') {
    if (!hasScale && !hasRotOrFlip && el.scale === undefined) return el;
    const dims = getPolygonElementDimensions(el);
    const isRightAngle = Math.abs(normAngle % 90) < 0.01;
    const isQuarterTurn = Math.abs(Math.abs(normAngle % 180) - 90) < 0.01;

    if (dims.sides === 0 && !dims.isEllipse) {
      const nr = round2(Math.max(6, dims.r * elScale));
      const next: CanvasElement = {
        ...el,
        r: nr,
        w: undefined,
        h: undefined,
        angle: 0,
        flipX: false,
        flipY: false,
        labelLeaderElbow: transformLeaderOffset(el.labelLeaderElbow, el),
        labelLeaderText: transformLeaderOffset(el.labelLeaderText, el),
      };
      delete next.scale;
      next.labelAngle = getElementLabelPose(next, def).angleDeg;
      return next;
    }

    if (dims.sides === 0 && dims.isEllipse && isRightAngle) {
      const nw = round2(Math.max(12, (isQuarterTurn ? dims.h : dims.w) * elScale));
      const nh = round2(Math.max(12, (isQuarterTurn ? dims.w : dims.h) * elScale));
      const next: CanvasElement = {
        ...el,
        w: nw,
        h: nh,
        r: round2(Math.max(6, Math.max(nw, nh) / 2)),
        angle: 0,
        flipX: false,
        flipY: false,
        labelLeaderElbow: transformLeaderOffset(el.labelLeaderElbow, el),
        labelLeaderText: transformLeaderOffset(el.labelLeaderText, el),
      };
      delete next.scale;
      next.labelAngle = getElementLabelPose(next, def).angleDeg;
      return next;
    }

    if (dims.sides === 4 && isRightAngle) {
      const nw = round2(Math.max(8, (isQuarterTurn ? dims.h : dims.w) * elScale));
      const nh = round2(Math.max(8, (isQuarterTurn ? dims.w : dims.h) * elScale));
      const next: CanvasElement = {
        ...el,
        w: nw,
        h: nh,
        r: round2(Math.max(6, Math.hypot(nw / 2, nh / 2))),
        angle: 0,
        flipX: false,
        flipY: false,
        labelLeaderElbow: transformLeaderOffset(el.labelLeaderElbow, el),
        labelLeaderText: transformLeaderOffset(el.labelLeaderText, el),
      };
      delete next.scale;
      next.labelAngle = getElementLabelPose(next, def).angleDeg;
      return next;
    }

    if (dims.sides >= 3 && Math.abs(normAngle) < 0.01 && !el.flipX && !el.flipY) {
      const next: CanvasElement = {
        ...el,
        r: round2(Math.max(6, dims.r * elScale)),
        angle: 0,
        flipX: false,
        flipY: false,
        labelLeaderElbow: transformLeaderOffset(el.labelLeaderElbow, el),
        labelLeaderText: transformLeaderOffset(el.labelLeaderText, el),
      };
      delete next.scale;
      next.labelAngle = getElementLabelPose(next, def).angleDeg;
      return next;
    }

    // 任意角度旋轉之多邊形／矩形／橢圓：展開為閉合折線實體頂點，徹底消除殘留變形矩陣
    const localPts =
      dims.sides === 0
        ? Array.from({ length: 32 }, (_, i) => {
            const theta = (i * 2 * Math.PI) / 32;
            return {
              x: (dims.w / 2) * Math.cos(theta),
              y: (dims.h / 2) * Math.sin(theta),
            };
          })
        : getPolygonLocalVertices(el);

    if (localPts.length >= 3) {
      const wPts = localPts.map((pt) => localToWorld(el, pt.x, pt.y));
      wPts.push({ ...wPts[0] });
      let minX = Infinity;
      let maxX = -Infinity;
      let minY = Infinity;
      let maxY = -Infinity;
      for (const p of wPts) {
        if (p.x < minX) minX = p.x;
        if (p.x > maxX) maxX = p.x;
        if (p.y < minY) minY = p.y;
        if (p.y > maxY) maxY = p.y;
      }
      const cx = (minX + maxX) / 2;
      const cy = (minY + maxY) / 2;
      const next: CanvasElement = {
        ...el,
        defId: 'draw_freehand',
        x: round2(cx),
        y: round2(cy),
        angle: 0,
        flipX: false,
        flipY: false,
        points: wPts.map((p) => ({ x: round2(p.x - cx), y: round2(p.y - cy) })),
        w: undefined,
        h: undefined,
        r: undefined,
        sides: undefined,
        labelLeaderElbow: transformLeaderOffset(el.labelLeaderElbow, el),
        labelLeaderText: transformLeaderOffset(el.labelLeaderText, el),
      };
      delete next.scale;
      next.labelAngle = getElementLabelPose(next, getDefById('draw_freehand')).angleDeg;
      return next;
    }
  }

  if (el.defId === 'draw_text') {
    if (!hasScale && el.scale === undefined) return el;
    const nextFontSize = Math.max(
      8,
      Math.min(72, Math.round((el.fontSize || 14) * elScale))
    );
    const next: CanvasElement = {
      ...el,
      fontSize: nextFontSize,
    };
    delete next.scale;
    return next;
  }

  // 可伸縮管段圖塊：將等比例縮放倍率烘焙進 lengthM 並重置 scale = 1
  if (isBlockResizablePipe(def, blockMetadata) && (hasScale || el.scale !== undefined)) {
    const nextLenM = Math.max(
      MIN_PIPE_LENGTH_M,
      Math.min(MAX_PIPE_LENGTH_M, Math.round((el.lengthM || 1) * elScale * 1000) / 1000)
    );
    const next: CanvasElement = {
      ...el,
      lengthM: nextLenM,
    };
    delete next.scale;
    return next;
  }

  return el;
}

/**
 * 將單一畫布物件的局部變形（scale、angle、flipX、flipY）烘焙寫入實際幾何座標，
 * 並將幾何可實體化圖元的 scale 歸一為 1（undefined）、rotation 歸零為 0°、flip 重置為 false，
 * 同時同步更新保留的連接點（snapPoints），使其成為無殘留變形矩陣的全新獨立個體。
 */
export function bakeElementGeometry(
  el: CanvasElement,
  scaleCtx: ScaleContext,
  customBlocks: CustomBlockRecord[] = [],
  blockMetadata: Record<string, BlockAttributesConfig> = {}
): CanvasElement {
  const next = bakeElementGeometryInner(el, scaleCtx, customBlocks, blockMetadata);
  if (
    next !== el &&
    Array.isArray(el.snapPoints) &&
    el.snapPoints.length > 0 &&
    (next.angle || 0) === 0 &&
    !next.flipX &&
    !next.flipY &&
    next.scale === undefined
  ) {
    return {
      ...next,
      snapPoints: transformSnapPoints(el, next.x, next.y),
    };
  }
  return next;
}

export interface TransformInput {
  scalePercent?: number;
  dxPx?: number;
  dyPx?: number;
  rotateDeg?: number;
}

/**
 * 對目標物件集合套用統一變形（縮放 / 位移 / 旋轉）並立即烘焙為無殘留變形的全新獨立個體。
 */
export function applyAndBakeTransform(
  allElements: CanvasElement[],
  targetIds: string[],
  transform: TransformInput,
  scaleCtx: ScaleContext,
  customBlocks: CustomBlockRecord[] = [],
  blockMetadata: Record<string, BlockAttributesConfig> = {},
  allowRedScale = false
): { elements: CanvasElement[]; changed: boolean } {
  const idSet = new Set(targetIds);
  const targets = allElements.filter((el) => {
    if (!idSet.has(el.id) || el.locked) return false;
    const def = getDefById(el.defId, customBlocks);
    return Boolean(def && !def.isFrame);
  });
  if (targets.length === 0) return { elements: allElements, changed: false };

  const dx = Number.isFinite(transform.dxPx) ? (transform.dxPx as number) : 0;
  const dy = Number.isFinite(transform.dyPx) ? (transform.dyPx as number) : 0;
  const rotDeg = Number.isFinite(transform.rotateDeg)
    ? (transform.rotateDeg as number)
    : 0;
  const rawScalePct = Number.isFinite(transform.scalePercent)
    ? (transform.scalePercent as number)
    : 100;
  const canScale = areSelectedElementsScalableNonRed(
    targets,
    scaleCtx,
    customBlocks,
    allowRedScale
  );
  const scaleFactor =
    canScale && rawScalePct > 0 ? clampElementScale(rawScalePct / 100) : 1;

  if (
    Math.abs(dx) < 1e-4 &&
    Math.abs(dy) < 1e-4 &&
    Math.abs(rotDeg) < 1e-4 &&
    Math.abs(scaleFactor - 1) < 1e-4
  ) {
    return { elements: allElements, changed: false };
  }

  const union = getUnionBounds(targets, scaleCtx, customBlocks, blockMetadata);
  const cx = union ? (union.minX + union.maxX) / 2 : targets[0].x;
  const cy = union ? (union.minY + union.maxY) / 2 : targets[0].y;
  const rad = (rotDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);

  const targetIdSet = new Set(targets.map((t) => t.id));
  const nextElements = allElements.map((el) => {
    if (!targetIdSet.has(el.id)) return el;

    // 1. 先繞聯集中心縮放，再繞聯集中心旋轉，最後加上位移
    const sx = cx + (el.x - cx) * scaleFactor;
    const sy = cy + (el.y - cy) * scaleFactor;
    const rx = sx - cx;
    const ry = sy - cy;
    const nx = cx + rx * cos - ry * sin + dx;
    const ny = cy + rx * sin + ry * cos + dy;

    const nextScale = clampElementScale(getElementScale(el) * scaleFactor);
    const nextAngle = normalizeAngleDeg((el.angle || 0) + rotDeg);

    const updated: CanvasElement = {
      ...el,
      x: round2(nx),
      y: round2(ny),
      angle: nextAngle,
    };
    if (Math.abs(nextScale - 1) < 1e-4) {
      delete updated.scale;
    } else {
      updated.scale = nextScale;
    }
    const def = getDefById(updated.defId, customBlocks);
    updated.labelAngle = getElementLabelPose(updated, def).angleDeg;

    return bakeElementGeometry(updated, scaleCtx, customBlocks, blockMetadata);
  });

  return { elements: nextElements, changed: true };
}
