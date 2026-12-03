import { describe, expect, it } from 'vitest';
import { customRecordToBlockDef } from '../data/blocks';
import { useEditorStore } from '../store/useEditorStore';
import type { CanvasElement } from '../types/element';
import {
  buildCustomBlockFromElements,
  extractElementsFromCustomBlock,
} from './customBlockBuilder';

const scaleCtx = { scaleCm: 1, scaleM: 1 };

function makeLine(id: string, x1: number, y1: number, x2: number, y2: number): CanvasElement {
  const cx = (x1 + x2) / 2;
  const cy = (y1 + y2) / 2;
  return {
    id,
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
    x1: x1 - cx,
    y1: y1 - cy,
    x2: x2 - cx,
    y2: y2 - cy,
    strokeColor: '#dc2626',
    strokeWidth: 2.2,
  };
}

describe('自訂圖塊建立與解除群組拆解', () => {
  it('建立自訂圖塊時保留 sourceElements，旋轉位移後解除群組能精準還原各線段', () => {
    const l1 = makeLine('el_1', 0, 0, 100, 0);
    const l2 = makeLine('el_2', 100, 0, 100, 80);

    const rec = buildCustomBlockFromElements([l1, l2], 'PE', scaleCtx, []);
    expect(rec).not.toBeNull();
    expect(rec!.sourceElements).toHaveLength(2);

    const def = customRecordToBlockDef(rec!);
    const placed: CanvasElement = {
      id: 'el_10',
      defId: rec!.id,
      x: 200,
      y: 300,
      angle: 90,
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
    };

    const { elements, nextId } = extractElementsFromCustomBlock(placed, def, 11, [rec!]);
    expect(elements).toHaveLength(2);
    expect(nextId).toBe(13);
    expect(elements.every((e) => e.groupId === null && e.defId === 'draw_line')).toBe(true);
    // 原本水平線段旋轉 90° 後應變為垂直線段（dx ≈ 0, |dy| ≈ 100）
    const first = elements[0];
    expect(Math.abs((first.x2 ?? 0) - (first.x1 ?? 0))).toBeLessThan(0.5);
    expect(Math.abs((first.y2 ?? 0) - (first.y1 ?? 0))).toBeCloseTo(100, 1);
  });

  it('將多物件存成自訂圖塊並點出至畫布時，保持為單一整體圖塊實例，並可手動解除群組還原獨立線段', () => {
    const l1 = makeLine('el_1', 0, 0, 100, 0);
    const l2 = makeLine('el_2', 100, 0, 100, 80);
    const rec = buildCustomBlockFromElements([l1, l2], 'PE', scaleCtx, [])!;
    expect(rec.connectionPoints).toEqual([]);
    expect(rec.isResizablePipe).toBe(false);

    useEditorStore.setState({
      elements: [],
      connections: [],
      selectedIds: [],
      nextId: 1,
      nextGroupId: 1,
      past: [],
      future: [],
    });

    const added = useEditorStore
      .getState()
      .createAndAddElement(rec.id, 150, 200, [rec], {}, true, false);
    const st = useEditorStore.getState();

    // 置入後不自動選取、不自動拆散，保持為單一整體圖塊實例（無干擾幾何端點）
    expect(st.selectedIds).toEqual([]);
    expect(st.elements).toHaveLength(1);
    expect(st.elements[0].defId).toBe(rec.id);

    // 需要編輯內部線段時，可手動呼叫 ungroupCustomBlock 拆解還原為 2 條獨立線段
    const count = st.ungroupCustomBlock(added.id, [rec]);
    expect(count).toBe(2);
    expect(useEditorStore.getState().elements).toHaveLength(2);
    expect(useEditorStore.getState().selectedIds).toHaveLength(2);
  });
});
