/**
 * 純 2D 仿射矩陣與可伸縮管段 SVG 幾何單軸拉伸工具：
 * - 以真實幾何座標沿管軸映射取代 `<g transform="scale(scaleFactor, 1)" class="pipe-axial-stretch">` 與 `vector-effect: non-scaling-stroke`
 * - 確保可伸縮管段在任何畫布縮放倍率（zoom）與出圖縮放（artworkScale）下，線粗都與一般物件、管件及手繪線段完全一致，且端點零漂移、圓頭端帽不變形
 */

/** SVG 2D 仿射矩陣 [a, b, c, d, e, f]：x' = a*x + c*y + e, y' = b*x + d*y + f */
export type Matrix2D = [number, number, number, number, number, number];

export const IDENTITY_MATRIX: Matrix2D = [1, 0, 0, 1, 0, 0];

export interface PipeAxialStretchParams {
  mx: number;
  my: number;
  ux: number;
  uy: number;
  scaleFactor: number;
}

function formatSvgNum(val: number): string {
  if (!Number.isFinite(val)) return '0';
  const rounded = Number(val.toFixed(3));
  return String(Object.is(rounded, -0) ? 0 : rounded);
}

export function multiplyMatrix(m1: Matrix2D, m2: Matrix2D): Matrix2D {
  const [a1, b1, c1, d1, e1, f1] = m1;
  const [a2, b2, c2, d2, e2, f2] = m2;
  return [
    a1 * a2 + c1 * b2,
    b1 * a2 + d1 * b2,
    a1 * c2 + c1 * d2,
    b1 * c2 + d1 * d2,
    a1 * e2 + c1 * f2 + e1,
    b1 * e2 + d1 * f2 + f1,
  ];
}

export function invertMatrix(m: Matrix2D): Matrix2D | null {
  const [a, b, c, d, e, f] = m;
  const det = a * d - b * c;
  if (!Number.isFinite(det) || Math.abs(det) < 1e-10) return null;
  const invDet = 1 / det;
  return [
    d * invDet,
    -b * invDet,
    -c * invDet,
    a * invDet,
    (c * f - d * e) * invDet,
    (b * e - a * f) * invDet,
  ];
}

export function applyMatrixToPoint(m: Matrix2D, x: number, y: number): { x: number; y: number } {
  return {
    x: m[0] * x + m[2] * y + m[4],
    y: m[1] * x + m[3] * y + m[5],
  };
}

/** 解析 SVG transform 字串為單一 2D 仿射矩陣 */
export function parseSvgTransformToMatrix(transformAttr: string | null | undefined): Matrix2D {
  if (!transformAttr || !transformAttr.trim()) return IDENTITY_MATRIX;
  let mat: Matrix2D = IDENTITY_MATRIX;
  const opRe = /([a-zA-Z]+)\s*\(([^)]*)\)/g;
  let match: RegExpExecArray | null;
  while ((match = opRe.exec(transformAttr)) !== null) {
    const fn = match[1].toLowerCase();
    const nums = (match[2].match(/[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi) || []).map(Number);
    if (nums.some((n) => !Number.isFinite(n))) continue;

    let step: Matrix2D | null = null;
    if (fn === 'translate' && nums.length >= 1) {
      step = [1, 0, 0, 1, nums[0], nums[1] ?? 0];
    } else if (fn === 'scale' && nums.length >= 1) {
      const sx = nums[0];
      const sy = nums.length >= 2 ? nums[1] : sx;
      step = [sx, 0, 0, sy, 0, 0];
    } else if (fn === 'rotate' && nums.length >= 1) {
      const rad = (nums[0] * Math.PI) / 180;
      const cos = Math.cos(rad);
      const sin = Math.sin(rad);
      if (nums.length >= 3) {
        const cx = nums[1];
        const cy = nums[2];
        step = multiplyMatrix(
          [1, 0, 0, 1, cx, cy],
          multiplyMatrix([cos, sin, -sin, cos, 0, 0], [1, 0, 0, 1, -cx, -cy])
        );
      } else {
        step = [cos, sin, -sin, cos, 0, 0];
      }
    } else if (fn === 'skewx' && nums.length >= 1) {
      step = [1, 0, Math.tan((nums[0] * Math.PI) / 180), 1, 0, 0];
    } else if (fn === 'skewy' && nums.length >= 1) {
      step = [1, Math.tan((nums[0] * Math.PI) / 180), 0, 1, 0, 0];
    } else if (fn === 'matrix' && nums.length >= 6) {
      step = [nums[0], nums[1], nums[2], nums[3], nums[4], nums[5]];
    }

    if (step) {
      mat = multiplyMatrix(mat, step);
    }
  }
  return mat;
}

