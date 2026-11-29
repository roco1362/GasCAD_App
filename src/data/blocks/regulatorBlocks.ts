import type { BlockDef } from '../../types/block';

export const REGULATOR_BLOCK_DEFS: BlockDef[] = [
  {
    id: 'valve_box_small',
    name: '小閥箱 (含PVC立管套筒)',
    category: 'REGULATOR',
    material: 'PVC',
    diameter: '小閥箱',
    defaultAngle: 0,
    defaultText: '小閥箱',
    ports: [{ x: 0, y: 28 }],
    renderSvg() {
      return `
        <g>
          <polygon points="-18,-26 14,-26 22,-10 -10,-10" fill="#ffffff" stroke="#dc2626" stroke-width="1.8" />
          <polygon points="-10,-10 22,-10 22,-5 -10,-5" fill="#ffffff" stroke="#dc2626" stroke-width="1.6" />
          <ellipse cx="2" cy="-18" rx="9" ry="5.5" fill="none" stroke="#dc2626" stroke-width="1.5" />
          <line x1="-4" y1="-22" x2="8" y2="-14" stroke="#dc2626" stroke-width="1.4" />
          <line x1="8" y1="-22" x2="-4" y2="-14" stroke="#dc2626" stroke-width="1.4" />
          <line x1="2" y1="-5" x2="2" y2="12" stroke="#7f1d1d" stroke-width="1.4" stroke-dasharray="3 2.5" />
          <ellipse cx="2" cy="14" rx="11" ry="4.5" fill="#ffffff" stroke="#64748b" stroke-width="1.2" />
          <path d="M -9 14 L -9 30 A 11 4.5 0 0 0 13 30 L 13 14" fill="none" stroke="#64748b" stroke-width="1.2" />
        </g>
      `;
    },
  },
  {
    id: 'regulator_r1',
    name: '整壓器 (R1/R2)',
    category: 'REGULATOR',
    material: '',
    diameter: 'R1',
    defaultAngle: 0,
    defaultText: 'R1',
    ports: [
      { x: -16, y: 0 },
      { x: 16, y: 0 },
    ],
    renderSvg() {
      return `
        <g>
          <line x1="-16" y1="0" x2="-10" y2="0" stroke="#dc2626" stroke-width="2" />
          <line x1="10" y1="0" x2="16" y2="0" stroke="#dc2626" stroke-width="2" />
          <circle cx="0" cy="0" r="10" fill="#fef08a" stroke="#ca8a04" stroke-width="1.8" />
          <text x="0" y="3.5" text-anchor="middle" font-size="9" font-weight="700" fill="#854d0e">R</text>
        </g>
      `;
    },
  },
];
