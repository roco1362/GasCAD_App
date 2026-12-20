import { LIBRARY_CATEGORIES } from '../constants/categories';
import { getDefById } from '../data/blocks';
import type {
  BlockAttributesConfig,
  BlockDef,
  CustomBlockRecord,
  CustomLibraryCategory,
  ScaleContext,
} from '../types/block';
import type { CanvasElement, Point, WorldBounds } from '../types/element';
import type { ProjectPayload } from '../types/project';
import { getPolygonElementDimensions, getPolygonLocalVertices } from './polygon';
import { getPipeHalfPx, metersToPx, MIN_PIPE_LENGTH_M, pxToMeters } from './scale';
import { measureDrawTextBox } from './textMetrics';

/** 取得單一物件之等比例縮放倍率（預設 1，安全夾限 0.1～10.0） */
export function getElementScale(el: Pick<CanvasElement, 'scale'> | null | undefined): number {
  const s = el?.scale;
  if (typeof s !== 'number' || !Number.isFinite(s) || s <= 0) return 1;
  return Math.max(0.1, Math.min(10.0, s));
}

export function localToWorld(el: CanvasElement, lx: number, ly: number): Point {
  const sx = el.flipX ? -1 : 1;
  const sy = el.flipY ? -1 : 1;
  const elScale = getElementScale(el);
  const px = lx * sx * elScale;
  const py = ly * sy * elScale;
  const rad = ((el.angle || 0) * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  return {
    x: el.x + px * cos - py * sin,
    y: el.y + px * sin + py * cos,
  };
}

export function worldToLocal(
  el: Pick<CanvasElement, 'x' | 'y' | 'angle' | 'flipX' | 'flipY' | 'scale'>,
  wx: number,
  wy: number
): Point {
  const dx = wx - el.x;
  const dy = wy - el.y;
  const rad = ((el.angle || 0) * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const px = dx * cos + dy * sin;
  const py = -dx * sin + dy * cos;
  const sx = el.flipX ? -1 : 1;
  const sy = el.flipY ? -1 : 1;
  const elScale = getElementScale(el);
  return {
    x: px / (sx * elScale),
    y: py / (sy * elScale),
  };
}

export function getElementTransformAttr(el: CanvasElement): string {
  const sx = el.flipX ? -1 : 1;
  const sy = el.flipY ? -1 : 1;
  const elScale = getElementScale(el);
  return `translate(${el.x.toFixed(2)}, ${el.y.toFixed(2)}) rotate(${(el.angle || 0).toFixed(2)}) scale(${(sx * elScale).toFixed(4)}, ${(sy * elScale).toFixed(4)})`;
}

/** 取得折線／切割弧段必要之半線寬緩衝（世界 px），避免選取框留下過多空白 */
export function getFreehandStrokeHalfWidth(el: Pick<CanvasElement, 'strokeWidth'>): number {
  const sw =
    typeof el.strokeWidth === 'number' && Number.isFinite(el.strokeWidth) && el.strokeWidth > 0
      ? el.strokeWidth
      : 2.2;
  return Math.max(0.5, sw / 2);
}

/** 遍歷手繪／切割後獨立折線（draw_freehand）實際保留頂點，計算緊貼局部最小包絡矩形 */
export function getFreehandLocalBox(
  el: Pick<CanvasElement, 'points'>
): { minX: number; minY: number; maxX: number; maxY: number } | null {
  if (!Array.isArray(el.points) || el.points.length === 0) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of el.points) {
    if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) continue;
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }
  if (!Number.isFinite(minX) || !Number.isFinite(minY)) return null;
  return { minX, minY, maxX, maxY };
}

