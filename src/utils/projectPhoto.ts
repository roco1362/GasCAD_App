import { triggerDownloadBlob } from '../engine/exporter';
import type { ProjectPhotoItem } from '../types/project';
import { createUniqueId } from './id';

/** 相片存留區匯入壓縮預設參數：最長邊約 1200px、目標大小約 360KB */
export const PHOTO_MAX_LONGEST_EDGE = 1200;
export const PHOTO_TARGET_MAX_BYTES = 360 * 1024;

const ALLOWED_IMAGE_EXT_RE = /\.(jpe?g|png|webp|gif|bmp|avif|heic|heif)$/i;

/** 判斷檔案是否為支援匯入的圖片檔 */
export function isSupportedPhotoFile(file: { name: string; type: string }): boolean {
  const mime = (file.type || '').toLowerCase().trim();
  if (mime.startsWith('image/')) return true;
  return ALLOWED_IMAGE_EXT_RE.test(file.name || '');
}

/** 依最長邊上限計算維持比例的目標寬高 */
export function computeScaledDimensions(
  width: number,
  height: number,
  maxEdge = PHOTO_MAX_LONGEST_EDGE
): { width: number; height: number } {
  const safeW = Math.max(1, Math.round(width || 1));
  const safeH = Math.max(1, Math.round(height || 1));
  const longest = Math.max(safeW, safeH);
  if (longest <= maxEdge) {
    return { width: safeW, height: safeH };
  }
  const ratio = maxEdge / longest;
  return {
    width: Math.max(1, Math.round(safeW * ratio)),
    height: Math.max(1, Math.round(safeH * ratio)),
  };
}

/** 由 Data URL 精確估算原始二進位位元組數 */
export function estimateDataUrlBytes(dataUrl: string): number {
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx < 0) return dataUrl.length;
  const header = dataUrl.slice(0, commaIdx);
  const body = dataUrl.slice(commaIdx + 1);
  if (/;base64/i.test(header)) {
    const cleanLen = body.replace(/\s+/g, '').length;
    const padding = body.endsWith('==') ? 2 : body.endsWith('=') ? 1 : 0;
    return Math.max(0, Math.floor((cleanLen * 3) / 4) - padding);
  }
  return body.length;
}

