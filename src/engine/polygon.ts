import type { CanvasElement, Point } from '../types/element';

export const MIN_POLYGON_SIDES = 3;
export const MAX_POLYGON_SIDES = 64;

/** 正規化多邊形邊數：0 代表圓形，其餘夾於 3..64（預設 3＝三角形） */
export function normalizePolygonSides(sides: number | undefined): number {
  if (sides === 0) return 0;
  if (sides === undefined || !Number.isFinite(sides)) return 3;
  const rounded = Math.round(sides);
  if (rounded <= 0) return 0;
  return Math.max(MIN_POLYGON_SIDES, Math.min(MAX_POLYGON_SIDES, rounded));
}

/** 產生正多邊形局部頂點（中心 0,0；首頂點朝正上方 -90°，正立三角形 △） */
export function getRegularPolygonVertices(sides: number, radius: number): Point[] {
  if (sides < MIN_POLYGON_SIDES) return [];
  const r = Math.max(6, radius);
  const pts: Point[] = [];
  for (let i = 0; i < sides; i += 1) {
    const rad = -Math.PI / 2 + (i * 2 * Math.PI) / sides;
    pts.push({
      x: Math.cos(rad) * r,
      y: Math.sin(rad) * r,
    });
  }
  return pts;
}

/** 取得 draw_polygon / draw_rect / draw_circle 對應的有效邊數（0＝圓形，>=3＝多邊形） */
export function getPolygonElementSides(el: Pick<CanvasElement, 'defId' | 'sides'>): number {
  if (el.defId === 'draw_rect') return 4;
  if (el.defId === 'draw_circle') return 0;
  return normalizePolygonSides(el.sides);
}

/** 取得多邊形／矩形／圓形（含橢圓）的統一幾何尺寸（含外接半徑 r 與寬高 w/h） */
export function getPolygonElementDimensions(
  el: Pick<CanvasElement, 'defId' | 'sides' | 'r' | 'w' | 'h'>
): { sides: number; r: number; w: number; h: number; isEllipse: boolean } {
  const sides = getPolygonElementSides(el);
  if (sides === 0) {
    if (
      el.defId === 'draw_polygon' &&
      typeof el.w === 'number' &&
      typeof el.h === 'number' &&
      Number.isFinite(el.w) &&
      Number.isFinite(el.h) &&
      el.w > 0 &&
      el.h > 0
    ) {
      const w = Math.max(12, el.w);
      const h = Math.max(12, el.h);
      const r = Math.max(6, Math.max(w, h) / 2);
      return { sides: 0, r, w, h, isEllipse: Math.abs(w - h) > 0.5 };
    }
    const r = Math.max(6, el.r ?? (el.defId === 'draw_circle' ? 24 : 28));
    return { sides: 0, r, w: r * 2, h: r * 2, isEllipse: false };
  }
  if (sides === 4) {
    const fallbackSide = Math.max(8, (el.r || 28) * Math.SQRT2);
    const w = Math.max(8, el.w ?? (el.defId === 'draw_rect' ? 60 : fallbackSide));
    const h = Math.max(8, el.h ?? (el.defId === 'draw_rect' ? 40 : fallbackSide));
    const r = Math.max(6, Math.hypot(w / 2, h / 2));
    return { sides: 4, r, w, h, isEllipse: false };
  }
  const r = Math.max(
    6,
    el.r ?? (el.w && el.h ? Math.hypot(el.w / 2, el.h / 2) : 28)
  );
  const side4 = Math.max(8, r * Math.SQRT2);
  return { sides, r, w: side4, h: side4, isEllipse: false };
}

/** 取得多邊形局部頂點（0＝圓形回傳空陣列；4＝正交矩形四角；其餘＝正多邊形頂點） */
export function getPolygonLocalVertices(
  el: Pick<CanvasElement, 'defId' | 'sides' | 'r' | 'w' | 'h'>
): Point[] {
  const { sides, r, w, h } = getPolygonElementDimensions(el);
  if (sides === 0) return [];
  if (sides === 4) {
    const hw = w / 2;
    const hh = h / 2;
    return [
      { x: -hw, y: -hh },
      { x: hw, y: -hh },
      { x: hw, y: hh },
      { x: -hw, y: hh },
    ];
  }
  return getRegularPolygonVertices(sides, r);
}

/** 取得多邊形／圓形／橢圓局部包圍盒（相對於物件原點 0,0） */
export function getPolygonLocalBox(
  el: Pick<CanvasElement, 'defId' | 'sides' | 'r' | 'w' | 'h'>
): { minX: number; minY: number; maxX: number; maxY: number } {
  const { sides, w, h } = getPolygonElementDimensions(el);
  if (sides === 0) {
    return { minX: -w / 2, minY: -h / 2, maxX: w / 2, maxY: h / 2 };
  }
  const verts = getPolygonLocalVertices(el);
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of verts) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }
  return { minX, minY, maxX, maxY };
}