export function getElementWorldBounds(
  el: CanvasElement,
  scaleCtx: ScaleContext,
  customBlocks: CustomBlockRecord[] = [],
  blockMetadata: Record<string, BlockAttributesConfig> = {}
): WorldBounds {
  const def = getDefById(el.defId, customBlocks);
  if (!def) {
    return { minX: el.x - 20, minY: el.y - 20, maxX: el.x + 20, maxY: el.y + 20 };
  }

  if (def.isFrame) {
    return { minX: el.x - 360, minY: el.y - 520, maxX: el.x + 360, maxY: el.y + 520 };
  }

  // 手繪／切割後獨立弧段與折線：嚴格遍歷所有實際保留頂點，僅保留必要之線寬（strokeWidth/2）緩衝
  if (el.defId === 'draw_freehand' && Array.isArray(el.points) && el.points.length > 0) {
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const pt of el.points) {
      if (!Number.isFinite(pt.x) || !Number.isFinite(pt.y)) continue;
      const wp = localToWorld(el, pt.x, pt.y);
      if (wp.x < minX) minX = wp.x;
      if (wp.y < minY) minY = wp.y;
      if (wp.x > maxX) maxX = wp.x;
      if (wp.y > maxY) maxY = wp.y;
    }
    if (Number.isFinite(minX) && Number.isFinite(minY)) {
      const pad = getFreehandStrokeHalfWidth(el) * getElementScale(el);
      return {
        minX: minX - pad,
        minY: minY - pad,
        maxX: maxX + pad,
        maxY: maxY + pad,
      };
    }
  }

  // 封閉區域填色面（draw_fill_region）：依外輪廓與內洞頂點計算精準包絡盒
  if (el.defId === 'draw_fill_region' && Array.isArray(el.fillContours) && el.fillContours.length > 0) {
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const ring of el.fillContours) {
      for (const pt of ring) {
        if (!Number.isFinite(pt.x) || !Number.isFinite(pt.y)) continue;
        const wp = localToWorld(el, pt.x, pt.y);
        if (wp.x < minX) minX = wp.x;
        if (wp.y < minY) minY = wp.y;
        if (wp.x > maxX) maxX = wp.x;
        if (wp.y > maxY) maxY = wp.y;
      }
    }
    if (Number.isFinite(minX) && Number.isFinite(minY)) {
      return { minX, minY, maxX, maxY };
    }
  }

  let localCorners: Point[] = [];
  const meta = blockMetadata[def.id];
  const resolvedCps = meta?.connectionPoints ?? def.connectionPoints ?? [];
  const isResizable =
    !def.isDrawShape &&
    Boolean(meta?.isResizablePipe ?? def.isResizablePipe) &&
    resolvedCps.length === 2;

  if (el.defId === 'draw_line') {
    const x1 = el.x1 ?? -40;
    const y1 = el.y1 ?? 0;
    const x2 = el.x2 ?? 40;
    const y2 = el.y2 ?? 0;
    localCorners = [
      { x: x1, y: y1 },
      { x: x2, y: y2 },
    ];
  } else if (el.defId === 'draw_curve') {
    const p1 = { x: el.x1 ?? -40, y: el.y1 ?? 0 };
    const p2 = { x: el.x2 ?? 40, y: el.y2 ?? 0 };
    const ctrl = { x: el.cx ?? 0, y: el.cy ?? -28 };
    const samples = 16;
    for (let i = 0; i <= samples; i += 1) {
      const t = i / samples;
      const mt = 1 - t;
      localCorners.push({
        x: mt * mt * p1.x + 2 * mt * t * ctrl.x + t * t * p2.x,
        y: mt * mt * p1.y + 2 * mt * t * ctrl.y + t * t * p2.y,
      });
    }
  } else if (el.defId === 'draw_polygon') {
    const dims = getPolygonElementDimensions(el);
    if (dims.sides === 0) {
      if (dims.isEllipse) {
        const hw = dims.w / 2;
        const hh = dims.h / 2;
        localCorners = [
          { x: -hw, y: -hh },
          { x: hw, y: -hh },
          { x: hw, y: hh },
          { x: -hw, y: hh },
        ];
      } else {
        const scaledR = dims.r * getElementScale(el);
        return { minX: el.x - scaledR, minY: el.y - scaledR, maxX: el.x + scaledR, maxY: el.y + scaledR };
      }
    } else {
      localCorners = getPolygonLocalVertices(el);
    }
  } else if (el.defId === 'draw_rect') {
    const hw = (el.w || 60) / 2;
    const hh = (el.h || 40) / 2;
    localCorners = [
      { x: -hw, y: -hh },
      { x: hw, y: -hh },
      { x: hw, y: hh },
      { x: -hw, y: hh },
    ];
  } else if (el.defId === 'draw_circle') {
    const r = (el.r || 24) * getElementScale(el);
    return { minX: el.x - r, minY: el.y - r, maxX: el.x + r, maxY: el.y + r };
  } else if (el.defId === 'draw_text') {
    const { width: approxW, height: approxH } = measureDrawTextBox(el.customText, el.fontSize);
    localCorners = [
      { x: -approxW / 2, y: -approxH / 2 },
      { x: approxW / 2, y: -approxH / 2 },
      { x: approxW / 2, y: approxH / 2 },
      { x: -approxW / 2, y: approxH / 2 },
    ];
  } else if (isResizable) {
    const [cpA, cpB] = resolvedCps;
    const baseLen = Math.hypot(cpB.x - cpA.x, cpB.y - cpA.y);
    if (baseLen > 1e-3) {
      const ux = (cpB.x - cpA.x) / baseLen;
      const uy = (cpB.y - cpA.y) / baseLen;
      const nx = -uy;
      const ny = ux;
      const midX = (cpA.x + cpB.x) / 2;
      const midY = (cpA.y + cpB.y) / 2;
      const halfTarget = Math.max(1, metersToPx(Math.max(MIN_PIPE_LENGTH_M, Number(el.lengthM) || 1), scaleCtx)) / 2;
      const halfThick = def.customBounds ? Math.max(10, Math.min(def.customBounds.width, def.customBounds.height) / 2) : 10;
      const ax = midX - ux * halfTarget;
      const ay = midY - uy * halfTarget;
      const bx = midX + ux * halfTarget;
      const by = midY + uy * halfTarget;
      localCorners = [
        { x: ax + nx * halfThick, y: ay + ny * halfThick },
        { x: ax - nx * halfThick, y: ay - ny * halfThick },
        { x: bx + nx * halfThick, y: by + ny * halfThick },
        { x: bx - nx * halfThick, y: by - ny * halfThick },
      ];
    }
  } else if (def.isScalablePipe) {
    const half = getPipeHalfPx({ lengthM: def.defaultLengthM || 1, omitDraw: Boolean(def.defaultOmit) }, false, { scaleCm: 1, scaleM: 1 });
    localCorners = [
      { x: -half, y: -10 },
      { x: half, y: -10 },
      { x: half, y: 10 },
      { x: -half, y: 10 },
    ];
  } else if (def.isCustom && def.customBounds) {
    const hw = def.customBounds.width / 2;
    const hh = def.customBounds.height / 2;
    localCorners = [
      { x: -hw, y: -hh },
      { x: hw, y: -hh },
      { x: hw, y: hh },
      { x: -hw, y: hh },
    ];
  } else {
    const hw = el.defId === 'building_line' || el.defId === 'ditch_line' ? 110 : 28;
    const hh = el.defId === 'valve_box_small' ? 32 : 24;
    localCorners = [
      { x: -hw, y: -hh },
      { x: hw, y: -hh },
      { x: hw, y: hh },
      { x: -hw, y: hh },
    ];
  }

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const pt of localCorners) {
    const wp = localToWorld(el, pt.x, pt.y);
    if (wp.x < minX) minX = wp.x;
    if (wp.y < minY) minY = wp.y;
    if (wp.x > maxX) maxX = wp.x;
    if (wp.y > maxY) maxY = wp.y;
  }

  // 確保極細水平或垂直線仍有基本包圍厚度
  if (maxX - minX < 8) {
    minX -= 4;
    maxX += 4;
  }
  if (maxY - minY < 8) {
    minY -= 4;
    maxY += 4;
  }

  return { minX, minY, maxX, maxY };
}