/** 格式化檔案大小顯示（例如 284 KB） */
export function formatPhotoBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${Math.round(kb)} KB`;
  return `${(kb / 1024).toFixed(2)} MB`;
}

/** 組合案件名稱標籤（專案檔名，若出圖區已填寫工作單號則一併附上） */
export function formatCaseLabel(projectName: string, jobNo?: string): string {
  const cleanName = (projectName || '').trim() || '未命名專案';
  const cleanJob = (jobNo || '').trim();
  if (!cleanJob) return cleanName;
  if (cleanName.includes(cleanJob)) return cleanName;
  return `${cleanName} · ${cleanJob}`;
}

/** 格式化拍攝日期時間為工程查驗易讀格式：YYYY/MM/DD HH:mm:ss */
export function formatPhotoDateTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '未知時間';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}/${pad(d.getMonth() + 1)}/${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

/** 將 ISO 字串轉為 <input type="datetime-local"> 接受的本地時間格式 */
export function toDatetimeLocalValue(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** 將 <input type="datetime-local"> 字串轉回 ISO 字串 */
export function fromDatetimeLocalValue(localValue: string): string | null {
  if (!localValue || !localValue.trim()) return null;
  const d = new Date(localValue);
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString();
}

function readAsciiString(view: DataView, start: number, maxLen: number): string {
  const end = Math.min(view.byteLength, start + maxLen);
  let out = '';
  for (let i = start; i < end; i += 1) {
    const code = view.getUint8(i);
    if (code === 0) break;
    out += String.fromCharCode(code);
  }
  return out.trim();
}

function parseExifDateString(raw: string): string | null {
  const m = raw.match(/^(\d{4}):(\d{2}):(\d{2})\s+(\d{2}):(\d{2}):(\d{2})/);
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  const hour = Number(m[4]);
  const min = Number(m[5]);
  const sec = Number(m[6]);
  if (year < 1970 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) {
    return null;
  }
  const d = new Date(year, month - 1, day, hour, min, sec);
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString();
}

function readIfdStringTag(
  view: DataView,
  tiffStart: number,
  ifdOffset: number,
  littleEndian: boolean,
  targetTags: number[]
): Map<number, string> {
  const found = new Map<number, string>();
  const absIfd = tiffStart + ifdOffset;
  if (absIfd < tiffStart || absIfd + 2 > view.byteLength) return found;
  const entryCount = view.getUint16(absIfd, littleEndian);
  for (let i = 0; i < entryCount; i += 1) {
    const entryOffset = absIfd + 2 + i * 12;
    if (entryOffset + 12 > view.byteLength) break;
    const tag = view.getUint16(entryOffset, littleEndian);
    if (!targetTags.includes(tag)) continue;
    const type = view.getUint16(entryOffset + 2, littleEndian);
    const count = view.getUint32(entryOffset + 4, littleEndian);
    if (type !== 2 || count === 0) continue; // ASCII
    const valuePos =
      count <= 4
        ? entryOffset + 8
        : tiffStart + view.getUint32(entryOffset + 8, littleEndian);
    if (valuePos >= tiffStart && valuePos < view.byteLength) {
      const str = readAsciiString(view, valuePos, Math.min(count, 64));
      if (str) found.set(tag, str);
    }
  }
  return found;
}

/**
 * 輕量純前端 JPEG EXIF 拍攝時間解析器（零外部套件）：
 * 優先序：DateTimeOriginal (0x9003) → DateTimeDigitized (0x9004) → IFD0 DateTime (0x0132)
 */
export function parseExifDateTimeFromJpeg(buffer: ArrayBuffer): string | null {
  if (!buffer || buffer.byteLength < 12) return null;
  const view = new DataView(buffer);
  // JPEG SOI marker 0xFFD8
  if (view.getUint16(0, false) !== 0xffd8) return null;

  let offset = 2;
  while (offset + 4 <= view.byteLength) {
    if (view.getUint8(offset) !== 0xff) break;
    const marker = view.getUint8(offset + 1);
    if (marker === 0xda || marker === 0xd9) break; // SOS / EOI
    if (marker === 0x00 || (marker >= 0xd0 && marker <= 0xd8)) {
      offset += 2;
      continue;
    }
    const segLen = view.getUint16(offset + 2, false);
    if (segLen < 2 || offset + 2 + segLen > view.byteLength) break;

    // APP1 (0xFFE1)
    if (marker === 0xe1 && segLen >= 16) {
      const headerStart = offset + 4;
      const isExif =
        view.getUint32(headerStart, false) === 0x45786966 && // "Exif"
        view.getUint16(headerStart + 4, false) === 0x0000;
      if (isExif) {
        const tiffStart = headerStart + 6;
        if (tiffStart + 8 > view.byteLength) return null;
        const byteOrder = view.getUint16(tiffStart, false);
        const littleEndian = byteOrder === 0x4949;
        if (!littleEndian && byteOrder !== 0x4d4d) return null;
        if (view.getUint16(tiffStart + 2, littleEndian) !== 0x002a) return null;

        const firstIfdOffset = view.getUint32(tiffStart + 4, littleEndian);
        const absIfd0 = tiffStart + firstIfdOffset;
        if (absIfd0 + 2 > view.byteLength) return null;

        // 找 IFD0 中的 ExifIFD 指標 (0x8769) 與備用 DateTime (0x0132)
        const ifd0Count = view.getUint16(absIfd0, littleEndian);
        let exifIfdOffset: number | null = null;
        for (let i = 0; i < ifd0Count; i += 1) {
          const entryOffset = absIfd0 + 2 + i * 12;
          if (entryOffset + 12 > view.byteLength) break;
          const tag = view.getUint16(entryOffset, littleEndian);
          if (tag === 0x8769) {
            exifIfdOffset = view.getUint32(entryOffset + 8, littleEndian);
            break;
          }
        }

        if (exifIfdOffset !== null) {
          const exifStrings = readIfdStringTag(view, tiffStart, exifIfdOffset, littleEndian, [
            0x9003,
            0x9004,
          ]);
          const original = exifStrings.get(0x9003);
          if (original) {
            const parsed = parseExifDateString(original);
            if (parsed) return parsed;
          }
          const digitized = exifStrings.get(0x9004);
          if (digitized) {
            const parsed = parseExifDateString(digitized);
            if (parsed) return parsed;
          }
        }

        const ifd0Strings = readIfdStringTag(view, tiffStart, firstIfdOffset, littleEndian, [
          0x0132,
        ]);
        const dt = ifd0Strings.get(0x0132);
        if (dt) {
          const parsed = parseExifDateString(dt);
          if (parsed) return parsed;
        }
        return null;
      }
    }

    offset += 2 + segLen;
  }

  return null;
}

/** 決定相片拍攝日期時間：EXIF 原始拍攝時間 → 檔案修改時間 → 匯入當下時間 */
export function resolvePhotoTakenAt(
  file: Pick<File, 'lastModified'>,
  jpegBuffer?: ArrayBuffer | null,
  fallbackNowIso = new Date().toISOString()
): string {
  if (jpegBuffer) {
    const fromExif = parseExifDateTimeFromJpeg(jpegBuffer);
    if (fromExif) return fromExif;
  }
  if (typeof file.lastModified === 'number' && Number.isFinite(file.lastModified) && file.lastModified > 0) {
    const d = new Date(file.lastModified);
    if (!Number.isNaN(d.getTime())) {
      return d.toISOString();
    }
  }
  return fallbackNowIso;
}

/** 向下相容正規化專案相片清單（舊 .giso 無 photos 欄位時回傳空陣列） */
export function normalizeProjectPhotos(raw: unknown): ProjectPhotoItem[] {
  if (!Array.isArray(raw)) return [];
  const result: ProjectPhotoItem[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Partial<ProjectPhotoItem>;
    if (typeof obj.dataUrl !== 'string' || !obj.dataUrl.startsWith('data:image/')) continue;
    const nowIso = new Date().toISOString();
    result.push({
      id: typeof obj.id === 'string' && obj.id ? obj.id : createUniqueId('photo'),
      dataUrl: obj.dataUrl,
      width: typeof obj.width === 'number' && obj.width > 0 ? Math.round(obj.width) : 0,
      height: typeof obj.height === 'number' && obj.height > 0 ? Math.round(obj.height) : 0,
      sizeBytes:
        typeof obj.sizeBytes === 'number' && obj.sizeBytes > 0
          ? Math.round(obj.sizeBytes)
          : estimateDataUrlBytes(obj.dataUrl),
      fileName: typeof obj.fileName === 'string' && obj.fileName.trim() ? obj.fileName : '現場相片.jpg',
      takenAt: typeof obj.takenAt === 'string' && obj.takenAt ? obj.takenAt : nowIso,
      addedAt: typeof obj.addedAt === 'string' && obj.addedAt ? obj.addedAt : nowIso,
      ...(typeof obj.jobNo === 'string' && obj.jobNo.trim() ? { jobNo: obj.jobNo.trim() } : {}),
      ...(typeof obj.location === 'string' && obj.location.trim()
        ? { location: obj.location.trim() }
        : {}),
      ...(typeof obj.note === 'string' && obj.note.trim() ? { note: obj.note } : {}),
    });
  }
  return result;
}

function readFileAsDataUrl(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('相片讀取失敗'));
      }
    };
    reader.onerror = () => reject(new Error('相片讀取失敗'));
    reader.readAsDataURL(file);
  });
}

function loadHtmlImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('無法解析此相片格式'));
    img.src = src;
  });
}

function encodeCanvasUnderBudget(
  img: HTMLImageElement,
  startWidth: number,
  startHeight: number,
  targetMaxBytes: number
): { dataUrl: string; width: number; height: number; sizeBytes: number } {
  const qualitySteps = [0.86, 0.78, 0.7, 0.62, 0.54, 0.46, 0.38];
  const scaleSteps = [1, 0.88, 0.76];

  let best: { dataUrl: string; width: number; height: number; sizeBytes: number } | null = null;

  for (const scaleMul of scaleSteps) {
    const w = Math.max(1, Math.round(startWidth * scaleMul));
    const h = Math.max(1, Math.round(startHeight * scaleMul));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('無法建立 Canvas 壓縮環境');

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, w, h);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, w, h);

    const qualities = scaleMul === 1 ? qualitySteps : [0.58, 0.46, 0.36];
    for (const q of qualities) {
      const dataUrl = canvas.toDataURL('image/jpeg', q);
      const sizeBytes = estimateDataUrlBytes(dataUrl);
      best = { dataUrl, width: w, height: h, sizeBytes };
      if (sizeBytes <= targetMaxBytes) {
        return best;
      }
    }
  }

  return best!;
}

/**
 * 匯入並壓縮單張現場相片（無浮水印）：
 * - 最長邊縮放至約 1200px
 * - 自適應 JPEG 壓縮至約 360KB 以內
 * - 自動解析 EXIF 拍攝日期時間，並自動綁定案件案號與工程地點
 */
export async function compressPhotoFile(
  file: File,
  options?: {
    maxEdgePx?: number;
    targetMaxBytes?: number;
    jobNo?: string;
    location?: string;
  }
): Promise<ProjectPhotoItem> {
  if (!isSupportedPhotoFile(file)) {
    throw new Error(`不支援的相片格式：${file.name}`);
  }

  const maxEdgePx = options?.maxEdgePx ?? PHOTO_MAX_LONGEST_EDGE;
  const targetMaxBytes = options?.targetMaxBytes ?? PHOTO_TARGET_MAX_BYTES;
  const addedAt = new Date().toISOString();

  let buffer: ArrayBuffer | null = null;
  try {
    buffer = await file.arrayBuffer();
  } catch {
    buffer = null;
  }

  const takenAt = resolvePhotoTakenAt(file, buffer, addedAt);
  const rawDataUrl = await readFileAsDataUrl(file);
  const img = await loadHtmlImage(rawDataUrl);
  const natW = Math.max(1, img.naturalWidth || img.width);
  const natH = Math.max(1, img.naturalHeight || img.height);
  const { width, height } = computeScaledDimensions(natW, natH, maxEdgePx);

  const encoded = encodeCanvasUnderBudget(img, width, height, targetMaxBytes);
  const cleanJobNo = (options?.jobNo || '').trim();
  const cleanLocation = (options?.location || '').trim();

  return {
    id: createUniqueId('photo'),
    dataUrl: encoded.dataUrl,
    width: encoded.width,
    height: encoded.height,
    sizeBytes: encoded.sizeBytes,
    fileName: file.name || '現場相片.jpg',
    takenAt,
    addedAt,
    ...(cleanJobNo ? { jobNo: cleanJobNo } : {}),
    ...(cleanLocation ? { location: cleanLocation } : {}),
  };
}

/**
 * 嘗試於手機拍照時快速取得瀏覽器定位座標（最多等候 timeoutMs，拒絕或失敗回傳 null，絕不阻斷拍照匯入流程）
 */
export function captureQuickGeoCoordText(timeoutMs = 2000): Promise<string | null> {
  if (typeof navigator === 'undefined' || !navigator.geolocation) {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    let settled = false;
    const finish = (val: string | null) => {
      if (settled) return;
      settled = true;
      resolve(val);
    };
    const timer = setTimeout(() => finish(null), timeoutMs);
    try {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          clearTimeout(timer);
          const lat = pos.coords.latitude.toFixed(5);
          const lng = pos.coords.longitude.toFixed(5);
          finish(`${lat}, ${lng}`);
        },
        () => {
          clearTimeout(timer);
          finish(null);
        },
        { enableHighAccuracy: true, timeout: timeoutMs, maximumAge: 60_000 }
      );
    } catch {
      clearTimeout(timer);
      finish(null);
    }
  });
}

/** 組合工程地點與可選 GPS 座標 */
export function composePhotoLocationText(address?: string, geoCoord?: string | null): string {
  const cleanAddr = (address || '').trim();
  const cleanCoord = (geoCoord || '').trim();
  if (cleanAddr && cleanCoord) return `${cleanAddr} (${cleanCoord})`;
  return cleanAddr || cleanCoord;
}

/** 依拍攝時間由新到舊排序（最新拍攝置頂，相同拍攝時間則以匯入時間新到舊排列） */
export function sortPhotosNewestFirst(photos: ProjectPhotoItem[]): ProjectPhotoItem[] {
  return [...photos].sort((a, b) => {
    const ta = Date.parse(a.takenAt) || 0;
    const tb = Date.parse(b.takenAt) || 0;
    if (tb !== ta) return tb - ta;
    const aa = Date.parse(a.addedAt) || 0;
    const ab = Date.parse(b.addedAt) || 0;
    return ab - aa;
  });
}

export type GalleryColumns = 1 | 2 | 3 | 4;

/** 將網格欄數限制於 1～4 欄 */
export function clampGalleryColumns(cols: number): GalleryColumns {
  if (!Number.isFinite(cols)) return 3;
  const rounded = Math.round(cols);
  if (rounded <= 1) return 1;
  if (rounded === 2) return 2;
  if (rounded === 3) return 3;
  return 4;
}

/**
 * 依據雙指捏放比例計算下一個網格欄數：
 * - 手指張開 (scaleRatio >= 1.2) -> 減少欄數（放大縮圖：4→3→2→1）
 * - 手指捏合 (scaleRatio <= 0.82) -> 增加欄數（縮小縮圖：1→2→3→4）
 */
export function computeNextPinchColumns(
  current: GalleryColumns,
  scaleRatio: number
): GalleryColumns {
  if (!Number.isFinite(scaleRatio) || scaleRatio <= 0) return current;
  if (scaleRatio >= 1.2) {
    return clampGalleryColumns(current - 1);
  }
  if (scaleRatio <= 0.82) {
    return clampGalleryColumns(current + 1);
  }
  return current;
}

function dataUrlToBlob(dataUrl: string): Blob {
  const commaIdx = dataUrl.indexOf(',');
  const header = commaIdx >= 0 ? dataUrl.slice(0, commaIdx) : '';
  const body = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl;
  const mimeMatch = header.match(/data:([^;]+)/i);
  const mime = mimeMatch ? mimeMatch[1] : 'image/jpeg';
  const binary = atob(body);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mime });
}

/** 產出單張相片匯出 Blob（不使用浮水印，直接匯出壓縮後之乾淨相片） */
export function buildSinglePhotoExportBlob(photo: ProjectPhotoItem): Blob {
  return dataUrlToBlob(photo.dataUrl);
}

function sanitizePhotoFilenamePart(raw: string): string {
  return (raw || 'photo').replace(/[\\/:*?"<>|]+/g, '_').trim().slice(0, 48);
}

/** 建立單張匯出建議檔名 */
export function buildSinglePhotoExportFilename(
  projectName: string,
  photo: Pick<ProjectPhotoItem, 'takenAt' | 'fileName'>
): string {
  const safeProj = sanitizePhotoFilenamePart(projectName || '現場相片');
  const d = new Date(photo.takenAt);
  const pad = (n: number) => String(n).padStart(2, '0');
  const stamp = Number.isNaN(d.getTime())
    ? 'photo'
    : `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}_${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
  return `${safeProj}_${stamp}.jpg`;
}

