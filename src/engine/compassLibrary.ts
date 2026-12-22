import { PX_PER_CM } from '../constants/canvas';
import type {
  BuiltinCompassStyleId,
  CustomCompassItem,
  OutputCompassStyleId,
} from '../types/project';
import { escXml } from './scale';

export const DEFAULT_COMPASS_DIAMETER_CM = 4.0;
export const MIN_COMPASS_DIAMETER_CM = 2.0;
export const MAX_COMPASS_DIAMETER_CM = 6.0;
export const DEFAULT_COMPASS_STYLE_ID: BuiltinCompassStyleId = 'classic';
export const CUSTOM_COMPASSES_STORAGE_KEY = 'giso_custom_compasses_v1';

export interface BuiltinCompassStyleMeta {
  id: BuiltinCompassStyleId;
  name: string;
  desc: string;
}

export const BUILTIN_COMPASS_STYLES: BuiltinCompassStyleMeta[] = [
  { id: 'classic', name: '經典紅灰', desc: '白底圓盤＋紅北灰南雙針' },
  { id: 'cad_black', name: '工程黑白', desc: '正式竣工圖標準黑白十字指針' },
  { id: 'compass_rose', name: '八方羅盤', desc: '八角雙色星芒＋N/E/S/W 方位' },
  { id: 'minimal_arrow', name: '極簡箭頭', desc: '俐落外圈＋實心大 N 北箭頭' },
  { id: 'double_ring', name: '雙圈刻度', desc: '雙環 30° 刻度＋四方位測繪針' },
];

const BUILTIN_ID_SET = new Set<string>(BUILTIN_COMPASS_STYLES.map((s) => s.id));

export function isBuiltinCompassStyleId(id?: string | null): id is BuiltinCompassStyleId {
  return typeof id === 'string' && BUILTIN_ID_SET.has(id);
}

/** 規範指北針實體直徑（公分），預設 4.0 cm、限制於 2.0～6.0 cm */
export function normalizeCompassDiameterCm(raw?: number | null): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) {
    return DEFAULT_COMPASS_DIAMETER_CM;
  }
  const clamped = Math.max(MIN_COMPASS_DIAMETER_CM, Math.min(MAX_COMPASS_DIAMETER_CM, raw));
  return Math.round(clamped * 10) / 10;
}

/** 依實體直徑（公分）換算紙張 SVG 座標半徑（px） */
export function getCompassRadiusPx(diameterCm?: number | null): number {
  const cm = normalizeCompassDiameterCm(diameterCm);
  return (cm * PX_PER_CM) / 2;
}

/**
 * 產出 5 款內建指北針在標準半徑 r=100（直徑 200）座標系下的 SVG 內容：
 * - 外圓半徑精準為 100，外部依 radiusPx / 100 等比縮放即對應精準實體公分尺寸。
 * - `angleDeg` 控制指針／羅盤 360° 順時針旋轉。
 */
