import type { Point } from '../types/element';

export interface ViewportTransform {
  panX: number;
  panY: number;
  zoom: number;
  canvasAngle: number;
}

export function getViewportSvgTransform(vp: ViewportTransform): string {
  return `translate(${vp.panX.toFixed(2)}, ${vp.panY.toFixed(2)}) scale(${vp.zoom.toFixed(5)}) rotate(${vp.canvasAngle.toFixed(2)})`;
}

export function clientToWorldPoint(
  clientX: number,
  clientY: number,
  rect: DOMRect,
  vp: ViewportTransform
): Point {
  const sx = clientX - rect.left;
  const sy = clientY - rect.top;
  const ux = (sx - vp.panX) / vp.zoom;
  const uy = (sy - vp.panY) / vp.zoom;
  const rad = (-vp.canvasAngle * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  return {
    x: ux * cos - uy * sin,
    y: ux * sin + uy * cos,
  };
}

export function worldToContainerPoint(wx: number, wy: number, vp: ViewportTransform): Point {
  const rad = (vp.canvasAngle * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const rx = wx * cos - wy * sin;
  const ry = wx * sin + wy * cos;
  return {
    x: vp.panX + rx * vp.zoom,
    y: vp.panY + ry * vp.zoom,
  };
}

/** 以滑鼠游標位置為中心無限縮放 */
export function computeZoomAtPoint(
  vp: ViewportTransform,
  factor: number,
  localX: number,
  localY: number
): { zoom: number; panX: number; panY: number } {
  const nextZoom = Math.min(20, Math.max(0.05, vp.zoom * factor));
  const ratio = nextZoom / vp.zoom;
  const panX = localX - (localX - vp.panX) * ratio;
  const panY = localY - (localY - vp.panY) * ratio;
  return { zoom: nextZoom, panX, panY };
}

/**
 * 雙指觸控縮放與同步平移：
 * - 2 指外撥（curDist > startDist）放大畫布
 * - 2 指往內（curDist < startDist）縮小畫布
 * - 確保起始雙指中點對應的世界座標 anchorWorld 精準跟隨目前雙指中點
 */
export function computePinchViewport(
  startZoom: number,
  canvasAngle: number,
  anchorWorld: Point,
  startDist: number,
  curDist: number,
  curLocalX: number,
  curLocalY: number,
  minZoom = 0.05,
  maxZoom = 20
): { zoom: number; panX: number; panY: number } {
  const safeStart = Math.max(8, startDist);
  const ratio = Math.max(0.1, curDist) / safeStart;
  const nextZoom = Math.min(maxZoom, Math.max(minZoom, startZoom * ratio));
  const rad = (canvasAngle * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const rx = anchorWorld.x * cos - anchorWorld.y * sin;
  const ry = anchorWorld.x * sin + anchorWorld.y * cos;
  return {
    zoom: nextZoom,
    panX: curLocalX - rx * nextZoom,
    panY: curLocalY - ry * nextZoom,
  };
}

export interface ZoomExtentsInsets {
  top?: number;
  right?: number;
  bottom?: number;
  left?: number;
}

export interface ZoomExtentsBounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export interface ZoomExtentsOptions {
  paddingRatio?: number;
  minZoom?: number;
  maxZoom?: number;
  emptyZoom?: number;
}

export function computeZoomExtentsViewport(
  bounds: ZoomExtentsBounds | null,
  viewportWidth: number,
  viewportHeight: number,
  canvasAngle: number = 0,
  insets: ZoomExtentsInsets = {},
  options: ZoomExtentsOptions = {},
): { zoom: number; panX: number; panY: number } {
  const paddingRatio = options.paddingRatio ?? 0.12;
  const minZoom = options.minZoom ?? 0.08;
  const maxZoom = options.maxZoom ?? 8;
  const emptyZoom = options.emptyZoom ?? 1;

  const top = Math.max(0, insets.top ?? 0);
  const right = Math.max(0, insets.right ?? 0);
  const bottom = Math.max(0, insets.bottom ?? 0);
  const left = Math.max(0, insets.left ?? 0);

  const usableW = Math.max(40, viewportWidth - left - right);
  const usableH = Math.max(40, viewportHeight - top - bottom);
  const targetCenterX = left + usableW / 2;
  const targetCenterY = top + usableH / 2;

  const clampZoom = (z: number) => Math.min(maxZoom, Math.max(minZoom, z));

  if (
    !bounds ||
    !Number.isFinite(bounds.minX) ||
    !Number.isFinite(bounds.minY) ||
    !Number.isFinite(bounds.maxX) ||
    !Number.isFinite(bounds.maxY)
  ) {
    return {
      zoom: clampZoom(emptyZoom),
      panX: targetCenterX,
      panY: targetCenterY,
    };
  }

  const w = Math.max(0, bounds.maxX - bounds.minX);
  const h = Math.max(0, bounds.maxY - bounds.minY);
  const cx = (bounds.minX + bounds.maxX) / 2;
  const cy = (bounds.minY + bounds.maxY) / 2;

  const rad = (canvasAngle * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);

  const rcx = cx * cos - cy * sin;
  const rcy = cx * sin + cy * cos;
  const rotW = Math.abs(w * cos) + Math.abs(h * sin);
  const rotH = Math.abs(w * sin) + Math.abs(h * cos);

  let targetZoom: number;
  if (rotW < 1e-6 && rotH < 1e-6) {
    targetZoom = clampZoom(1);
  } else {
    const scaleFactor = Math.max(0.1, 1 - paddingRatio);
    const zx = rotW > 1e-6 ? (usableW * scaleFactor) / rotW : maxZoom;
    const zy = rotH > 1e-6 ? (usableH * scaleFactor) / rotH : maxZoom;
    targetZoom = clampZoom(Math.min(zx, zy));
  }

  return {
    zoom: targetZoom,
    panX: targetCenterX - rcx * targetZoom,
    panY: targetCenterY - rcy * targetZoom,
  };
}
