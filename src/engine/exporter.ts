import { CANVAS_SIZES } from '../constants/canvas';
import { getBlockSvgContent, getDefById } from '../data/blocks';
import type { CustomBlockRecord, LibraryStoragePayload } from '../types/block';
import type { CanvasElement } from '../types/element';
import type { CanvasSizeKey, ProjectPayload, ProjectStatus } from '../types/project';
import type { BomResolveOptions } from './bom';
import {
  getElementLabelColor,
  getElementLabelPose,
  getElementLabelText,
  getElementTransformAttr,
  getUnionBounds,
} from './geometry';
import { buildOutputCompositionSvg } from './outputComposer';
import { escXml } from './scale';

function sanitizeFilename(name: string): string {
  return (name || 'gas_drawing').replace(/[\\/:*?"<>|]+/g, '_').trim();
}

export function triggerDownloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

/** 產出純淨、無輔助框線與節點雜訊的獨立向量 SVG 字串 */
export function buildStandaloneSvgString(
  elements: CanvasElement[],
  canvasSize: CanvasSizeKey,
  scaleCm: number,
  scaleM: number,
  customBlocks: CustomBlockRecord[] = [],
  blockMetadata: Record<string, import('../types/block').BlockAttributesConfig> = {}
): { svg: string; width: number; height: number } {
  const scaleCtx = { scaleCm, scaleM };
  const paper = CANVAS_SIZES[canvasSize];

  let minX: number;
  let minY: number;
  let width: number;
  let height: number;

  if (paper.width > 0 && paper.height > 0) {
    minX = -paper.width / 2;
    minY = -paper.height / 2;
    width = paper.width;
    height = paper.height;
  } else {
    const union = getUnionBounds(elements, scaleCtx, customBlocks, blockMetadata);
    const pad = 48;
    minX = (union?.minX ?? -360) - pad;
    minY = (union?.minY ?? -520) - pad;
    width = Math.max(400, (union ? union.maxX - union.minX : 720) + pad * 2);
    height = Math.max(400, (union ? union.maxY - union.minY : 1040) + pad * 2);
  }

  const sorted = [...elements].sort((a, b) => {
    const da = getDefById(a.defId, customBlocks);
    const db = getDefById(b.defId, customBlocks);
    return (da?.isFrame ? 0 : 1) - (db?.isFrame ? 0 : 1);
  });

  const body = sorted
    .map((el) => {
      const def = getDefById(el.defId, customBlocks);
      if (!def) return '';
      const inner = getBlockSvgContent(def, el, false, scaleCtx, blockMetadata);
      const label = el.showLabel === true ? getElementLabelText(el, def, scaleCtx) : '';
      const pose = label ? getElementLabelPose(el, def) : null;
      const color = label ? getElementLabelColor(el) : '#dc2626';
      const labelSvg =
        label && pose
          ? `<g transform="translate(${pose.x.toFixed(1)}, ${pose.y.toFixed(1)}) rotate(${pose.angleDeg.toFixed(2)})">
            <text x="0" y="${pose.offsetY}" text-anchor="middle" font-size="12.5" fill="${color}" font-weight="600" font-family="'Noto Sans TC','Inter',sans-serif">${escXml(label)}</text>
          </g>`
          : '';
      return `<g transform="${getElementTransformAttr(el)}">${inner}</g>${labelSvg}`;
    })
    .join('\n');

  const mmAttr =
    paper.mmWidth > 0 && paper.mmHeight > 0
      ? `width="${paper.mmWidth}mm" height="${paper.mmHeight}mm"`
      : `width="${Math.round(width)}" height="${Math.round(height)}"`;

  const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" ${mmAttr} viewBox="${minX.toFixed(2)} ${minY.toFixed(2)} ${width.toFixed(2)} ${height.toFixed(2)}">
  <style>
    text { font-family: 'Noto Sans TC', 'Microsoft JhengHei', 'Inter', sans-serif; }
    .pipe-axial-stretch, .pipe-axial-stretch * { vector-effect: non-scaling-stroke; }
  </style>
  <rect x="${minX.toFixed(2)}" y="${minY.toFixed(2)}" width="${width.toFixed(2)}" height="${height.toFixed(2)}" fill="#ffffff" />
  ${body}
</svg>`;

  return { svg, width, height };
}

export function downloadSvgFile(
  projectName: string,
  elements: CanvasElement[],
  canvasSize: CanvasSizeKey,
  scaleCm: number,
  scaleM: number,
  customBlocks: CustomBlockRecord[]
): void {
  const { svg } = buildStandaloneSvgString(elements, canvasSize, scaleCm, scaleM, customBlocks);
  const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
  triggerDownloadBlob(blob, `${sanitizeFilename(projectName)}.svg`);
}

export function downloadOutputSvgFile(
  projectName: string,
  payload: ProjectPayload,
  customBlocks: CustomBlockRecord[],
  bomOptions?: BomResolveOptions
): void {
  const { svg } = buildOutputCompositionSvg(payload, customBlocks, { bomOptions });
  const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
  triggerDownloadBlob(blob, `${sanitizeFilename(projectName)}.svg`);
}

async function renderSvgStringToPngBlob(
  svg: string,
  width: number,
  height: number,
  scaleFactor = 2.5
): Promise<Blob> {
  const svgBlob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(svgBlob);

  try {
    const img = new Image();
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = (err) => reject(err);
      img.src = url;
    });

    const canvas = document.createElement('canvas');
    canvas.width = Math.round(width * scaleFactor);
    canvas.height = Math.round(height * scaleFactor);
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('無法建立 Canvas 2D 繪圖環境');

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

    const pngBlob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((b) => resolve(b), 'image/png', 1.0)
    );
    if (!pngBlob) throw new Error('PNG 編碼失敗');
    return pngBlob;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function downloadPngFile(
  projectName: string,
  elements: CanvasElement[],
  canvasSize: CanvasSizeKey,
  scaleCm: number,
  scaleM: number,
  customBlocks: CustomBlockRecord[]
): Promise<void> {
  const { svg, width, height } = buildStandaloneSvgString(
    elements,
    canvasSize,
    scaleCm,
    scaleM,
    customBlocks
  );
  const pngBlob = await renderSvgStringToPngBlob(svg, width, height, 2.5);
  triggerDownloadBlob(pngBlob, `${sanitizeFilename(projectName)}.png`);
}

export async function downloadOutputPngFile(
  projectName: string,
  payload: ProjectPayload,
  customBlocks: CustomBlockRecord[],
  bomOptions?: BomResolveOptions
): Promise<void> {
  const { svg, width, height } = buildOutputCompositionSvg(payload, customBlocks, { bomOptions });
  const pngBlob = await renderSvgStringToPngBlob(svg, width, height, 2.5);
  triggerDownloadBlob(pngBlob, `${sanitizeFilename(projectName)}.png`);
}

export function downloadGisoFile(name: string, status: ProjectStatus, payload: ProjectPayload): void {
  const content = JSON.stringify(
    {
      ...payload,
      name,
      status,
      exportedAt: new Date().toISOString(),
    },
    null,
    2
  );
  const blob = new Blob([content], { type: 'application/json;charset=utf-8' });
  triggerDownloadBlob(blob, `${sanitizeFilename(name)}.giso`);
}

export function downloadLibraryFile(libPayload: LibraryStoragePayload): void {
  const blob = new Blob([JSON.stringify(libPayload, null, 2)], {
    type: 'application/json;charset=utf-8',
  });
  const stamp = new Date().toISOString().slice(0, 10);
  triggerDownloadBlob(blob, `sinchung_gas_library_${stamp}.gisolib`);
}

function openPrintIframe(projectName: string, svg: string, pageRule: string): void {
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
  doc.write(`<!doctype html>
<html lang="zh-Hant-TW">
<head>
  <meta charset="UTF-8" />
  <title>${escXml(projectName)}</title>
  <style>
    @page { size: ${pageRule}; margin: 0; }
    html, body { margin: 0; padding: 0; width: 100%; height: 100%; background: #ffffff; display: flex; align-items: center; justify-content: center; }
    svg { max-width: 100%; max-height: 100%; width: 100%; height: auto; display: block; }
  </style>
</head>
<body>${svg}</body>
</html>`);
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
  }, 180);
}

/** 開啟純淨的 A4 / A3 向量列印視窗供直接列印或另存 PDF（不受目前縮放/旋轉視角干擾） */
export function printStandalonePdf(
  projectName: string,
  elements: CanvasElement[],
  canvasSize: CanvasSizeKey,
  scaleCm: number,
  scaleM: number,
  customBlocks: CustomBlockRecord[]
): void {
  const { svg } = buildStandaloneSvgString(elements, canvasSize, scaleCm, scaleM, customBlocks);
  const pageRule = canvasSize === 'A3' ? 'A3 portrait' : 'A4 portrait';
  openPrintIframe(projectName, svg, pageRule);
}

/** 以出圖區（表格遮罩＋貼圖區作品）直接列印或另存 PDF */
export function printOutputStandalonePdf(
  projectName: string,
  payload: ProjectPayload,
  customBlocks: CustomBlockRecord[],
  bomOptions?: BomResolveOptions
): void {
  const { svg, paper } = buildOutputCompositionSvg(payload, customBlocks, { bomOptions });
  openPrintIframe(projectName, svg, paper.pageCssRule);
}