/** 觸發瀏覽器下載單張現場相片（不壓印浮水印） */
export function downloadSingleProjectPhoto(
  photo: ProjectPhotoItem,
  options: {
    projectName: string;
  }
): void {
  const blob = buildSinglePhotoExportBlob(photo);
  const filename = buildSinglePhotoExportFilename(options.projectName, photo);
  triggerDownloadBlob(blob, filename);
}

// ============================================================================
// A4 施工相片紀錄表（1～16 張／頁）動態排版演算法與 PDF 匯出
// ============================================================================

export const A4_PHOTO_PER_PAGE_MIN = 1;
export const A4_PHOTO_PER_PAGE_MAX = 16;
export const A4_PHOTO_PER_PAGE_PRESETS = [1, 2, 4, 6, 8, 9, 12, 16] as const;

export interface A4PhotoGridLayout {
  perPage: number;
  cols: number;
  rows: number;
  pageWidthMm: number;
  pageHeightMm: number;
  paddingMm: number;
  headerHeightMm: number;
  gapXMm: number;
  gapYMm: number;
  gridWidthMm: number;
  gridHeightMm: number;
  cellWidthMm: number;
  cellHeightMm: number;
  captionHeightMm: number;
  fontSizePt: number;
}

/** 將每頁張數限制在 1～16 整數範圍 */
export function clampPhotosPerPage(raw: number): number {
  if (!Number.isFinite(raw)) return 6;
  return Math.max(A4_PHOTO_PER_PAGE_MIN, Math.min(A4_PHOTO_PER_PAGE_MAX, Math.round(raw)));
}

