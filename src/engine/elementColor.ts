import {
  getMatrixEffectiveScale,
  IDENTITY_MATRIX,
  multiplyMatrix,
  parseSvgTransformToMatrix,
  type Matrix2D,
} from './pipeAxialStretch';

export type ElementColorRole = 'NEW' | 'EXISTING' | 'OTHER';

const NAMED_COLORS: Record<string, string> = {
  red: '#ff0000',
  crimson: '#dc143c',
  darkred: '#8b0000',
  blue: '#0000ff',
  royalblue: '#4169e1',
  mediumblue: '#0000cd',
  darkblue: '#00008b',
  navy: '#000080',
  white: '#ffffff',
  black: '#000000',
  gray: '#808080',
  grey: '#808080',
  green: '#008000',
  yellow: '#ffff00',
  orange: '#ffa500',
  purple: '#800080',
  cyan: '#00ffff',
  aqua: '#00ffff',
};

function isIgnoredCssColor(val: string | null | undefined): boolean {
  if (!val) return true;
  const v = val.trim().toLowerCase();
  return v === '' || v === 'none' || v === 'transparent' || v === 'currentcolor' || v.startsWith('url(');
}

/** 將常見 CSS 色彩字串（#RGB、#RRGGBB、rgb()、基本色名）正規化為 6 碼小寫 Hex */
export function normalizeCssColorToHex(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const v = raw.trim().toLowerCase();
  if (isIgnoredCssColor(v)) return null;

  if (NAMED_COLORS[v]) return NAMED_COLORS[v];

  const hex6 = /^#([0-9a-f]{6})$/.exec(v);
  if (hex6) return `#${hex6[1]}`;

  const hex3 = /^#([0-9a-f]{3})$/.exec(v);
  if (hex3) {
    const [r, g, b] = hex3[1].split('');
    return `#${r}${r}${g}${g}${b}${b}`;
  }

  const rgbMatch = /^rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})(?:\s*,\s*([\d.]+))?\s*\)$/.exec(v);
  if (rgbMatch) {
    const alpha = rgbMatch[4] !== undefined ? Number(rgbMatch[4]) : 1;
    if (Number.isFinite(alpha) && alpha <= 0) return null;
    const clamp = (n: number) => Math.max(0, Math.min(255, Math.round(n)));
    const toHex = (n: number) => clamp(n).toString(16).padStart(2, '0');
    return `#${toHex(Number(rgbMatch[1]))}${toHex(Number(rgbMatch[2]))}${toHex(Number(rgbMatch[3]))}`;
  }

  return null;
}

export function isWhiteCssColor(raw: string | null | undefined): boolean {
  const hex = normalizeCssColorToHex(raw);
  return hex === '#ffffff';
}

function hexToHsl(hex: string): { h: number; s: number; l: number } {
  const r = parseInt(hex.slice(1, 3), 16) / 255;
  const g = parseInt(hex.slice(3, 5), 16) / 255;
  const b = parseInt(hex.slice(5, 7), 16) / 255;

  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const d = max - min;

  if (d === 0) return { h: 0, s: 0, l };

  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;
  if (max === r) {
    h = ((g - b) / d + (g < b ? 6 : 0)) * 60;
  } else if (max === g) {
    h = ((b - r) / d + 2) * 60;
  } else {
    h = ((r - g) / d + 4) * 60;
  }
  return { h, s, l };
}

/**
 * 依工程圖面語意分類單一顏色：
 * - NEW：紅色系（新設，如 #dc2626 / #ef4444 / #b91c1c / #ff0000）
 * - EXISTING：藍色系（既設，如 #1d4ed8 / #2563eb / #0000ff；不含淺藍/青色基準線 #0ea5e9）
 * - OTHER：其他所有顏色（淺藍、綠、黃橘、紫、灰、黑等）
 */
export function classifyHexColor(raw: string | null | undefined): ElementColorRole {
  const hex = normalizeCssColorToHex(raw);
  if (!hex) return 'OTHER';
  const { h, s, l } = hexToHsl(hex);

  if ((h <= 15 || h >= 345) && s >= 0.45 && l >= 0.22 && l <= 0.65) {
    return 'NEW';
  }
  if (h >= 210 && h <= 250 && s >= 0.45 && l >= 0.20 && l <= 0.65) {
    return 'EXISTING';
  }
  return 'OTHER';
}

const SVG_GRAPHIC_TAG_RE = /<(g|line|path|rect|circle|ellipse|polygon|polyline|text|tspan)\b([^>]*?)(\/?)>/gi;