function buildBuiltinCompassNormalizedSvg(
  styleId: BuiltinCompassStyleId,
  angleDeg: number,
  highlightActive = false
): string {
  const rot = angleDeg.toFixed(1);
  const outerStroke = highlightActive ? '#dc2626' : '#334155';

  switch (styleId) {
    case 'cad_black': {
      // 工程標準黑白指北針（黑白影印最清晰）
      return `
        <circle cx="0" cy="0" r="98" fill="#ffffff" fill-opacity="0.96" stroke="${highlightActive ? '#dc2626' : '#0f172a'}" stroke-width="3.6" />
        <g transform="rotate(${rot})">
          <line x1="-98" y1="0" x2="98" y2="0" stroke="#0f172a" stroke-width="2.2" />
          <line x1="0" y1="-98" x2="0" y2="98" stroke="#0f172a" stroke-width="2.2" />
          <polygon points="0,-78 -24,22 0,4" fill="#0f172a" stroke="#0f172a" stroke-width="2" stroke-linejoin="round" />
          <polygon points="0,-78 24,22 0,4" fill="#ffffff" stroke="#0f172a" stroke-width="2.4" stroke-linejoin="round" />
          <polygon points="0,72 -12,24 0,34 12,24" fill="#0f172a" />
          <circle cx="0" cy="0" r="5" fill="#ffffff" stroke="#0f172a" stroke-width="2.4" />
          <rect x="-18" y="-108" width="36" height="24" rx="4" fill="#ffffff" />
          <text x="0" y="-89" text-anchor="middle" font-size="26" font-weight="900" fill="#0f172a" font-family="'Noto Sans TC','Inter',sans-serif">N</text>
        </g>
      `;
    }
    case 'compass_rose': {
      // 八方位羅盤星芒＋N/E/S/W
      return `
        <circle cx="0" cy="0" r="98" fill="#ffffff" fill-opacity="0.96" stroke="${outerStroke}" stroke-width="3.2" />
        <circle cx="0" cy="0" r="82" fill="none" stroke="#94a3b8" stroke-width="1.6" />
        <g transform="rotate(${rot})">
          <!-- 次方位 45° 四角 -->
          <polygon points="48,-48 16,-6 6,-16" fill="#64748b" />
          <polygon points="48,-48 6,-16 -6,-6" fill="#cbd5e1" />
          <polygon points="48,48 6,16 16,6" fill="#64748b" />
          <polygon points="48,48 16,6 -6,6" fill="#cbd5e1" />
          <polygon points="-48,48 -16,6 -6,16" fill="#64748b" />
          <polygon points="-48,48 -6,16 6,-6" fill="#cbd5e1" />
          <polygon points="-48,-48 -6,-16 -16,-6" fill="#64748b" />
          <polygon points="-48,-48 -16,-6 6,6" fill="#cbd5e1" />
          <!-- 主方位四角（北紅、其餘深灰白雙面） -->
          <polygon points="0,-72 -16,0 0,0" fill="#dc2626" stroke="#991b1b" stroke-width="1.2" />
          <polygon points="0,-72 16,0 0,0" fill="#ef4444" stroke="#991b1b" stroke-width="1.2" />
          <polygon points="0,72 16,0 0,0" fill="#1e293b" stroke="#0f172a" stroke-width="1.2" />
          <polygon points="0,72 -16,0 0,0" fill="#f8fafc" stroke="#0f172a" stroke-width="1.2" />
          <polygon points="72,0 0,-16 0,0" fill="#1e293b" stroke="#0f172a" stroke-width="1.2" />
          <polygon points="72,0 0,16 0,0" fill="#f8fafc" stroke="#0f172a" stroke-width="1.2" />
          <polygon points="-72,0 0,16 0,0" fill="#1e293b" stroke="#0f172a" stroke-width="1.2" />
          <polygon points="-72,0 0,-16 0,0" fill="#f8fafc" stroke="#0f172a" stroke-width="1.2" />
          <circle cx="0" cy="0" r="6" fill="#ffffff" stroke="#0f172a" stroke-width="2.4" />
          <text x="0" y="-84" text-anchor="middle" font-size="22" font-weight="900" fill="#dc2626" stroke="#ffffff" stroke-width="4" paint-order="stroke">N</text>
          <text x="0" y="96" text-anchor="middle" font-size="16" font-weight="800" fill="#334155">S</text>
          <text x="90" y="5.5" text-anchor="middle" font-size="16" font-weight="800" fill="#334155">E</text>
          <text x="-90" y="5.5" text-anchor="middle" font-size="16" font-weight="800" fill="#334155">W</text>
        </g>
      `;
    }
    case 'minimal_arrow': {
      // 極簡大 N 實心箭頭
      return `
        <circle cx="0" cy="0" r="98" fill="#ffffff" fill-opacity="0.92" stroke="${highlightActive ? '#dc2626' : '#0f172a'}" stroke-width="3" />
        <g transform="rotate(${rot})">
          <line x1="0" y1="-58" x2="0" y2="74" stroke="#0f172a" stroke-width="5" stroke-linecap="round" />
          <polygon points="0,-84 -24,-22 0,-36 24,-22" fill="#0f172a" />
          <line x1="-26" y1="36" x2="26" y2="36" stroke="#0f172a" stroke-width="3.2" stroke-linecap="round" />
          <text x="0" y="18" text-anchor="middle" font-size="34" font-weight="900" fill="#0f172a" stroke="#ffffff" stroke-width="6" paint-order="stroke" font-family="'Noto Sans TC','Inter',sans-serif">N</text>
        </g>
      `;
    }
    case 'double_ring': {
      // 雙圈 30° 刻度工程指北針
      const ticks: string[] = [];
      for (let a = 0; a < 360; a += 30) {
        const isMajor = a % 90 === 0;
        const rIn = isMajor ? 72 : 80;
        const rOut = 90;
        const rad = ((a - 90) * Math.PI) / 180;
        const x1 = (Math.cos(rad) * rIn).toFixed(1);
        const y1 = (Math.sin(rad) * rIn).toFixed(1);
        const x2 = (Math.cos(rad) * rOut).toFixed(1);
        const y2 = (Math.sin(rad) * rOut).toFixed(1);
        ticks.push(
          `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${a === 0 ? '#dc2626' : '#475569'}" stroke-width="${isMajor ? '3.2' : '1.8'}" />`
        );
      }
      return `
        <circle cx="0" cy="0" r="98" fill="#ffffff" fill-opacity="0.96" stroke="${outerStroke}" stroke-width="3.4" />
        <circle cx="0" cy="0" r="90" fill="none" stroke="#94a3b8" stroke-width="1.8" />
        <g transform="rotate(${rot})">
          ${ticks.join('')}
          <polygon points="0,-68 -18,6 0,-8 18,6" fill="#dc2626" />
          <polygon points="0,68 -18,-6 0,8 18,-6" fill="#334155" />
          <circle cx="0" cy="0" r="7" fill="#ffffff" stroke="#0f172a" stroke-width="2.8" />
          <text x="0" y="-73" text-anchor="middle" font-size="22" font-weight="900" fill="#dc2626" stroke="#ffffff" stroke-width="4" paint-order="stroke">N</text>
          <text x="0" y="88" text-anchor="middle" font-size="14" font-weight="700" fill="#475569">S</text>
          <text x="80" y="5" text-anchor="middle" font-size="14" font-weight="700" fill="#475569">E</text>
          <text x="-80" y="5" text-anchor="middle" font-size="14" font-weight="700" fill="#475569">W</text>
        </g>
      `;
    }
    case 'classic':
    default: {
      // 經典紅灰指針圓盤（放大精細化）
      return `
        <circle cx="0" cy="0" r="98" fill="#ffffff" fill-opacity="0.96" stroke="${outerStroke}" stroke-width="3.6" />
        <circle cx="0" cy="0" r="84" fill="none" stroke="#cbd5e1" stroke-width="2" stroke-dasharray="6 5" />
        <g transform="rotate(${rot})">
          <polygon points="0,-70 -22,4 0,-11 22,4" fill="#dc2626" />
          <polygon points="0,70 -22,-4 0,11 22,-4" fill="#94a3b8" />
          <circle cx="0" cy="0" r="8" fill="#0f172a" />
          <circle cx="0" cy="0" r="3" fill="#ffffff" />
          <text x="0" y="-74" text-anchor="middle" font-size="26" font-weight="900" fill="#dc2626" stroke="#ffffff" stroke-width="5" paint-order="stroke" font-family="'Noto Sans TC','Inter',sans-serif">N</text>
        </g>
      `;
    }
  }
}

