import { getPipeHalfPx } from '../../engine/scale';
import type { BlockDef } from '../../types/block';

export const PE_BLOCK_DEFS: BlockDef[] = [
  {
    id: 'pe_pipe_iso',
    name: 'PE 斜向直管',
    category: 'PE',
    material: 'PE',
    diameter: 'Ø25',
    defaultLengthM: 2.0,
    defaultAngle: -45,
    isScalablePipe: true,
    renderSvg(el, isThumb, scaleCtx) {
      const half = getPipeHalfPx(el, isThumb, scaleCtx);
      return `
        <line x1="${-half}" y1="0" x2="${half}" y2="0" stroke="transparent" stroke-width="16" />
        <line x1="${-half}" y1="0" x2="${half}" y2="0" stroke="#dc2626" stroke-width="2.2" stroke-linecap="round" />
      `;
    },
  },
  {
    id: 'pe_pipe_vert',
    name: 'PE 垂直直管',
    category: 'PE',
    material: 'PE',
    diameter: 'Ø25',
    defaultLengthM: 1.5,
    defaultAngle: -90,
    isScalablePipe: true,
    renderSvg(el, isThumb, scaleCtx) {
      const half = getPipeHalfPx(el, isThumb, scaleCtx);
      return `
        <line x1="${-half}" y1="0" x2="${half}" y2="0" stroke="transparent" stroke-width="16" />
        <line x1="${-half}" y1="0" x2="${half}" y2="0" stroke="#dc2626" stroke-width="2.2" stroke-linecap="round" />
      `;
    },
  },
  {
    id: 'pe_pipe_omit',
    name: 'PE 雙波浪省略管',
    category: 'PE',
    material: 'PE',
    diameter: 'Ø25',
    defaultLengthM: 4.0,
    defaultAngle: -45,
    defaultOmit: true,
    isScalablePipe: true,
    renderSvg(el, isThumb, scaleCtx) {
      const half = getPipeHalfPx(el, isThumb, scaleCtx);
      return `
        <line x1="${-half}" y1="0" x2="${half}" y2="0" stroke="transparent" stroke-width="18" />
        <line x1="${-half}" y1="0" x2="-4" y2="0" stroke="#dc2626" stroke-width="2.2" stroke-linecap="round" />
        <line x1="4" y1="0" x2="${half}" y2="0" stroke="#dc2626" stroke-width="2.2" stroke-linecap="round" />
        <path d="M -4 -11 Q -8 -5 -4 0 Q 0 5 -4 11 M 4 -11 Q 0 -5 4 0 Q 8 5 4 11"
              fill="none" stroke="#dc2626" stroke-width="1.8" stroke-linecap="round" />
      `;
    },
  },
  {
    id: 'pe_existing_pipe',
    name: '既設 PE 管 (藍線)',
    category: 'PE',
    material: 'PE',
    diameter: 'Ø100',
    defaultLengthM: 3.0,
    defaultAngle: 0,
    isScalablePipe: true,
    renderSvg(el, isThumb, scaleCtx) {
      const half = getPipeHalfPx(el, isThumb, scaleCtx);
      return `
        <line x1="${-half}" y1="0" x2="${half}" y2="0" stroke="transparent" stroke-width="16" />
        <line x1="${-half}" y1="0" x2="${half}" y2="0" stroke="#1d4ed8" stroke-width="2.4" stroke-linecap="round" />
      `;
    },
  },
  {
    id: 'pe_socket',
    name: 'PE 電融套管 (直接)',
    category: 'PE',
    material: 'PE',
    diameter: 'Ø25',
    defaultAngle: -45,
    ports: [
      { x: -16, y: 0 },
      { x: 16, y: 0 },
    ],
    renderSvg() {
      return `
        <rect x="-18" y="-10" width="36" height="20" fill="transparent" />
        <path d="M -16 -6 L -6 -6 L -6 6 L -16 6 M 16 -6 L 6 -6 L 6 6 L 16 6 M -6 0 L 6 0"
              fill="none" stroke="#dc2626" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" />
      `;
    },
  },
  {
    id: 'pe_elbow_90',
    name: 'PE 90° 電融彎頭',
    category: 'PE',
    material: 'PE',
    diameter: 'Ø25',
    defaultAngle: 0,
    ports: [
      { x: 0, y: -18 },
      { x: 18, y: 0 },
    ],
    renderSvg() {
      return `
        <rect x="-12" y="-22" width="34" height="34" fill="transparent" />
        <path d="M -6 -18 L -6 -8 L 6 -8 L 6 -18 M 0 -8 L 0 0 L 8 0 M 18 -6 L 8 -6 L 8 6 L 18 6"
              fill="none" stroke="#dc2626" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" />
      `;
    },
  },
  {
    id: 'pe_elbow_45',
    name: 'PE 45° 電融彎頭',
    category: 'PE',
    material: 'PE',
    diameter: 'Ø25',
    defaultAngle: 0,
    ports: [
      { x: -18, y: 0 },
      { x: 14, y: -14 },
    ],
    renderSvg() {
      return `
        <rect x="-22" y="-20" width="42" height="32" fill="transparent" />
        <path d="M -18 -5 L -9 -5 L -9 5 L -18 5 M -9 0 L 0 0 L 8 -8 M 4 -12 L 11 -19 M 12 -4 L 19 -11 M 4 -12 L 12 -4"
              fill="none" stroke="#dc2626" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" />
      `;
    },
  },
  {
    id: 'pe_tee_saddle',
    name: 'PE 鞍型分歧',
    category: 'PE',
    material: 'PE',
    diameter: 'Ø100×25',
    defaultAngle: 0,
    ports: [
      { x: 0, y: 14 },
      { x: 16, y: -10 },
    ],
    renderSvg() {
      return `
        <rect x="-14" y="-20" width="36" height="38" fill="transparent" />
        <path d="M -8 14 L 8 14 M 0 14 L 0 -10 M -6 -10 L 6 -10 L 6 -2 L -6 -2 Z M 6 -6 L 16 -12"
              fill="none" stroke="#dc2626" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" />
      `;
    },
  },
  {
    id: 'pe_reducer',
    name: 'PE 異徑接頭',
    category: 'PE',
    material: 'PE',
    diameter: 'Ø63×25',
    defaultAngle: -45,
    ports: [
      { x: -16, y: 0 },
      { x: 16, y: 0 },
    ],
    renderSvg() {
      return `
        <rect x="-18" y="-12" width="36" height="24" fill="transparent" />
        <path d="M -16 -7 L -8 -7 L -8 7 L -16 7 M -8 -6 L 8 -3 L 8 3 L -8 6 M 16 -5 L 8 -5 L 8 5 L 16 5"
              fill="none" stroke="#dc2626" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" />
      `;
    },
  },
  {
    id: 'pe_ball_valve',
    name: 'PE 球塞閥 (英制開關)',
    category: 'PE',
    material: 'PE',
    diameter: 'Ø25',
    defaultAngle: -45,
    ports: [
      { x: -20, y: 0 },
      { x: 20, y: 0 },
    ],
    renderSvg() {
      return `
        <rect x="-22" y="-14" width="44" height="28" fill="transparent" />
        <path d="M -20 -5 L -12 -5 L -12 5 L -20 5 M 20 -5 L 12 -5 L 12 5 L 20 5 M -12 0 L -8 0 M 8 0 L 12 0"
              fill="none" stroke="#dc2626" stroke-width="1.9" stroke-linejoin="round" />
        <polygon points="-8,-7 0,0 -8,7" fill="none" stroke="#dc2626" stroke-width="1.9" stroke-linejoin="round" />
        <polygon points="8,-7 0,0 8,7" fill="none" stroke="#dc2626" stroke-width="1.9" stroke-linejoin="round" />
        <line x1="0" y1="0" x2="0" y2="-11" stroke="#dc2626" stroke-width="1.9" />
        <line x1="-5" y1="-11" x2="5" y2="-11" stroke="#dc2626" stroke-width="2" />
      `;
    },
  },
];