export function getUnionBounds(
  elements: CanvasElement[],
  scaleCtx: ScaleContext,
  customBlocks: CustomBlockRecord[] = [],
  blockMetadata: Record<string, BlockAttributesConfig> = {}
): WorldBounds | null {
  if (elements.length === 0) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const el of elements) {
    const b = getElementWorldBounds(el, scaleCtx, customBlocks, blockMetadata);
    if (b.minX < minX) minX = b.minX;
    if (b.minY < minY) minY = b.minY;
    if (b.maxX > maxX) maxX = b.maxX;
    if (b.maxY > maxY) maxY = b.maxY;
  }

  return { minX, minY, maxX, maxY };
}

/** 判斷是否為線段類物件（預設文字標示不顯示，開啟後自動平行於線） */
export function isLineLikeElement(defId: string, def: BlockDef | undefined): boolean {
  if (
    defId === 'draw_line' ||
    defId === 'draw_curve' ||
    defId === 'building_line' ||
    defId === 'ditch_line'
  ) {
    return true;
  }
  return Boolean(def?.isScalablePipe);
}

/**
 * 將線段方向角歸一化為永遠正向可讀且與線平行的文字角度 [-90, 90)：
 * - 水平線 (0° / 180°) → 0°
 * - 垂直線 (90° / -90°) → -90°（由下往上平行閱讀）
 * - 左下↔右上 (-45° / 135°) → -45°
 * - 右下↔左上 (45° / -135°) → 45°
 */
export function normalizeReadableLineAngle(rawDeg: number): number {
  let deg = ((rawDeg % 360) + 360) % 360; // [0, 360)
  if (deg > 180) deg -= 360; // (-180, 180]
  if (deg >= 90) deg -= 180;
  else if (deg < -90) deg += 180;
  // 處理 -0 與極小浮點誤差
  if (Math.abs(deg) < 0.01) return 0;
  if (Math.abs(deg - 90) < 0.01 || Math.abs(deg + 90) < 0.01) return -90;
  return Number(deg.toFixed(2));
}

export interface LabelPose {
  x: number;
  y: number;
  angleDeg: number;
  offsetY: number;
}

/**
 * 計算物件文字標示的世界座標基準點與平行於線的角度：
 * 無論移動、伸縮端點、旋轉或鏡像反轉，文字標示永遠平行於線且保持正向不倒立。
 */
export function getElementLabelPose(el: CanvasElement, def: BlockDef | undefined): LabelPose {
  const ratio =
    typeof el.labelPosRatio === 'number' && Number.isFinite(el.labelPosRatio)
      ? Math.max(-10, Math.min(11, el.labelPosRatio))
      : 0.5;
  const side: -1 | 1 = el.labelSide === 1 ? 1 : -1;
  const fs = el.fontSize || 12.5;
  const normalOffset =
    typeof el.labelNormalOffsetPx === 'number' && Number.isFinite(el.labelNormalOffsetPx)
      ? el.labelNormalOffsetPx
      : 0;
  const computeOffsetY = (defaultSw: number): number => {
    const sw =
      typeof el.strokeWidth === 'number' && Number.isFinite(el.strokeWidth) && el.strokeWidth > 0
        ? el.strokeWidth
        : defaultSw;
    const base =
      side === -1 ? -(sw / 2 + 6) : sw / 2 + 6 + fs * 0.78;
    return Number((base + normalOffset).toFixed(2));
  };

  if (el.defId === 'draw_line') {
    const p1 = localToWorld(el, el.x1 ?? -40, el.y1 ?? 0);
    const p2 = localToWorld(el, el.x2 ?? 40, el.y2 ?? 0);
    const rawDeg = (Math.atan2(p2.y - p1.y, p2.x - p1.x) * 180) / Math.PI;
    return {
      x: p1.x + ratio * (p2.x - p1.x),
      y: p1.y + ratio * (p2.y - p1.y),
      angleDeg: normalizeReadableLineAngle(rawDeg),
      offsetY: computeOffsetY(2.2),
    };
  }

  if (el.defId === 'draw_curve') {
    const p1 = localToWorld(el, el.x1 ?? -40, el.y1 ?? 0);
    const p2 = localToWorld(el, el.x2 ?? 40, el.y2 ?? 0);
    const ctrl = localToWorld(el, el.cx ?? 0, el.cy ?? -28);
    const u = Math.max(0, Math.min(1, ratio));
    const mu = 1 - u;
    const midX = mu * mu * p1.x + 2 * mu * u * ctrl.x + u * u * p2.x;
    const midY = mu * mu * p1.y + 2 * mu * u * ctrl.y + u * u * p2.y;
    const tx = 2 * mu * (ctrl.x - p1.x) + 2 * u * (p2.x - ctrl.x);
    const ty = 2 * mu * (ctrl.y - p1.y) + 2 * u * (p2.y - ctrl.y);
    const rawDeg =
      Math.hypot(tx, ty) > 1e-4
        ? (Math.atan2(ty, tx) * 180) / Math.PI
        : (Math.atan2(p2.y - p1.y, p2.x - p1.x) * 180) / Math.PI;
    return {
      x: midX,
      y: midY,
      angleDeg: normalizeReadableLineAngle(rawDeg),
      offsetY: computeOffsetY(2.2),
    };
  }

  // 以局部 X 軸（管線／物件主軸）在世界座標下的實際向量決定方向，完整相容旋轉與 X/Y 鏡像反轉
  const p1 = localToWorld(el, -10, 0);
  const p2 = localToWorld(el, 10, 0);
  const rawDeg = (Math.atan2(p2.y - p1.y, p2.x - p1.x) * 180) / Math.PI;
  const isLine = Boolean(def?.isScalablePipe || el.defId === 'building_line' || el.defId === 'ditch_line');
  const offsetY = isLine ? computeOffsetY(def?.isScalablePipe ? 3.0 : 2.0) : -16;

  return {
    x: el.x,
    y: el.y,
    angleDeg: normalizeReadableLineAngle(rawDeg),
    offsetY,
  };
}

