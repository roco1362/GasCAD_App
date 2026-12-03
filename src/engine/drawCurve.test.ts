import { beforeEach, describe, expect, it } from 'vitest';
import { getDefById } from '../data/blocks';
import { useEditorStore } from '../store/useEditorStore';
import type { CanvasElement } from '../types/element';
import { buildCustomBlockFromElements, extractElementsFromCustomBlock } from './customBlockBuilder';
import {
  computeCurvePatchFromWorldPoints,
  computeQuadBezierLength,
  computeResizedDrawCurvePatch,
  ctrlPointFromCurveMid,
  evalQuadBezier,
  getDrawCurveMetrics,
  getElementWorldBounds,
} from './geometry';
import { getElementNodes } from './nodes';
import { getToolCursor } from './toolCursors';

function makeCurve(overrides: Partial<CanvasElement> = {}): CanvasElement {
  return {
    id: 'el_curve_1',
    defId: 'draw_curve',
    x: 50,
    y: -10,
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
    x1: -50,
    y1: 10,
    x2: 50,
    y2: 10,
    cx: 0,
    cy: -30,
    strokeColor: '#dc2626',
    strokeWidth: 2.2,
    strokeDash: false,
    ...overrides,
  };
}

describe('繪製曲線（draw_curve）幾何計算、節點吸附、圖塊封裝與尺寸調整', () => {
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

  it('ctrlPointFromCurveMid 反推之控制點能讓二次貝茲曲線於 t=0.5 精準通過目標中點', () => {
    const p1 = { x: 10, y: 20 };
    const p2 = { x: 130, y: 60 };
    const desiredMid = { x: 75, y: -15 };
    const ctrl = ctrlPointFromCurveMid(p1, p2, desiredMid);
    const actualMid = evalQuadBezier(p1, ctrl, p2, 0.5);

    expect(actualMid.x).toBeCloseTo(desiredMid.x, 6);
    expect(actualMid.y).toBeCloseTo(desiredMid.y, 6);
  });

  it('getDrawCurveMetrics 正確計算弦長、彎度高、曲線中點與大於弦長之弧長', () => {
    // 世界座標 p1=(0,0), p2=(100,0), ctrl=(50,-40) => B(0.5)=(50,-20), bendPx = +20
    const curve = makeCurve();
    const m = getDrawCurveMetrics(curve);

    expect(m.p1.x).toBeCloseTo(0, 4);
    expect(m.p1.y).toBeCloseTo(0, 4);
    expect(m.p2.x).toBeCloseTo(100, 4);
    expect(m.p2.y).toBeCloseTo(0, 4);
    expect(m.mid.x).toBeCloseTo(50, 4);
    expect(m.mid.y).toBeCloseTo(-20, 4);
    expect(m.chordPx).toBeCloseTo(100, 4);
    expect(m.bendPx).toBeCloseTo(20, 4);
    expect(m.arcLengthPx).toBeGreaterThan(100);
    expect(m.arcLengthPx).toBeCloseTo(computeQuadBezierLength(m.p1, m.ctrl, m.p2, 24), 4);
  });

  it('getElementNodes 回傳曲線兩端點與曲線上中點 B(0.5)，且邊界完整涵蓋弧頂', () => {
    const curve = makeCurve();
    const nodes = getElementNodes(curve, { scaleCm: 1, scaleM: 1 });
    expect(nodes).toHaveLength(3);
    expect(nodes[0]).toMatchObject({ x: 0, y: 0, kind: 'endpoint' });
    expect(nodes[1]).toMatchObject({ x: 100, y: 0, kind: 'endpoint' });
    expect(nodes[2]).toMatchObject({ x: 50, y: -20, kind: 'midpoint' });

    const bounds = getElementWorldBounds(curve, { scaleCm: 1, scaleM: 1 });
    expect(bounds.minX).toBeLessThanOrEqual(0);
    expect(bounds.maxX).toBeGreaterThanOrEqual(100);
    expect(bounds.minY).toBeLessThanOrEqual(-20);
    expect(bounds.maxY).toBeGreaterThanOrEqual(0);
  });

  it('computeResizedDrawCurvePatch 支援 start / center / end 調整弦長與彎度', () => {
    const curve = makeCurve(); // p1=(0,0), p2=(100,0), bend=+20

    // 固定起點延長弦長至 160px
    const pStart = computeResizedDrawCurvePatch(curve, { chordPx: 160, anchor: 'start' });
    const mStart = getDrawCurveMetrics({ ...curve, ...pStart });
    expect(mStart.p1.x).toBeCloseTo(0, 4);
    expect(mStart.p2.x).toBeCloseTo(160, 4);
    expect(mStart.chordPx).toBeCloseTo(160, 4);
    expect(mStart.bendPx).toBeCloseTo(20, 4);

    // 置中修改彎度為 -30px（反方向彎曲）
    const pBend = computeResizedDrawCurvePatch(curve, { bendPx: -30, anchor: 'center' });
    const mBend = getDrawCurveMetrics({ ...curve, ...pBend });
    expect(mBend.p1.x).toBeCloseTo(0, 4);
    expect(mBend.p2.x).toBeCloseTo(100, 4);
    expect(mBend.bendPx).toBeCloseTo(-30, 4);
    expect(mBend.mid.y).toBeCloseTo(30, 4);

    // 固定終點縮短弦長至 60px
    const pEnd = computeResizedDrawCurvePatch(curve, { chordPx: 60, anchor: 'end' });
    const mEnd = getDrawCurveMetrics({ ...curve, ...pEnd });
    expect(mEnd.p2.x).toBeCloseTo(100, 4);
    expect(mEnd.p1.x).toBeCloseTo(40, 4);
    expect(mEnd.chordPx).toBeCloseTo(60, 4);
  });

  it('曲線可封裝為自訂圖塊並在旋轉後無損拆解還原真實世界曲線幾何', () => {
    const curve = makeCurve();
    const customBlock = buildCustomBlockFromElements([curve], 'PE', { scaleCm: 1, scaleM: 1 }, []);
    expect(customBlock).not.toBeNull();
    if (!customBlock) return;
    expect(customBlock.sourceElements).toHaveLength(1);
    expect(customBlock.sourceElements?.[0].defId).toBe('draw_curve');

    const customDef = getDefById(customBlock.id, [customBlock]);
    expect(customDef?.isCustom).toBe(true);

    const placed: CanvasElement = {
      ...curve,
      id: 'el_custom_1',
      defId: customBlock.id,
      x: 200,
      y: 100,
      angle: 90,
      flipX: false,
      flipY: false,
    };
    const { elements: extracted } = extractElementsFromCustomBlock(placed, customDef, 10, [
      customBlock,
    ]);
    expect(extracted).toHaveLength(1);
    expect(extracted[0].defId).toBe('draw_curve');

    const extractedMetrics = getDrawCurveMetrics(extracted[0]);
    expect(extractedMetrics.chordPx).toBeCloseTo(100, 3);
    expect(Math.abs(extractedMetrics.bendPx)).toBeCloseTo(20, 3);
  });

  it('useEditorStore.resizeSelectedDrawCurve 支援修改曲線、Undo 還原與鎖定防呆', () => {
    const st = useEditorStore.getState();
    const patch = computeCurvePatchFromWorldPoints(
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 50, y: -40 },
      { scaleCm: 1, scaleM: 1 }
    );
    const el = st.createAndAddElement('draw_curve', patch.x ?? 0, patch.y ?? 0, [], patch);
    expect(useEditorStore.getState().selectedIds).toEqual([el.id]);

    useEditorStore.getState().resizeSelectedDrawCurve({ chordPx: 140, bendPx: 35 }, true);
    let cur = useEditorStore.getState().elements.find((item) => item.id === el.id)!;
    expect(getDrawCurveMetrics(cur).chordPx).toBeCloseTo(140, 3);
    expect(getDrawCurveMetrics(cur).bendPx).toBeCloseTo(35, 3);

    // Undo 還原
    expect(useEditorStore.getState().undo()).toBe(true);
    cur = useEditorStore.getState().elements.find((item) => item.id === el.id)!;
    expect(getDrawCurveMetrics(cur).chordPx).toBeCloseTo(100, 3);
    expect(getDrawCurveMetrics(cur).bendPx).toBeCloseTo(20, 3);

    // 鎖定後不得修改
    useEditorStore.getState().toggleLockSelected();
    useEditorStore.getState().resizeSelectedDrawCurve({ chordPx: 200, bendPx: 50 }, true);
    cur = useEditorStore.getState().elements.find((item) => item.id === el.id)!;
    expect(getDrawCurveMetrics(cur).chordPx).toBeCloseTo(100, 3);
  });

  it('CURVE 工具具備專屬自訂鼠標樣式', () => {
    const cursor = getToolCursor('CURVE', false);
    expect(cursor).toContain('data:image/svg+xml');
    expect(cursor).not.toEqual(getToolCursor('LINE', false));
    expect(cursor).not.toEqual(getToolCursor('SELECT', false));
  });
});
