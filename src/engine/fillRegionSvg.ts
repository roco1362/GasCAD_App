import {
  clampFillOpacity,
  clampFillSpacing,
  FILL_HATCH_STROKE_WIDTH,
  FILL_OPACITY_DEFAULT,
  FILL_SPACING_DEFAULT,
  normalizeFillPattern,
} from '../constants/canvas';
import type { CanvasElement, FillPatternType, Point } from '../types/element';

export function getFillPatternLabel(pattern?: FillPatternType): string {
  switch (normalizeFillPattern(pattern)) {
    case 'diagonal':
      return '45°斜線';
    case 'crosshatch':
      return '交叉網格';
    default:
      return '半透明純色';
  }
}

/** 將局部輪廓點列轉為 SVG path `d` 字串 */
export function buildFillContoursPathD(contours?: Point[][]): string {
  if (!Array.isArray(contours) || contours.length === 0) {
    return 'M -24 -18 L 24 -18 L 24 18 L -24 18 Z';
  }
  const parts: string[] = [];
  for (const ring of contours) {
    if (!Array.isArray(ring) || ring.length < 3) continue;
    const cmds = ring.map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`);
    parts.push(`${cmds.join(' ')} Z`);
  }
  return parts.length > 0 ? parts.join(' ') : 'M -24 -18 L 24 -18 L 24 18 L -24 18 Z';
}

function sanitizeIdFragment(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9_-]/g, '_');
}

/**
 * 渲染封閉區域填色面物件的自包含向量 SVG：
 * - 獨立於 geometry.ts 避免與 data/blocks/drawShapes.ts 形成循環依賴
 * - 嚴格依輪廓 path 搭配 evenodd 裁切，絕不超出封閉邊界，亦不繪製額外外框線（避免與管線重疊）
 * - diagonal（45°斜線）與 crosshatch（45°與-45°交叉網格）使用 SVG <pattern> 搭配 1.1px 細線，
 *   任意縮放皆保持銳利向量線條，且畫布／出圖區／SVG／PNG／PDF／自訂圖塊共用一致渲染
 */
export function renderFillRegionSvg(
  el: Partial<CanvasElement> | null | undefined,
  isThumb = false
): string {
  const d = buildFillContoursPathD(el?.fillContours);
  const col = (el?.strokeColor || '#dc2626').trim();
  const pattern = normalizeFillPattern(el?.fillPattern);
  const spacing = clampFillSpacing(el?.fillSpacing ?? FILL_SPACING_DEFAULT);
  const opacity = clampFillOpacity(el?.fillOpacity ?? FILL_OPACITY_DEFAULT);
  const opStr = opacity.toFixed(2);

  if (pattern === 'solid') {
    return `<path d="${d}" fill="${col}" fill-opacity="${opStr}" fill-rule="evenodd" stroke="none" />`;
  }

  const safeId = sanitizeIdFragment(el?.id || 'preview');
  const colKey = sanitizeIdFragment(col);
  const spKey = String(spacing).replace('.', '_');
  const opKey = String(Math.round(opacity * 100));
  const patId = `gascad-hatch-${isThumb ? 't' : 'c'}-${safeId}-${pattern}-${spKey}-${colKey}-${opKey}`;

  const sStr = spacing.toFixed(2);
  const halfStr = (spacing * 0.5).toFixed(2);
  const extStr = (spacing + 1).toFixed(2);
  const swStr = FILL_HATCH_STROKE_WIDTH.toFixed(1);

  const hatchLines =
    pattern === 'crosshatch'
      ? `<line x1="${halfStr}" y1="-1" x2="${halfStr}" y2="${extStr}" stroke="${col}" stroke-width="${swStr}" stroke-opacity="${opStr}" />
         <line x1="-1" y1="${halfStr}" x2="${extStr}" y2="${halfStr}" stroke="${col}" stroke-width="${swStr}" stroke-opacity="${opStr}" />`
      : `<line x1="${halfStr}" y1="-1" x2="${halfStr}" y2="${extStr}" stroke="${col}" stroke-width="${swStr}" stroke-opacity="${opStr}" />`;

  return `
    <defs>
      <pattern id="${patId}" width="${sStr}" height="${sStr}" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
        ${hatchLines}
      </pattern>
    </defs>
    <path d="${d}" fill="transparent" fill-rule="evenodd" stroke="none" />
    <path d="${d}" fill="url(#${patId})" fill-rule="evenodd" stroke="none" />
  `;
}
