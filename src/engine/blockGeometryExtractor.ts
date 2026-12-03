import { getBlockSvgContent } from '../data/blocks';
import type { BlockDef, ScaleContext } from '../types/block';
import type { Point } from '../types/element';
import { localToWorld } from './geometry';
import { getPolygonElementDimensions, getPolygonLocalVertices } from './polygon';

export interface BlockGeometrySnapPoint {
  x: number;
  y: number;
  kind: 'endpoint' | 'midpoint';
}

interface SvgMatrix2D {
  a: number;
  b: number;
  c: number;
  d: number;
  e: number;
  f: number;
}

const IDENTITY_MATRIX: SvgMatrix2D = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };

function multiplyMatrix(m1: SvgMatrix2D, m2: SvgMatrix2D): SvgMatrix2D {
  return {
    a: m1.a * m2.a + m1.c * m2.b,
    b: m1.b * m2.a + m1.d * m2.b,
    c: m1.a * m2.c + m1.c * m2.d,
    d: m1.b * m2.c + m1.d * m2.d,
    e: m1.a * m2.e + m1.c * m2.f + m1.e,
    f: m1.b * m2.e + m1.d * m2.f + m1.f,
  };
}

function applyMatrix(m: SvgMatrix2D, pt: Point): Point {
  return {
    x: m.a * pt.x + m.c * pt.y + m.e,
    y: m.b * pt.x + m.d * pt.y + m.f,
  };
}

function parseSvgTransformToMatrix(attr: string | null): SvgMatrix2D {
  if (!attr || !attr.trim()) return IDENTITY_MATRIX;
  let result = IDENTITY_MATRIX;
  const regex = /(translate|rotate|scale|matrix)\s*\(([^)]*)\)/gi;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(attr)) !== null) {
    const fn = match[1].toLowerCase();
    const nums = match[2]
      .trim()
      .split(/[\s,]+/)
      .map(Number)
      .filter((n) => Number.isFinite(n));
    let cur: SvgMatrix2D = IDENTITY_MATRIX;
    if (fn === 'translate' && nums.length >= 1) {
      cur = { a: 1, b: 0, c: 0, d: 1, e: nums[0], f: nums[1] ?? 0 };
    } else if (fn === 'scale' && nums.length >= 1) {
      const sx = nums[0];
      const sy = nums[1] ?? sx;
      cur = { a: sx, b: 0, c: 0, d: sy, e: 0, f: 0 };
    } else if (fn === 'rotate' && nums.length >= 1) {
      const rad = (nums[0] * Math.PI) / 180;
      const cos = Math.cos(rad);
      const sin = Math.sin(rad);
      if (nums.length >= 3) {
        const cx = nums[1];
        const cy = nums[2];
        const t1: SvgMatrix2D = { a: 1, b: 0, c: 0, d: 1, e: cx, f: cy };
        const r: SvgMatrix2D = { a: cos, b: sin, c: -sin, d: cos, e: 0, f: 0 };
        const t2: SvgMatrix2D = { a: 1, b: 0, c: 0, d: 1, e: -cx, f: -cy };
        cur = multiplyMatrix(multiplyMatrix(t1, r), t2);
      } else {
        cur = { a: cos, b: sin, c: -sin, d: cos, e: 0, f: 0 };
      }
    } else if (fn === 'matrix' && nums.length >= 6) {
      cur = { a: nums[0], b: nums[1], c: nums[2], d: nums[3], e: nums[4], f: nums[5] };
    }
    result = multiplyMatrix(result, cur);
  }
  return result;
}

function isInvisibleElement(node: Element): boolean {
  const stroke = (node.getAttribute('stroke') || '').trim().toLowerCase();
  const fill = (node.getAttribute('fill') || '').trim().toLowerCase();
  const strokeTransparent = stroke === 'transparent' || stroke === 'none' || stroke === '';
  const fillTransparent = fill === 'transparent' || fill === 'none' || fill === '';
  if (stroke === 'transparent' && fillTransparent) return true;
  if (strokeTransparent && fill === 'transparent') return true;
  // 常見隱形點擊熱區：<rect ... fill="transparent" /> 或 <line ... stroke="transparent" />
  if (node.tagName.toLowerCase() === 'line' && strokeTransparent) return true;
  if (node.tagName.toLowerCase() === 'rect' && strokeTransparent && fillTransparent) return true;
  return false;
}

