import { getBlockSvgContent, getDefById } from '../data/blocks';
import type {
  BlockAttributesConfig,
  BlockDef,
  CustomBlockRecord,
  LibraryCategoryId,
  ScaleContext,
} from '../types/block';
import type { CanvasElement, Point } from '../types/element';
import { getEffectiveConnectionPoints } from './connectionTopology';
import {
  getElementLabelColor,
  getElementLabelPose,
  getElementLabelText,
  getElementTransformAttr,
  getUnionBounds,
  localToWorld,
  worldToLocal,
} from './geometry';
import { escXml } from './scale';
import { createUniqueId } from '../utils/id';

/**
 * 將畫布上框選的 1 個或多個物件打包為永久自訂圖塊：
 * - 自動計算聯集包圍盒中心並平移至 (0, 0) 達到精準幾何置中
 * - 保留端點 ports（最多 10 個外圍端點）供日後拖出畫布時磁性吸附
 * - 保留原始組成物件 sourceElements（相對於中心 0,0），供日後點擊「解除群組」還原為獨立可編輯物件
 */
export function buildCustomBlockFromElements(
  elements: CanvasElement[],
  targetCategory: LibraryCategoryId,
  scaleCtx: ScaleContext,
  existingCustomBlocks: CustomBlockRecord[]
): CustomBlockRecord | null {
  if (elements.length === 0) return null;

  const union = getUnionBounds(elements, scaleCtx, existingCustomBlocks);
  if (!union) return null;

  const cx = (union.minX + union.maxX) / 2;
  const cy = (union.minY + union.maxY) / 2;
  const width = Math.max(24, union.maxX - union.minX);
  const height = Math.max(24, union.maxY - union.minY);

  const orderedElements = [...elements].sort((a, b) => {
    const ra = a.defId === 'draw_fill_region' ? 0 : 1;
    const rb = b.defId === 'draw_fill_region' ? 0 : 1;
    return ra - rb;
  });

  const svgParts = orderedElements
    .map((el) => {
      const def = getDefById(el.defId, existingCustomBlocks);
      if (!def) return '';
      const shifted: CanvasElement = {
        ...el,
        x: el.x - cx,
        y: el.y - cy,
      };
      const inner = getBlockSvgContent(def, shifted, false, scaleCtx);
      const label = shifted.showLabel === true ? getElementLabelText(shifted, def, scaleCtx) : '';
      const pose = label ? getElementLabelPose(shifted, def) : null;
      const color = label ? getElementLabelColor(shifted) : '#dc2626';
      const labelSvg =
        label && pose
          ? `<g transform="translate(${pose.x.toFixed(1)}, ${pose.y.toFixed(1)}) rotate(${pose.angleDeg.toFixed(2)})">
            <text x="0" y="${pose.offsetY}" text-anchor="middle" font-size="12" fill="${color}" font-weight="600">${escXml(label)}</text>
          </g>`
          : '';
      return `<g transform="${getElementTransformAttr(shifted)}">${inner}</g>${labelSvg}`;
    })
    .join('');

  // 保存原始組成物件（平移至相對於中心 0,0），以便日後解除群組完整還原
  const sourceElements: CanvasElement[] = [];
  for (const el of orderedElements) {
    const cloned = JSON.parse(JSON.stringify(el)) as CanvasElement;
    cloned.x -= cx;
    cloned.y -= cy;
    cloned.groupId = null;
    cloned.locked = false;
    sourceElements.push(cloned);
  }

  // 新建自訂圖塊一律不自動產生幾何端點吸附，改由使用者於「設定接續點」編輯視窗手動設定
  const firstDef = getDefById(elements[0].defId, existingCustomBlocks);
  const baseName =
    elements.length === 1
      ? elements[0].customText?.trim() || firstDef?.name || '自訂圖塊'
      : `自訂組合 (${elements.length}件)`;

  const resolvedCat: Exclude<LibraryCategoryId, 'FAVORITES'> =
    targetCategory === 'FAVORITES' ? 'PE' : targetCategory;

  const isFillOnly = elements.every((el) => el.defId === 'draw_fill_region');

  return {
    id: createUniqueId('custom'),
    name: baseName,
    category: resolvedCat,
    svgTemplate: `<g>${svgParts}</g>`,
    ports: [],
    connectionPoints: [],
    isResizablePipe: false,
    ...(isFillOnly ? { hasMaterialAttrs: false } : {}),
    customBounds: { width, height },
    sourceElements,
    createdAt: new Date().toISOString(),
  };
}