function getSvgAttrValue(attrs: string, name: 'stroke' | 'fill'): string | null {
  const attrRe = new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i');
  const m = attrRe.exec(attrs);
  if (m) return (m[1] ?? m[2] ?? '').trim();

  const styleMatch = /\bstyle\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(attrs);
  if (styleMatch) {
    const styleStr = styleMatch[1] ?? styleMatch[2] ?? '';
    const propRe = new RegExp(`(?:^|;)\\s*${name}\\s*:\\s*([^;]+)`, 'i');
    const pm = propRe.exec(styleStr);
    if (pm) return pm[1].trim();
  }
  return null;
}

function replaceSvgAttrValue(attrs: string, name: 'stroke' | 'fill', nextColor: string): string {
  const attrRe = new RegExp(`(\\b${name}\\s*=\\s*)(?:"[^"]*"|'[^']*')`, 'i');
  if (attrRe.test(attrs)) {
    return attrs.replace(attrRe, `$1"${nextColor}"`);
  }
  const styleRe = /(\bstyle\s*=\s*)(?:"([^"]*)"|'([^']*)')/i;
  return attrs.replace(styleRe, (_full, prefix: string, dq: string | undefined, sq: string | undefined) => {
    const styleStr = dq ?? sq ?? '';
    const propRe = new RegExp(`((?:^|;)\\s*${name}\\s*:\\s*)([^;]+)`, 'i');
    const updated = styleStr.replace(propRe, `$1${nextColor}`);
    return `${prefix}"${updated}"`;
  });
}

/**
 * 將圖塊內所有可見物件（線條、框線、填色圖形、文字）統一變更為指定顏色：
 * - 保留 transparent / none（不破壞隱形點擊命中區）
 * - 保留白色遮罩底色（#ffffff）不變，避免閥箱等帶底色圖塊變成實心色塊
 * - 若有框線的幾何圖形同時帶有彩色填底（例如整壓器黃底圓），將填底轉為 #ffffff 以確保內文清晰且無殘留雜色
 */
export function applyColorOverrideToSvg(svg: string, overrideColor: string): string {
  const trimmed = overrideColor.trim();
  if (!svg || !trimmed) return svg;

  return svg.replace(SVG_GRAPHIC_TAG_RE, (_full, rawTag: string, attrs: string, selfClose: string) => {
    const tag = rawTag.toLowerCase();
    const isText = tag === 'text' || tag === 'tspan';
    const isGroup = tag === 'g';
    const strokeVal = getSvgAttrValue(attrs, 'stroke');
    const fillVal = getSvgAttrValue(attrs, 'fill');

    const hasVisibleStroke = !isIgnoredCssColor(strokeVal);
    let nextAttrs = attrs;

    if (hasVisibleStroke) {
      nextAttrs = replaceSvgAttrValue(nextAttrs, 'stroke', trimmed);
    }

    if (fillVal !== null && !isIgnoredCssColor(fillVal) && !isWhiteCssColor(fillVal)) {
      if (isText) {
        nextAttrs = replaceSvgAttrValue(nextAttrs, 'fill', trimmed);
      } else if (isGroup) {
        nextAttrs = replaceSvgAttrValue(nextAttrs, 'fill', trimmed);
      } else if (hasVisibleStroke) {
        nextAttrs = replaceSvgAttrValue(nextAttrs, 'fill', '#ffffff');
      } else {
        nextAttrs = replaceSvgAttrValue(nextAttrs, 'fill', trimmed);
      }
    }

    return `<${rawTag}${nextAttrs}${selfClose}>`;
  });
}

const SVG_TAG_WALK_RE = /<(\/?)(g|svg|a|line|path|rect|circle|ellipse|polygon|polyline|text|tspan)\b([^>]*?)(\/?)>/gi;

function getTransformAttrValue(attrs: string): string | null {
  const m = /\btransform\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(attrs);
  return m ? (m[1] ?? m[2] ?? '').trim() : null;
}

function setStrokeWidthOnAttrs(attrs: string, formattedWidth: string): string {
  const swAttrRe = /(\bstroke-width\s*=\s*)(?:"[^"]*"|'[^']*')/i;
  if (swAttrRe.test(attrs)) {
    return attrs.replace(swAttrRe, `$1"${formattedWidth}"`);
  }
  const styleRe = /(\bstyle\s*=\s*)(?:"([^"]*)"|'([^']*)')/i;
  const styleMatch = styleRe.exec(attrs);
  const styleStr = styleMatch ? (styleMatch[2] ?? styleMatch[3] ?? '') : '';
  const propRe = /((?:^|;)\s*stroke-width\s*:\s*)([^;]+)/i;
  if (styleMatch && propRe.test(styleStr)) {
    return attrs.replace(
      styleRe,
      (_sFull, prefix: string, dq: string | undefined, sq: string | undefined) => {
        const inner = dq ?? sq ?? '';
        return `${prefix}"${inner.replace(propRe, `$1${formattedWidth}`)}"`;
      }
    );
  }
  const spacer = attrs.length > 0 && !/\s$/.test(attrs) ? ' ' : '';
  return `${attrs}${spacer}stroke-width="${formattedWidth}"`;
}

