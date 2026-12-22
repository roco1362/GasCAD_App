import type { CanvasElement, TextAlignMode } from '../types/element';

export interface DrawTextBoxMetrics {
  lines: string[];
  width: number;
  height: number;
  lineHeight: number;
}

const NARROW_ASCII_CHARS = new Set([
  ' ',
  '.',
  ',',
  ';',
  ':',
  '!',
  "'",
  '"',
  '|',
  'i',
  'l',
  'I',
  '1',
  '-',
  '/',
  '\\',
  '(',
  ')',
  '[',
  ']',
  't',
  'f',
  'r',
  'j',
]);

function isFullWidthCodePoint(code: number): boolean {
  return (
    (code >= 0x2e80 && code <= 0x9fff) ||
    (code >= 0xac00 && code <= 0xd7af) ||
    (code >= 0xf900 && code <= 0xfaff) ||
    (code >= 0xfe30 && code <= 0xfe4f) ||
    (code >= 0xff00 && code <= 0xff60) ||
    (code >= 0xffe0 && code <= 0xffe6) ||
    (code >= 0x20000 && code <= 0x2fa1f)
  );
}

/**
 * 估算單行工程標註文字的視覺寬度（px），區分全形中文、窄半形符號與一般半形英數，
 * 讓靠左／靠右對齊與選取外框更貼合實際渲染尺寸。
 */
export function measureTextLineWidth(line: string, fontSize: number): number {
  const fs = Math.max(8, Number(fontSize) || 14);
  let total = 0;
  for (const ch of line) {
    const code = ch.codePointAt(0) ?? 0;
    if (isFullWidthCodePoint(code)) {
      total += fs * 1.0;
    } else if (NARROW_ASCII_CHARS.has(ch)) {
      total += fs * 0.4;
    } else {
      total += fs * 0.6;
    }
  }
  return total;
}

/**
 * 依指定最大寬度（px）將文字拆分為多行：
 * - 保留使用者手動輸入的換行符（\n）與空行；
 * - 單行估算寬度超出 maxWidthPx 時自動依字元折行（支援中英數混排與表情符號），
 *   讓出圖區動態文字框的 SVG 渲染與匯出符合所見即所得。
 */
export function wrapTextLinesToWidth(
  text: string,
  maxWidthPx: number,
  fontSize: number
): string[] {
  const fs = Math.max(7, Number(fontSize) || 12);
  const paragraphs = text.replace(/\r\n?/g, '\n').split('\n');
  if (!Number.isFinite(maxWidthPx) || maxWidthPx <= 0) {
    return paragraphs;
  }

  const wrapped: string[] = [];
  for (const para of paragraphs) {
    if (para.length === 0) {
      wrapped.push('');
      continue;
    }
    let currentLine = '';
    let currentWidth = 0;
    for (const ch of Array.from(para)) {
      const chW = measureTextLineWidth(ch, fs);
      if (currentLine.length > 0 && currentWidth + chW > maxWidthPx) {
        wrapped.push(currentLine);
        currentLine = ch;
        currentWidth = chW;
      } else {
        currentLine += ch;
        currentWidth += chW;
      }
    }
    wrapped.push(currentLine);
  }
  return wrapped;
}

/**
 * 計算獨立文字物件（draw_text）的局部內容包絡盒尺寸（支援單行與多行 \n 文字）。
 */
export function measureDrawTextBox(
  customText: string | undefined,
  fontSize: number | undefined
): DrawTextBoxMetrics {
  const txt = customText && customText.length > 0 ? customText : '文字標註';
  const fs = Math.max(8, Number(fontSize) || 14);
  const lines = txt.split('\n');
  const lineHeight = fs * 1.25;
  const maxLineW = Math.max(...lines.map((line) => measureTextLineWidth(line, fs)), fs * 1.2);
  const width = Math.max(fs * 1.5, maxLineW);
  const height = lines.length === 1 ? fs * 1.35 : lines.length * lineHeight + fs * 0.2;
  return { lines, width, height, lineHeight };
}

export function normalizeTextAlign(align: TextAlignMode | undefined): TextAlignMode {
  if (align === 'left' || align === 'right') return align;
  return 'center';
}

/**
 * 套用文字物件屬性更新：若文字設定為靠左或靠右對齊，且修改文字內容或字級（未手動覆寫座標），
 * 自動沿文字局部 X 軸平移中心點，確保左緣（靠左）或右緣（靠右）維持原地不動不跑位。
 */
export function applyAnchoredTextPatch(
  el: CanvasElement,
  patch: Partial<CanvasElement>
): CanvasElement {
  const next: CanvasElement = { ...el, ...patch };
  if (
    el.defId !== 'draw_text' ||
    patch.x !== undefined ||
    patch.y !== undefined ||
    (patch.customText === undefined && patch.fontSize === undefined)
  ) {
    return next;
  }

  const align = normalizeTextAlign(next.textAlign);
  if (align === 'center') return next;

  const scale = Math.max(0.1, Number(next.scale) || 1);
  const oldW = measureDrawTextBox(el.customText, el.fontSize).width * scale;
  const newW = measureDrawTextBox(next.customText, next.fontSize).width * scale;
  const dw = newW - oldW;
  if (Math.abs(dw) < 1e-4) return next;

  let dxLocal = align === 'left' ? dw / 2 : -dw / 2;
  if (next.flipX) dxLocal = -dxLocal;
  const rad = ((next.angle || 0) * Math.PI) / 180;
  next.x = el.x + dxLocal * Math.cos(rad);
  next.y = el.y + dxLocal * Math.sin(rad);
  return next;
}