/** 計算 2D 矩陣的有效線寬縮放倍率（對等比例縮放／旋轉／鏡射精準回傳 |s|） */
export function getMatrixEffectiveScale(m: Matrix2D): number {
  const sx = Math.hypot(m[0], m[1]);
  const sy = Math.hypot(m[2], m[3]);
  const eff = Math.sqrt(sx * sy);
  return Number.isFinite(eff) && eff > 1e-6 ? eff : 1;
}

/** 建立沿指定管軸 (ux, uy) 以中心 (mx, my) 進行單軸伸縮的 2D 仿射矩陣 */
export function buildAxialStretchMatrix(params: PipeAxialStretchParams): Matrix2D {
  const { mx, my, ux, uy, scaleFactor } = params;
  const k = scaleFactor - 1;
  const projMid = mx * ux + my * uy;
  return [
    1 + k * ux * ux,
    k * ux * uy,
    k * ux * uy,
    1 + k * uy * uy,
    -k * projMid * ux,
    -k * projMid * uy,
  ];
}

function getRawAttr(attrs: string, name: string): string | null {
  const re = new RegExp(`(?<![\\w-])${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i');
  const m = re.exec(attrs);
  return m ? (m[1] ?? m[2] ?? '') : null;
}

function setRawAttr(attrs: string, name: string, value: string): string {
  const re = new RegExp(`((?<![\\w-])${name}\\s*=\\s*)(?:"[^"]*"|'[^']*')`, 'i');
  if (re.test(attrs)) {
    return attrs.replace(re, `$1"${value}"`);
  }
  const spacer = attrs.length > 0 && !/\s$/.test(attrs) ? ' ' : '';
  return `${attrs}${spacer}${name}="${value}"`;
}

function removeRawAttr(attrs: string, name: string): string {
  const re = new RegExp(`\\s*(?<![\\w-])${name}\\s*=\\s*(?:"[^"]*"|'[^']*')`, 'gi');
  return attrs.replace(re, '');
}

function transformArcParams(
  rx: number,
  ry: number,
  phiDeg: number,
  sweep: number,
  m: Matrix2D
): { rx: number; ry: number; phiDeg: number; sweep: number } {
  const absRx = Math.abs(rx);
  const absRy = Math.abs(ry);
  const rad = (phiDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const ux = absRx * cos;
  const uy = absRx * sin;
  const vx = -absRy * sin;
  const vy = absRy * cos;

  const u2x = m[0] * ux + m[2] * uy;
  const u2y = m[1] * ux + m[3] * uy;
  const v2x = m[0] * vx + m[2] * vy;
  const v2y = m[1] * vx + m[3] * vy;

  const g11 = u2x * u2x + v2x * v2x;
  const g12 = u2x * u2y + v2x * v2y;
  const g22 = u2y * u2y + v2y * v2y;

  const tr = g11 + g22;
  const diff = g11 - g22;
  const disc = Math.hypot(diff, 2 * g12);
  const nextRx = Math.sqrt(Math.max(0, (tr + disc) / 2));
  const nextRy = Math.sqrt(Math.max(0, (tr - disc) / 2));
  const nextPhi = (0.5 * Math.atan2(2 * g12, diff) * 180) / Math.PI;
  const det = m[0] * m[3] - m[1] * m[2];
  const nextSweep = det < 0 ? (sweep ? 0 : 1) : sweep;

  return { rx: nextRx, ry: nextRy, phiDeg: nextPhi, sweep: nextSweep };
}

/** 讀取 SVG path d 字串中的數字或單字元弧線旗標（支援無空白黏連寫法如 A10 10 0 0120 20） */
function transformPathD(d: string, m: Matrix2D): string {
  const len = d.length;
  let i = 0;

  const skipSep = () => {
    while (i < len && (d[i] === ' ' || d[i] === '\t' || d[i] === '\n' || d[i] === '\r' || d[i] === ',')) {
      i += 1;
    }
  };

  const isCommandChar = (ch: string) => /[a-zA-Z]/.test(ch);

  const readNumber = (): number | null => {
    skipSep();
    if (i >= len) return null;
    const sub = d.slice(i);
    const match = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?/i.exec(sub);
    if (!match) return null;
    i += match[0].length;
    const num = Number(match[0]);
    return Number.isFinite(num) ? num : null;
  };

  const readFlag = (): number | null => {
    skipSep();
    if (i >= len) return null;
    const ch = d[i];
    if (ch === '0' || ch === '1') {
      i += 1;
      return ch === '1' ? 1 : 0;
    }
    return null;
  };

  const out: string[] = [];
  let cmd = '';
  let curX = 0;
  let curY = 0;
  let subX = 0;
  let subY = 0;

  while (i < len) {
    skipSep();
    if (i >= len) break;
    if (isCommandChar(d[i])) {
      cmd = d[i];
      i += 1;
    } else if (!cmd) {
      break;
    }

    const upper = cmd.toUpperCase();
    const isRel = cmd !== upper;

    if (upper === 'Z') {
      out.push('Z');
      curX = subX;
      curY = subY;
      cmd = '';
      continue;
    }

    if (upper === 'M' || upper === 'L' || upper === 'T') {
      const x = readNumber();
      const y = readNumber();
      if (x === null || y === null) break;
      const ax = isRel ? curX + x : x;
      const ay = isRel ? curY + y : y;
      const pt = applyMatrixToPoint(m, ax, ay);
      out.push(`${upper} ${formatSvgNum(pt.x)} ${formatSvgNum(pt.y)}`);
      curX = ax;
      curY = ay;
      if (upper === 'M') {
        subX = ax;
        subY = ay;
        cmd = isRel ? 'l' : 'L';
      }
      continue;
    }

    if (upper === 'H') {
      const x = readNumber();
      if (x === null) break;
      const ax = isRel ? curX + x : x;
      const pt = applyMatrixToPoint(m, ax, curY);
      out.push(`L ${formatSvgNum(pt.x)} ${formatSvgNum(pt.y)}`);
      curX = ax;
      continue;
    }

    if (upper === 'V') {
      const y = readNumber();
      if (y === null) break;
      const ay = isRel ? curY + y : y;
      const pt = applyMatrixToPoint(m, curX, ay);
      out.push(`L ${formatSvgNum(pt.x)} ${formatSvgNum(pt.y)}`);
      curY = ay;
      continue;
    }

    if (upper === 'Q' || upper === 'S') {
      const x1 = readNumber();
      const y1 = readNumber();
      const x = readNumber();
      const y = readNumber();
      if (x1 === null || y1 === null || x === null || y === null) break;
      const ax1 = isRel ? curX + x1 : x1;
      const ay1 = isRel ? curY + y1 : y1;
      const ax = isRel ? curX + x : x;
      const ay = isRel ? curY + y : y;
      const p1 = applyMatrixToPoint(m, ax1, ay1);
      const p = applyMatrixToPoint(m, ax, ay);
      out.push(
        `${upper} ${formatSvgNum(p1.x)} ${formatSvgNum(p1.y)} ${formatSvgNum(p.x)} ${formatSvgNum(p.y)}`
      );
      curX = ax;
      curY = ay;
      continue;
    }

    if (upper === 'C') {
      const x1 = readNumber();
      const y1 = readNumber();
      const x2 = readNumber();
      const y2 = readNumber();
      const x = readNumber();
      const y = readNumber();
      if (x1 === null || y1 === null || x2 === null || y2 === null || x === null || y === null) break;
      const ax1 = isRel ? curX + x1 : x1;
      const ay1 = isRel ? curY + y1 : y1;
      const ax2 = isRel ? curX + x2 : x2;
      const ay2 = isRel ? curY + y2 : y2;
      const ax = isRel ? curX + x : x;
      const ay = isRel ? curY + y : y;
      const p1 = applyMatrixToPoint(m, ax1, ay1);
      const p2 = applyMatrixToPoint(m, ax2, ay2);
      const p = applyMatrixToPoint(m, ax, ay);
      out.push(
        `C ${formatSvgNum(p1.x)} ${formatSvgNum(p1.y)} ${formatSvgNum(p2.x)} ${formatSvgNum(p2.y)} ${formatSvgNum(p.x)} ${formatSvgNum(p.y)}`
      );
      curX = ax;
      curY = ay;
      continue;
    }

    if (upper === 'A') {
      const rx = readNumber();
      const ry = readNumber();
      const rot = readNumber();
      const largeArc = readFlag();
      const sweep = readFlag();
      const x = readNumber();
      const y = readNumber();
      if (
        rx === null ||
        ry === null ||
        rot === null ||
        largeArc === null ||
        sweep === null ||
        x === null ||
        y === null
      ) {
        break;
      }
      const ax = isRel ? curX + x : x;
      const ay = isRel ? curY + y : y;
      const p = applyMatrixToPoint(m, ax, ay);
      if (Math.abs(rx) < 1e-6 || Math.abs(ry) < 1e-6) {
        out.push(`L ${formatSvgNum(p.x)} ${formatSvgNum(p.y)}`);
      } else {
        const arc = transformArcParams(rx, ry, rot, sweep, m);
        out.push(
          `A ${formatSvgNum(arc.rx)} ${formatSvgNum(arc.ry)} ${formatSvgNum(arc.phiDeg)} ${largeArc} ${arc.sweep} ${formatSvgNum(p.x)} ${formatSvgNum(p.y)}`
        );
      }
      curX = ax;
      curY = ay;
      continue;
    }

    // 未知指令安全跳出，回傳原字串避免破壞 path
    return d;
  }

  return out.length > 0 ? out.join(' ') : d;
}

function transformPointsAttr(pointsStr: string, m: Matrix2D): string {
  const nums = (pointsStr.match(/[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi) || []).map(Number);
  if (nums.length < 2) return pointsStr;
  const pairs: string[] = [];
  for (let idx = 0; idx + 1 < nums.length; idx += 2) {
    const pt = applyMatrixToPoint(m, nums[idx], nums[idx + 1]);
    pairs.push(`${formatSvgNum(pt.x)},${formatSvgNum(pt.y)}`);
  }
  return pairs.join(' ');
}

const SVG_TAG_TOKEN_RE = /<(\/?)([a-zA-Z][\w:-]*)([^>]*?)(\/?)>/g;

/**
 * 將可伸縮管段 SVG 內所有幾何圖元的座標直接沿管軸映射為目標長度，
 * 不使用 `<g transform="scale(scaleFactor, 1)">` 或 `vector-effect: non-scaling-stroke`，
 * 確保在任何畫布縮放與 PDF／PNG／SVG 出圖中，線粗與其他物件、線段完全一致。
 */
export function applyPipeAxialStretchToSvg(svg: string, params: PipeAxialStretchParams): string {
  if (
    !svg ||
    !Number.isFinite(params.scaleFactor) ||
    params.scaleFactor <= 0 ||
    Math.abs(params.scaleFactor - 1) < 1e-5
  ) {
    return svg;
  }

  const stretchMat = buildAxialStretchMatrix(params);
  const matrixStack: Array<{ tag: string; matrix: Matrix2D }> = [];
  const currentMatrix = () =>
    matrixStack.length > 0 ? matrixStack[matrixStack.length - 1].matrix : IDENTITY_MATRIX;

  return svg.replace(
    SVG_TAG_TOKEN_RE,
    (full, closingSlash: string, rawTag: string, attrs: string, selfClose: string) => {
      const tag = rawTag.toLowerCase();

      if (closingSlash) {
        for (let idx = matrixStack.length - 1; idx >= 0; idx -= 1) {
          if (matrixStack[idx].tag === tag) {
            matrixStack.length = idx;
            break;
          }
        }
        return full;
      }

      const ownTransform = getRawAttr(attrs, 'transform');
      const ownMatrix = ownTransform ? parseSvgTransformToMatrix(ownTransform) : IDENTITY_MATRIX;
      const totalMatrix = ownTransform
        ? multiplyMatrix(currentMatrix(), ownMatrix)
        : currentMatrix();

      if (!selfClose && (tag === 'g' || tag === 'svg' || tag === 'a')) {
        matrixStack.push({ tag, matrix: totalMatrix });
        return full;
      }

      const invTotal = invertMatrix(totalMatrix);
      if (!invTotal) return full;
      const elemTransform = multiplyMatrix(invTotal, multiplyMatrix(stretchMat, totalMatrix));

      if (tag === 'line') {
        const x1 = Number(getRawAttr(attrs, 'x1') ?? '0');
        const y1 = Number(getRawAttr(attrs, 'y1') ?? '0');
        const x2 = Number(getRawAttr(attrs, 'x2') ?? '0');
        const y2 = Number(getRawAttr(attrs, 'y2') ?? '0');
        if (![x1, y1, x2, y2].every(Number.isFinite)) return full;
        const p1 = applyMatrixToPoint(elemTransform, x1, y1);
        const p2 = applyMatrixToPoint(elemTransform, x2, y2);
        let nextAttrs = setRawAttr(attrs, 'x1', formatSvgNum(p1.x));
        nextAttrs = setRawAttr(nextAttrs, 'y1', formatSvgNum(p1.y));
        nextAttrs = setRawAttr(nextAttrs, 'x2', formatSvgNum(p2.x));
        nextAttrs = setRawAttr(nextAttrs, 'y2', formatSvgNum(p2.y));
        return `<${rawTag}${nextAttrs}${selfClose}>`;
      }

      if (tag === 'polyline' || tag === 'polygon') {
        const rawPoints = getRawAttr(attrs, 'points');
        if (!rawPoints) return full;
        const nextAttrs = setRawAttr(attrs, 'points', transformPointsAttr(rawPoints, elemTransform));
        return `<${rawTag}${nextAttrs}${selfClose}>`;
      }

      if (tag === 'path') {
        const rawD = getRawAttr(attrs, 'd');
        if (!rawD) return full;
        const nextAttrs = setRawAttr(attrs, 'd', transformPathD(rawD, elemTransform));
        return `<${rawTag}${nextAttrs}${selfClose}>`;
      }

      if (tag === 'rect') {
        const x = Number(getRawAttr(attrs, 'x') ?? '0');
        const y = Number(getRawAttr(attrs, 'y') ?? '0');
        const w = Number(getRawAttr(attrs, 'width') ?? '0');
        const h = Number(getRawAttr(attrs, 'height') ?? '0');
        if (![x, y, w, h].every(Number.isFinite)) return full;
        const isAxisAligned = Math.abs(elemTransform[1]) < 1e-6 && Math.abs(elemTransform[2]) < 1e-6;
        if (isAxisAligned) {
          const p1 = applyMatrixToPoint(elemTransform, x, y);
          const p2 = applyMatrixToPoint(elemTransform, x + w, y + h);
          let nextAttrs = setRawAttr(attrs, 'x', formatSvgNum(Math.min(p1.x, p2.x)));
          nextAttrs = setRawAttr(nextAttrs, 'y', formatSvgNum(Math.min(p1.y, p2.y)));
          nextAttrs = setRawAttr(nextAttrs, 'width', formatSvgNum(Math.abs(p2.x - p1.x)));
          nextAttrs = setRawAttr(nextAttrs, 'height', formatSvgNum(Math.abs(p2.y - p1.y)));
          const rxRaw = getRawAttr(attrs, 'rx');
          if (rxRaw !== null && Number.isFinite(Number(rxRaw))) {
            nextAttrs = setRawAttr(nextAttrs, 'rx', formatSvgNum(Number(rxRaw) * Math.abs(elemTransform[0])));
          }
          const ryRaw = getRawAttr(attrs, 'ry');
          if (ryRaw !== null && Number.isFinite(Number(ryRaw))) {
            nextAttrs = setRawAttr(nextAttrs, 'ry', formatSvgNum(Number(ryRaw) * Math.abs(elemTransform[3])));
          }
          return `<${rawTag}${nextAttrs}${selfClose}>`;
        }
        const c1 = applyMatrixToPoint(elemTransform, x, y);
        const c2 = applyMatrixToPoint(elemTransform, x + w, y);
        const c3 = applyMatrixToPoint(elemTransform, x + w, y + h);
        const c4 = applyMatrixToPoint(elemTransform, x, y + h);
        const pts = [c1, c2, c3, c4].map((p) => `${formatSvgNum(p.x)},${formatSvgNum(p.y)}`).join(' ');
        let nextAttrs = removeRawAttr(attrs, 'x');
        nextAttrs = removeRawAttr(nextAttrs, 'y');
        nextAttrs = removeRawAttr(nextAttrs, 'width');
        nextAttrs = removeRawAttr(nextAttrs, 'height');
        nextAttrs = removeRawAttr(nextAttrs, 'rx');
        nextAttrs = removeRawAttr(nextAttrs, 'ry');
        nextAttrs = setRawAttr(nextAttrs, 'points', pts);
        return `<polygon${nextAttrs}${selfClose}>`;
      }

      if (tag === 'circle' || tag === 'ellipse') {
        const cx = Number(getRawAttr(attrs, 'cx') ?? '0');
        const cy = Number(getRawAttr(attrs, 'cy') ?? '0');
        if (!Number.isFinite(cx) || !Number.isFinite(cy)) return full;
        const center = applyMatrixToPoint(elemTransform, cx, cy);
        let nextAttrs = setRawAttr(attrs, 'cx', formatSvgNum(center.x));
        nextAttrs = setRawAttr(nextAttrs, 'cy', formatSvgNum(center.y));
        return `<${rawTag}${nextAttrs}${selfClose}>`;
      }

      if (tag === 'text') {
        const xRaw = getRawAttr(attrs, 'x');
        const yRaw = getRawAttr(attrs, 'y');
        if (xRaw !== null || yRaw !== null) {
          const x = Number(xRaw ?? '0');
          const y = Number(yRaw ?? '0');
          if (Number.isFinite(x) && Number.isFinite(y)) {
            const pt = applyMatrixToPoint(elemTransform, x, y);
            let nextAttrs = setRawAttr(attrs, 'x', formatSvgNum(pt.x));
            nextAttrs = setRawAttr(nextAttrs, 'y', formatSvgNum(pt.y));
            return `<${rawTag}${nextAttrs}${selfClose}>`;
          }
        }
        return full;
      }

      return full;
    }
  );
}
