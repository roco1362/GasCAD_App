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