function scaleStrokeWidthOnAttrs(
  attrs: string,
  scale: number,
  addDefaultIfMissing: boolean
): string {
  const swAttrRe = /(\bstroke-width\s*=\s*)(?:"([^"]*)"|'([^']*)')/i;
  const swAttrMatch = swAttrRe.exec(attrs);
  if (swAttrMatch) {
    const rawVal = swAttrMatch[2] ?? swAttrMatch[3] ?? '';
    const num = parseFloat(rawVal);
    if (Number.isFinite(num) && num > 0) {
      const compensated = String(Number((num / scale).toFixed(3)));
      const unitSuffix = rawVal.trim().endsWith('px') ? 'px' : '';
      return attrs.replace(swAttrRe, `$1"${compensated}${unitSuffix}"`);
    }
    return attrs;
  }

  const styleRe = /(\bstyle\s*=\s*)(?:"([^"]*)"|'([^']*)')/i;
  const styleMatch = styleRe.exec(attrs);
  const styleStr = styleMatch ? (styleMatch[2] ?? styleMatch[3] ?? '') : '';
  const propRe = /((?:^|;)\s*stroke-width\s*:\s*)([^;]+)/i;
  const propMatch = styleMatch ? propRe.exec(styleStr) : null;
  if (styleMatch && propMatch) {
    const rawVal = propMatch[2].trim();
    const num = parseFloat(rawVal);
    if (Number.isFinite(num) && num > 0) {
      const compensated = String(Number((num / scale).toFixed(3)));
      const unitSuffix = rawVal.endsWith('px') ? 'px' : '';
      return attrs.replace(
        styleRe,
        (_sFull, prefix: string, dq: string | undefined, sq: string | undefined) => {
          const inner = dq ?? sq ?? '';
          return `${prefix}"${inner.replace(propRe, `$1${compensated}${unitSuffix}`)}"`;
        }
      );
    }
    return attrs;
  }

  if (addDefaultIfMissing) {
    const compensated = String(Number((1 / scale).toFixed(3)));
    const spacer = attrs.length > 0 && !/\s$/.test(attrs) ? ' ' : '';
    return `${attrs}${spacer}stroke-width="${compensated}"`;
  }

  return attrs;
}

/**
 * 將圖塊內所有具可見線條（非 transparent / none）之幾何圖元統一覆寫為指定線粗（stroke-width）：
 * - 自動追蹤外層 `<g transform="... scale(...)">` 累積縮放倍率，寫入 `overrideWidth / inheritedScale`，確保曾縮放烘焙的自訂圖塊視覺線粗與一般線段完全一致
 * - 支援從父層 `<g stroke="...">` 繼承顏色的子圖元，並嚴格略過 `stroke="transparent"` / `stroke="none"` 隱形命中區
 * - 略過 `<text>` / `<tspan>` 文字節點，避免意外替文字加上描邊
 */