interface ParsedSvgTransform {
  tx: number;
  ty: number;
  angle: number;
  sx: number;
  sy: number;
}

function parseSimpleSvgTransform(attr: string | null): ParsedSvgTransform {
  const res: ParsedSvgTransform = { tx: 0, ty: 0, angle: 0, sx: 1, sy: 1 };
  if (!attr) return res;
  const tMatch = /translate\(\s*([-+\d.]+)(?:[\s,]+([-+\d.]+))?\s*\)/i.exec(attr);
  if (tMatch) {
    res.tx = Number(tMatch[1]) || 0;
    res.ty = Number(tMatch[2] ?? '0') || 0;
  }
  const rMatch = /rotate\(\s*([-+\d.]+)/i.exec(attr);
  if (rMatch) {
    res.angle = Number(rMatch[1]) || 0;
  }
  const sMatch = /scale\(\s*([-+\d.]+)(?:[\s,]+([-+\d.]+))?\s*\)/i.exec(attr);
  if (sMatch) {
    res.sx = Number(sMatch[1]) || 1;
    res.sy = Number(sMatch[2] ?? sMatch[1]) || 1;
  }
  return res;
}

function applyParsedTransform(pt: Point, tr: ParsedSvgTransform): Point {
  const sx = pt.x * tr.sx;
  const sy = pt.y * tr.sy;
  const rad = (tr.angle * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  return {
    x: tr.tx + sx * cos - sy * sin,
    y: tr.ty + sx * sin + sy * cos,
  };
}

function normalizeAngleDeg(deg: number): number {
  let a = deg % 360;
  if (a > 180) a -= 360;
  if (a <= -180) a += 360;
  if (Math.abs(a) < 0.001) a = 0;
  return Number(a.toFixed(2));
}

function parseLegacySvgTemplateToElements(
  parentEl: CanvasElement,
  svgTemplate: string,
  startNextId: number
): { elements: CanvasElement[]; nextId: number } {
  if (typeof DOMParser === 'undefined' || !svgTemplate.trim()) {
    return { elements: [], nextId: startNextId };
  }

  let doc: Document;
  try {
    doc = new DOMParser().parseFromString(
      `<svg xmlns="http://www.w3.org/2000/svg">${svgTemplate}</svg>`,
      'image/svg+xml'
    );
  } catch {
    return { elements: [], nextId: startNextId };
  }

  const results: CanvasElement[] = [];
  let nid = startNextId;

  const mapToWorld = (localPt: Point, chain: ParsedSvgTransform[]): Point => {
    let cur = localPt;
    for (let i = chain.length - 1; i >= 0; i -= 1) {
      cur = applyParsedTransform(cur, chain[i]);
    }
    return localToWorld(parentEl, cur.x, cur.y);
  };

  const walk = (node: Element, chain: ParsedSvgTransform[]) => {
    const tag = node.tagName.toLowerCase();
    const trAttr = node.getAttribute('transform');
    const nextChain = trAttr ? [...chain, parseSimpleSvgTransform(trAttr)] : chain;

    if (tag === 'line') {
      const stroke = node.getAttribute('stroke') || '';
      if (stroke === 'transparent' || stroke === 'none') return;
      const x1 = Number(node.getAttribute('x1') ?? '0');
      const y1 = Number(node.getAttribute('y1') ?? '0');
      const x2 = Number(node.getAttribute('x2') ?? '0');
      const y2 = Number(node.getAttribute('y2') ?? '0');
      const p1 = mapToWorld({ x: x1, y: y1 }, nextChain);
      const p2 = mapToWorld({ x: x2, y: y2 }, nextChain);
      if (Math.hypot(p2.x - p1.x, p2.y - p1.y) < 1) return;
      const cx = (p1.x + p2.x) / 2;
      const cy = (p1.y + p2.y) / 2;
      results.push({
        id: `el_${nid++}`,
        defId: 'draw_line',
        x: cx,
        y: cy,
        angle: 0,
        flipX: false,
        flipY: false,
        locked: false,
        groupId: null,
        material: '',
        diameter: '',
        lengthM: 1,
        omitDraw: false,
        customText: '',
        showLabel: false,
        labelAngle: 0,
        x1: p1.x - cx,
        y1: p1.y - cy,
        x2: p2.x - cx,
        y2: p2.y - cy,
        strokeColor: stroke || '#dc2626',
        strokeWidth: Number(node.getAttribute('stroke-width') ?? '2.2') || 2.2,
        strokeDash: Boolean(node.getAttribute('stroke-dasharray')),
        strokeDashArray: node.getAttribute('stroke-dasharray') || undefined,
      });
      return;
    }

    if (tag === 'polyline') {
      const stroke = node.getAttribute('stroke') || '';
      if (stroke === 'transparent' || stroke === 'none') return;
      const rawPts = (node.getAttribute('points') || '').trim();
      const pts = rawPts
        .split(/\s+/)
        .map((pair) => {
          const [px, py] = pair.split(',').map(Number);
          return Number.isFinite(px) && Number.isFinite(py)
            ? mapToWorld({ x: px, y: py }, nextChain)
            : null;
        })
        .filter((p): p is Point => p !== null);
      if (pts.length < 2) return;
      let minX = Infinity;
      let maxX = -Infinity;
      let minY = Infinity;
      let maxY = -Infinity;
      for (const p of pts) {
        if (p.x < minX) minX = p.x;
        if (p.x > maxX) maxX = p.x;
        if (p.y < minY) minY = p.y;
        if (p.y > maxY) maxY = p.y;
      }
      const cx = (minX + maxX) / 2;
      const cy = (minY + maxY) / 2;
      results.push({
        id: `el_${nid++}`,
        defId: 'draw_freehand',
        x: cx,
        y: cy,
        angle: 0,
        flipX: false,
        flipY: false,
        locked: false,
        groupId: null,
        material: '',
        diameter: '',
        lengthM: 1,
        omitDraw: false,
        customText: '',
        showLabel: false,
        labelAngle: 0,
        points: pts.map((p) => ({ x: p.x - cx, y: p.y - cy })),
        strokeColor: stroke || '#dc2626',
        strokeWidth: Number(node.getAttribute('stroke-width') ?? '2.2') || 2.2,
        strokeDash: Boolean(node.getAttribute('stroke-dasharray')),
        strokeDashArray: node.getAttribute('stroke-dasharray') || undefined,
      });
      return;
    }

    if (tag === 'rect') {
      const stroke = node.getAttribute('stroke') || '';
      const fill = node.getAttribute('fill') || '';
      if (stroke === 'transparent' || (stroke === 'none' && (fill === 'transparent' || fill === 'none'))) {
        return;
      }
      const x = Number(node.getAttribute('x') ?? '0');
      const y = Number(node.getAttribute('y') ?? '0');
      const w = Number(node.getAttribute('width') ?? '0');
      const h = Number(node.getAttribute('height') ?? '0');
      if (w < 2 || h < 2) return;
      const center = mapToWorld({ x: x + w / 2, y: y + h / 2 }, nextChain);
      results.push({
        id: `el_${nid++}`,
        defId: 'draw_rect',
        x: center.x,
        y: center.y,
        angle: normalizeAngleDeg(parentEl.angle || 0),
        flipX: false,
        flipY: false,
        locked: false,
        groupId: null,
        material: '',
        diameter: '',
        lengthM: 1,
        omitDraw: false,
        customText: '',
        showLabel: false,
        labelAngle: 0,
        w,
        h,
        strokeColor: stroke || '#dc2626',
        strokeWidth: Number(node.getAttribute('stroke-width') ?? '2.2') || 2.2,
        strokeDash: Boolean(node.getAttribute('stroke-dasharray')),
        strokeDashArray: node.getAttribute('stroke-dasharray') || undefined,
      });
      return;
    }

    if (tag === 'circle') {
      const stroke = node.getAttribute('stroke') || '';
      if (stroke === 'transparent' || stroke === 'none') return;
      const cx0 = Number(node.getAttribute('cx') ?? '0');
      const cy0 = Number(node.getAttribute('cy') ?? '0');
      const r = Number(node.getAttribute('r') ?? '0');
      if (r < 2) return;
      const center = mapToWorld({ x: cx0, y: cy0 }, nextChain);
      results.push({
        id: `el_${nid++}`,
        defId: 'draw_circle',
        x: center.x,
        y: center.y,
        angle: 0,
        flipX: false,
        flipY: false,
        locked: false,
        groupId: null,
        material: '',
        diameter: '',
        lengthM: 1,
        omitDraw: false,
        customText: '',
        showLabel: false,
        labelAngle: 0,
        r,
        strokeColor: stroke || '#dc2626',
        strokeWidth: Number(node.getAttribute('stroke-width') ?? '2.2') || 2.2,
        strokeDash: Boolean(node.getAttribute('stroke-dasharray')),
        strokeDashArray: node.getAttribute('stroke-dasharray') || undefined,
      });
      return;
    }

    for (const child of Array.from(node.children)) {
      walk(child, nextChain);
    }
  };

  walk(doc.documentElement, []);
  return { elements: results, nextId: nid };
}

/**
 * 將畫布上的自訂圖塊解除群組（拆解還原成獨立可個別編輯的物件）：
 * - 優先使用保存的 sourceElements（完整保留管徑、材質、長度等工程屬性）
 * - 若為先前儲存的舊版自訂圖塊，亦自動解析 svgTemplate 拆解為獨立線段與幾何物件
 */
export function extractElementsFromCustomBlock(
  parentEl: CanvasElement,
  def: BlockDef | undefined,
  startNextId: number,
  customBlocks: CustomBlockRecord[] = [],
  blockMetadata: Record<string, BlockAttributesConfig> = {}
): { elements: CanvasElement[]; nextId: number } {
  if (!def || !def.isCustom) {
    return { elements: [], nextId: startNextId };
  }

  const parentCps =
    Array.isArray(parentEl.snapPoints) && parentEl.snapPoints.length > 0
      ? parentEl.snapPoints
      : getEffectiveConnectionPoints(def, blockMetadata);

  const attachPreservedSnapPoints = (list: CanvasElement[]): CanvasElement[] => {
    if (list.length === 0 || parentCps.length === 0) return list;
    const first = list[0];
    const preserved = parentCps.map((cp) => {
      const wp = localToWorld(parentEl, cp.x, cp.y);
      const lp = worldToLocal(first, wp.x, wp.y);
      return {
        id: cp.id,
        x: Number(lp.x.toFixed(2)),
        y: Number(lp.y.toFixed(2)),
      };
    });
    const nextList = [...list];
    nextList[0] = { ...first, snapPoints: preserved };
    return nextList;
  };

  if (Array.isArray(def.sourceElements) && def.sourceElements.length > 0) {
    let nid = startNextId;
    const pAngle = parentEl.angle || 0;
    const pFlipX = Boolean(parentEl.flipX);
    const pFlipY = Boolean(parentEl.flipY);
    const parityFlip = pFlipX !== pFlipY;

    const extracted = def.sourceElements.map((src) => {
      const next = JSON.parse(JSON.stringify(src)) as CanvasElement;
      next.id = `el_${nid++}`;
      next.groupId = null;
      next.locked = false;
      if (parentEl.strokeColor) {
        next.strokeColor = parentEl.strokeColor;
      }

      if (next.defId === 'draw_line') {
        const lp1 = localToWorld(next, next.x1 ?? -40, next.y1 ?? 0);
        const lp2 = localToWorld(next, next.x2 ?? 40, next.y2 ?? 0);
        const wp1 = localToWorld(parentEl, lp1.x, lp1.y);
        const wp2 = localToWorld(parentEl, lp2.x, lp2.y);
        const cx = (wp1.x + wp2.x) / 2;
        const cy = (wp1.y + wp2.y) / 2;
        next.x = cx;
        next.y = cy;
        next.angle = 0;
        next.flipX = false;
        next.flipY = false;
        next.x1 = wp1.x - cx;
        next.y1 = wp1.y - cy;
        next.x2 = wp2.x - cx;
        next.y2 = wp2.y - cy;
      } else if (next.defId === 'draw_curve') {
        const lp1 = localToWorld(next, next.x1 ?? -40, next.y1 ?? 0);
        const lp2 = localToWorld(next, next.x2 ?? 40, next.y2 ?? 0);
        const lpc = localToWorld(next, next.cx ?? 0, next.cy ?? -28);
        const wp1 = localToWorld(parentEl, lp1.x, lp1.y);
        const wp2 = localToWorld(parentEl, lp2.x, lp2.y);
        const wpc = localToWorld(parentEl, lpc.x, lpc.y);
        let minX = Infinity;
        let maxX = -Infinity;
        let minY = Infinity;
        let maxY = -Infinity;
        for (let i = 0; i <= 16; i += 1) {
          const t = i / 16;
          const mt = 1 - t;
          const sx = mt * mt * wp1.x + 2 * mt * t * wpc.x + t * t * wp2.x;
          const sy = mt * mt * wp1.y + 2 * mt * t * wpc.y + t * t * wp2.y;
          if (sx < minX) minX = sx;
          if (sx > maxX) maxX = sx;
          if (sy < minY) minY = sy;
          if (sy > maxY) maxY = sy;
        }
        const cx = (minX + maxX) / 2;
        const cy = (minY + maxY) / 2;
        next.x = cx;
        next.y = cy;
        next.angle = 0;
        next.flipX = false;
        next.flipY = false;
        next.x1 = wp1.x - cx;
        next.y1 = wp1.y - cy;
        next.x2 = wp2.x - cx;
        next.y2 = wp2.y - cy;
        next.cx = wpc.x - cx;
        next.cy = wpc.y - cy;
      } else if (next.defId === 'draw_freehand' && Array.isArray(next.points) && next.points.length >= 2) {
        const wPts = next.points.map((pt) => {
          const lp = localToWorld(next, pt.x, pt.y);
          return localToWorld(parentEl, lp.x, lp.y);
        });
        let minX = Infinity;
        let maxX = -Infinity;
        let minY = Infinity;
        let maxY = -Infinity;
        for (const p of wPts) {
          if (p.x < minX) minX = p.x;
          if (p.x > maxX) maxX = p.x;
          if (p.y < minY) minY = p.y;
          if (p.y > maxY) maxY = p.y;
        }
        const cx = (minX + maxX) / 2;
        const cy = (minY + maxY) / 2;
        next.x = cx;
        next.y = cy;
        next.angle = 0;
        next.flipX = false;
        next.flipY = false;
        next.points = wPts.map((p) => ({ x: p.x - cx, y: p.y - cy }));
      } else {
        const wc = localToWorld(parentEl, next.x, next.y);
        next.x = wc.x;
        next.y = wc.y;
        const subAngle = next.angle || 0;
        next.angle = normalizeAngleDeg(pAngle + (parityFlip ? -subAngle : subAngle));
        next.flipX = Boolean(next.flipX) !== pFlipX;
        next.flipY = Boolean(next.flipY) !== pFlipY;
      }

      next.labelAngle = getElementLabelPose(next, getDefById(next.defId, customBlocks)).angleDeg;
      return next;
    });

    return { elements: attachPreservedSnapPoints(extracted), nextId: nid };
  }

  const legacy = parseLegacySvgTemplateToElements(parentEl, def.svgTemplate || '', startNextId);
  const legacyElements =
    parentEl.strokeColor && legacy.elements.length > 0
      ? legacy.elements.map((item) => ({ ...item, strokeColor: parentEl.strokeColor }))
      : legacy.elements;
  return {
    nextId: legacy.nextId,
    elements: attachPreservedSnapPoints(legacyElements),
  };
}
