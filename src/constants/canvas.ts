import type { FillPatternType } from '../types/element';
import type { GridOptionMeta } from '../types/interaction';
import type { CanvasSizeKey, OutputPaperSize, WorkspaceMode } from '../types/project';

/** 標準 CSS 96 DPI 換算：1 cm = 37.79527559 px */
export const PX_PER_CM = 96 / 2.54;
/** 標準 CSS 96 DPI 換算：畫布紙張實體 1 mm = 3.779527559 px（固定為圖面 1mm，不隨比例尺與縮放改變） */
export const PX_PER_MM = PX_PER_CM / 10;

export interface CanvasSizeSpec {
  label: string;
  width: number;
  height: number;
  mmWidth: number;
  mmHeight: number;
}

export const CANVAS_SIZES: Record<CanvasSizeKey, CanvasSizeSpec> = {
  A4: {
    label: 'A4 (210×297mm)',
    width: Math.round(21.0 * PX_PER_CM),
    height: Math.round(29.7 * PX_PER_CM),
    mmWidth: 210,
    mmHeight: 297,
  },
  A3: {
    label: 'A3 (297×420mm)',
    width: Math.round(29.7 * PX_PER_CM),
    height: Math.round(42.0 * PX_PER_CM),
    mmWidth: 297,
    mmHeight: 420,
  },
  INFINITE: {
    label: '無限畫布',
    width: 0,
    height: 0,
    mmWidth: 0,
    mmHeight: 0,
  },
};

export interface OutputPaperSpec extends CanvasSizeSpec {
  shortLabel: string;
  pageCssRule: string;
}

export const OUTPUT_PAPER_SIZES: Record<OutputPaperSize, OutputPaperSpec> = {
  A4: {
    label: 'A4 直式 (210×297mm)',
    shortLabel: 'A4 直式',
    width: Math.round(21.0 * PX_PER_CM),
    height: Math.round(29.7 * PX_PER_CM),
    mmWidth: 210,
    mmHeight: 297,
    pageCssRule: 'A4 portrait',
  },
  A4_LANDSCAPE: {
    label: 'A4 橫式 (297×210mm)',
    shortLabel: 'A4 橫式',
    width: Math.round(29.7 * PX_PER_CM),
    height: Math.round(21.0 * PX_PER_CM),
    mmWidth: 297,
    mmHeight: 210,
    pageCssRule: 'A4 landscape',
  },
  A3: {
    label: 'A3 直式 (297×420mm)',
    shortLabel: 'A3 直式',
    width: Math.round(29.7 * PX_PER_CM),
    height: Math.round(42.0 * PX_PER_CM),
    mmWidth: 297,
    mmHeight: 420,
    pageCssRule: 'A3 portrait',
  },
  A3_LANDSCAPE: {
    label: 'A3 橫式 (420×297mm)',
    shortLabel: 'A3 橫式',
    width: Math.round(42.0 * PX_PER_CM),
    height: Math.round(29.7 * PX_PER_CM),
    mmWidth: 420,
    mmHeight: 297,
    pageCssRule: 'A3 landscape',
  },
};

export interface WorkspaceModeMeta {
  id: WorkspaceMode;
  label: string;
  desc: string;
}

export const WORKSPACE_MODES: WorkspaceModeMeta[] = [
  { id: 'DRAW', label: '繪圖區', desc: '純幾何製圖與實尺寸繪製' },
  { id: 'STAMP', label: '貼圖區', desc: '圖塊編號接續與補齊後 2 屬性' },
  { id: 'OUTPUT', label: '出圖區', desc: 'A4/A3 直橫紙張、圖表選用、動態文字框與可調大小遮罩' },
  { id: 'PHOTOS', label: '相片存留區', desc: '縮圖捏放縮放與右下角橫式加字拍照' },
];

export const WORKSPACE_MODE_MAP: Record<WorkspaceMode, WorkspaceModeMeta> = {
  DRAW: WORKSPACE_MODES[0],
  STAMP: WORKSPACE_MODES[1],
  OUTPUT: WORKSPACE_MODES[2],
  PHOTOS: WORKSPACE_MODES[3],
};

/** 新建專案預設比例：工程圖比例 1:1（畫布 1 mm ＝ 實際 1 mm，即 100 cm ＝ 1 m） */
export const DEFAULT_SCALE_CM = 100;
export const DEFAULT_SCALE_M = 1;

export interface ScalePreset {
  label: string;
  cm: number;
  m: number;
  canvasMm: number;
  realMm: number;
  isDefault?: boolean;
}