const KNOWN_PIPE_MATERIAL_CODES = new Set(['PE', 'BPE', 'GIP', 'VI', 'CIP', 'PVC']);

/** 剝除管徑規格前方的直徑符號（Ø/ø/Φ/φ）與空白，避免組合標示時重複出現 ØØ */
export function normalizePipeDiameterNumber(rawDiameter: string | undefined | null): string {
  const { main, branch } = parseBlockDiameterLabelParts(rawDiameter);
  if (!main) return '';
  return branch ? `${main}x${branch}` : main;
}

function cleanDiameterToken(raw: string | undefined | null): string {
  const cleaned = (raw || '').trim().replace(/^[ØøΦφxX×]+\s*/, '').trim();
  if (!cleaned || cleaned === '無') return '';
  return cleaned;
}

/**
 * 解析規格／口徑字串為主口徑與支口徑（自動排除空白與「無」；無主口徑時一併省略支口徑，避免出現懸空 x50）
 */
export function parseBlockDiameterLabelParts(rawDiameter: string | undefined | null): {
  main: string;
  branch: string;
} {
  const trimmed = (rawDiameter || '').trim().replace(/^[ØøΦφ]+\s*/, '').trim();
  if (!trimmed || trimmed === '無') {
    return { main: '', branch: '' };
  }
  const parts = trimmed.split(/[xX×]/);
  const main = cleanDiameterToken(parts[0]);
  if (!main) {
    return { main: '', branch: '' };
  }
  const branch = parts.length > 1 ? cleanDiameterToken(parts.slice(1).join('x')) : '';
  return { main, branch };
}

/**
 * 正規化管線標示長度數值字串：
 * - 空值、「無」、或數值等於 0（含 0 / 0.0 / 0M）→ 回傳空字串（省略該段）
 * - 自動剝除尾端既有的 M / m / 公尺，避免重複串接成 MM
 */
export function normalizePipeLengthNumber(rawLength: string | undefined | null): string {
  const trimmed = (rawLength || '').trim();
  if (!trimmed || trimmed === '無') return '';
  const stripped = trimmed.replace(/\s*(?:[mM]|公尺)+$/i, '').trim();
  if (!stripped || stripped === '無') return '';
  const num = Number(stripped);
  if (Number.isFinite(num) && num <= 0) return '';
  return stripped;
}

const BUILTIN_CATEGORY_LABEL_CODES = new Set(['PE', 'GIP', 'CIP', 'GPS']);

/** 將分類 ID（內建或自訂）轉換為自動標註文字用之顯示名稱 */
export function resolveCategoryLabelForAutoText(
  categoryId: string | undefined | null,
  customCategories: CustomLibraryCategory[] = []
): string {
  const raw = (categoryId || '').trim();
  if (!raw || raw === '_DRAW_' || raw === 'FAVORITES' || raw === '無') return '';
  const upper = raw.toUpperCase();
  if (BUILTIN_CATEGORY_LABEL_CODES.has(upper)) return upper;
  const builtin = LIBRARY_CATEGORIES.find((c) => c.id === raw || c.id === upper);
  if (builtin) return builtin.shortLabel;
  const custom = customCategories.find((c) => c.id === raw);
  if (custom) {
    const name = custom.name.trim();
    return name === '無' ? '' : name;
  }
  return raw;
}

export interface AutoLabelResolveOptions {
  blockMetadata?: Record<string, BlockAttributesConfig>;
  blockGroups?: Array<{ memberIds: string[]; baseCategory?: string }>;
  customCategories?: CustomLibraryCategory[];
}

/** 依圖塊實例、圖塊定義、覆寫設定與分類，解析自動標註文字用的「分類」文字 */
export function resolveBlockAutoLabelCategory(
  el: Partial<CanvasElement> | undefined,
  def: BlockDef | undefined,
  options: AutoLabelResolveOptions = {}
): string {
  if (el?.blockCategory !== undefined) {
    const fromElCat = resolveCategoryLabelForAutoText(el.blockCategory, options.customCategories);
    if (fromElCat) return fromElCat;
    if (el.blockCategory.trim() === '') return '';
  }

  const meta = def ? options.blockMetadata?.[def.id] : undefined;
  if (meta?.baseCategory !== undefined) {
    return resolveCategoryLabelForAutoText(meta.baseCategory, options.customCategories);
  }
  if (meta?.category !== undefined) {
    const fromMeta = resolveCategoryLabelForAutoText(meta.category, options.customCategories);
    if (fromMeta) return fromMeta;
  }

  const ownerGroup = def
    ? options.blockGroups?.find((g) => g.memberIds.includes(def.id))
    : undefined;
  if (ownerGroup?.baseCategory !== undefined) {
    return resolveCategoryLabelForAutoText(ownerGroup.baseCategory, options.customCategories);
  }

  const fromElMat = (el?.material || '').trim();
  if (fromElMat && fromElMat !== '無') {
    return resolveCategoryLabelForAutoText(fromElMat, options.customCategories);
  }

  if (def?.category && def.category !== '_DRAW_') {
    const fromDefCat = resolveCategoryLabelForAutoText(def.category, options.customCategories);
    if (fromDefCat) return fromDefCat;
  }

  const fromMetaMat = (meta?.material || '').trim();
  if (fromMetaMat && fromMetaMat !== '無') return fromMetaMat;
  const fromDefMat = (def?.material || '').trim();
  if (fromDefMat && fromDefMat !== '無') return fromDefMat;

  return '';
}