export function applyStrokeWidthOverrideToSvg(svg: string, overrideWidth: number): string {
  if (!svg || !Number.isFinite(overrideWidth) || overrideWidth <= 0) return svg;

  interface OverrideFrame {
    tag: string;
    matrix: Matrix2D;
    inheritedStrokeVisible: boolean | null;
    inheritedSwScale: number | null;
  }

  const stack: OverrideFrame[] = [];
  const topFrame = (): OverrideFrame | null => (stack.length > 0 ? stack[stack.length - 1] : null);

  return svg.replace(
    SVG_TAG_WALK_RE,
    (full, closingSlash: string, rawTag: string, attrs: string, selfClose: string) => {
      const tag = rawTag.toLowerCase();

      if (closingSlash) {
        for (let idx = stack.length - 1; idx >= 0; idx -= 1) {
          if (stack[idx].tag === tag) {
            stack.length = idx;
            break;
          }
        }
        return full;
      }

      const parent = topFrame();
      const parentMatrix = parent ? parent.matrix : IDENTITY_MATRIX;
      const ownTransform = getTransformAttrValue(attrs);
      const totalMatrix = ownTransform
        ? multiplyMatrix(parentMatrix, parseSvgTransformToMatrix(ownTransform))
        : parentMatrix;
      const effectiveScale = getMatrixEffectiveScale(totalMatrix);
      const formattedWidth = String(Number((overrideWidth / effectiveScale).toFixed(3)));

      const strokeVal = getSvgAttrValue(attrs, 'stroke');
      const hasExplicitStroke = strokeVal !== null;
      const explicitVisibleStroke = hasExplicitStroke && !isIgnoredCssColor(strokeVal);
      const explicitHiddenStroke = hasExplicitStroke && isIgnoredCssColor(strokeVal);
      const hasSwAttr = /\bstroke-width\s*=|\bstroke-width\s*:/i.test(attrs);
      const parentStrokeVisible = parent ? parent.inheritedStrokeVisible : null;
      const parentSwScale = parent ? parent.inheritedSwScale : null;

      if (tag === 'g' || tag === 'svg' || tag === 'a') {
        const nextStrokeVisible = explicitVisibleStroke
          ? true
          : explicitHiddenStroke
            ? false
            : parentStrokeVisible;
        let nextAttrs = attrs;
        let nextSwScale = parentSwScale;

        if (tag === 'g' && (explicitVisibleStroke || (hasSwAttr && !explicitHiddenStroke))) {
          nextAttrs = setStrokeWidthOnAttrs(attrs, formattedWidth);
          nextSwScale = effectiveScale;
        }

        if (!selfClose) {
          stack.push({
            tag,
            matrix: totalMatrix,
            inheritedStrokeVisible: nextStrokeVisible,
            inheritedSwScale: nextSwScale,
          });
        }
        return `<${rawTag}${nextAttrs}${selfClose}>`;
      }

      if (tag === 'text' || tag === 'tspan') {
        return full;
      }

      if (explicitHiddenStroke) {
        return full;
      }

      const isInheritedVisible = !hasExplicitStroke && parentStrokeVisible === true;
      if (!explicitVisibleStroke && !isInheritedVisible) {
        return full;
      }

      // 若子圖元僅繼承父層 <g> 的 stroke 且未覆寫 stroke-width，且有效縮放與父層寫入線粗時相同，直接沿用父層線粗即可
      if (
        isInheritedVisible &&
        !hasSwAttr &&
        parentSwScale !== null &&
        Math.abs(effectiveScale - parentSwScale) < 1e-4
      ) {
        return full;
      }

      const nextAttrs = setStrokeWidthOnAttrs(attrs, formattedWidth);
      return `<${rawTag}${nextAttrs}${selfClose}>`;
    }
  );
}

/**
 * 依物件縮放倍率反向補償 SVG 內所有可見線條的 stroke-width（w / scale），
 * 使任何物件縮放（雙指捏合、浮動列縮放 % 等）都不會改變實際線寬，同時不影響畫布鏡頭縮放。
 */
export function applyStrokeWidthScaleCompensation(svg: string, scale: number): string {
  if (!svg || !Number.isFinite(scale) || scale <= 0 || Math.abs(scale - 1) < 1e-6) {
    return svg;
  }

  interface CompFrame {
    tag: string;
    inheritedStrokeVisible: boolean | null;
    inheritedHasSw: boolean;
  }

  const stack: CompFrame[] = [];
  const topFrame = (): CompFrame | null => (stack.length > 0 ? stack[stack.length - 1] : null);

  return svg.replace(
    SVG_TAG_WALK_RE,
    (full, closingSlash: string, rawTag: string, attrs: string, selfClose: string) => {
      const tag = rawTag.toLowerCase();

      if (closingSlash) {
        for (let idx = stack.length - 1; idx >= 0; idx -= 1) {
          if (stack[idx].tag === tag) {
            stack.length = idx;
            break;
          }
        }
        return full;
      }

      const parent = topFrame();
      const strokeVal = getSvgAttrValue(attrs, 'stroke');
      const hasExplicitStroke = strokeVal !== null;
      const explicitVisibleStroke = hasExplicitStroke && !isIgnoredCssColor(strokeVal);
      const explicitHiddenStroke = hasExplicitStroke && isIgnoredCssColor(strokeVal);
      const hasSwAttr = /\bstroke-width\s*=|\bstroke-width\s*:/i.test(attrs);
      const parentStrokeVisible = parent ? parent.inheritedStrokeVisible : null;
      const parentHasSw = parent ? parent.inheritedHasSw : false;

      if (tag === 'g' || tag === 'svg' || tag === 'a') {
        const nextStrokeVisible = explicitVisibleStroke
          ? true
          : explicitHiddenStroke
            ? false
            : parentStrokeVisible;
        let nextAttrs = attrs;
        let nextHasSw = parentHasSw;

        if (tag === 'g' && (explicitVisibleStroke || (hasSwAttr && !explicitHiddenStroke))) {
          nextAttrs = scaleStrokeWidthOnAttrs(attrs, scale, explicitVisibleStroke && !hasSwAttr);
          nextHasSw = true;
        }

        if (!selfClose) {
          stack.push({
            tag,
            inheritedStrokeVisible: nextStrokeVisible,
            inheritedHasSw: nextHasSw,
          });
        }
        return `<${rawTag}${nextAttrs}${selfClose}>`;
      }

      if (tag === 'text' || tag === 'tspan') {
        return full;
      }

      if (explicitHiddenStroke) {
        return full;
      }

      const isInheritedVisible = !hasExplicitStroke && parentStrokeVisible === true;
      if (!explicitVisibleStroke && !isInheritedVisible) {
        return full;
      }

      const addDefault = explicitVisibleStroke && !hasSwAttr && !parentHasSw;
      if (!hasSwAttr && !addDefault) {
        return full;
      }

      const nextAttrs = scaleStrokeWidthOnAttrs(attrs, scale, addDefault);
      return `<${rawTag}${nextAttrs}${selfClose}>`;
    }
  );
}