export const SCALE_PRESETS: ScalePreset[] = [
  { label: '1:1 (預設)', cm: 100, m: 1, canvasMm: 1, realMm: 1, isDefault: true },
  { label: '1:5', cm: 20, m: 1, canvasMm: 1, realMm: 5 },
  { label: '1:10', cm: 10, m: 1, canvasMm: 1, realMm: 10 },
  { label: '1:20', cm: 5, m: 1, canvasMm: 1, realMm: 20 },
  { label: '1:50', cm: 2, m: 1, canvasMm: 1, realMm: 50 },
  { label: '1:100', cm: 1, m: 1, canvasMm: 1, realMm: 100 },
];

export const DRAW_COLOR_SWATCHES = [
  { hex: '#dc2626', title: '紅色 (新設)' },
  { hex: '#1d4ed8', title: '藍色 (既設)' },
  { hex: '#0ea5e9', title: '淺藍 (基準線)' },
  { hex: '#334155', title: '深灰 (輔助/標註)' },
];

export const ELEMENT_COLOR_NEW = '#dc2626';
export const ELEMENT_COLOR_EXISTING = '#1d4ed8';

export interface ElementColorPreset {
  hex: string;
  label: string;
  role: 'NEW' | 'EXISTING' | 'OTHER';
  title: string;
}

export const ELEMENT_COLOR_PRESETS: ElementColorPreset[] = [
  { hex: ELEMENT_COLOR_NEW, label: '新設', role: 'NEW', title: '紅色（新設・計入零件數量）' },
  { hex: ELEMENT_COLOR_EXISTING, label: '既設', role: 'EXISTING', title: '藍色（既設・不計零件數量）' },
  { hex: '#0ea5e9', label: '淺藍', role: 'OTHER', title: '淺藍（其他・不計零件數量）' },
  { hex: '#16a34a', label: '綠色', role: 'OTHER', title: '綠色（其他・不計零件數量）' },
  { hex: '#d97706', label: '橘黃', role: 'OTHER', title: '橘黃（其他・不計零件數量）' },
  { hex: '#7c3aed', label: '紫色', role: 'OTHER', title: '紫色（其他・不計零件數量）' },
  { hex: '#334155', label: '深灰', role: 'OTHER', title: '深灰（其他・不計零件數量）' },
  { hex: '#0f172a', label: '黑色', role: 'OTHER', title: '黑色（其他・不計零件數量）' },
];

export const STROKE_WIDTH_OPTIONS = [1.5, 2.2, 3.0, 4.2];

export const GRID_STYLE_OPTIONS: GridOptionMeta[] = [
  { id: 'TRI_AXIS', label: '三向格線', desc: '直線＋橫線＋45°斜線' },
  { id: 'SQUARE', label: '方格線', desc: '直線＋橫線' },
  { id: 'VERTICAL', label: '直線', desc: '僅垂直格線' },
  { id: 'HORIZONTAL', label: '橫線', desc: '僅水平格線' },
  { id: 'DIAGONAL_45', label: '45° 斜線', desc: '左下↔右上斜線' },
  { id: 'ISO_30', label: '30° 等角', desc: '傳統等角立體網格' },
  { id: 'DOTS', label: '點陣', desc: '簡約定位圓點' },
];

export const GRID_SPACING_PRESETS_CM = [0.5, 1, 2, 5];

/** 繪圖區獨立文字預設顏色（純黑／深黑，不隨紅藍管線畫筆變色） */
export const TEXT_DEFAULT_COLOR = '#0f172a';

/** 工程文字常用預設色票（供出圖動態欄位與繪圖文字預設共用） */
export const TEXT_COLOR_SWATCHES = [
  { hex: '#0f172a', label: '黑色（預設）' },
  { hex: '#334155', label: '深灰' },
  { hex: '#dc2626', label: '紅色' },
  { hex: '#1d4ed8', label: '藍色' },
  { hex: '#0ea5e9', label: '淺藍' },
  { hex: '#16a34a', label: '綠色' },
  { hex: '#d97706', label: '橘黃' },
  { hex: '#7c3aed', label: '紫色' },
] as const;

export interface TextFontOption {
  id: 'sans' | 'serif' | 'kai' | 'rounded' | 'mono';
  label: string;
  family: string;
}