function parsePathDataPoints(d: string, m: SvgMatrix2D, out: BlockGeometrySnapPoint[]): void {
  const tokens = d.match(/[a-zA-Z]|[-+]?(?:\d*\.\d+|\d+)(?:[eE][-+]?\d+)?/g);
  if (!tokens) return;

  let i = 0;
  let cmd = '';
  let curX = 0;
  let curY = 0;
  let startX = 0;
  let startY = 0;

  const nextNum = (): number => {
    const val = Number(tokens[i++]);
    return Number.isFinite(val) ? val : 0;
  };
  const isNumberToken = (tok: string | undefined): boolean =>
    Boolean(tok && /^[-+.\d]/.test(tok));

  const addSeg = (x1: number, y1: number, x2: number, y2: number) => {
    const p1 = applyMatrix(m, { x: x1, y: y1 });
    const p2 = applyMatrix(m, { x: x2, y: y2 });
    out.push({ x: p1.x, y: p1.y, kind: 'endpoint' });
    out.push({ x: p2.x, y: p2.y, kind: 'endpoint' });
    if (Math.hypot(p2.x - p1.x, p2.y - p1.y) >= 2) {
      out.push({ x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2, kind: 'midpoint' });
    }
  };

  while (i < tokens.length) {
    const tok = tokens[i];
    if (/^[a-zA-Z]$/.test(tok)) {
      cmd = tok;
      i += 1;
    } else if (!cmd) {
      i += 1;
      continue;
    }

    switch (cmd) {
      case 'M':
      case 'm': {
        const isRel = cmd === 'm';
        const nx = (isRel ? curX : 0) + nextNum();
        const ny = (isRel ? curY : 0) + nextNum();
        curX = nx;
        curY = ny;
        startX = nx;
        startY = ny;
        const p = applyMatrix(m, { x: curX, y: curY });
        out.push({ x: p.x, y: p.y, kind: 'endpoint' });
        cmd = isRel ? 'l' : 'L';
        break;
      }
      case 'L':
      case 'l': {
        const isRel = cmd === 'l';
        const nx = (isRel ? curX : 0) + nextNum();
        const ny = (isRel ? curY : 0) + nextNum();
        addSeg(curX, curY, nx, ny);
        curX = nx;
        curY = ny;
        break;
      }
      case 'H':
      case 'h': {
        const isRel = cmd === 'h';
        const nx = (isRel ? curX : 0) + nextNum();
        addSeg(curX, curY, nx, curY);
        curX = nx;
        break;
      }
      case 'V':
      case 'v': {
        const isRel = cmd === 'v';
        const ny = (isRel ? curY : 0) + nextNum();
        addSeg(curX, curY, curX, ny);
        curY = ny;
        break;
      }
      case 'Q':
      case 'q': {
        const isRel = cmd === 'q';
        const cx = (isRel ? curX : 0) + nextNum();
        const cy = (isRel ? curY : 0) + nextNum();
        const nx = (isRel ? curX : 0) + nextNum();
        const ny = (isRel ? curY : 0) + nextNum();
        const p1 = applyMatrix(m, { x: curX, y: curY });
        const p2 = applyMatrix(m, { x: nx, y: ny });
        const pm = applyMatrix(m, {
          x: 0.25 * curX + 0.5 * cx + 0.25 * nx,
          y: 0.25 * curY + 0.5 * cy + 0.25 * ny,
        });
        out.push({ x: p1.x, y: p1.y, kind: 'endpoint' });
        out.push({ x: p2.x, y: p2.y, kind: 'endpoint' });
        out.push({ x: pm.x, y: pm.y, kind: 'midpoint' });
        curX = nx;
        curY = ny;
        break;
      }
      case 'C':
      case 'c': {
        const isRel = cmd === 'c';
        const c1x = (isRel ? curX : 0) + nextNum();
        const c1y = (isRel ? curY : 0) + nextNum();
        const c2x = (isRel ? curX : 0) + nextNum();
        const c2y = (isRel ? curY : 0) + nextNum();
        const nx = (isRel ? curX : 0) + nextNum();
        const ny = (isRel ? curY : 0) + nextNum();
        const p1 = applyMatrix(m, { x: curX, y: curY });
        const p2 = applyMatrix(m, { x: nx, y: ny });
        const pm = applyMatrix(m, {
          x: 0.125 * curX + 0.375 * c1x + 0.375 * c2x + 0.125 * nx,
          y: 0.125 * curY + 0.375 * c1y + 0.375 * c2y + 0.125 * ny,
        });
        out.push({ x: p1.x, y: p1.y, kind: 'endpoint' });
        out.push({ x: p2.x, y: p2.y, kind: 'endpoint' });
        out.push({ x: pm.x, y: pm.y, kind: 'midpoint' });
        curX = nx;
        curY = ny;
        break;
      }
      case 'A':
      case 'a': {
        const isRel = cmd === 'a';
        // rx ry x-axis-rotation large-arc-flag sweep-flag x y
        nextNum();
        nextNum();
        nextNum();
        nextNum();
        nextNum();
        const nx = (isRel ? curX : 0) + nextNum();
        const ny = (isRel ? curY : 0) + nextNum();
        addSeg(curX, curY, nx, ny);
        curX = nx;
        curY = ny;
        break;
      }
      case 'Z':
      case 'z': {
        if (Math.hypot(startX - curX, startY - curY) >= 0.5) {
          addSeg(curX, curY, startX, startY);
        }
        curX = startX;
        curY = startY;
        cmd = '';
        break;
      }
      default: {
        // 忽略未知指令的殘餘數字
        while (i < tokens.length && isNumberToken(tokens[i])) i += 1;
        cmd = '';
        break;
      }
    }
  }
}

