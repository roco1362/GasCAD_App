import type { DrawTool } from '../types/interaction';

function svgCursor(svg: string, hotX: number, hotY: number, fallback: string): string {
  return `url("data:image/svg+xml,${encodeURIComponent(svg.trim())}") ${hotX} ${hotY}, ${fallback}`;
}

const LINE_CURSOR = svgCursor(
  `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24">
    <path d="M12 2v6M12 16v6M2 12h6M16 12h6" stroke="#ffffff" stroke-width="3.2" stroke-linecap="round"/>
    <path d="M12 2v6M12 16v6M2 12h6M16 12h6" stroke="#0f172a" stroke-width="1.6" stroke-linecap="round"/>
    <circle cx="12" cy="12" r="1.4" fill="#2563eb"/>
    <path d="M15.5 21.5L21.5 15.5" stroke="#ffffff" stroke-width="3.4" stroke-linecap="round"/>
    <path d="M15.5 21.5L21.5 15.5" stroke="#2563eb" stroke-width="1.8" stroke-linecap="round"/>
  </svg>`,
  12,
  12,
  'crosshair'
);

const FREEHAND_CURSOR = svgCursor(
  `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24">
    <path d="M3 21l1.6-5.2L16.8 3.6a1.8 1.8 0 0 1 2.6 0l1 1a1.8 1.8 0 0 1 0 2.6L8.2 19.4 3 21z" fill="#ffffff" stroke="#0f172a" stroke-width="1.6" stroke-linejoin="round"/>
    <path d="M14.5 5.9l3.6 3.6" stroke="#2563eb" stroke-width="1.8" stroke-linecap="round"/>
    <circle cx="3.2" cy="20.8" r="1.3" fill="#2563eb"/>
  </svg>`,
  3,
  21,
  'crosshair'
);

const RECT_CURSOR = svgCursor(
  `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24">
    <path d="M9 2v5M9 11v5M2 9h5M11 9h5" stroke="#ffffff" stroke-width="3" stroke-linecap="round"/>
    <path d="M9 2v5M9 11v5M2 9h5M11 9h5" stroke="#0f172a" stroke-width="1.5" stroke-linecap="round"/>
    <rect x="13" y="13" width="9" height="8" rx="1" fill="#ffffff" fill-opacity="0.9" stroke="#2563eb" stroke-width="1.8"/>
  </svg>`,
  9,
  9,
  'crosshair'
);

const CIRCLE_CURSOR = svgCursor(
  `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24">
    <path d="M9 2v5M9 11v5M2 9h5M11 9h5" stroke="#ffffff" stroke-width="3" stroke-linecap="round"/>
    <path d="M9 2v5M9 11v5M2 9h5M11 9h5" stroke="#0f172a" stroke-width="1.5" stroke-linecap="round"/>
    <circle cx="17.5" cy="17.5" r="4.5" fill="#ffffff" fill-opacity="0.9" stroke="#2563eb" stroke-width="1.8"/>
  </svg>`,
  9,
  9,
  'crosshair'
);

const TEXT_CURSOR = svgCursor(
  `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24">
    <path d="M6 4h8M10 4v16M7 20h6" stroke="#ffffff" stroke-width="3.4" stroke-linecap="round"/>
    <path d="M6 4h8M10 4v16M7 20h6" stroke="#0f172a" stroke-width="1.7" stroke-linecap="round"/>
    <path d="M15 11h7M18.5 11v9" stroke="#ffffff" stroke-width="3.2" stroke-linecap="round"/>
    <path d="M15 11h7M18.5 11v9" stroke="#2563eb" stroke-width="1.7" stroke-linecap="round"/>
  </svg>`,
  10,
  12,
  'text'
);