/** 工程圖常用 5 種向量字型（跨平台 TrueType/OpenType/WOFF2 向量輪廓字型） */
export const TEXT_FONT_OPTIONS: TextFontOption[] = [
  {
    id: 'sans',
    label: '黑體（預設）',
    family: "'Noto Sans TC', 'PingFang TC', 'Microsoft JhengHei', sans-serif",
  },
  {
    id: 'serif',
    label: '明體 / 宋體',
    family: "'Noto Serif TC', 'Songti TC', 'PMingLiU', 'MingLiU', serif",
  },
  {
    id: 'kai',
    label: '標楷體',
    family: "'BiauKai', 'Kaiti TC', 'DFKai-SB', 'KaiTi', serif",
  },
  {
    id: 'rounded',
    label: '圓體',
    family: "'Yuanti TC', 'Hiragino Maru Gothic ProN', 'PingFang TC', 'Microsoft JhengHei', sans-serif",
  },
  {
    id: 'mono',
    label: '等寬工程體',
    family: "'SF Mono', 'Consolas', 'Menlo', 'Noto Sans TC', monospace",
  },
];

export const TEXT_FONT_WEIGHT_OPTIONS: Array<{ weight: number; label: string }> = [
  { weight: 400, label: '一般' },
  { weight: 600, label: '半粗' },
  { weight: 700, label: '粗體' },
];

export function resolveTextFontFamily(idOrFamily?: string): string {
  if (!idOrFamily) return TEXT_FONT_OPTIONS[0].family;
  const hit = TEXT_FONT_OPTIONS.find((opt) => opt.id === idOrFamily);
  return hit ? hit.family : idOrFamily;
}

/** 局部圓圈橡皮擦尺寸設定（螢幕視覺直徑 px） */
export const ERASER_MIN_SIZE = 16;
export const ERASER_MAX_SIZE = 120;
export const ERASER_DEFAULT_SIZE = 36;

export const ERASER_SIZE_PRESETS: Array<{ label: string; size: number }> = [
  { label: '小', size: 22 },
  { label: '中', size: 40 },
  { label: '大', size: 72 },
];

export function clampEraserSize(size: number): number {
  if (!Number.isFinite(size)) return ERASER_DEFAULT_SIZE;
  return Math.max(ERASER_MIN_SIZE, Math.min(ERASER_MAX_SIZE, Math.round(size)));
}

export type DimensionUnit = 'm' | 'cm' | 'mm';

export const DIMENSION_UNIT_OPTIONS: DimensionUnit[] = ['m', 'cm', 'mm'];

export const DEFAULT_STROKE_DASH_ARRAY = '6 4';

export interface DashPatternPreset {
  id: string;
  label: string;
  pattern: string;
  dashLen: number;
  dashGap: number;
}

export const DASH_PATTERN_PRESETS: DashPatternPreset[] = [
  { id: 'std', label: '標準', pattern: '6 4', dashLen: 6, dashGap: 4 },
  { id: 'fine', label: '細密', pattern: '3 3', dashLen: 3, dashGap: 3 },
  { id: 'long', label: '長虛線', pattern: '12 6', dashLen: 12, dashGap: 6 },
  { id: 'center', label: '中心線', pattern: '10 4 2 4', dashLen: 10, dashGap: 4 },
];

export const DEFAULT_POLYGON_OPTIONS: Array<{ sides: number; label: string }> = [
  { sides: 3, label: '三角形' },
  { sides: 4, label: '四邊形' },
  { sides: 6, label: '六邊形' },
  { sides: 0, label: '圓形' },
];

export interface FillPatternOptionMeta {
  id: FillPatternType;
  label: string;
  title: string;
}

export const FILL_PATTERN_OPTIONS: FillPatternOptionMeta[] = [
  { id: 'solid', label: '純色', title: '半透明純色塊填充' },
  { id: 'diagonal', label: '45°斜線', title: '45° 平行斜線排線填充（無外框）' },
  { id: 'crosshatch', label: '交叉網格', title: '45° 與 -45° 雙向交叉網格排線（無外框）' },
];

export const FILL_SPACING_MIN = 4;
export const FILL_SPACING_MAX = 40;
export const FILL_SPACING_DEFAULT = 10;

export const FILL_SPACING_PRESETS: Array<{ id: 'dense' | 'medium' | 'sparse'; label: string; spacing: number }> = [
  { id: 'dense', label: '密', spacing: 6 },
  { id: 'medium', label: '中', spacing: 10 },
  { id: 'sparse', label: '疏', spacing: 16 },
];

export const FILL_OPACITY_MIN = 0.05;
export const FILL_OPACITY_MAX = 1.0;
export const FILL_OPACITY_DEFAULT = 0.4;

/** 工程圖排線細線寬（世界座標 px，明顯細於管線粗度避免混淆） */
export const FILL_HATCH_STROKE_WIDTH = 1.1;

