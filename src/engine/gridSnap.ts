import { PX_PER_CM } from '../constants/canvas';
import type { Point } from '../types/element';
import type { GridStyle } from '../types/interaction';
import { constrainTriAxisEndpoint } from './triAxis';

export interface GridSnapConfig {
  showGrid: boolean;
  gridStyle: GridStyle;
  gridSpacingCm: number;
  zoom: number;
  /** 裝置端獨立網格吸附半徑（螢幕 px；未傳入時維持預設 14px） */
  snapRadiusPx?: number;
}

export interface GridSnapResult {
  x: number;
  y: number;
  dist: number;
}

/** 取得目前網格設定對應的世界座標步距 (px) */
export function getGridStepPx(gridSpacingCm: number): number {
  return Math.max(6, gridSpacingCm * PX_PER_CM);
}

/** 計算給定網格樣式下，距離 worldPt 最近的網格交點（或格線上最近點） */
export function getNearestGridPoint(
  worldPt: Point,
  gridStyle: GridStyle,
  gridSpacingCm: number
): GridSnapResult {
  const s = getGridStepPx(gridSpacingCm);

  if (gridStyle === 'DOTS') {
    const half = s / 2;
    const gx = Math.round((worldPt.x - half) / s) * s + half;
    const gy = Math.round((worldPt.y - half) / s) * s + half;
    return { x: gx, y: gy, dist: Math.hypot(gx - worldPt.x, gy - worldPt.y) };
  }

  if (gridStyle === 'ISO_30') {
    const isoW = s * Math.sqrt(3);
    const isoH = s;
    // 等角網格有兩組交點子晶格：
    // A: ((i + 0.5) * isoW, j * isoH)  垂直線與兩斜線交點
    // B: (i * isoW, (j + 0.5) * isoH)  兩斜線交點
    const ax = Math.round((worldPt.x - isoW / 2) / isoW) * isoW + isoW / 2;
    const ay = Math.round(worldPt.y / isoH) * isoH;
    const da = Math.hypot(ax - worldPt.x, ay - worldPt.y);

    const bx = Math.round(worldPt.x / isoW) * isoW;
    const by = Math.round((worldPt.y - isoH / 2) / isoH) * isoH + isoH / 2;
    const db = Math.hypot(bx - worldPt.x, by - worldPt.y);

    return da <= db ? { x: ax, y: ay, dist: da } : { x: bx, y: by, dist: db };
  }

  if (gridStyle === 'VERTICAL') {
    const gx = Math.round(worldPt.x / s) * s;
    return { x: gx, y: worldPt.y, dist: Math.abs(gx - worldPt.x) };
  }

  if (gridStyle === 'HORIZONTAL') {
    const gy = Math.round(worldPt.y / s) * s;
    return { x: worldPt.x, y: gy, dist: Math.abs(gy - worldPt.y) };
  }

  if (gridStyle === 'DIAGONAL_45') {
    // 先檢查整數網格點（位於 x + y = k*s 上），若距離更近則優先吸附，否則垂直投影到最近的 45° 格線
    const ix = Math.round(worldPt.x / s) * s;
    const iy = Math.round(worldPt.y / s) * s;
    const dInt = Math.hypot(ix - worldPt.x, iy - worldPt.y);

    const k = Math.round((worldPt.x + worldPt.y) / s);
    const diff = (k * s - (worldPt.x + worldPt.y)) / 2;
    const px = worldPt.x + diff;
    const py = worldPt.y + diff;
    const dLine = Math.hypot(px - worldPt.x, py - worldPt.y);

    if (dInt <= dLine * 1.35 + 2) {
      return { x: ix, y: iy, dist: dInt };
    }
    return { x: px, y: py, dist: dLine };
  }

  // TRI_AXIS 與 SQUARE：交點皆位於 (i * s, j * s)
  const gx = Math.round(worldPt.x / s) * s;
  const gy = Math.round(worldPt.y / s) * s;
  return { x: gx, y: gy, dist: Math.hypot(gx - worldPt.x, gy - worldPt.y) };
}