/**
 * 依據每頁張數（1～16 張）計算直式 A4（210×297mm）最適行列網格與儲存格尺寸：
 * - 確保 cols * rows >= perPage
 * - 確保所有儲存格總寬與總高嚴格不超出 A4 可用邊界
 * - 動態縮放文字欄高度與字級，維持圖片區不變形且資訊清晰
 */
export function computeA4PhotoGridLayout(rawPerPage: number): A4PhotoGridLayout {
  const perPage = clampPhotosPerPage(rawPerPage);

  let cols = 2;
  let rows = 3;
  if (perPage === 1) {
    cols = 1;
    rows = 1;
  } else if (perPage === 2) {
    cols = 1;
    rows = 2;
  } else if (perPage === 3) {
    cols = 1;
    rows = 3;
  } else if (perPage === 4) {
    cols = 2;
    rows = 2;
  } else if (perPage <= 6) {
    cols = 2;
    rows = 3;
  } else if (perPage <= 8) {
    cols = 2;
    rows = 4;
  } else if (perPage === 9) {
    cols = 3;
    rows = 3;
  } else if (perPage <= 12) {
    cols = 3;
    rows = 4;
  } else {
    cols = 4;
    rows = 4;
  }

  const pageWidthMm = 210;
  const pageHeightMm = 297;
  const paddingMm = 10;
  const headerHeightMm = 18;
  const headerGapMm = 4;
  const gapXMm = cols >= 4 ? 3 : 4;
  const gapYMm = rows >= 4 ? 3 : 4;

  const gridWidthMm = pageWidthMm - paddingMm * 2;
  const gridHeightMm = pageHeightMm - paddingMm * 2 - headerHeightMm - headerGapMm;

  const cellWidthMm = Number(((gridWidthMm - (cols - 1) * gapXMm) / cols).toFixed(2));
  const cellHeightMm = Number(((gridHeightMm - (rows - 1) * gapYMm) / rows).toFixed(2));

  const captionHeightMm = rows <= 2 ? 17 : rows === 3 ? 14 : 11.5;
  const fontSizePt = rows <= 2 ? 9.5 : rows === 3 ? 8.2 : 7.2;

  return {
    perPage,
    cols,
    rows,
    pageWidthMm,
    pageHeightMm,
    paddingMm,
    headerHeightMm,
    gapXMm,
    gapYMm,
    gridWidthMm,
    gridHeightMm,
    cellWidthMm,
    cellHeightMm,
    captionHeightMm,
    fontSizePt,
  };
}