export function normalizeFillPattern(raw: unknown): FillPatternType {
  if (raw === 'diagonal' || raw === 'crosshatch' || raw === 'solid') return raw;
  return 'solid';
}

export function clampFillSpacing(raw: number): number {
  if (!Number.isFinite(raw)) return FILL_SPACING_DEFAULT;
  return Math.round(Math.max(FILL_SPACING_MIN, Math.min(FILL_SPACING_MAX, raw)) * 10) / 10;
}

export function clampFillOpacity(raw: number): number {
  if (!Number.isFinite(raw)) return FILL_OPACITY_DEFAULT;
  return Math.round(Math.max(FILL_OPACITY_MIN, Math.min(FILL_OPACITY_MAX, raw)) * 100) / 100;
}

export interface DrawDefaultPrefs {
  drawColor: string;
  strokeWidth: number;
  strokeDash: boolean;
  strokeDashArray: string;
  defaultPolygonSides: number;
  defaultTextColor: string;
  defaultTextSize: number;
  defaultTextFont: string;
  defaultTextWeight: number;
  triAxisLock: boolean;
  snapEnabled: boolean;
  eraserSize: number;
  defaultDimUnit: DimensionUnit;
  defaultFillPattern: FillPatternType;
  defaultFillSpacing: number;
  defaultFillOpacity: number;
}

export const FACTORY_DRAW_DEFAULTS: DrawDefaultPrefs = {
  drawColor: ELEMENT_COLOR_NEW,
  strokeWidth: 2.2,
  strokeDash: false,
  strokeDashArray: DEFAULT_STROKE_DASH_ARRAY,
  defaultPolygonSides: 3,
  defaultTextColor: TEXT_DEFAULT_COLOR,
  defaultTextSize: 14,
  defaultTextFont: 'sans',
  defaultTextWeight: 600,
  triAxisLock: true,
  snapEnabled: true,
  eraserSize: ERASER_DEFAULT_SIZE,
  defaultDimUnit: 'mm',
  defaultFillPattern: 'solid',
  defaultFillSpacing: FILL_SPACING_DEFAULT,
  defaultFillOpacity: FILL_OPACITY_DEFAULT,
};

export function clampDrawStrokeWidth(width: number): number {
  if (!Number.isFinite(width)) return FACTORY_DRAW_DEFAULTS.strokeWidth;
  return Math.round(Math.max(0.5, Math.min(12, width)) * 10) / 10;
}

export function clampDrawTextSize(size: number): number {
  if (!Number.isFinite(size)) return FACTORY_DRAW_DEFAULTS.defaultTextSize;
  return Math.max(8, Math.min(72, Math.round(size)));
}

/** 清理並驗證 SVG stroke-dasharray 字串（僅允許正數陣列，異常回退預設 '6 4'） */
export function sanitizeStrokeDashArray(raw?: string): string {
  if (!raw || typeof raw !== 'string') return DEFAULT_STROKE_DASH_ARRAY;
  const nums = raw
    .trim()
    .split(/[\s,]+/)
    .map((part) => Number(part))
    .filter((n) => Number.isFinite(n) && n > 0)
    .slice(0, 8)
    .map((n) => Number(Math.max(1, Math.min(48, n)).toFixed(1)));
  if (nums.length < 2) return DEFAULT_STROKE_DASH_ARRAY;
  return nums.join(' ');
}

/** 解析元件最終應套用的 SVG stroke-dasharray（非虛線回傳 null，舊檔缺欄位自動回退 '6 4'） */
export function resolveStrokeDashArray(
  strokeDash?: boolean,
  strokeDashArray?: string,
): string | null {
  if (!strokeDash) return null;
  return sanitizeStrokeDashArray(strokeDashArray);
}

/** 解析虛線樣式的「實段長」與「空白間距」數值（四段中心線會標記 isComplex: true） */
export function parseDashLengthGap(pattern?: string): {
  dashLen: number;
  dashGap: number;
  isComplex: boolean;
} {
  const clean = sanitizeStrokeDashArray(pattern);
  const parts = clean.split(' ').map(Number);
  return {
    dashLen: parts[0] || 6,
    dashGap: parts[1] || 4,
    isComplex: parts.length > 2,
  };
}

export function formatDashLengthGap(dashLen: number, dashGap: number): string {
  const l = Math.max(1, Math.min(36, Math.round(dashLen * 10) / 10 || 6));
  const g = Math.max(1, Math.min(36, Math.round(dashGap * 10) / 10 || 4));
  return `${l} ${g}`;
}