/** 依圖塊實例、圖塊定義、覆寫設定與分類，自動抓取管線材質代碼（例：PE / GIP / VI / CIP / PVC） */
export function resolvePipeMaterialCode(
  el: Partial<CanvasElement> | undefined,
  def: BlockDef | undefined,
  options: {
    blockMetadata?: Record<string, BlockAttributesConfig>;
    blockGroups?: Array<{ memberIds: string[]; baseCategory?: string }>;
  } = {}
): string {
  const fromEl = (el?.material || '').trim();
  if (fromEl) return fromEl;

  const meta = def ? options.blockMetadata?.[def.id] : undefined;
  const fromMeta = (meta?.material || '').trim();
  if (fromMeta) return fromMeta;

  const fromDef = (def?.material || '').trim();
  if (fromDef) return fromDef;

  const ownerGroup = def
    ? options.blockGroups?.find((g) => g.memberIds.includes(def.id))
    : undefined;
  const rawCat = (
    el?.blockCategory ||
    meta?.category ||
    ownerGroup?.baseCategory ||
    (def?.category && def.category !== '_DRAW_' ? def.category : '') ||
    ''
  )
    .trim()
    .toUpperCase();
  if (KNOWN_PIPE_MATERIAL_CODES.has(rawCat)) {
    return rawCat;
  }

  const nameCandidate = (el?.blockName || meta?.name || def?.name || '').trim();
  const leadingCode = /^([A-Za-z]{2,5})\b/.exec(nameCandidate) || /^([A-Za-z]{2,5})(?=[\u4e00-\u9fff\sØø])/.exec(nameCandidate);
  if (leadingCode) {
    return leadingCode[1].toUpperCase();
  }
  return '';
}

export interface AutoBlockLabelInput {
  category?: string | null;
  diameter?: string | null;
  mainDiameter?: string | null;
  branchDiameter?: string | null;
  pipeLabelLength?: string | null;
}

/**
 * 依統一公式組合貼圖區圖塊「標註文字與方向」預設字串：
 * `[分類] + Ø[主口徑] + x[支口徑] + -[管線標示長度]`（不附加尾碼 M）
 * - 空值、「無」、或長度為 0 時自動省略該段與前後綴符號
 * - 長度若含 M/m 時自動去除，避免畫布標註顯示 M
 * - 前三欄皆空但有長度時，去掉開頭連字號直接回傳 `3.0`
 */
export function formatBlockAutoLabelText(input: AutoBlockLabelInput): string {
  const rawCat = (input.category || '').trim();
  const category = rawCat && rawCat !== '無' ? rawCat : '';

  let main = '';
  let branch = '';
  if (input.mainDiameter !== undefined || input.branchDiameter !== undefined) {
    main = cleanDiameterToken(input.mainDiameter);
    branch = main ? cleanDiameterToken(input.branchDiameter) : '';
  } else {
    const parsed = parseBlockDiameterLabelParts(input.diameter);
    main = parsed.main;
    branch = parsed.branch;
  }

  const diameterPart = main ? (branch ? `Ø${main}x${branch}` : `Ø${main}`) : '';
  const prefix =
    category && diameterPart
      ? `${category} ${diameterPart}`
      : category || diameterPart;

  const lenNum = normalizePipeLengthNumber(input.pipeLabelLength);
  if (!lenNum) return prefix;
  if (!prefix) return lenNum;
  return `${prefix}-${lenNum}`;
}

/** 組合線型圖塊標示前綴：`[分類/材質] + [半形空格] + Ø + [主口徑](x[支口徑])`（例：`PE Ø100`、`PE Ø100x50`） */
export function formatPipeLabelPrefix(
  material: string | undefined | null,
  diameter: string | undefined | null
): string {
  return formatBlockAutoLabelText({
    category: material,
    diameter,
    pipeLabelLength: '',
  });
}

/**
 * 嚴格依格式組合線型圖塊標示文字：
 * `[分類/材質] + [半形空格] + Ø[主口徑](x[支口徑]) + -[長度]`（不顯示 M）
 * 範例：`PE Ø100x50-3.0`、`PE Ø100-3.0`、`PE Ø100`、`3.0`
 */
export function formatPipeLabelText(
  material: string | undefined | null,
  diameter: string | undefined | null,
  lengthText: string | undefined | null
): string {
  return formatBlockAutoLabelText({
    category: material,
    diameter,
    pipeLabelLength: lengthText,
  });
}

/** 從線型圖塊標示文字中抓取連字號 `-` 後方或純長度（`3.0` / `3.0M`）的原始長度字串（保留小數點如 '3.0'） */
export function extractPipeLengthTokenFromLabel(labelText: string | undefined | null): string | null {
  if (!labelText || typeof labelText !== 'string') return null;
  const trimmed = labelText.trim();
  if (!trimmed) return null;
  const dashIdx = trimmed.lastIndexOf('-');
  if (dashIdx >= 0) {
    const tail = trimmed.slice(dashIdx + 1).trim();
    const m = /^(\d+(?:\.\d+)?)\s*(?:[mM]|公尺)?$/.exec(tail);
    if (!m) return null;
    const num = Number(m[1]);
    return Number.isFinite(num) && num > 0 ? m[1] : null;
  }
  const pureLen = /^(\d+(?:\.\d+)?)\s*(?:[mM]|公尺)?$/.exec(trimmed);
  if (!pureLen) return null;
  const num = Number(pureLen[1]);
  return Number.isFinite(num) && num > 0 ? pureLen[1] : null;
}

