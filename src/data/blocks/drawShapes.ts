import {
  resolveStrokeDashArray,
  resolveTextFontFamily,
  TEXT_DEFAULT_COLOR,
} from '../../constants/canvas';
import { getPolygonElementDimensions, getPolygonLocalVertices } from '../../engine/polygon';
import { renderFillRegionSvg } from '../../engine/fillRegionSvg';
import { escXml } from '../../engine/scale';
import { measureDrawTextBox, normalizeTextAlign } from '../../engine/textMetrics';
import type { BlockDef } from '../../types/block';

function dashAttr(strokeDash?: boolean, strokeDashArray?: string): string {
  const arr = resolveStrokeDashArray(strokeDash, strokeDashArray);
  return arr ? `stroke-dasharray="${arr}"` : '';
}

export const DRAW_SHAPE_DEFS: BlockDef[] = [
  {
    id: 'draw_line',
    name: '三向直線',
    category: '_DRAW_',
    isDrawShape: true,
    renderSvg(el) {
      const x1 = el?.x1 ?? -40;
      const y1 = el?.y1 ?? 0;
      const x2 = el?.x2 ?? 40;
      const y2 = el?.y2 ?? 0;
      const col = el?.strokeColor || '#dc2626';
      const sw = el?.strokeWidth || 2.2;
      const dash = dashAttr(el?.strokeDash, el?.strokeDashArray);
      return `
        <line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="transparent" stroke-width="16" />
        <line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${col}" stroke-width="${sw}" ${dash} stroke-linecap="round" />
      `;
    },
  },
  {
    id: 'draw_curve',
    name: '曲線',
    category: '_DRAW_',
    isDrawShape: true,
    renderSvg(el) {
      const x1 = el?.x1 ?? -40;
      const y1 = el?.y1 ?? 0;
      const x2 = el?.x2 ?? 40;
      const y2 = el?.y2 ?? 0;
      const cx = el?.cx ?? 0;
      const cy = el?.cy ?? -28;
      const col = el?.strokeColor || '#dc2626';
      const sw = el?.strokeWidth || 2.2;
      const dash = dashAttr(el?.strokeDash, el?.strokeDashArray);
      const d = `M ${x1.toFixed(1)} ${y1.toFixed(1)} Q ${cx.toFixed(1)} ${cy.toFixed(1)} ${x2.toFixed(1)} ${y2.toFixed(1)}`;
      return `
        <path d="${d}" fill="none" stroke="transparent" stroke-width="16" />
        <path d="${d}" fill="none" stroke="${col}" stroke-width="${sw}" ${dash} stroke-linecap="round" />
      `;
    },
  },
  {
    id: 'draw_freehand',
    name: '手繪線條',
    category: '_DRAW_',
    isDrawShape: true,
    renderSvg(el) {
      const pts = (el?.points || []).map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
      const col = el?.strokeColor || '#dc2626';
      const sw = el?.strokeWidth || 2.2;
      const dash = dashAttr(el?.strokeDash, el?.strokeDashArray);
      return `
        <polyline points="${pts}" fill="none" stroke="transparent" stroke-width="14" />
        <polyline points="${pts}" fill="none" stroke="${col}" stroke-width="${sw}" ${dash} stroke-linecap="round" stroke-linejoin="round" />
      `;
    },
  },
  {
    id: 'draw_polygon',
    name: '多邊形',
    category: '_DRAW_',
    isDrawShape: true,
    renderSvg(el) {
      const col = el?.strokeColor || '#dc2626';
      const sw = el?.strokeWidth || 2.0;
      const dash = dashAttr(el?.strokeDash, el?.strokeDashArray);
      const dims = getPolygonElementDimensions({
        defId: 'draw_polygon',
        sides: el?.sides,
        r: el?.r,
        w: el?.w,
        h: el?.h,
      });
      if (dims.sides === 0) {
        if (dims.isEllipse) {
          const rx = (dims.w / 2).toFixed(1);
          const ry = (dims.h / 2).toFixed(1);
          return `
            <ellipse cx="0" cy="0" rx="${rx}" ry="${ry}" fill="transparent" stroke="transparent" stroke-width="12" />
            <ellipse cx="0" cy="0" rx="${rx}" ry="${ry}" fill="none" stroke="${col}" stroke-width="${sw}" ${dash} />
          `;
        }
        return `
          <circle cx="0" cy="0" r="${dims.r.toFixed(1)}" fill="transparent" stroke="transparent" stroke-width="12" />
          <circle cx="0" cy="0" r="${dims.r.toFixed(1)}" fill="none" stroke="${col}" stroke-width="${sw}" ${dash} />
        `;
      }
      if (dims.sides === 4) {
        const x = (-dims.w / 2).toFixed(1);
        const y = (-dims.h / 2).toFixed(1);
        return `
          <rect x="${x}" y="${y}" width="${dims.w.toFixed(1)}" height="${dims.h.toFixed(1)}" fill="transparent" stroke="transparent" stroke-width="12" />
          <rect x="${x}" y="${y}" width="${dims.w.toFixed(1)}" height="${dims.h.toFixed(1)}" fill="none" stroke="${col}" stroke-width="${sw}" ${dash} stroke-linejoin="round" />
        `;
      }
      const verts = getPolygonLocalVertices({
        defId: 'draw_polygon',
        sides: dims.sides,
        r: dims.r,
        w: dims.w,
        h: dims.h,
      });
      const pts = verts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
      return `
        <polygon points="${pts}" fill="transparent" stroke="transparent" stroke-width="12" />
        <polygon points="${pts}" fill="none" stroke="${col}" stroke-width="${sw}" ${dash} stroke-linejoin="round" />
      `;
    },
  },
  {
    id: 'draw_rect',
    name: '矩形框',
    category: '_DRAW_',
    isDrawShape: true,
    renderSvg(el) {
      const w = Math.max(8, el?.w || 60);
      const h = Math.max(8, el?.h || 40);
      const col = el?.strokeColor || '#334155';
      const sw = el?.strokeWidth || 2.0;
      const dash = dashAttr(el?.strokeDash, el?.strokeDashArray);
      return `
        <rect x="${-w / 2}" y="${-h / 2}" width="${w}" height="${h}" fill="transparent" stroke="transparent" stroke-width="12" />
        <rect x="${-w / 2}" y="${-h / 2}" width="${w}" height="${h}" fill="none" stroke="${col}" stroke-width="${sw}" ${dash} />
      `;
    },
  },
  {
    id: 'draw_circle',
    name: '圓形',
    category: '_DRAW_',
    isDrawShape: true,
    renderSvg(el) {
      const r = Math.max(6, el?.r || 24);
      const col = el?.strokeColor || '#334155';
      const sw = el?.strokeWidth || 2.0;
      const dash = dashAttr(el?.strokeDash, el?.strokeDashArray);
      return `
        <circle cx="0" cy="0" r="${r}" fill="transparent" stroke="transparent" stroke-width="12" />
        <circle cx="0" cy="0" r="${r}" fill="none" stroke="${col}" stroke-width="${sw}" ${dash} />
      `;
    },
  },
  {
    id: 'draw_text',
    name: '文字標註',
    category: '_DRAW_',
    isDrawShape: true,
    defaultText: '文字標註',
    renderSvg(el) {
      const txt = el?.customText || '文字標註';
      const col = el?.strokeColor || TEXT_DEFAULT_COLOR;
      const fs = el?.fontSize || 14;
      const fw = el?.fontWeight || 600;
      const ff = resolveTextFontFamily(el?.fontFamily);
      const align = normalizeTextAlign(el?.textAlign);
      const anchor = align === 'left' ? 'start' : align === 'right' ? 'end' : 'middle';
      const show = el?.showLabel !== false;
      if (!show) return '<circle cx="0" cy="0" r="3" fill="#64748b" />';

      const { lines, width: contentW, height: contentH, lineHeight } = measureDrawTextBox(txt, fs);
      const hitW = Math.max(48, contentW + 12);
      const hitH = Math.max(24, contentH + 6);
      const textX = align === 'left' ? -contentW / 2 : align === 'right' ? contentW / 2 : 0;
      const xAttr = textX === 0 ? '0' : textX.toFixed(1);

      if (lines.length > 1) {
        const startY = -((lines.length - 1) * lineHeight) / 2 + fs * 0.35;
        const tspans = lines
          .map(
            (line, i) =>
              `<tspan x="${xAttr}" dy="${i === 0 ? '0' : lineHeight.toFixed(1)}">${escXml(line || ' ')}</tspan>`
          )
          .join('');
        return `
        <rect x="${(-hitW / 2).toFixed(1)}" y="${(-hitH / 2).toFixed(1)}" width="${hitW.toFixed(1)}" height="${hitH.toFixed(1)}" fill="transparent" data-text-edit-hit="1" />
        <text x="${xAttr}" y="${startY.toFixed(1)}" text-anchor="${anchor}" font-size="${fs}" font-family="${escXml(ff)}" font-weight="${fw}" fill="${col}" data-text-edit-hit="1">${tspans}</text>
      `;
      }
      return `
        <rect x="${(-hitW / 2).toFixed(1)}" y="${(-hitH / 2).toFixed(1)}" width="${hitW.toFixed(1)}" height="${hitH.toFixed(1)}" fill="transparent" data-text-edit-hit="1" />
        <text x="${xAttr}" y="${(fs * 0.35).toFixed(1)}" text-anchor="${anchor}" font-size="${fs}" font-family="${escXml(ff)}" font-weight="${fw}" fill="${col}" data-text-edit-hit="1">${escXml(txt)}</text>
      `;
    },
  },
  {
    id: 'draw_fill_region',
    name: '填色區域',
    category: '_DRAW_',
    isDrawShape: true,
    hasMaterialAttrs: false,
    renderSvg(el, isThumb) {
      return renderFillRegionSvg(el, isThumb);
    },
  },
];