export interface CompassGraphicOptions {
  styleId?: OutputCompassStyleId;
  customDataUrl?: string | null;
  diameterCm?: number | null;
  angleDeg?: number;
  highlightActive?: boolean;
}

/**
 * 渲染以 (0, 0) 為圓心的指北針本體 SVG（預覽互動與匯出 PNG/SVG/PDF 共用）。
 * - 內建 5 款依 radiusPx / 100 等比縮放，精準對應實體直徑（預設 4 cm）。
 * - 自訂匯入圖檔依直徑 2*radiusPx 居中擺放並隨 angleDeg 同步 360° 旋轉。
 */
export function renderCompassGraphicSvg(options: CompassGraphicOptions): string {
  const radiusPx = getCompassRadiusPx(options.diameterCm);
  const angleDeg = Number.isFinite(options.angleDeg) ? Number(options.angleDeg) : 0;
  const styleId = options.styleId || DEFAULT_COMPASS_STYLE_ID;

  // 若非內建款且具備自訂圖檔（直接帶入或由本機收藏庫回查），渲染自訂圖片／SVG
  let customUrl = options.customDataUrl || null;
  if (!isBuiltinCompassStyleId(styleId) && !customUrl) {
    const found = loadCustomCompasses().find((item) => item.id === styleId);
    customUrl = found?.dataUrl || null;
  }

  if (!isBuiltinCompassStyleId(styleId) && customUrl) {
    const size = radiusPx * 2;
    const half = radiusPx;
    const safeHref = escXml(customUrl);
    const activeRing = options.highlightActive
      ? `<circle cx="0" cy="0" r="${radiusPx.toFixed(1)}" fill="none" stroke="#dc2626" stroke-width="1.6" stroke-dasharray="4 3" />`
      : '';
    return `
      <g transform="rotate(${angleDeg.toFixed(1)})">
        <image href="${safeHref}" xlink:href="${safeHref}" x="${(-half).toFixed(2)}" y="${(-half).toFixed(2)}" width="${size.toFixed(2)}" height="${size.toFixed(2)}" preserveAspectRatio="xMidYMid meet" />
      </g>
      ${activeRing}
    `;
  }

  const builtinId: BuiltinCompassStyleId = isBuiltinCompassStyleId(styleId)
    ? styleId
    : DEFAULT_COMPASS_STYLE_ID;
  const scale = radiusPx / 100;
  return `<g transform="scale(${scale.toFixed(5)})">${buildBuiltinCompassNormalizedSvg(
    builtinId,
    angleDeg,
    Boolean(options.highlightActive)
  )}</g>`;
}

