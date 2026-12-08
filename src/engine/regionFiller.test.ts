import { describe, expect, it } from 'vitest';
import { generateBomSummary } from './bom';
import { buildStandaloneSvgString } from './exporter';
import { getElementWorldBounds } from './geometry';
import { renderElementsToSvgString } from './outputComposer';
import {
  findEnclosedRegionAtPoint,
  isSameFillRegionGeometry,
  pointInPolygon,
  renderFillRegionSvg,
} from './regionFiller';
import { useEditorStore } from '../store/useEditorStore';
import type { CanvasElement } from '../types/element';

function makeEl(overrides: Partial<CanvasElement> & { id: string; defId: string }): CanvasElement {
  return {
    x: 0,
    y: 0,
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
    ...overrides,
  };
}

describe('regionFiller - 封閉區域向量偵測', () => {
  it('可偵測由四條獨立直線圍成的矩形封閉區域', () => {
    const lines: CanvasElement[] = [
      makeEl({ id: 'l1', defId: 'draw_line', x: 50, y: 0, x1: -50, y1: 0, x2: 50, y2: 0 }),
      makeEl({ id: 'l2', defId: 'draw_line', x: 100, y: 40, x1: 0, y1: -40, x2: 0, y2: 40 }),
      makeEl({ id: 'l3', defId: 'draw_line', x: 50, y: 80, x1: 50, y1: 0, x2: -50, y2: 0 }),
      makeEl({ id: 'l4', defId: 'draw_line', x: 0, y: 40, x1: 0, y1: 40, x2: 0, y2: -40 }),
    ];

    const res = findEnclosedRegionAtPoint({ x: 50, y: 40 }, lines);
    expect(res).not.toBeNull();
    expect(res!.contours).toHaveLength(1);
    expect(res!.x).toBeCloseTo(50, 1);
    expect(res!.y).toBeCloseTo(40, 1);
    expect(res!.area).toBeCloseTo(8000, -1);

    // 點在矩形外部應回傳 null
    expect(findEnclosedRegionAtPoint({ x: 150, y: 40 }, lines)).toBeNull();
  });

  it('對角線切開矩形時，僅填滿點擊所在的單側三角形子區域', () => {
    const elements: CanvasElement[] = [
      makeEl({ id: 'r1', defId: 'draw_polygon', x: 50, y: 50, sides: 4, w: 100, h: 100 }),
      makeEl({ id: 'diag', defId: 'draw_line', x: 50, y: 50, x1: -60, y1: -60, x2: 60, y2: 60 }),
    ];

    const topRight = findEnclosedRegionAtPoint({ x: 75, y: 25 }, elements);
    expect(topRight).not.toBeNull();
    expect(topRight!.area).toBeCloseTo(5000, -1);

    const bottomLeft = findEnclosedRegionAtPoint({ x: 25, y: 75 }, elements);
    expect(bottomLeft).not.toBeNull();
    expect(bottomLeft!.area).toBeCloseTo(5000, -1);

    const topRightWorld = topRight!.contours[0].map((p) => ({
      x: topRight!.x + p.x,
      y: topRight!.y + p.y,
    }));
    const bottomLeftWorld = bottomLeft!.contours[0].map((p) => ({
      x: bottomLeft!.x + p.x,
      y: bottomLeft!.y + p.y,
    }));
    expect(pointInPolygon({ x: 75, y: 25 }, topRightWorld)).toBe(true);
    expect(pointInPolygon({ x: 25, y: 75 }, topRightWorld)).toBe(false);
    expect(pointInPolygon({ x: 25, y: 75 }, bottomLeftWorld)).toBe(true);
    expect(pointInPolygon({ x: 75, y: 25 }, bottomLeftWorld)).toBe(false);

    const topRightEl = makeEl({
      id: 'tri_tr',
      defId: 'draw_fill_region',
      x: topRight!.x,
      y: topRight!.y,
      fillContours: topRight!.contours,
    });
    expect(isSameFillRegionGeometry(topRightEl, topRight!)).toBe(true);
    expect(isSameFillRegionGeometry(topRightEl, bottomLeft!)).toBe(false);
  });

  it('內建 2px 容差可自動彌合手繪微縫並偵測封閉區域', () => {
    // 右上角刻意留 1.4px 縫隙
    const lines: CanvasElement[] = [
      makeEl({ id: 'l1', defId: 'draw_line', x: 0, y: 0, x1: 0, y1: 0, x2: 98.6, y2: 0 }),
      makeEl({ id: 'l2', defId: 'draw_line', x: 0, y: 0, x1: 100, y1: 0, x2: 100, y2: 100 }),
      makeEl({ id: 'l3', defId: 'draw_line', x: 0, y: 0, x1: 100, y1: 100, x2: 0, y2: 100 }),
      makeEl({ id: 'l4', defId: 'draw_line', x: 0, y: 0, x1: 0, y1: 100, x2: 0, y2: 0 }),
    ];

    const res = findEnclosedRegionAtPoint({ x: 50, y: 50 }, lines);
    expect(res).not.toBeNull();
    expect(res!.area).toBeGreaterThan(9500);
  });

  it('大矩形內含獨立小圓形時，點擊環狀區會自動挖空內洞，點擊圓內則只填圓形', () => {
    const elements: CanvasElement[] = [
      makeEl({ id: 'outer', defId: 'draw_rect', x: 0, y: 0, w: 200, h: 200 }),
      makeEl({ id: 'inner', defId: 'draw_circle', x: 0, y: 0, r: 30 }),
    ];

    const ring = findEnclosedRegionAtPoint({ x: 75, y: 0 }, elements);
    expect(ring).not.toBeNull();
    expect(ring!.contours).toHaveLength(2); // 外輪廓 + 內洞
    expect(ring!.area).toBeCloseTo(200 * 200 - Math.PI * 30 * 30, -2);

    const core = findEnclosedRegionAtPoint({ x: 0, y: 0 }, elements);
    expect(core).not.toBeNull();
    expect(core!.contours).toHaveLength(1);
    expect(core!.area).toBeCloseTo(Math.PI * 30 * 30, -2);
  });

  it('伸入矩形內的懸空線段（死端）不影響封閉面偵測', () => {
    const elements: CanvasElement[] = [
      makeEl({ id: 'box', defId: 'draw_rect', x: 0, y: 0, w: 120, h: 80 }),
      makeEl({ id: 'spur', defId: 'draw_line', x: 0, y: 0, x1: -60, y1: 0, x2: -10, y2: 0 }),
    ];

    const res = findEnclosedRegionAtPoint({ x: 20, y: 10 }, elements);
    expect(res).not.toBeNull();
    expect(res!.area).toBeCloseTo(120 * 80, -1);
  });
});

