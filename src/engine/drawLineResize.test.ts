import { beforeEach, describe, expect, it } from 'vitest';
import { useEditorStore } from '../store/useEditorStore';
import type { CanvasElement } from '../types/element';
import { computeResizedDrawLinePatch, getDrawLineMetrics } from './geometry';

function makeLine(overrides: Partial<CanvasElement> = {}): CanvasElement {
  return {
    id: 'el_line_1',
    defId: 'draw_line',
    x: 50,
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
    x1: -50,
    y1: 0,
    x2: 50,
    y2: 0,
    strokeColor: '#dc2626',
    strokeWidth: 2.2,
    strokeDash: false,
    ...overrides,
  };
}

describe('三向直線尺寸量測與浮動功能列修改尺寸', () => {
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

  it('正確計算旋轉與鏡像後直線的真實世界端點、長度與角度', () => {
    const line = makeLine({ x: 100, y: 100, angle: -45, x1: -50, y1: 0, x2: 50, y2: 0 });
    const m = getDrawLineMetrics(line);
    expect(m.lengthPx).toBeCloseTo(100, 4);
    expect(m.angleDeg).toBeCloseTo(-45, 2);
  });

  it('依固定起點（start）修改長度時，起點不動且終點沿原方向延伸', () => {
    const line = makeLine(); // (0, 0) -> (100, 0)
    const patch = computeResizedDrawLinePatch(line, { lengthPx: 150, anchor: 'start' });
    const updated = { ...line, ...patch };
    const m = getDrawLineMetrics(updated);

    expect(m.p1.x).toBeCloseTo(0, 4);
    expect(m.p1.y).toBeCloseTo(0, 4);
    expect(m.p2.x).toBeCloseTo(150, 4);
    expect(m.p2.y).toBeCloseTo(0, 4);
    expect(m.lengthPx).toBeCloseTo(150, 4);
  });

  it('依置中伸縮（center）修改長度時，中心點不動且兩端對稱延伸', () => {
    const line = makeLine(); // (0, 0) -> (100, 0), mid = (50, 0)
    const patch = computeResizedDrawLinePatch(line, { lengthPx: 200, anchor: 'center' });
    const updated = { ...line, ...patch };
    const m = getDrawLineMetrics(updated);

    expect(m.p1.x).toBeCloseTo(-50, 4);
    expect(m.p2.x).toBeCloseTo(150, 4);
    expect(m.lengthPx).toBeCloseTo(200, 4);
    expect(updated.x).toBeCloseTo(50, 4);
    expect(updated.y).toBeCloseTo(0, 4);
  });

  it('依固定終點（end）修改長度時，終點不動且起點反向延伸', () => {
    const line = makeLine(); // (0, 0) -> (100, 0)
    const patch = computeResizedDrawLinePatch(line, { lengthPx: 40, anchor: 'end' });
    const updated = { ...line, ...patch };
    const m = getDrawLineMetrics(updated);

    expect(m.p2.x).toBeCloseTo(100, 4);
    expect(m.p1.x).toBeCloseTo(60, 4);
    expect(m.lengthPx).toBeCloseTo(40, 4);
  });

  it('可針對曾旋轉過的直線保留原傾斜角度並精準套用新長度', () => {
    const line = makeLine({ x: 0, y: 0, angle: -45, x1: -50, y1: 0, x2: 50, y2: 0 });
    const before = getDrawLineMetrics(line);
    const patch = computeResizedDrawLinePatch(line, { lengthPx: 200, anchor: 'start' });
    const updated = { ...line, ...patch };
    const after = getDrawLineMetrics(updated);

    expect(updated.angle).toBe(0);
    expect(after.p1.x).toBeCloseTo(before.p1.x, 4);
    expect(after.p1.y).toBeCloseTo(before.p1.y, 4);
    expect(after.lengthPx).toBeCloseTo(200, 4);
    expect(after.angleDeg).toBeCloseTo(-45, 2);
  });

  it('可透過指定角度將直線精準改為 -90° 垂直並保留長度', () => {
    const line = makeLine(); // (0, 0) -> (100, 0)
    const patch = computeResizedDrawLinePatch(line, { angleDeg: -90, anchor: 'start' });
    const updated = { ...line, ...patch };
    const m = getDrawLineMetrics(updated);

    expect(m.p1.x).toBeCloseTo(0, 4);
    expect(m.p1.y).toBeCloseTo(0, 4);
    expect(m.p2.x).toBeCloseTo(0, 4);
    expect(m.p2.y).toBeCloseTo(-100, 4);
    expect(m.lengthPx).toBeCloseTo(100, 4);
    expect(m.angleDeg).toBeCloseTo(-90, 2);
  });

  it('useEditorStore.resizeSelectedDrawLine 支援修改長度、Undo 復原，且鎖定時不修改', () => {
    const st = useEditorStore.getState();
    const el = st.createAndAddElement('draw_line', 50, 0, [], {
      x1: -50,
      y1: 0,
      x2: 50,
      y2: 0,
    });
    expect(useEditorStore.getState().selectedIds).toEqual([el.id]);

    useEditorStore.getState().resizeSelectedDrawLine({ lengthPx: 180, anchor: 'start' }, true);
    let cur = useEditorStore.getState().elements.find((item) => item.id === el.id)!;
    expect(getDrawLineMetrics(cur).lengthPx).toBeCloseTo(180, 4);

    // Undo 還原至 100px
    expect(useEditorStore.getState().undo()).toBe(true);
    cur = useEditorStore.getState().elements.find((item) => item.id === el.id)!;
    expect(getDrawLineMetrics(cur).lengthPx).toBeCloseTo(100, 4);

    // 鎖定後不得修改尺寸
    useEditorStore.getState().toggleLockSelected();
    useEditorStore.getState().resizeSelectedDrawLine({ lengthPx: 250, anchor: 'center' }, true);
    cur = useEditorStore.getState().elements.find((item) => item.id === el.id)!;
    expect(getDrawLineMetrics(cur).lengthPx).toBeCloseTo(100, 4);
  });
});