/** 產出樣式挑選器用的獨立正方形縮圖 SVG 字串 */
export function buildCompassStyleThumbSvg(
  styleId: OutputCompassStyleId,
  customDataUrl?: string | null
): string {
  if (!isBuiltinCompassStyleId(styleId) && customDataUrl) {
    const safeHref = escXml(customDataUrl);
    return `<svg viewBox="-110 -110 220 220" xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" class="w-full h-full">
      <image href="${safeHref}" xlink:href="${safeHref}" x="-98" y="-98" width="196" height="196" preserveAspectRatio="xMidYMid meet" />
    </svg>`;
  }
  const builtinId: BuiltinCompassStyleId = isBuiltinCompassStyleId(styleId)
    ? styleId
    : DEFAULT_COMPASS_STYLE_ID;
  return `<svg viewBox="-114 -114 228 228" xmlns="http://www.w3.org/2000/svg" class="w-full h-full">
    ${buildBuiltinCompassNormalizedSvg(builtinId, 0, false)}
  </svg>`;
}

function normalizeCustomCompasses(raw: unknown): CustomCompassItem[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: CustomCompassItem[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Partial<CustomCompassItem>;
    if (typeof obj.id !== 'string' || !obj.id.trim() || seen.has(obj.id)) continue;
    if (typeof obj.dataUrl !== 'string' || !obj.dataUrl.startsWith('data:image/')) continue;
    seen.add(obj.id);
    out.push({
      id: obj.id.trim(),
      name: typeof obj.name === 'string' && obj.name.trim() ? obj.name.trim() : '自訂指北針',
      dataUrl: obj.dataUrl,
      createdAt:
        typeof obj.createdAt === 'string' && obj.createdAt
          ? obj.createdAt
          : new Date().toISOString(),
    });
  }
  return out;
}

/** 讀取使用者自行匯入的自訂指北針收藏清單 */
export function loadCustomCompasses(): CustomCompassItem[] {
  if (typeof localStorage === 'undefined') return [];
  try {
    const raw = localStorage.getItem(CUSTOM_COMPASSES_STORAGE_KEY);
    if (!raw) return [];
    return normalizeCustomCompasses(JSON.parse(raw));
  } catch {
    return [];
  }
}

/** 儲存使用者自訂指北針收藏清單 */
export function saveCustomCompasses(items: CustomCompassItem[]): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(
      CUSTOM_COMPASSES_STORAGE_KEY,
      JSON.stringify(normalizeCustomCompasses(items))
    );
  } catch {
    // ignore storage quota errors
  }
}