describe('regionFiller - SVG 排線填充渲染與邊界裁切', () => {
  const sampleContours = [
    [
      { x: -50, y: -30 },
      { x: 50, y: -30 },
      { x: 50, y: 30 },
      { x: -50, y: 30 },
    ],
  ];

  it('實心純色（solid）100% 不透明且不含外框線亦不產生 pattern', () => {
    const svg = renderFillRegionSvg(
      makeEl({
        id: 'f1',
        defId: 'draw_fill_region',
        strokeColor: '#dc2626',
        fillContours: sampleContours,
        fillPattern: 'solid',
        fillOpacity: 0.4,
      })
    );
    expect(svg).toContain('fill="#dc2626"');
    expect(svg).toContain('fill-opacity="1"');
    expect(svg).toContain('fill-rule="evenodd"');
    expect(svg).toContain('stroke="none"');
    expect(svg).not.toContain('<pattern');
  });

  it('45°斜線（diagonal）使用 SVG pattern rotate(45) 與 1.1px 細線（100% 原色），無外框邊線', () => {
    const svg = renderFillRegionSvg(
      makeEl({
        id: 'f2',
        defId: 'draw_fill_region',
        strokeColor: '#1d4ed8',
        fillContours: sampleContours,
        fillPattern: 'diagonal',
        fillSpacing: 10,
        fillOpacity: 0.45,
      })
    );
    expect(svg).toContain('<pattern');
    expect(svg).toContain('patternUnits="userSpaceOnUse"');
    expect(svg).toContain('patternTransform="rotate(45)"');
    expect(svg).toContain('width="10.00" height="10.00"');
    expect(svg).toContain('stroke="#1d4ed8"');
    expect(svg).toContain('stroke-width="1.1"');
    expect(svg).not.toContain('stroke-opacity="0.45"');
    expect(svg).toContain('fill="url(#gascad-hatch-c-f2-diagonal-10-_1d4ed8-100)"');
    expect(svg).toContain('stroke="none"');
    // 僅單向一條斜線
    const lineMatches = svg.match(/<line\b/g) || [];
    expect(lineMatches).toHaveLength(1);
  });

  it('交叉網格（crosshatch）包含 45° 與 -45° 正交雙向細線且間距可調', () => {
    const svg = renderFillRegionSvg(
      makeEl({
        id: 'f3',
        defId: 'draw_fill_region',
        strokeColor: '#16a34a',
        fillContours: sampleContours,
        fillPattern: 'crosshatch',
        fillSpacing: 6,
        fillOpacity: 0.5,
      })
    );
    expect(svg).toContain('width="6.00" height="6.00"');
    expect(svg).toContain('patternTransform="rotate(45)"');
    expect(svg).toContain('stroke="#16a34a"');
    expect(svg).toContain('stroke-width="1.1"');
    const lineMatches = svg.match(/<line\b/g) || [];
    expect(lineMatches).toHaveLength(2);
  });

  it('幾何包圍盒精準依 fillContours 計算', () => {
    const el = makeEl({
      id: 'f_bounds',
      defId: 'draw_fill_region',
      x: 100,
      y: 200,
      fillContours: sampleContours,
    });
    const b = getElementWorldBounds(el, { scaleCm: 1, scaleM: 1 });
    expect(b.minX).toBeCloseTo(50, 2);
    expect(b.maxX).toBeCloseTo(150, 2);
    expect(b.minY).toBeCloseTo(170, 2);
    expect(b.maxY).toBeCloseTo(230, 2);
  });
});