function escapeHtml(raw: string): string {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export interface A4PhotoReportOptions {
  projectName: string;
  jobNo?: string;
  address?: string;
  perPage: number;
}

/** 產出 A4 施工相片紀錄表（直式 210×297mm）完整列印 HTML */
export function buildA4PhotoReportHtml(
  photos: ProjectPhotoItem[],
  options: A4PhotoReportOptions
): string {
  const layout = computeA4PhotoGridLayout(options.perPage);
  const totalPages = Math.max(1, Math.ceil(photos.length / layout.perPage));
  const cleanJobNo = (options.jobNo || '').trim() || (options.projectName || '').trim() || '未命名案件';
  const cleanAddress = (options.address || '').trim() || '—';
  const todayLabel = formatPhotoDateTime(new Date().toISOString()).slice(0, 10);

  const pagesHtml: string[] = [];

  for (let pageIdx = 0; pageIdx < totalPages; pageIdx += 1) {
    const start = pageIdx * layout.perPage;
    const pagePhotos = photos.slice(start, start + layout.perPage);
    const isLastPage = pageIdx === totalPages - 1;

    const cardsHtml = pagePhotos
      .map((photo, localIdx) => {
        const globalIdx = start + localIdx + 1;
        const takenText = formatPhotoDateTime(photo.takenAt);
        const noteText = (photo.note || '').trim();
        const locText = (photo.location || '').trim();
        const descLine = noteText || (locText && locText !== cleanAddress ? locText : '—');

        return `<div class="photo-cell">
          <div class="photo-img-box">
            <img src="${photo.dataUrl}" alt="${escapeHtml(photo.fileName)}" />
            <span class="photo-badge">#${globalIdx}</span>
          </div>
          <div class="photo-meta">
            <div class="meta-row"><span class="meta-k">拍攝：</span><span class="meta-v mono">${escapeHtml(takenText)}</span></div>
            <div class="meta-row meta-note"><span class="meta-k">說明：</span><span class="meta-v">${escapeHtml(descLine)}</span></div>
          </div>
        </div>`;
      })
      .join('');

    pagesHtml.push(`<section class="a4-page${isLastPage ? ' last-page' : ''}">
      <header class="page-header">
        <div class="header-top">
          <h1 class="report-title">施工現場相片紀錄表</h1>
          <span class="page-num">第 ${pageIdx + 1} / ${totalPages} 頁（共 ${photos.length} 張）</span>
        </div>
        <div class="header-meta">
          <div class="hm-item"><strong>案號：</strong><span>${escapeHtml(cleanJobNo)}</span></div>
          <div class="hm-item hm-addr"><strong>工程地點：</strong><span>${escapeHtml(cleanAddress)}</span></div>
          <div class="hm-item hm-date"><strong>產出日期：</strong><span>${escapeHtml(todayLabel)}</span></div>
        </div>
      </header>
      <div class="photo-grid">${cardsHtml}</div>
    </section>`);
  }

  return `<!doctype html>
<html lang="zh-Hant-TW">
<head>
  <meta charset="UTF-8" />
  <title>${escapeHtml(cleanJobNo)} - 施工相片紀錄表</title>
  <style>
    @page { size: A4 portrait; margin: 0; }
    * { box-sizing: border-box; }
    html, body {
      margin: 0;
      padding: 0;
      background: #ffffff;
      color: #0f172a;
      font-family: 'Noto Sans TC', 'PingFang TC', 'Microsoft JhengHei', sans-serif;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    .a4-page {
      width: ${layout.pageWidthMm}mm;
      height: ${layout.pageHeightMm}mm;
      padding: ${layout.paddingMm}mm;
      overflow: hidden;
      display: flex;
      flex-direction: column;
      gap: 4mm;
      page-break-after: always;
      break-after: page;
    }
    .a4-page.last-page {
      page-break-after: auto;
      break-after: auto;
    }
    .page-header {
      height: ${layout.headerHeightMm}mm;
      border-bottom: 1.5pt solid #1e293b;
      padding-bottom: 2mm;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      flex-shrink: 0;
    }
    .header-top {
      display: flex;
      align-items: baseline;
      justify-content: space-between;
      gap: 4mm;
    }
    .report-title {
      margin: 0;
      font-size: 13pt;
      font-weight: 700;
      letter-spacing: 0.04em;
    }
    .page-num {
      font-size: 8.5pt;
      color: #475569;
      font-weight: 600;
    }
    .header-meta {
      display: flex;
      align-items: center;
      gap: 4mm;
      font-size: 8.5pt;
      color: #1e293b;
      white-space: nowrap;
      overflow: hidden;
    }
    .hm-item {
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .hm-addr {
      flex: 1;
      min-width: 0;
    }
    .hm-date {
      flex-shrink: 0;
    }
    .photo-grid {
      width: ${layout.gridWidthMm}mm;
      height: ${layout.gridHeightMm}mm;
      display: grid;
      grid-template-columns: repeat(${layout.cols}, ${layout.cellWidthMm}mm);
      grid-template-rows: repeat(${layout.rows}, ${layout.cellHeightMm}mm);
      column-gap: ${layout.gapXMm}mm;
      row-gap: ${layout.gapYMm}mm;
      overflow: hidden;
    }
    .photo-cell {
      width: ${layout.cellWidthMm}mm;
      height: ${layout.cellHeightMm}mm;
      border: 0.6pt solid #cbd5e1;
      border-radius: 2mm;
      background: #ffffff;
      display: flex;
      flex-direction: column;
      overflow: hidden;
      break-inside: avoid;
    }
    .photo-img-box {
      position: relative;
      flex: 1;
      min-height: 0;
      background: #f8fafc;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 1mm;
      overflow: hidden;
    }
    .photo-img-box img {
      width: 100%;
      height: 100%;
      object-fit: contain;
      display: block;
    }
    .photo-badge {
      position: absolute;
      top: 1.5mm;
      left: 1.5mm;
      background: rgba(15, 23, 42, 0.78);
      color: #ffffff;
      font-size: ${Math.max(6.5, layout.fontSizePt - 0.8)}pt;
      font-weight: 700;
      padding: 0.4mm 1.5mm;
      border-radius: 1mm;
      line-height: 1.2;
    }
    .photo-meta {
      height: ${layout.captionHeightMm}mm;
      flex-shrink: 0;
      border-top: 0.5pt solid #e2e8f0;
      padding: 1.2mm 2mm;
      font-size: ${layout.fontSizePt}pt;
      line-height: 1.3;
      display: flex;
      flex-direction: column;
      justify-content: center;
      gap: 0.5mm;
      overflow: hidden;
      background: #ffffff;
    }
    .meta-row {
      display: flex;
      align-items: baseline;
      gap: 1mm;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .meta-k {
      color: #64748b;
      font-weight: 600;
      flex-shrink: 0;
    }
    .meta-v {
      color: #0f172a;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .mono {
      font-family: 'SF Mono', 'Consolas', 'Menlo', monospace;
    }
  </style>
</head>
<body>${pagesHtml.join('')}</body>
</html>`;
}

/** 一鍵開啟瀏覽器列印／另存 A4 施工相片紀錄表 PDF */
export function printA4PhotoReportPdf(
  photos: ProjectPhotoItem[],
  options: A4PhotoReportOptions
): void {
  if (photos.length === 0) return;
  const html = buildA4PhotoReportHtml(photos, options);

  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  document.body.appendChild(iframe);

  const doc = iframe.contentWindow?.document;
  if (!doc || !iframe.contentWindow) {
    document.body.removeChild(iframe);
    window.print();
    return;
  }

  doc.open();
  doc.write(html);
  doc.close();

  setTimeout(() => {
    try {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
    } finally {
      setTimeout(() => {
        if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
      }, 1500);
    }
  }, 220);
}