/**
 * 當網格開啟時，判斷游標是否進入最近網格點的磁性吸附半徑：
 * - 關閉網格時一律回傳 null
 * - 吸附半徑隨縮放調整（約 14px 螢幕距離），且不超過半格距的 90% 以免跨格誤吸
 */
export function findGridSnapPoint(
  worldPt: Point,
  cfg: GridSnapConfig
): GridSnapResult | null {
  if (!cfg.showGrid) return null;
  const s = getGridStepPx(cfg.gridSpacingCm);
  const safeZoom = Math.max(0.2, cfg.zoom);
  const radius = Math.min((cfg.snapRadiusPx ?? 14) / safeZoom, s * 0.45);
  const nearest = getNearestGridPoint(worldPt, cfg.gridStyle, cfg.gridSpacingCm);
  return nearest.dist <= radius ? nearest : null;
}

export interface ConstrainedGridEndpoint {
  x: number;
  y: number;
  angleDeg: number;
  gridSnap: GridSnapResult | null;
}

/**
 * 結合「三向角度鎖定」與「網格點磁性吸附」計算終點座標：
 * - 若未鎖三向或目前為 30° 等角網格，直接吸附至最近網格點
 * - 若啟用三向鎖定，先約束至三向射線再吸附至該射線上最近的網格交點（維持精準 0° / 90° / -45°）
 */
export function resolveConstrainedGridPoint(
  origin: Point,
  worldPt: Point,
  triAxisLock: boolean,
  gridCfg: GridSnapConfig
): ConstrainedGridEndpoint {
  if (!triAxisLock || (gridCfg.showGrid && gridCfg.gridStyle === 'ISO_30')) {
    const g = findGridSnapPoint(worldPt, gridCfg);
    if (g) {
      const angleDeg = (Math.atan2(g.y - origin.y, g.x - origin.x) * 180) / Math.PI;
      return { x: g.x, y: g.y, angleDeg, gridSnap: g };
    }
    const c = constrainTriAxisEndpoint(origin, worldPt, triAxisLock, 0.25);
    return { x: c.x, y: c.y, angleDeg: c.angleDeg, gridSnap: null };
  }

  const c = constrainTriAxisEndpoint(origin, worldPt, true, 0.25);
  if (!gridCfg.showGrid) {
    return { x: c.x, y: c.y, angleDeg: c.angleDeg, gridSnap: null };
  }

  const g = findGridSnapPoint({ x: c.x, y: c.y }, gridCfg);
  if (!g) {
    return { x: c.x, y: c.y, angleDeg: c.angleDeg, gridSnap: null };
  }

  const dx = g.x - origin.x;
  const dy = g.y - origin.y;
  const isOnTriAxis =
    Math.abs(dy) < 0.8 || Math.abs(dx) < 0.8 || Math.abs(dx + dy) < 1.2;

  if (isOnTriAxis) {
    const angleDeg = (Math.atan2(g.y - origin.y, g.x - origin.x) * 180) / Math.PI;
    return { x: g.x, y: g.y, angleDeg, gridSnap: g };
  }

  // 若起點本身不在格線上，沿三向射線對齊最近格線分量，維持三向角度不跑偏
  const cdx = c.x - origin.x;
  const cdy = c.y - origin.y;
  if (Math.abs(cdy) < 0.01) {
    return { x: g.x, y: origin.y, angleDeg: c.angleDeg, gridSnap: { x: g.x, y: origin.y, dist: Math.abs(g.x - c.x) } };
  }
  if (Math.abs(cdx) < 0.01) {
    return { x: origin.x, y: g.y, angleDeg: c.angleDeg, gridSnap: { x: origin.x, y: g.y, dist: Math.abs(g.y - c.y) } };
  }
  const d = g.x - origin.x;
  const px = origin.x + d;
  const py = origin.y - d;
  return { x: px, y: py, angleDeg: c.angleDeg, gridSnap: { x: px, y: py, dist: Math.hypot(px - c.x, py - c.y) } };
}
