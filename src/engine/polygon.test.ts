import { beforeEach, describe, expect, it } from 'vitest';
import { getBlockSvgContent, getDefById } from '../data/blocks';
import { useEditorStore } from '../store/useEditorStore';
import type { CanvasElement } from '../types/element';
import { buildCustomBlockFromElements, extractElementsFromCustomBlock } from './customBlockBuilder';
import { getElementWorldBounds } from './geometry';
import { buildMarqueeRect, selectElementsByMarquee } from './marquee';
import { getElementNodes } from './nodes';
import {
  computePolygonSideLengthPatch,
  computePolygonSidesPatch,
  computeQuadDragRect,
  getPolygonElementDimensions,
  getPolygonLocalBox,
  getPolygonLocalVertices,
  getPolygonRadiusFromSideLengthPx,
  getPolygonShapeLabel,
  getPolygonSideLengthPx,
  normalizePolygonSides,
} from './polygon';
import { getToolCursor } from './toolCursors';

const SC = { scaleCm: 1, scaleM: 1 };

function makePolygon(overrides: Partial<CanvasElement> = {}): CanvasElement {
  return {
    id: 'el_poly_1',
    defId: 'draw_polygon',
    x: 100,
    y: 100,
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
    sides: 3,
    r: 40,
    strokeColor: '#dc2626',
    strokeWidth: 2.0,
    strokeDash: false,
    ...overrides,
  };
}

