import { escXml } from '../../engine/scale';
import type { BlockDef } from '../../types/block';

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
      const dash = el?.strokeDash ? 'stroke-dasharray="6 4"' : '';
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
      const dash = el?.strokeDash ? 'stroke-dasharray="6 4"' : '';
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
      const dash = el?.strokeDash ? 'stroke-dasharray="6 4"' : '';
      return `
        <polyline points="${pts}" fill="none" stroke="transparent" stroke-width="14" />
        <polyline points="${pts}" fill="none" stroke="${col}" stroke-width="${sw}" ${dash} stroke-linecap="round" stroke-linejoin="round" />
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
      const dash = el?.strokeDash ? 'stroke-dasharray="6 4"' : '';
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
      const dash = el?.strokeDash ? 'stroke-dasharray="6 4"' : '';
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
      const col = el?.strokeColor || '#0f172a';
      const fs = el?.fontSize || 14;
      const show = el?.showLabel !== false;
      if (!show) return '<circle cx="0" cy="0" r="3" fill="#64748b" />';
      return `
        <rect x="-42" y="-14" width="84" height="26" fill="transparent" />
        <text x="0" y="5" text-anchor="middle" font-size="${fs}" fill="${col}" font-weight="600">${escXml(txt)}</text>
      `;
    },
  },
];