/** 從線型圖塊標示文字中解析連字號 `-` 後方或純長度（`3.0` / `3.0M`）的長度數值（公尺）；無效則回傳 null */
export function parsePipeLengthFromLabel(labelText: string | undefined | null): number | null {
  const token = extractPipeLengthTokenFromLabel(labelText);
  if (!token) return null;
  const val = Number(token);
  return Number.isFinite(val) && val > 0 ? val : null;
}

/** 依圖塊實例與圖庫設定計算預設自動標註文字（用於貼圖區新增與同步） */
export function computeAutoLabelTextForElement(
  el: Partial<CanvasElement> | undefined,
  def: BlockDef | undefined,
  options: AutoLabelResolveOptions = {}
): string {
  if (!el || !def || def.isFrame || def.isDrawShape) return '';
  if (
    ['spec_leader', 'gps_of_dp', 'compass_north', 'building_line', 'ditch_line'].includes(
      def.id
    )
  ) {
    return '';
  }
  const category = resolveBlockAutoLabelCategory(el, def, options);
  const diameter = el.diameter || '';
  const pipeLabelLength = el.pipeLabelLength || '';
  return formatBlockAutoLabelText({
    category,
    diameter,
    pipeLabelLength,
  });
}

export function getElementLabelText(
  el: CanvasElement,
  def: BlockDef | undefined,
  scaleCtx: ScaleContext = { scaleCm: 1, scaleM: 1 },
  options: AutoLabelResolveOptions = {}
): string {
  if (!def || def.isFrame) return '';

  // 獨立三向直線：開啟顯示時，優先用自訂文字，否則自動顯示實際長度 (M)
  if (el.defId === 'draw_line') {
    if (el.customText && el.customText.trim() !== '') {
      return el.customText.trim();
    }
    const p1 = localToWorld(el, el.x1 ?? -40, el.y1 ?? 0);
    const p2 = localToWorld(el, el.x2 ?? 40, el.y2 ?? 0);
    const lenM = pxToMeters(Math.hypot(p2.x - p1.x, p2.y - p1.y), scaleCtx);
    return `${lenM.toFixed(2).replace(/\.00$/, '')}M`;
  }

  if (el.defId === 'draw_curve') {
    if (el.customText && el.customText.trim() !== '') {
      return el.customText.trim();
    }
    const m = getDrawCurveMetrics(el);
    const lenM = pxToMeters(m.arcLengthPx, scaleCtx);
    return `${lenM.toFixed(2).replace(/\.00$/, '')}M`;
  }

  if (def.isDrawShape) return '';

  if (el.defId === 'building_line') {
    return el.customText?.trim() || '建築線';
  }
  if (el.defId === 'ditch_line') {
    return el.customText?.trim() || '水溝';
  }

  if (['spec_leader', 'gps_of_dp', 'compass_north'].includes(def.id)) {
    return '';
  }

  const isPipeLike =
    el.measureMode === 'METER' ||
    options.blockMetadata?.[def.id]?.measureMode === 'METER' ||
    Boolean(def.isResizablePipe || def.isScalablePipe) ||
    Boolean(el.pipeLabelLength && el.pipeLabelLength.trim() !== '');

  const rawCustom = el.customText?.trim() || '';
  if (rawCustom !== '') {
    // 舊專案未手動覆寫的管線若先前已存成尾碼含 M（如 PE Ø25-0.35M），顯示時自動省略尾碼 M
    if (isPipeLike && !el.isLabelManuallyEdited && /[mM]$/.test(rawCustom)) {
      const stripped = rawCustom.replace(/(\d+(?:\.\d+)?)\s*[mM]$/, '$1');
      if (stripped !== rawCustom) {
        return stripped;
      }
    }
    return rawCustom;
  }
  if (isPipeLike) {
    const category =
      resolveBlockAutoLabelCategory(el, def, options) ||
      resolvePipeMaterialCode(el, def, options);
    return formatBlockAutoLabelText({
      category,
      diameter: el.diameter,
      pipeLabelLength: el.pipeLabelLength,
    });
  }
  return computeAutoLabelTextForElement(el, def, options);
}

export function getElementLabelColor(el: CanvasElement): string {
  if (el.labelColor && el.labelColor.trim()) return el.labelColor.trim();
  if (el.strokeColor && el.strokeColor.trim()) return el.strokeColor.trim();
  if (el.defId === 'draw_line' || el.defId === 'draw_curve') return '#dc2626';
  if (el.defId === 'building_line') return '#64748b';
  if (el.defId === 'ditch_line') return '#dc2626';
  if (el.defId === 'pe_existing_pipe' || el.defId === 'cip_main_pipe') return '#1d4ed8';
  return '#dc2626';
}

export function computePayloadPipeTotal(payload: ProjectPayload, customBlocks: CustomBlockRecord[] = []): number {
  let total = 0;
  for (const el of payload.elements || []) {
    const def = getDefById(el.defId, customBlocks);
    if (def?.isScalablePipe) {
      total += Number(el.lengthM) || 0;
    }
  }
  return total;
}

export function formatShortDate(iso: string): string {
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    const hh = String(d.getHours()).padStart(2, '0');
    const mm = String(d.getMinutes()).padStart(2, '0');
    return `${y}/${m}/${day} ${hh}:${mm}`;
  } catch {
    return '';
  }
}

export type LineResizeAnchor = 'start' | 'center' | 'end';

export interface DrawLineMetrics {
  p1: Point;
  p2: Point;
  lengthPx: number;
  angleDeg: number;
}

