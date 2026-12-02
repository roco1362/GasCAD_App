import type { OutputMapPhotoConfig } from '../types/project';

const ALLOWED_MAP_IMAGE_MIMES = new Set(['image/png', 'image/jpeg']);
const ALLOWED_MAP_IMAGE_EXT_RE = /\.(png|jpe?g)$/i;

/** 驗證檔案是否為允許匯入的地圖相片格式（僅限 PNG 或 JPEG） */
export function isAllowedMapImageFile(file: { name: string; type: string }): boolean {
  const mime = (file.type || '').toLowerCase().trim();
  if (mime) {
    return ALLOWED_MAP_IMAGE_MIMES.has(mime);
  }
  return ALLOWED_MAP_IMAGE_EXT_RE.test(file.name || '');
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('圖片讀取失敗'));
      }
    };
    reader.onerror = () => reject(new Error('圖片讀取失敗'));
    reader.readAsDataURL(file);
  });
}

function loadHtmlImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('無法解析此圖片檔案'));
    img.src = src;
  });
}

/**
 * 讀取並驗證 PNG / JPEG 地圖相片檔案，若原始解析度過大則平滑縮放至 maxEdgePx 以維持高畫質與本機儲存流暢度
 */
export async function readMapImageFile(
  file: File,
  maxEdgePx = 1600
): Promise<OutputMapPhotoConfig> {
  if (!isAllowedMapImageFile(file)) {
    throw new Error('僅支援匯入 PNG 或 JPEG 格式的圖片');
  }

  const rawDataUrl = await readFileAsDataUrl(file);
  const img = await loadHtmlImage(rawDataUrl);
  const natW = Math.max(1, img.naturalWidth || img.width);
  const natH = Math.max(1, img.naturalHeight || img.height);

  let finalDataUrl = rawDataUrl;
  let finalW = natW;
  let finalH = natH;

  const longest = Math.max(natW, natH);
  if (longest > maxEdgePx && typeof document !== 'undefined') {
    const scale = maxEdgePx / longest;
    finalW = Math.max(1, Math.round(natW * scale));
    finalH = Math.max(1, Math.round(natH * scale));
    const canvas = document.createElement('canvas');
    canvas.width = finalW;
    canvas.height = finalH;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.drawImage(img, 0, 0, finalW, finalH);
      const isPng =
        (file.type || '').toLowerCase() === 'image/png' || /\.png$/i.test(file.name || '');
      finalDataUrl = isPng
        ? canvas.toDataURL('image/png')
        : canvas.toDataURL('image/jpeg', 0.88);
    }
  }

  return {
    dataUrl: finalDataUrl,
    naturalWidth: finalW,
    naturalHeight: finalH,
    fileName: file.name,
    offsetX: 0,
    offsetY: 0,
    scale: 1,
  };
}
