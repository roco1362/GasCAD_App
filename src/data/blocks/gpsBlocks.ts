import { escXml } from '../../engine/scale';
import type { BlockDef } from '../../types/block';

export const GPS_BLOCK_DEFS: BlockDef[] = [
  {
    id: 'building_line',
    name: '建築線',
    category: 'GPS',
    material: '',
    diameter: '',
    defaultAngle: 0,
    defaultText: '建築線',
    ports: [
      { x: -110, y: 0 },
      { x: 110, y: 0 },
    ],
    renderSvg(el, isThumb) {
      const half = isThumb ? 34 : 110;
      const txt = el?.customText || '建築線';
      // 畫布上改由外層平行標註渲染（避免鏡像反轉倒字且預設不顯示）；圖塊縮圖仍顯示文字方便辨識
      return `
        <g>
          <line x1="${-half}" y1="0" x2="${half}" y2="0" stroke="transparent" stroke-width="16" />
          <line x1="${-half}" y1="0" x2="${half}" y2="0" stroke="#0284c7" stroke-width="1.5" />
          ${isThumb ? `<text x="${half - 4}" y="-6" text-anchor="end" font-size="11" fill="#64748b" font-weight="500">${escXml(txt)}</text>` : ''}
        </g>
      `;
    },
  },
  {
    id: 'ditch_line',
    name: '水溝線',
    category: 'GPS',
    material: '',
    diameter: '',
    defaultAngle: 0,
    defaultText: '水溝',
    ports: [
      { x: -110, y: 0 },
      { x: 110, y: 0 },
    ],
    renderSvg(el, isThumb) {
      const half = isThumb ? 34 : 110;
      const txt = el?.customText || '水溝';
      return `
        <g>
          <line x1="${-half}" y1="0" x2="${half}" y2="0" stroke="transparent" stroke-width="16" />
          <line x1="${-half}" y1="0" x2="${half}" y2="0" stroke="#0ea5e9" stroke-width="1.6" />
          ${isThumb ? `<text x="${half - 4}" y="-6" text-anchor="end" font-size="11" fill="#dc2626" font-weight="600">${escXml(txt)}</text>` : ''}
        </g>
      `;
    },
  },
  {
    id: 'spec_leader',
    name: '規格引線標註',
    category: 'GPS',
    material: '',
    diameter: '',
    defaultAngle: 0,
    defaultText: 'Ø100x25',
    ports: [
      { x: 0, y: 0 },
      { x: -64, y: -22 },
    ],
    renderSvg(el, isThumb) {
      const txt = el?.customText || 'Ø100x25';
      const show = el?.showLabel !== false;
      const fs = isThumb
        ? 10
        : typeof el?.fontSize === 'number' && Number.isFinite(el.fontSize) && el.fontSize > 0
          ? el.fontSize
          : 12.5;
      const hitW = Math.max(56, txt.length * fs * 0.7 + 14);
      const hitH = Math.max(20, fs * 1.6);
      return `
        <g>
          <polyline points="0,0 -22,-22 -64,-22" fill="none" stroke="#94a3b8" stroke-width="1.5" />
          <circle cx="0" cy="0" r="2.5" fill="#94a3b8" />
          ${
            show
              ? `<rect x="-66" y="${(-26 - fs * 1.1).toFixed(1)}" width="${hitW.toFixed(1)}" height="${hitH.toFixed(1)}" fill="transparent" data-text-edit-hit="1" /><text x="-62" y="-26" font-size="${fs}" fill="#64748b" font-weight="500" data-text-edit-hit="1">${escXml(txt)}</text>`
              : ''
          }
        </g>
      `;
    },
  },
  {
    id: 'gps_of_dp',
    name: 'OF / DP 偏移深度標註',
    category: 'GPS',
    material: '',
    diameter: '',
    defaultAngle: 0,
    defaultText: 'OF:1.1 / DP:0.2',
    renderSvg(el, isThumb) {
      const raw = el?.customText || 'OF:1.1 / DP:0.2';
      const parts = raw.split('/').map((s) => s.trim());
      const l1 = parts[0] || 'OF:1.1';
      const l2 = parts[1] || 'DP:0.2';
      const show = el?.showLabel !== false;
      const fs = isThumb
        ? 11
        : typeof el?.fontSize === 'number' && Number.isFinite(el.fontSize) && el.fontSize > 0
          ? el.fontSize
          : 13;
      return `
        <g>
          <rect x="-32" y="-18" width="64" height="36" fill="transparent" data-text-edit-hit="1" />
          ${
            show
              ? `
            <text x="0" y="-3" text-anchor="middle" font-size="${fs}" fill="#0284c7" font-weight="600" data-text-edit-hit="1">${escXml(l1)}</text>
            <text x="0" y="13" text-anchor="middle" font-size="${fs}" fill="#0284c7" font-weight="600" data-text-edit-hit="1">${escXml(l2)}</text>
          `
              : '<circle cx="0" cy="0" r="3" fill="#0284c7" />'
          }
        </g>
      `;
    },
  },
  {
    id: 'compass_north',
    name: '指北針',
    category: 'GPS',
    material: '',
    diameter: '',
    defaultAngle: 0,
    renderSvg() {
      return `
        <g>
          <circle cx="0" cy="0" r="24" fill="#ffffff" stroke="#fde68a" stroke-width="5" />
          <line x1="-14" y1="-12" x2="14" y2="12" stroke="#7dd3fc" stroke-width="2.4" stroke-linecap="round" />
          <line x1="-14" y1="12" x2="14" y2="-12" stroke="#7dd3fc" stroke-width="2.4" stroke-linecap="round" />
          <polygon points="0,-21 -6,0 6,0" fill="#f87171" />
          <polygon points="0,21 -6,0 6,0" fill="#cbd5e1" />
          <circle cx="0" cy="0" r="3.5" fill="#475569" opacity="0.7" />
        </g>
      `;
    },
  },
];
