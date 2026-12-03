import type { GridOptionMeta } from '../types/interaction';
import type { CanvasSizeKey, OutputPaperSize, WorkspaceMode } from '../types/project';

/** 標準 CSS 96 DPI 換算：1 cm = 37.79527559 px */
export const PX_PER_CM = 96 / 2.54;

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
  { id: 'DRAW', label: '繪圖區', desc: '純白畫布，繪製自訂圖塊及表格專用' },
  { id: 'STAMP', label: '貼圖區', desc: '淺灰畫布，僅開放圖塊貼上成圖用' },
  { id: 'OUTPUT', label: '出圖區', desc: '表格功能區，套用不同表格遮罩貼圖區作品並出圖' },
];

export const WORKSPACE_MODE_MAP: Record<WorkspaceMode, WorkspaceModeMeta> = {
  DRAW: WORKSPACE_MODES[0],
  STAMP: WORKSPACE_MODES[1],
  OUTPUT: WORKSPACE_MODES[2],
};

export interface ScalePreset {
  label: string;
  cm: number;
  m: number;
  isDefault?: boolean;
}

export const SCALE_PRESETS: ScalePreset[] = [
  { label: '1:5', cm: 1, m: 0.05 },
  { label: '1:10', cm: 10, m: 1 },
  { label: '1:20', cm: 5, m: 1 },
  { label: '1:50', cm: 2, m: 1 },
  { label: '1:100 (預設)', cm: 1, m: 1, isDefault: true },
  { label: '1:200', cm: 0.5, m: 1 },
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