/** 取得三向直線（draw_line）在世界座標下的真實起點、終點、像素長度與方向角 (-180, 180] */
export function getDrawLineMetrics(el: CanvasElement): DrawLineMetrics {
  const p1 = localToWorld(el, el.x1 ?? -40, el.y1 ?? 0);
  const p2 = localToWorld(el, el.x2 ?? 40, el.y2 ?? 0);
  const dx = p2.x - p1.x;
  const dy = p2.y - p1.y;
  const lengthPx = Math.hypot(dx, dy);
  let angleDeg = lengthPx > 1e-6 ? (Math.atan2(dy, dx) * 180) / Math.PI : 0;
  if (angleDeg <= -180) angleDeg += 360;
  if (angleDeg > 180) angleDeg -= 360;
  if (Math.abs(angleDeg) < 0.005) angleDeg = 0;
  return {
    p1,
    p2,
    lengthPx,
    angleDeg: Number(angleDeg.toFixed(2)),
  };
}

const MAX_DRAW_LINE_PX = 50000;

/**
 * 依據指定長度（px）、角度（deg）與伸縮基準點（start / center / end），
 * 計算三向直線（draw_line）正規化後的更新欄位（angle 歸零、flip 清除、端點重新對齊世界座標）。
 */
export function computeResizedDrawLinePatch(
  el: CanvasElement,
  opts: {
    lengthPx?: number;
    angleDeg?: number;
    anchor?: LineResizeAnchor;
  }
): Partial<CanvasElement> {
  const { p1, p2, lengthPx } = getDrawLineMetrics(el);
  const rawTarget =
    opts.lengthPx !== undefined && Number.isFinite(opts.lengthPx)
      ? opts.lengthPx
      : lengthPx || 80;
  const targetPx = Math.min(MAX_DRAW_LINE_PX, Math.max(1, rawTarget));

  let ux: number;
  let uy: number;
  if (opts.angleDeg !== undefined && Number.isFinite(opts.angleDeg)) {
    const rad = (opts.angleDeg * Math.PI) / 180;
    ux = Math.cos(rad);
    uy = Math.sin(rad);
  } else if (lengthPx > 1e-6) {
    ux = (p2.x - p1.x) / lengthPx;
    uy = (p2.y - p1.y) / lengthPx;
  } else {
    ux = 1;
    uy = 0;
  }

  const anchor: LineResizeAnchor = opts.anchor ?? 'start';
  let nextP1: Point;
  let nextP2: Point;

  if (anchor === 'start') {
    nextP1 = p1;
    nextP2 = { x: p1.x + ux * targetPx, y: p1.y + uy * targetPx };
  } else if (anchor === 'end') {
    nextP2 = p2;
    nextP1 = { x: p2.x - ux * targetPx, y: p2.y - uy * targetPx };
  } else {
    const mx = (p1.x + p2.x) / 2;
    const my = (p1.y + p2.y) / 2;
    nextP1 = { x: mx - (ux * targetPx) / 2, y: my - (uy * targetPx) / 2 };
    nextP2 = { x: mx + (ux * targetPx) / 2, y: my + (uy * targetPx) / 2 };
  }

  const cx = (nextP1.x + nextP2.x) / 2;
  const cy = (nextP1.y + nextP2.y) / 2;
  const rawDeg = (Math.atan2(nextP2.y - nextP1.y, nextP2.x - nextP1.x) * 180) / Math.PI;

  return {
    x: cx,
    y: cy,
    angle: 0,
    flipX: false,
    flipY: false,
    x1: nextP1.x - cx,
    y1: nextP1.y - cy,
    x2: nextP2.x - cx,
    y2: nextP2.y - cy,
    labelAngle: normalizeReadableLineAngle(rawDeg),
  };
}

export interface DrawCurveMetrics {
  p1: Point;
  p2: Point;
  ctrl: Point;
  /** 曲線中點 B(0.5)，即彎曲控制手把直接所在位置 */
  mid: Point;
  /** 兩端點直線距離（弦長 px） */
  chordPx: number;
  /** 二次貝茲曲線實際弧長（px） */
  arcLengthPx: number;
  /** 曲線中點相對於弦中點的法線偏移（彎度高 px，帶正負方向） */
  bendPx: number;
}

export function evalQuadBezier(p1: Point, ctrl: Point, p2: Point, t: number): Point {
  const mt = 1 - t;
  return {
    x: mt * mt * p1.x + 2 * mt * t * ctrl.x + t * t * p2.x,
    y: mt * mt * p1.y + 2 * mt * t * ctrl.y + t * t * p2.y,
  };
}

/** 給定起點 p1、終點 p2 與曲線要經過的中點 mid (t=0.5)，反推二次貝茲控制點 C = 2*M - 0.5*(P1+P2) */
export function ctrlPointFromCurveMid(p1: Point, p2: Point, mid: Point): Point {
  return {
    x: 2 * mid.x - 0.5 * (p1.x + p2.x),
    y: 2 * mid.y - 0.5 * (p1.y + p2.y),
  };
}

export function computeQuadBezierLength(p1: Point, ctrl: Point, p2: Point, steps = 24): number {
  let total = 0;
  let prev = p1;
  for (let i = 1; i <= steps; i += 1) {
    const cur = evalQuadBezier(p1, ctrl, p2, i / steps);
    total += Math.hypot(cur.x - prev.x, cur.y - prev.y);
    prev = cur;
  }
  return total;
}

