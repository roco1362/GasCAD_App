import { getPipeHalfPx } from '../../engine/scale';
import type { BlockDef } from '../../types/block';

export const CIP_BLOCK_DEFS: BlockDef[] = [
  {
    id: 'cip_main_pipe',
    name: 'CIP 鑄鐵既設幹管',
    category: 'CIP',
    material: 'CIP',
    diameter: 'Ø100',
    defaultLengthM: 3.0,
    defaultAngle: 0,
    isScalablePipe: true,
    renderSvg(el, isThumb, scaleCtx) {
      const half = getPipeHalfPx(el, isThumb, scaleCtx);
      return `
        <line x1="${-half}" y1="0" x2="${half}" y2="0" stroke="transparent" stroke-width="18" />
        <line x1="${-half}" y1="0" x2="${half}" y2="0" stroke="#1d4ed8" stroke-width="2.6" />
      `;
    },
  },
  {
    id: 'cip_saddle_branch',
    name: 'CIP 鑄鐵鞍帶分歧',
    category: 'CIP',
    material: 'CIP',
    diameter: 'Ø100×25',
    defaultAngle: 0,
    ports: [
      { x: -16, y: 0 },
      { x: 16, y: 0 },
      { x: 0, y: -16 },
    ],
    renderSvg() {
      return `
        <rect x="-18" y="-18" width="36" height="30" fill="transparent" />
        <line x1="-16" y1="0" x2="16" y2="0" stroke="#1d4ed8" stroke-width="2.4" />
        <path d="M -7 -4 A 7 7 0 0 1 7 -4 M 0 -4 L 0 -16" fill="none" stroke="#dc2626" stroke-width="2" />
      `;
    },
  },
];