describe('多邊形／圓形產生器（draw_polygon）幾何、渲染、吸附、框選與轉換', () => {
  beforeEach(() => {
    useEditorStore.setState({
      elements: [],
      selectedIds: [],
      past: [],
      future: [],
      nextId: 1,
      nextGroupId: 1,
    });
  });

  it('預設邊數正規化為 3（正三角形），0 為圓形，並限制於 3..64', () => {
    expect(normalizePolygonSides(undefined)).toBe(3);
    expect(normalizePolygonSides(0)).toBe(0);
    expect(normalizePolygonSides(1)).toBe(3);
    expect(normalizePolygonSides(6)).toBe(6);
    expect(normalizePolygonSides(120)).toBe(64);

    expect(getPolygonShapeLabel(3)).toBe('三角形');
    expect(getPolygonShapeLabel(4)).toBe('四邊形');
    expect(getPolygonShapeLabel(6)).toBe('六邊形');
    expect(getPolygonShapeLabel(0)).toBe('圓形');
    expect(getPolygonShapeLabel(9)).toBe('9 邊形');
  });

  it('預設正三角形頂點朝正上方 (-90°)，並正確輸出 SVG 與局部包圍盒', () => {
    const tri = makePolygon({ sides: 3, r: 40 });
    const verts = getPolygonLocalVertices(tri);
    expect(verts).toHaveLength(3);
    expect(verts[0].x).toBeCloseTo(0, 4);
    expect(verts[0].y).toBeCloseTo(-40, 4);
    expect(getPolygonSideLengthPx(3, 40)).toBeCloseTo(40 * Math.sqrt(3), 4);

    const box = getPolygonLocalBox(tri);
    expect(box.minY).toBeCloseTo(-40, 4);
    expect(box.maxY).toBeCloseTo(20, 4);

    const def = getDefById('draw_polygon');
    expect(def?.isDrawShape).toBe(true);
    const svg = getBlockSvgContent(def!, tri, false, SC);
    expect(svg).toContain('<polygon');
  });

  it('邊數切換：3 → 4（支援寬×高矩形）→ 6 → 0（平滑正圓）與舊矩形／圓形無縫轉換', () => {
    const tri = makePolygon({ sides: 3, r: 50 });

    // 3 -> 4：轉為正交正方形，並保留外接半徑
    const toQuad = computePolygonSidesPatch(tri, 4);
    const quad = { ...tri, ...toQuad };
    expect(quad.sides).toBe(4);
    expect(quad.w).toBeCloseTo(50 * Math.SQRT2, 3);
    expect(quad.h).toBeCloseTo(50 * Math.SQRT2, 3);

    // 修改寬高成為長方形
    const rect = { ...quad, w: 120, h: 60 };
    const def = getDefById('draw_polygon')!;
    const rectSvg = getBlockSvgContent(def, rect, false, SC);
    expect(rectSvg).toContain('<rect');
    expect(rectSvg).toContain('width="120.0"');
    expect(rectSvg).toContain('height="60.0"');

    // 4 -> 0：轉為平滑圓形
    const toCircle = computePolygonSidesPatch(rect, 0);
    const circle = { ...rect, ...toCircle };
    expect(circle.sides).toBe(0);
    expect(circle.r).toBeCloseTo(Math.hypot(60, 30), 3);
    const circleSvg = getBlockSvgContent(def, circle, false, SC);
    expect(circleSvg).toContain('<circle');

    // 舊 draw_rect 也能透過 computePolygonSidesPatch 直接升級成五邊形
    const legacyRect = makePolygon({ defId: 'draw_rect', sides: undefined, r: undefined, w: 100, h: 80 });
    expect(getPolygonElementDimensions(legacyRect).sides).toBe(4);
    const toPent = computePolygonSidesPatch(legacyRect, 5);
    expect(toPent.defId).toBe('draw_polygon');
    expect(toPent.sides).toBe(5);
    expect(toPent.r).toBeCloseTo(Math.hypot(50, 40), 3);
  });

  it('節點吸附、世界邊界、綠框交錯框選與自訂圖塊封裝拆解均正確運作', () => {
    const hex = makePolygon({ x: 0, y: 0, sides: 6, r: 50 });
    const nodes = getElementNodes(hex, SC);
    // 6 頂點 endpoint + 1 中心 midpoint = 7 節點
    expect(nodes).toHaveLength(7);
    expect(nodes.filter((n) => n.kind === 'endpoint')).toHaveLength(6);
    expect(nodes.filter((n) => n.kind === 'midpoint')).toHaveLength(1);

    const bounds = getElementWorldBounds(hex, SC);
    expect(bounds.minY).toBeCloseTo(-50, 3);
    expect(bounds.maxY).toBeCloseTo(50, 3);

    // 綠框交錯框選：只框到空心正中央不應誤選，碰到上頂點則命中
    const centerOnly = buildMarqueeRect({ x: 5, y: -5 }, { x: -5, y: 5 });
    expect(selectElementsByMarquee([hex], centerOnly, SC)).toEqual([]);
    const topEdge = buildMarqueeRect({ x: 10, y: -55 }, { x: -10, y: -40 });
    expect(selectElementsByMarquee([hex], topEdge, SC)).toEqual(['el_poly_1']);

    // 打包為自訂圖塊並拆解還原
    const customBlock = buildCustomBlockFromElements([hex], 'PE', SC, []);
    expect(customBlock).not.toBeNull();
    if (!customBlock) return;
    const customDef = getDefById(customBlock.id, [customBlock]);
    const placed: CanvasElement = { ...hex, id: 'el_custom_poly', defId: customBlock.id, x: 200, y: 50, angle: 30 };
    const { elements: extracted } = extractElementsFromCustomBlock(placed, customDef, 20, [customBlock]);
    expect(extracted).toHaveLength(1);
    expect(extracted[0].defId).toBe('draw_polygon');
    expect(extracted[0].sides).toBe(6);
    expect(extracted[0].r).toBe(50);
  });

  it('POLYGON 工具具備專屬三角形鼠標，且 store 建立預設三角形支援 Undo', () => {
    const cursor = getToolCursor('POLYGON', false);
    expect(cursor).toContain('data:image/svg+xml');
    expect(cursor).toContain('polygon');
    expect(cursor).not.toEqual(getToolCursor('LINE', false));

    const st = useEditorStore.getState();
    const el = st.createAndAddElement('draw_polygon', 50, 50, [], { sides: 3, r: 40 });
    expect(el.sides).toBe(3);

    useEditorStore.getState().updateSelectedProps(computePolygonSidesPatch(el, 6), true);
    let cur = useEditorStore.getState().elements.find((item) => item.id === el.id)!;
    expect(cur.sides).toBe(6);

    expect(useEditorStore.getState().undo()).toBe(true);
    cur = useEditorStore.getState().elements.find((item) => item.id === el.id)!;
    expect(cur.sides).toBe(3);
  });

  it('多邊產生器單邊長 ↔ 半徑雙向公式精準換算（支援小數點、正四邊形與圓形保護）', () => {
    // 正六邊形：半徑 === 單邊長（2 * R * sin(π/6) = R）
    expect(getPolygonRadiusFromSideLengthPx(6, 52.5)).toBeCloseTo(52.5, 4);
    expect(getPolygonSideLengthPx(6, getPolygonRadiusFromSideLengthPx(6, 52.5))).toBeCloseTo(52.5, 4);

    // 正三角形：s = R * √3 => R = s / √3
    const tri = makePolygon({ sides: 3, r: 40 });
    const triPatch = computePolygonSideLengthPatch(tri, 60.5);
    expect(triPatch?.r).toBeCloseTo(60.5 / Math.sqrt(3), 4);
    expect(getPolygonSideLengthPx(3, triPatch!.r!)).toBeCloseTo(60.5, 4);

    // 正五邊形與正八邊形來回反算誤差 < 1e-4
    for (const sides of [5, 7, 8, 12]) {
      const targetSide = 37.25;
      const r = getPolygonRadiusFromSideLengthPx(sides, targetSide);
      expect(getPolygonSideLengthPx(sides, r)).toBeCloseTo(targetSide, 4);
    }

    // 四邊形輸入單邊長 -> 轉為等邊正方形並更新外接半徑
    const quad = makePolygon({ sides: 4, w: 100, h: 40 });
    const quadPatch = computePolygonSideLengthPatch(quad, 48.4);
    expect(quadPatch?.w).toBeCloseTo(48.4, 4);
    expect(quadPatch?.h).toBeCloseTo(48.4, 4);
    expect(quadPatch?.r).toBeCloseTo(48.4 / Math.SQRT2, 4);

    // 圓形 (sides=0) 不支援單邊長反算
    const circle = makePolygon({ sides: 0, r: 30 });
    expect(computePolygonSideLengthPatch(circle, 50)).toBeNull();
  });

  it('圓形模式支援正圓與橢圓尺寸與 SVG 輸出，四邊形預設 1:1 正方形、按住 Shift 為自由長方形', () => {
    const ellipse = makePolygon({ id: 'el_ellipse', sides: 0, r: 60, w: 120, h: 60, x: 100, y: 80 });
    const dims = getPolygonElementDimensions(ellipse);
    expect(dims.isEllipse).toBe(true);
    expect(dims.w).toBe(120);
    expect(dims.h).toBe(60);

    const box = getPolygonLocalBox(ellipse);
    expect(box).toEqual({ minX: -60, minY: -30, maxX: 60, maxY: 30 });

    const wb = getElementWorldBounds(ellipse, SC);
    expect(wb.maxX - wb.minX).toBeCloseTo(120, 3);
    expect(wb.maxY - wb.minY).toBeCloseTo(60, 3);

    const def = getDefById('draw_polygon')!;
    const svg = getBlockSvgContent(def, ellipse, false, SC);
    expect(svg).toContain('<ellipse');

    // 四邊形預設鎖定 1:1 正方形
    const sq = computeQuadDragRect(10, 20, 90, 60, false);
    expect(sq.w).toBe(80);
    expect(sq.h).toBe(80);
    expect(sq.cx).toBe(50);
    expect(sq.cy).toBe(60);

    // 按住 Shift 解除 1:1 鎖定，改為自由長方形
    const rect = computeQuadDragRect(10, 20, 90, 60, true);
    expect(rect.w).toBe(80);
    expect(rect.h).toBe(40);
    expect(rect.cx).toBe(50);
    expect(rect.cy).toBe(40);
  });
});