describe('regionFiller - 底層排序與 BOM 嚴格隔離', () => {
  const contours = [
    [
      { x: -40, y: -40 },
      { x: 40, y: -40 },
      { x: 40, y: 40 },
      { x: -40, y: 40 },
    ],
  ];

  it('匯出與出圖 SVG 一律將填色面排在管線與文字標註的底層', () => {
    // 刻意將填色面放在陣列最後面，驗證排序後仍位於管線與文字之前
    const els: CanvasElement[] = [
      makeEl({ id: 'line_top', defId: 'draw_line', x: 0, y: 0, x1: -50, y1: 0, x2: 50, y2: 0, strokeColor: '#dc2626' }),
      makeEl({ id: 'txt_top', defId: 'draw_text', x: 0, y: -10, customText: 'PE Ø25', showLabel: true }),
      makeEl({
        id: 'fill_bottom',
        defId: 'draw_fill_region',
        x: 0,
        y: 0,
        strokeColor: '#dc2626',
        fillContours: contours,
        fillPattern: 'diagonal',
        fillSpacing: 10,
        fillOpacity: 0.4,
      }),
    ];

    const standalone = buildStandaloneSvgString(els, 'INFINITE', 1, 1).svg;
    expect(standalone.indexOf('gascad-hatch-')).toBeGreaterThan(-1);
    expect(standalone.indexOf('gascad-hatch-')).toBeLessThan(standalone.indexOf('<line x1="-50"'));
    expect(standalone.indexOf('gascad-hatch-')).toBeLessThan(standalone.indexOf('PE Ø25'));

    const composed = renderElementsToSvgString(els, { scaleCm: 1, scaleM: 1 });
    expect(composed.indexOf('gascad-hatch-')).toBeLessThan(composed.indexOf('<line x1="-50"'));
    expect(composed.indexOf('gascad-hatch-')).toBeLessThan(composed.indexOf('PE Ø25'));
  });

  it('無論純色／45°斜線／交叉網格或紅色填色面，絕對不計入 BOM 管長或領料數量', () => {
    const fills: CanvasElement[] = [
      makeEl({
        id: 'red_solid',
        defId: 'draw_fill_region',
        strokeColor: '#dc2626',
        fillContours: contours,
        fillPattern: 'solid',
        fillOpacity: 0.4,
        installStatus: 'NEW',
        hasMaterialAttrs: true,
        partCode: 'A010-00025',
        measureMode: 'METER',
        pipeLabelLength: '12.5',
      }),
      makeEl({
        id: 'red_diag',
        defId: 'draw_fill_region',
        strokeColor: '#dc2626',
        fillContours: contours,
        fillPattern: 'diagonal',
        fillSpacing: 8,
        fillOpacity: 0.45,
        sourceBlockId: 'custom_blk_1',
        groupId: 'grp_1',
        partCode: 'A010-00025',
      }),
      makeEl({
        id: 'red_cross',
        defId: 'draw_fill_region',
        strokeColor: '#dc2626',
        fillContours: contours,
        fillPattern: 'crosshatch',
        fillSpacing: 10,
        fillOpacity: 0.5,
      }),
    ];

    const bom = generateBomSummary(fills, []);
    expect(bom.pipes).toHaveLength(0);
    expect(bom.fittings).toHaveLength(0);
    expect(bom.totalNewPipeM).toBe(0);
    expect(bom.totalFittingCount).toBe(0);
    expect(bom.unnumberedRedCount).toBe(0);
    expect(bom.unlabeledPipeCount).toBe(0);
  });

  it('useEditorStore.fillRegionAtPoint 支援填色、同區域更新不重複疊加與單筆 Undo 還原', () => {
    const store = useEditorStore.getState();
    store.replaceElements([
      makeEl({ id: 'box1', defId: 'draw_rect', x: 100, y: 100, w: 100, h: 80 }),
    ]);
    useEditorStore.setState({ past: [], future: [], selectedIds: [] });
    store.setDrawColor('#dc2626');
    store.setDefaultFillPattern('diagonal');
    store.setDefaultFillSpacing(8);
    store.setDefaultFillOpacity(0.45);

    const r1 = useEditorStore.getState().fillRegionAtPoint({ x: 100, y: 100 });
    expect(r1.ok).toBe(true);
    expect(r1.action).toBe('created');
    expect(useEditorStore.getState().past).toHaveLength(1);

    const createdEl = useEditorStore
      .getState()
      .elements.find((e) => e.defId === 'draw_fill_region');
    expect(createdEl).toBeDefined();
    expect(createdEl!.fillPattern).toBe('diagonal');
    expect(createdEl!.fillSpacing).toBe(8);
    expect(createdEl!.fillOpacity).toBe(0.45);
    expect(isSameFillRegionGeometry(createdEl!, findEnclosedRegionAtPoint({ x: 100, y: 100 }, useEditorStore.getState().elements)!)).toBe(true);

    // 切換為交叉網格後再次點擊同一區域：應更新原填色面而非疊加第二層
    store.setDefaultFillPattern('crosshatch');
    store.setDefaultFillSpacing(16);
    const r2 = useEditorStore.getState().fillRegionAtPoint({ x: 100, y: 100 });
    expect(r2.ok).toBe(true);
    expect(r2.action).toBe('updated');
    expect(
      useEditorStore.getState().elements.filter((e) => e.defId === 'draw_fill_region')
    ).toHaveLength(1);
    expect(useEditorStore.getState().past).toHaveLength(2);

    // 單次 Undo 應還原回 45°斜線
    useEditorStore.getState().undo();
    const afterUndo1 = useEditorStore
      .getState()
      .elements.find((e) => e.defId === 'draw_fill_region');
    expect(afterUndo1?.fillPattern).toBe('diagonal');
    expect(afterUndo1?.fillSpacing).toBe(8);

    // 再 Undo 一次應移除填色面
    useEditorStore.getState().undo();
    expect(
      useEditorStore.getState().elements.filter((e) => e.defId === 'draw_fill_region')
    ).toHaveLength(0);
  });
});