function extractPointsFromSvgMarkup(svgMarkup: string): BlockGeometrySnapPoint[] {
  if (!svgMarkup.trim()) return [];
  const raw: BlockGeometrySnapPoint[] = [];

  if (typeof DOMParser !== 'undefined') {
    try {
      const doc = new DOMParser().parseFromString(
        `<svg xmlns="http://www.w3.org/2000/svg">${svgMarkup}</svg>`,
        'image/svg+xml'
      );

      const walk = (node: Element, parentMat: SvgMatrix2D) => {
        const localMat = parseSvgTransformToMatrix(node.getAttribute('transform'));
        const curMat = multiplyMatrix(parentMat, localMat);
        const tag = node.tagName.toLowerCase();

        if (isInvisibleElement(node)) return;

        if (tag === 'line') {
          const x1 = Number(node.getAttribute('x1') ?? '0');
          const y1 = Number(node.getAttribute('y1') ?? '0');
          const x2 = Number(node.getAttribute('x2') ?? '0');
          const y2 = Number(node.getAttribute('y2') ?? '0');
          const p1 = applyMatrix(curMat, { x: x1, y: y1 });
          const p2 = applyMatrix(curMat, { x: x2, y: y2 });
          raw.push({ x: p1.x, y: p1.y, kind: 'endpoint' });
          raw.push({ x: p2.x, y: p2.y, kind: 'endpoint' });
          if (Math.hypot(p2.x - p1.x, p2.y - p1.y) >= 2) {
            raw.push({ x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2, kind: 'midpoint' });
          }
          return;
        }

        if (tag === 'polyline' || tag === 'polygon') {
          const ptsAttr = (node.getAttribute('points') || '').trim();
          const nums = ptsAttr
            .split(/[\s,]+/)
            .map(Number)
            .filter((n) => Number.isFinite(n));
          const pts: Point[] = [];
          for (let i = 0; i + 1 < nums.length; i += 2) {
            pts.push(applyMatrix(curMat, { x: nums[i], y: nums[i + 1] }));
          }
          for (let i = 0; i < pts.length; i += 1) {
            raw.push({ x: pts[i].x, y: pts[i].y, kind: 'endpoint' });
            const next = pts[i + 1] ?? (tag === 'polygon' ? pts[0] : undefined);
            if (next && Math.hypot(next.x - pts[i].x, next.y - pts[i].y) >= 2) {
              raw.push({
                x: (pts[i].x + next.x) / 2,
                y: (pts[i].y + next.y) / 2,
                kind: 'midpoint',
              });
            }
          }
          return;
        }

        if (tag === 'rect') {
          const x = Number(node.getAttribute('x') ?? '0');
          const y = Number(node.getAttribute('y') ?? '0');
          const w = Number(node.getAttribute('width') ?? '0');
          const h = Number(node.getAttribute('height') ?? '0');
          if (w > 0 && h > 0) {
            const corners = [
              applyMatrix(curMat, { x, y }),
              applyMatrix(curMat, { x: x + w, y }),
              applyMatrix(curMat, { x: x + w, y: y + h }),
              applyMatrix(curMat, { x, y: y + h }),
            ];
            for (let i = 0; i < 4; i += 1) {
              const a = corners[i];
              const b = corners[(i + 1) % 4];
              raw.push({ x: a.x, y: a.y, kind: 'endpoint' });
              raw.push({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, kind: 'midpoint' });
            }
            const center = applyMatrix(curMat, { x: x + w / 2, y: y + h / 2 });
            raw.push({ x: center.x, y: center.y, kind: 'midpoint' });
          }
          return;
        }

        if (tag === 'circle' || tag === 'ellipse') {
          const cx = Number(node.getAttribute('cx') ?? '0');
          const cy = Number(node.getAttribute('cy') ?? '0');
          const rx = Number(node.getAttribute(tag === 'circle' ? 'r' : 'rx') ?? '0');
          const ry = Number(node.getAttribute(tag === 'circle' ? 'r' : 'ry') ?? '0');
          if (rx > 0 && ry > 0) {
            const center = applyMatrix(curMat, { x: cx, y: cy });
            raw.push({ x: center.x, y: center.y, kind: 'midpoint' });
            const cardinals = [
              { x: cx + rx, y: cy },
              { x: cx - rx, y: cy },
              { x: cx, y: cy + ry },
              { x: cx, y: cy - ry },
            ];
            for (const c of cardinals) {
              const pt = applyMatrix(curMat, c);
              raw.push({ x: pt.x, y: pt.y, kind: 'endpoint' });
            }
          }
          return;
        }

        if (tag === 'path') {
          const d = node.getAttribute('d') || '';
          if (d) parsePathDataPoints(d, curMat, raw);
          return;
        }

        for (const child of Array.from(node.children)) {
          walk(child, curMat);
        }
      };

      walk(doc.documentElement, IDENTITY_MATRIX);
    } catch {
      // fallback below
    }
  }

  return raw;
}