/** 新增一筆自訂指北針並寫入 localStorage */
export function addCustomCompass(
  name: string,
  dataUrl: string
): { item: CustomCompassItem; list: CustomCompassItem[] } {
  const item: CustomCompassItem = {
    id: `custom_compass_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    name: name.trim() || '自訂指北針',
    dataUrl,
    createdAt: new Date().toISOString(),
  };
  const next = [...loadCustomCompasses(), item];
  saveCustomCompasses(next);
  return { item, list: next };
}

/** 刪除一筆自訂指北針並寫入 localStorage */
export function removeCustomCompass(id: string): CustomCompassItem[] {
  const next = loadCustomCompasses().filter((item) => item.id !== id);
  saveCustomCompasses(next);
  return next;
}

/** 匯出所有自訂指北針（供整站備份使用） */
export function exportCustomCompasses(): CustomCompassItem[] {
  return loadCustomCompasses();
}

/** 還原所有自訂指北針（供整站還原使用） */
export function importCustomCompasses(raw: unknown): void {
  saveCustomCompasses(normalizeCustomCompasses(raw));
}

const ALLOWED_COMPASS_MIMES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/svg+xml',
]);
const ALLOWED_COMPASS_EXT_RE = /\.(png|jpe?g|webp|svg)$/i;

export function isAllowedCompassFile(file: { name: string; type: string }): boolean {
  const mime = (file.type || '').toLowerCase().trim();
  if (mime) return ALLOWED_COMPASS_MIMES.has(mime);
  return ALLOWED_COMPASS_EXT_RE.test(file.name || '');
}

function readAsText(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () =>
      typeof reader.result === 'string' ? resolve(reader.result) : reject(new Error('讀取失敗'));
    reader.onerror = () => reject(new Error('讀取失敗'));
    reader.readAsText(file, 'utf-8');
  });
}

function readAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () =>
      typeof reader.result === 'string' ? resolve(reader.result) : reject(new Error('讀取失敗'));
    reader.onerror = () => reject(new Error('讀取失敗'));
    reader.readAsDataURL(file);
  });
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('無法解析此指北針圖檔'));
    img.src = src;
  });
}

function encodeUtf8ToBase64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

/**
 * 讀取並驗證使用者匯入的指北針檔案（PNG / JPG / WebP / SVG）：
 * - SVG 會移除潛在 script 標籤並轉為 data:image/svg+xml;base64 保持無限清晰；
 * - 點陣圖若長邊大於 512px 會平滑縮放並保留透明背景（PNG）。
 */
export async function readCompassImageFile(
  file: File,
  maxEdgePx = 512
): Promise<{ name: string; dataUrl: string }> {
  if (!isAllowedCompassFile(file)) {
    throw new Error('僅支援匯入 SVG、PNG、JPG 或 WebP 格式的指北針圖檔');
  }

  const baseName = (file.name || '自訂指北針').replace(/\.[^.]+$/, '').trim() || '自訂指北針';
  const isSvg =
    (file.type || '').toLowerCase() === 'image/svg+xml' || /\.svg$/i.test(file.name || '');

  if (isSvg) {
    const rawSvg = await readAsText(file);
    const cleaned = rawSvg
      .replace(/<script[\s\S]*?<\/script>/gi, '')
      .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*')/gi, '')
      .trim();
    if (!/<svg[\s>]/i.test(cleaned)) {
      throw new Error('SVG 檔案內容無效，找不到 <svg> 根元素');
    }
    return {
      name: baseName,
      dataUrl: `data:image/svg+xml;base64,${encodeUtf8ToBase64(cleaned)}`,
    };
  }

  const rawDataUrl = await readAsDataUrl(file);
  const img = await loadImage(rawDataUrl);
  const natW = Math.max(1, img.naturalWidth || img.width);
  const natH = Math.max(1, img.naturalHeight || img.height);
  const longest = Math.max(natW, natH);

  let finalDataUrl = rawDataUrl;
  if (longest > maxEdgePx && typeof document !== 'undefined') {
    const scale = maxEdgePx / longest;
    const w = Math.max(1, Math.round(natW * scale));
    const h = Math.max(1, Math.round(natH * scale));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.drawImage(img, 0, 0, w, h);
      const isJpeg =
        (file.type || '').toLowerCase() === 'image/jpeg' || /\.jpe?g$/i.test(file.name || '');
      finalDataUrl = isJpeg ? canvas.toDataURL('image/jpeg', 0.9) : canvas.toDataURL('image/png');
    }
  }

  return { name: baseName, dataUrl: finalDataUrl };
}