const ERASER_CURSOR = svgCursor(
  `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24">
    <path d="M4.5 15.5l8.8-8.8a2 2 0 0 1 2.8 0l3.7 3.7a2 2 0 0 1 0 2.8L13 20H7.5l-3-3a1.1 1.1 0 0 1 0-1.5z" fill="#ffffff" stroke="#0f172a" stroke-width="1.6" stroke-linejoin="round"/>
    <path d="M10.5 9.5l6.5 6.5" stroke="#dc2626" stroke-width="1.6"/>
    <path d="M4.5 15.5l4.2-4.2 5.3 5.3L11.5 19.5H7.5l-3-3z" fill="#fecaca"/>
    <line x1="12" y1="20" x2="21" y2="20" stroke="#dc2626" stroke-width="1.8" stroke-linecap="round"/>
  </svg>`,
  6,
  18,
  'not-allowed'
);

const CURVE_CURSOR = svgCursor(
  `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24">
    <path d="M9 2v5M9 11v5M2 9h5M11 9h5" stroke="#ffffff" stroke-width="3" stroke-linecap="round"/>
    <path d="M9 2v5M9 11v5M2 9h5M11 9h5" stroke="#0f172a" stroke-width="1.5" stroke-linecap="round"/>
    <path d="M12.5 21 Q 15 11.5 22 14" fill="none" stroke="#ffffff" stroke-width="3.6" stroke-linecap="round"/>
    <path d="M12.5 21 Q 15 11.5 22 14" fill="none" stroke="#2563eb" stroke-width="1.9" stroke-linecap="round"/>
    <circle cx="12.5" cy="21" r="1.4" fill="#2563eb"/>
    <circle cx="22" cy="14" r="1.4" fill="#2563eb"/>
  </svg>`,
  9,
  9,
  'crosshair'
);

const POLYGON_CURSOR = svgCursor(
  `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24">
    <path d="M9 2v5M9 11v5M2 9h5M11 9h5" stroke="#ffffff" stroke-width="3" stroke-linecap="round"/>
    <path d="M9 2v5M9 11v5M2 9h5M11 9h5" stroke="#0f172a" stroke-width="1.5" stroke-linecap="round"/>
    <polygon points="17.5,12 22.5,21.2 12.5,21.2" fill="#ffffff" fill-opacity="0.92" stroke="#2563eb" stroke-width="1.8" stroke-linejoin="round"/>
  </svg>`,
  9,
  9,
  'crosshair'
);

const FILL_CURSOR = svgCursor(
  `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24">
    <path d="M5 13.5l6.8-6.8a1.4 1.4 0 0 1 2 0l5.4 5.4a1.4 1.4 0 0 1 0 2l-4.6 4.6a2 2 0 0 1-2.8 0L5 13.5z" fill="#ffffff" stroke="#0f172a" stroke-width="1.6" stroke-linejoin="round"/>
    <path d="M9.5 4.2l5.2 5.2" stroke="#0f172a" stroke-width="1.6" stroke-linecap="round"/>
    <path d="M4.2 16.5c0 1.4-1.5 2.7-1.5 3.6a1.5 1.5 0 0 0 3 0c0-.9-1.5-2.2-1.5-3.6z" fill="#2563eb" stroke="#ffffff" stroke-width="0.9"/>
  </svg>`,
  4,
  20,
  'crosshair'
);

/** 依目前工具狀態回傳固定專屬鼠標圖樣（不因懸停物件或端點而切換） */
export function getToolCursor(tool: DrawTool, isPanning = false): string {
  if (isPanning) return 'grabbing';
  switch (tool) {
    case 'SELECT':
      return 'default';
    case 'MARQUEE':
      return 'crosshair';
    case 'PAN':
      return 'grab';
    case 'LINE':
      return LINE_CURSOR;
    case 'CURVE':
      return CURVE_CURSOR;
    case 'FREEHAND':
      return FREEHAND_CURSOR;
    case 'POLYGON':
      return POLYGON_CURSOR;
    case 'RECT':
      return RECT_CURSOR;
    case 'CIRCLE':
      return CIRCLE_CURSOR;
    case 'FILL':
      return FILL_CURSOR;
    case 'TEXT':
      return TEXT_CURSOR;
    case 'ERASER':
      return ERASER_CURSOR;
    case 'CUT':
      return 'crosshair';
    default:
      return 'default';
  }
}