function isSafeColorString(hex: unknown): hex is string {
  return typeof hex === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(hex.trim());
}

/** 正規化繪圖預設偏好（供 localStorage 載入與表單寫入使用） */
export function normalizeDrawDefaults(raw?: Partial<DrawDefaultPrefs> | null): DrawDefaultPrefs {
  const src = raw || {};
  const rawSides = src.defaultPolygonSides;
  const normalizedSides =
    rawSides === 0
      ? 0
      : typeof rawSides === 'number' && Number.isFinite(rawSides)
        ? Math.max(3, Math.min(64, Math.round(rawSides)))
        : FACTORY_DRAW_DEFAULTS.defaultPolygonSides;

  const validFont = TEXT_FONT_OPTIONS.some((f) => f.id === src.defaultTextFont)
    ? (src.defaultTextFont as string)
    : FACTORY_DRAW_DEFAULTS.defaultTextFont;

  const validWeight = TEXT_FONT_WEIGHT_OPTIONS.some((w) => w.weight === src.defaultTextWeight)
    ? (src.defaultTextWeight as number)
    : FACTORY_DRAW_DEFAULTS.defaultTextWeight;

  const validUnit: DimensionUnit =
    src.defaultDimUnit === 'm' || src.defaultDimUnit === 'cm' || src.defaultDimUnit === 'mm'
      ? src.defaultDimUnit
      : FACTORY_DRAW_DEFAULTS.defaultDimUnit;

  return {
    drawColor: isSafeColorString(src.drawColor) ? src.drawColor.trim() : FACTORY_DRAW_DEFAULTS.drawColor,
    strokeWidth:
      typeof src.strokeWidth === 'number'
        ? clampDrawStrokeWidth(src.strokeWidth)
        : FACTORY_DRAW_DEFAULTS.strokeWidth,
    strokeDash:
      typeof src.strokeDash === 'boolean' ? src.strokeDash : FACTORY_DRAW_DEFAULTS.strokeDash,
    strokeDashArray: sanitizeStrokeDashArray(src.strokeDashArray),
    defaultPolygonSides: normalizedSides,
    defaultTextColor: isSafeColorString(src.defaultTextColor)
      ? src.defaultTextColor.trim()
      : FACTORY_DRAW_DEFAULTS.defaultTextColor,
    defaultTextSize:
      typeof src.defaultTextSize === 'number'
        ? clampDrawTextSize(src.defaultTextSize)
        : FACTORY_DRAW_DEFAULTS.defaultTextSize,
    defaultTextFont: validFont,
    defaultTextWeight: validWeight,
    triAxisLock:
      typeof src.triAxisLock === 'boolean' ? src.triAxisLock : FACTORY_DRAW_DEFAULTS.triAxisLock,
    snapEnabled:
      typeof src.snapEnabled === 'boolean' ? src.snapEnabled : FACTORY_DRAW_DEFAULTS.snapEnabled,
    eraserSize:
      typeof src.eraserSize === 'number'
        ? clampEraserSize(src.eraserSize)
        : FACTORY_DRAW_DEFAULTS.eraserSize,
    defaultDimUnit: validUnit,
    defaultFillPattern: normalizeFillPattern(src.defaultFillPattern),
    defaultFillSpacing:
      typeof src.defaultFillSpacing === 'number'
        ? clampFillSpacing(src.defaultFillSpacing)
        : FACTORY_DRAW_DEFAULTS.defaultFillSpacing,
    defaultFillOpacity:
      typeof src.defaultFillOpacity === 'number'
        ? clampFillOpacity(src.defaultFillOpacity)
        : FACTORY_DRAW_DEFAULTS.defaultFillOpacity,
  };
}

export type EndpointSizePreset = 'SMALL' | 'MEDIUM' | 'LARGE' | 'XLARGE';

export const ENDPOINT_SIZE_OPTIONS: Array<{
  id: EndpointSizePreset;
  label: string;
  scale: number;
}> = [
  { id: 'SMALL', label: '小 (1x)', scale: 1.0 },
  { id: 'MEDIUM', label: '中 (1.5x)', scale: 1.5 },
  { id: 'LARGE', label: '大 (2x)', scale: 2.0 },
  { id: 'XLARGE', label: '特大 (2.5x)', scale: 2.5 },
];

export const DEFAULT_ENDPOINT_SIZE_SCALE = 1.5;

export function clampEndpointSizeScale(raw: number): number {
  if (!Number.isFinite(raw)) return DEFAULT_ENDPOINT_SIZE_SCALE;
  return Math.max(1.0, Math.min(2.5, Number(raw.toFixed(2))));
}

