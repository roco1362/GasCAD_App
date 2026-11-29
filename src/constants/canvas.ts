import type { CanvasSizeKey } from '../types/project';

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

export const STROKE_WIDTH_OPTIONS = [1.5, 2.2, 3.0, 4.2];