/** 取得曲線（draw_curve）在世界座標下的端點、控制點、曲線中點、弦長、弧長與彎度 */
export function getDrawCurveMetrics(el: CanvasElement): DrawCurveMetrics {
  const p1 = localToWorld(el, el.x1 ?? -40, el.y1 ?? 0);
  const p2 = localToWorld(el, el.x2 ?? 40, el.y2 ?? 0);
  const ctrl = localToWorld(el, el.cx ?? 0, el.cy ?? -28);
  const mid = evalQuadBezier(p1, ctrl, p2, 0.5);
  const dx = p2.x - p1.x;
  const dy = p2.y - p1.y;
  const chordPx = Math.hypot(dx, dy);
  const arcLengthPx = computeQuadBezierLength(p1, ctrl, p2, 24);
  const chordMidX = (p1.x + p2.x) / 2;
  const chordMidY = (p1.y + p2.y) / 2;
  let bendPx = 0;
  if (chordPx > 1e-6) {
    // 單位法向量（指向弦的左側／上方：dy, -dx）
    const nx = dy / chordPx;
    const ny = -dx / chordPx;
    bendPx = (mid.x - chordMidX) * nx + (mid.y - chordMidY) * ny;
  } else {
    bendPx = Math.hypot(mid.x - chordMidX, mid.y - chordMidY);
  }
  return { p1, p2, ctrl, mid, chordPx, arcLengthPx, bendPx };
}

/** 依世界座標三點（p1, p2, ctrl）產生正規化 draw_curve 欄位（自動置中包圍盒與同步弧長） */
export function computeCurvePatchFromWorldPoints(
  p1: Point,
  p2: Point,
  ctrl: Point,
  scaleCtx?: ScaleContext
): Partial<CanvasElement> {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (let i = 0; i <= 16; i += 1) {
    const pt = evalQuadBezier(p1, ctrl, p2, i / 16);
    if (pt.x < minX) minX = pt.x;
    if (pt.x > maxX) maxX = pt.x;
    if (pt.y < minY) minY = pt.y;
    if (pt.y > maxY) maxY = pt.y;
  }
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  const rawDeg = (Math.atan2(p2.y - p1.y, p2.x - p1.x) * 180) / Math.PI;
  const arcPx = computeQuadBezierLength(p1, ctrl, p2, 24);

  const patch: Partial<CanvasElement> = {
    x: cx,
    y: cy,
    angle: 0,
    flipX: false,
    flipY: false,
    x1: p1.x - cx,
    y1: p1.y - cy,
    x2: p2.x - cx,
    y2: p2.y - cy,
    cx: ctrl.x - cx,
    cy: ctrl.y - cy,
    labelAngle: normalizeReadableLineAngle(rawDeg),
  };

  if (scaleCtx) {
    patch.lengthM = Math.max(0.01, Number(pxToMeters(arcPx, scaleCtx).toFixed(2)));
  }

  return patch;
}

/** 依指定弦長（chordPx）或彎度高（bendPx）與基準點調整曲線尺寸 */
export function computeResizedDrawCurvePatch(
  el: CanvasElement,
  opts: {
    chordPx?: number;
    bendPx?: number;
    anchor?: LineResizeAnchor;
  },
  scaleCtx?: ScaleContext
): Partial<CanvasElement> {
  const { p1, p2, mid, chordPx, bendPx } = getDrawCurveMetrics(el);
  const targetChord =
    opts.chordPx !== undefined && Number.isFinite(opts.chordPx)
      ? Math.min(MAX_DRAW_LINE_PX, Math.max(4, opts.chordPx))
      : Math.max(4, chordPx || 80);

  const ux = chordPx > 1e-6 ? (p2.x - p1.x) / chordPx : 1;
  const uy = chordPx > 1e-6 ? (p2.y - p1.y) / chordPx : 0;
  // 法向量（與 getDrawCurveMetrics 相同定義）
  const nx = uy;
  const ny = -ux;

  const anchor: LineResizeAnchor = opts.anchor ?? 'start';
  let nextP1: Point;
  let nextP2: Point;
  if (anchor === 'start') {
    nextP1 = p1;
    nextP2 = { x: p1.x + ux * targetChord, y: p1.y + uy * targetChord };
  } else if (anchor === 'end') {
    nextP2 = p2;
    nextP1 = { x: p2.x - ux * targetChord, y: p2.y - uy * targetChord };
  } else {
    const mx = (p1.x + p2.x) / 2;
    const my = (p1.y + p2.y) / 2;
    nextP1 = { x: mx - (ux * targetChord) / 2, y: my - (uy * targetChord) / 2 };
    nextP2 = { x: mx + (ux * targetChord) / 2, y: my + (uy * targetChord) / 2 };
  }

  // 保留原本曲線中點在弦方向上的相對比例，並套用目標彎度（或原彎度）
  const oldChordMidX = (p1.x + p2.x) / 2;
  const oldChordMidY = (p1.y + p2.y) / 2;
  const tangentRatio =
    chordPx > 1e-6
      ? ((mid.x - oldChordMidX) * ux + (mid.y - oldChordMidY) * uy) / chordPx
      : 0;
  const targetBend =
    opts.bendPx !== undefined && Number.isFinite(opts.bendPx)
      ? Math.max(-MAX_DRAW_LINE_PX / 2, Math.min(MAX_DRAW_LINE_PX / 2, opts.bendPx))
      : bendPx;

  const newChordMidX = (nextP1.x + nextP2.x) / 2;
  const newChordMidY = (nextP1.y + nextP2.y) / 2;
  const nextMid: Point = {
    x: newChordMidX + ux * (tangentRatio * targetChord) + nx * targetBend,
    y: newChordMidY + uy * (tangentRatio * targetChord) + ny * targetBend,
  };
  const nextCtrl = ctrlPointFromCurveMid(nextP1, nextP2, nextMid);

  return computeCurvePatchFromWorldPoints(nextP1, nextP2, nextCtrl, scaleCtx);
}
