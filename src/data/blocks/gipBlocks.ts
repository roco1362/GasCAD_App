import { getPipeHalfPx } from '../../engine/scale';
import type { BlockDef } from '../../types/block';

export const GIP_BLOCK_DEFS: BlockDef[] = [
  {
    id: 'vi_ditch_sleeve',
    name: 'VI 跨水溝雙線保護套管',
    category: 'GIP',
    material: 'VI',
    diameter: 'Ø50',
    defaultLengthM: 1.5,
    defaultAngle: -45,
    isScalablePipe: true,
    renderSvg(el, isThumb, scaleCtx) {
      const half = getPipeHalfPx(el, isThumb, scaleCtx);
      const sHalf = Math.max(12, half - 8);
      return `
        <line x1="${-half}" y1="0" x2="${half}" y2="0" stroke="transparent" stroke-width="20" />
        <line x1="${-half}" y1="0" x2="${half}" y2="0" stroke="#dc2626" stroke-width="2" />
        <line x1="${-sHalf}" y1="-5" x2="${sHalf}" y2="-5" stroke="#dc2626" stroke-width="1.6" />
        <line x1="${-sHalf}" y1="5" x2="${sHalf}" y2="5" stroke="#dc2626" stroke-width="1.6" />
      `;
    },
  },
  {
    id: 'gip_flange_trans',
    name: 'PE/GIP 轉換接頭',
    category: 'GIP',
    material: 'GIP',
    diameter: 'Ø25',
    defaultAngle: -90,
    ports: [
      { x: -16, y: 0 },
      { x: 16, y: 0 },
    ],
    renderSvg() {
      return `
        <rect x="-18" y="-12" width="36" height="24" fill="transparent" />
        <path d="M -16 -6 L -7 -6 L -7 6 L -16 6 M -7 0 L 7 0" fill="none" stroke="#dc2626" stroke-width="2" />
        <path d="M 7 -7 A 7 7 0 0 1 7 7 M 16 0 L 11 0" fill="none" stroke="#dc2626" stroke-width="2" />
      `;
    },
  },
  {
    id: 'gip_riser_valve',
    name: '表前立管末端閥門組',
    category: 'GIP',
    material: 'VI',
    diameter: 'Ø25',
    defaultLengthM: 1.5,
    defaultAngle: -90,
    isScalablePipe: true,
    renderSvg(el, isThumb, scaleCtx) {
      const half = getPipeHalfPx(el, isThumb, scaleCtx);
      return `
        <line x1="${-half}" y1="0" x2="${half}" y2="0" stroke="transparent" stroke-width="20" />
        <line x1="${-half}" y1="0" x2="${half - 14}" y2="0" stroke="#dc2626" stroke-width="2.1" />
        <polygon points="${half - 14},-6 ${half - 6},0 ${half - 14},6" fill="none" stroke="#dc2626" stroke-width="1.8" />
        <polygon points="${half + 2},-6 ${half - 6},0 ${half + 2},6" fill="none" stroke="#dc2626" stroke-width="1.8" />
        <path d="M ${half + 4} -5 L ${half + 9} 0 L ${half + 4} 5" fill="none" stroke="#dc2626" stroke-width="1.8" />
      `;
    },
  },
  {
    id: 'gip_screw_tee',
    name: 'GIP 螺紋三通',
    category: 'GIP',
    material: 'GIP',
    diameter: 'Ø50',
    defaultAngle: 0,
    ports: [
      { x: -18, y: 0 },
      { x: 18, y: 0 },
      { x: 0, y: -18 },
    ],
    renderSvg() {
      return `
        <rect x="-20" y="-20" width="40" height="32" fill="transparent" />
        <line x1="-18" y1="0" x2="18" y2="0" stroke="#dc2626" stroke-width="2" />
        <line x1="0" y1="0" x2="0" y2="-18" stroke="#dc2626" stroke-width="2" />
        <path d="M -12 -6 A 6 6 0 0 1 -12 6 M 12 -6 A 6 6 0 0 0 12 6 M -6 -12 A 6 6 0 0 0 6 -12"
              fill="none" stroke="#dc2626" stroke-width="1.8" />
      `;
    },
  },
];