/**
 * 擷取 SVG 圖塊內所有可見物件的實際色彩（已正規化為 Hex），用於判定是否為「全紅 / 全藍 / 其他」。
 * - 忽略 transparent / none（隱形命中區）
 * - 忽略有框線幾何圖形上的白色遮罩填底（#ffffff）
 */
export function extractVisibleSvgColors(svg: string): string[] {
  if (!svg) return [];
  const colors: string[] = [];
  SVG_GRAPHIC_TAG_RE.lastIndex = 0;

  let match: RegExpExecArray | null;
  while ((match = SVG_GRAPHIC_TAG_RE.exec(svg)) !== null) {
    const tag = match[1].toLowerCase();
    const attrs = match[2];
    const isText = tag === 'text' || tag === 'tspan';

    const strokeVal = getSvgAttrValue(attrs, 'stroke');
    const fillVal = getSvgAttrValue(attrs, 'fill');

    const strokeHex = normalizeCssColorToHex(strokeVal);
    const fillHex = normalizeCssColorToHex(fillVal);

    if (strokeHex) {
      colors.push(strokeHex);
    }

    if (fillHex) {
      // 有框線幾何圖形上的純白底色視為遮罩底板，不計作物件顏色
      if (!isText && strokeHex && fillHex === '#ffffff') {
        continue;
      }
      colors.push(fillHex);
    } else if (isText && fillVal === null && !strokeHex) {
      // SVG <text> 未指定 fill 時預設為黑色
      colors.push('#000000');
    }
  }

  return colors;
}

/**
 * 依據圖塊內部所有可見物件的顏色集合判定其語意角色：
 * - 全部皆為紅色 → NEW（新設，唯一記入零件數量）
 * - 全部皆為藍色 → EXISTING（既設，不計零件數量）
 * - 其餘任何顏色或混合多色 → OTHER（其他，不計零件數量）
 */
export function getColorRoleFromColors(colors: string[]): ElementColorRole {
  if (colors.length === 0) return 'OTHER';
  const roles = colors.map((c) => classifyHexColor(c));
  if (roles.every((r) => r === 'NEW')) return 'NEW';
  if (roles.every((r) => r === 'EXISTING')) return 'EXISTING';
  return 'OTHER';
}

export function getUniformHexFromColors(colors: string[]): string | null {
  if (colors.length === 0) return null;
  const first = normalizeCssColorToHex(colors[0]);
  if (!first) return null;
  for (let i = 1; i < colors.length; i += 1) {
    if (normalizeCssColorToHex(colors[i]) !== first) return null;
  }
  return first;
}

export function getColorRoleMeta(role: ElementColorRole): {
  label: string;
  countInParts: boolean;
  hint: string;
} {
  if (role === 'NEW') {
    return {
      label: '新設',
      countInParts: true,
      hint: '全紅（新設）· 計入零件數量',
    };
  }
  if (role === 'EXISTING') {
    return {
      label: '既設',
      countInParts: false,
      hint: '藍色（既設）· 不計零件數量',
    };
  }
  return {
    label: '其他',
    countInParts: false,
    hint: '其他／多色 · 不計零件數量',
  };
}