/** 依邊數產生中文形狀名稱 */
export function getPolygonShapeLabel(sides: number): string {
  const n = normalizePolygonSides(sides);
  if (n === 0) return '圓形';
  if (n === 3) return '三角形';
  if (n === 4) return '四邊形';
  if (n === 5) return '五邊形';
  if (n === 6) return '六邊形';
  if (n === 8) return '八邊形';
  return `${n} 邊形`;
}

/** 依拖曳起終點與 Shift 狀態計算四邊形幾何：預設 1:1 正方形，按住 Shift 為自由長方形 */
export function computeQuadDragRect(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  shiftHeld: boolean
): { cx: number; cy: number; w: number; h: number; x2: number; y2: number } {
  const dx = x2 - x1;
  const dy = y2 - y1;
  if (shiftHeld) {
    const w = Math.abs(dx);
    const h = Math.abs(dy);
    return {
      cx: (x1 + x2) / 2,
      cy: (y1 + y2) / 2,
      w,
      h,
      x2,
      y2,
    };
  }
  const side = Math.max(Math.abs(dx), Math.abs(dy));
  const sx = dx >= 0 ? 1 : -1;
  const sy = dy >= 0 ? 1 : -1;
  const sqX2 = x1 + sx * side;
  const sqY2 = y1 + sy * side;
  return {
    cx: (x1 + sqX2) / 2,
    cy: (y1 + sqY2) / 2,
    w: side,
    h: side,
    x2: sqX2,
    y2: sqY2,
  };
}

/** 依邊數與外接半徑計算正多邊形單邊長 (px)：s = 2 * R * sin(π / n) */
export function getPolygonSideLengthPx(sides: number, radiusPx: number): number {
  if (sides < MIN_POLYGON_SIDES) return 0;
  return 2 * Math.max(6, radiusPx) * Math.sin(Math.PI / sides);
}

/** 依邊數與單邊長 (px) 反算正多邊形外接半徑 (px)：R = s / (2 * sin(π / n)) */
export function getPolygonRadiusFromSideLengthPx(sides: number, sideLengthPx: number): number {
  if (sides < MIN_POLYGON_SIDES || !Number.isFinite(sideLengthPx) || sideLengthPx <= 0) return 0;
  const denom = 2 * Math.sin(Math.PI / sides);
  if (denom <= 1e-9) return 0;
  const rawR = sideLengthPx / denom;
  return Math.min(25000, Math.max(6, rawR));
}

/** 依單邊長 (px) 計算多邊形元素更新欄位（4 邊同步更新為等邊正方形，其餘正多邊形反算外接半徑） */
export function computePolygonSideLengthPatch(
  el: Pick<CanvasElement, 'defId' | 'sides' | 'r' | 'w' | 'h'>,
  sideLengthPx: number
): Partial<CanvasElement> | null {
  const dims = getPolygonElementDimensions(el);
  if (dims.sides < MIN_POLYGON_SIDES || !Number.isFinite(sideLengthPx) || sideLengthPx <= 0) {
    return null;
  }
  if (dims.sides === 4) {
    const side = Math.min(50000, Math.max(8, sideLengthPx));
    return {
      w: side,
      h: side,
      r: Math.max(6, Math.hypot(side / 2, side / 2)),
    };
  }
  const r = getPolygonRadiusFromSideLengthPx(dims.sides, sideLengthPx);
  if (r <= 0) return null;
  return { r };
}

/** 切換物件邊數（含舊有 draw_rect / draw_circle 無縫轉換為 draw_polygon），保持視覺尺寸連貫 */
export function computePolygonSidesPatch(
  el: Pick<CanvasElement, 'defId' | 'sides' | 'r' | 'w' | 'h'>,
  nextSidesRaw: number
): Partial<CanvasElement> {
  const nextSides = normalizePolygonSides(nextSidesRaw);
  const cur = getPolygonElementDimensions(el);
  if (nextSides === 4) {
    const keepRectDims = cur.sides === 4;
    const w = keepRectDims ? cur.w : Math.max(8, cur.r * Math.SQRT2);
    const h = keepRectDims ? cur.h : w;
    return {
      defId: 'draw_polygon',
      sides: 4,
      w,
      h,
      r: Math.max(6, Math.hypot(w / 2, h / 2)),
    };
  }
  if (nextSides === 0) {
    return {
      defId: 'draw_polygon',
      sides: 0,
      r: cur.r,
      w: undefined,
      h: undefined,
    };
  }
  return {
    defId: 'draw_polygon',
    sides: nextSides,
    r: cur.r,
  };
}