/**
 * 僅供「設定接續點編輯視窗（方案 A + 方案 B）」使用：
 * 提取圖塊內部所有向量線段的幾何端點（Endpoint）與中點（Midpoint），
 * 關閉視窗後即不再使用，絕不干擾畫布正常繪圖／貼圖操作。
 */
export function extractBlockEditorGeometryPoints(
  def: BlockDef,
  scaleCtx: ScaleContext = { scaleCm: 1, scaleM: 1 }
): BlockGeometrySnapPoint[] {
  const raw: BlockGeometrySnapPoint[] = [];

  if (def.isCustom && Array.isArray(def.sourceElements) && def.sourceElements.length > 0) {
    for (const el of def.sourceElements) {
      if (el.defId === 'draw_line') {
        const p1 = localToWorld(el, el.x1 ?? -40, el.y1 ?? 0);
        const p2 = localToWorld(el, el.x2 ?? 40, el.y2 ?? 0);
        raw.push({ x: p1.x, y: p1.y, kind: 'endpoint' });
        raw.push({ x: p2.x, y: p2.y, kind: 'endpoint' });
        raw.push({ x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2, kind: 'midpoint' });
      } else if (el.defId === 'draw_curve') {
        const p1 = localToWorld(el, el.x1 ?? -40, el.y1 ?? 0);
        const p2 = localToWorld(el, el.x2 ?? 40, el.y2 ?? 0);
        const ctrl = localToWorld(el, el.cx ?? 0, el.cy ?? -28);
        raw.push({ x: p1.x, y: p1.y, kind: 'endpoint' });
        raw.push({ x: p2.x, y: p2.y, kind: 'endpoint' });
        raw.push({
          x: 0.25 * p1.x + 0.5 * ctrl.x + 0.25 * p2.x,
          y: 0.25 * p1.y + 0.5 * ctrl.y + 0.25 * p2.y,
          kind: 'midpoint',
        });
      } else if (el.defId === 'draw_rect') {
        const hw = (el.w || 60) / 2;
        const hh = (el.h || 40) / 2;
        const corners = [
          localToWorld(el, -hw, -hh),
          localToWorld(el, hw, -hh),
          localToWorld(el, hw, hh),
          localToWorld(el, -hw, hh),
        ];
        for (let i = 0; i < 4; i += 1) {
          const a = corners[i];
          const b = corners[(i + 1) % 4];
          raw.push({ x: a.x, y: a.y, kind: 'endpoint' });
          raw.push({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, kind: 'midpoint' });
        }
        raw.push({ ...localToWorld(el, 0, 0), kind: 'midpoint' });
      } else if (el.defId === 'draw_circle') {
        const r = el.r || 24;
        raw.push({ ...localToWorld(el, 0, 0), kind: 'midpoint' });
        raw.push({ ...localToWorld(el, r, 0), kind: 'endpoint' });
        raw.push({ ...localToWorld(el, -r, 0), kind: 'endpoint' });
        raw.push({ ...localToWorld(el, 0, r), kind: 'endpoint' });
        raw.push({ ...localToWorld(el, 0, -r), kind: 'endpoint' });
      } else if (el.defId === 'draw_polygon') {
        const dims = getPolygonElementDimensions(el);
        if (dims.sides === 0 || dims.sides > 16) {
          const r = dims.r;
          raw.push({ ...localToWorld(el, 0, 0), kind: 'midpoint' });
          raw.push({ ...localToWorld(el, r, 0), kind: 'endpoint' });
          raw.push({ ...localToWorld(el, -r, 0), kind: 'endpoint' });
          raw.push({ ...localToWorld(el, 0, r), kind: 'endpoint' });
          raw.push({ ...localToWorld(el, 0, -r), kind: 'endpoint' });
        } else {
          const verts = getPolygonLocalVertices(el).map((v) => localToWorld(el, v.x, v.y));
          for (let i = 0; i < verts.length; i += 1) {
            const a = verts[i];
            const b = verts[(i + 1) % verts.length];
            raw.push({ x: a.x, y: a.y, kind: 'endpoint' });
            raw.push({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, kind: 'midpoint' });
          }
          raw.push({ ...localToWorld(el, 0, 0), kind: 'midpoint' });
        }
      } else if (el.defId === 'draw_freehand' && Array.isArray(el.points) && el.points.length >= 2) {
        const first = localToWorld(el, el.points[0].x, el.points[0].y);
        const last = localToWorld(
          el,
          el.points[el.points.length - 1].x,
          el.points[el.points.length - 1].y
        );
        const midPt = el.points[Math.floor(el.points.length / 2)];
        const mid = localToWorld(el, midPt.x, midPt.y);
        raw.push({ x: first.x, y: first.y, kind: 'endpoint' });
        raw.push({ x: last.x, y: last.y, kind: 'endpoint' });
        raw.push({ x: mid.x, y: mid.y, kind: 'midpoint' });
      }
    }
  }

  // 若為內建圖塊或 sourceElements 未提取出任何幾何點，改解析圖塊基準 SVG
  if (raw.length === 0) {
    const baseSvg = getBlockSvgContent(def, null, false, scaleCtx);
    raw.push(...extractPointsFromSvgMarkup(baseSvg));
  }

  // 去重（端點優先於中點）
  const deduped: BlockGeometrySnapPoint[] = [];
  const sorted = [...raw].sort((a, b) => (a.kind === 'endpoint' ? 0 : 1) - (b.kind === 'endpoint' ? 0 : 1));
  for (const pt of sorted) {
    if (!Number.isFinite(pt.x) || !Number.isFinite(pt.y)) continue;
    const rx = Number(pt.x.toFixed(2));
    const ry = Number(pt.y.toFixed(2));
    if (!deduped.some((d) => Math.hypot(d.x - rx, d.y - ry) < 0.6)) {
      deduped.push({ x: rx, y: ry, kind: pt.kind });
    }
  }

  return deduped;
}
