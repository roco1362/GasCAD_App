import { beforeEach, describe, expect, it } from 'vitest';
import { useEditorStore } from './useEditorStore';

describe('Undo / Redo 無限歷史堆疊與選取狀態／接龍基準還原', () => {
  beforeEach(() => {
    useEditorStore.setState({
      elements: [],
      connections: [],
      selectedIds: [],
      lastAnchoredBlockId: null,
      lastSnapChainSession: null,
      past: [],
      future: [],
      nextId: 1,
      nextGroupId: 1,
    });
  });

  it('支援超過 80 步的不限次數連續 Undo 與 Redo，不截斷歷史堆疊', () => {
    const TOTAL = 120;
    for (let i = 0; i < TOTAL; i += 1) {
      useEditorStore.getState().createAndAddElement('draw_line', i * 10, 0, [], {}, true, true);
    }

    expect(useEditorStore.getState().elements).toHaveLength(TOTAL);
    expect(useEditorStore.getState().past).toHaveLength(TOTAL);
    expect(useEditorStore.getState().future).toHaveLength(0);

    for (let i = 0; i < TOTAL; i += 1) {
      expect(useEditorStore.getState().undo()).toBe(true);
    }

    expect(useEditorStore.getState().elements).toHaveLength(0);
    expect(useEditorStore.getState().past).toHaveLength(0);
    expect(useEditorStore.getState().future).toHaveLength(TOTAL);
    expect(useEditorStore.getState().undo()).toBe(false);

    for (let i = 0; i < TOTAL; i += 1) {
      expect(useEditorStore.getState().redo()).toBe(true);
    }

    expect(useEditorStore.getState().elements).toHaveLength(TOTAL);
    expect(useEditorStore.getState().past).toHaveLength(TOTAL);
    expect(useEditorStore.getState().future).toHaveLength(0);
    expect(useEditorStore.getState().redo()).toBe(false);
  });

  it('Undo 與 Redo 精準還原當時的 selectedIds 與 lastAnchoredBlockId，且僅在新編輯時清空 Redo 堆疊', () => {
    const cBlocks = [
      {
        id: 'blk_elbow_hist',
        name: '90度彎頭',
        category: 'PE' as const,
        svgTemplate: '<line x1="-10" y1="0" x2="10" y2="0" stroke="red" />',
        connectionPoints: [
          { id: 'cp_1', x: -10, y: 0, gender: 'female' as const },
          { id: 'cp_2', x: 10, y: 0, gender: 'female' as const },
        ],
        createdAt: '2026-01-01T00:00:00.000Z',
      },
    ];
    const st = useEditorStore.getState();
    const el1 = st.createAndAddElement(cBlocks[0].id, 0, 0, cBlocks, {}, true, true);
    expect(useEditorStore.getState().selectedIds).toEqual([el1.id]);
    expect(useEditorStore.getState().lastAnchoredBlockId).toBe(el1.id);

    const el2 = useEditorStore.getState().createAndAddElement(cBlocks[0].id, 50, 0, cBlocks, {}, true, true);
    expect(useEditorStore.getState().selectedIds).toEqual([el2.id]);
    expect(useEditorStore.getState().lastAnchoredBlockId).toBe(el2.id);

    // 對 el2 旋轉 30° 與鏡射，各寫入一筆快照
    useEditorStore.getState().rotateSelected(30, cBlocks);
    expect(useEditorStore.getState().elements.find((e) => e.id === el2.id)?.angle).toBe(30);
    expect(useEditorStore.getState().selectedIds).toEqual([el2.id]);

    useEditorStore.getState().mirrorSelected('X', cBlocks);
    expect(useEditorStore.getState().elements.find((e) => e.id === el2.id)?.flipX).toBe(true);
    expect(useEditorStore.getState().selectedIds).toEqual([el2.id]);
    expect(useEditorStore.getState().lastAnchoredBlockId).toBe(el2.id);

    // Undo 1：回到未鏡射前，el2 仍維持選取與接龍基準
    expect(useEditorStore.getState().undo()).toBe(true);
    expect(useEditorStore.getState().elements.find((e) => e.id === el2.id)?.flipX).toBe(false);
    expect(useEditorStore.getState().selectedIds).toEqual([el2.id]);
    expect(useEditorStore.getState().lastAnchoredBlockId).toBe(el2.id);

    // Undo 2：回到未旋轉前，el2 仍維持選取與接龍基準
    expect(useEditorStore.getState().undo()).toBe(true);
    expect(useEditorStore.getState().elements.find((e) => e.id === el2.id)?.angle).toBe(0);
    expect(useEditorStore.getState().selectedIds).toEqual([el2.id]);
    expect(useEditorStore.getState().lastAnchoredBlockId).toBe(el2.id);

    // Undo 3：回到剛貼完 el1 時，selectedIds 與 lastAnchoredBlockId 精準還原為 el1
    expect(useEditorStore.getState().undo()).toBe(true);
    expect(useEditorStore.getState().elements.map((e) => e.id)).toEqual([el1.id]);
    expect(useEditorStore.getState().selectedIds).toEqual([el1.id]);
    expect(useEditorStore.getState().lastAnchoredBlockId).toBe(el1.id);
    expect(useEditorStore.getState().future).toHaveLength(3);

    // Redo 1：前進到剛貼完 el2，selectedIds 與 lastAnchoredBlockId 精準恢復為 el2
    expect(useEditorStore.getState().redo()).toBe(true);
    expect(useEditorStore.getState().elements.map((e) => e.id)).toEqual([el1.id, el2.id]);
    expect(useEditorStore.getState().selectedIds).toEqual([el2.id]);
    expect(useEditorStore.getState().lastAnchoredBlockId).toBe(el2.id);
    expect(useEditorStore.getState().future).toHaveLength(2);

    // 執行新編輯動作後才清空 future（Redo 堆疊）
    useEditorStore.getState().deleteSelected();
    expect(useEditorStore.getState().future).toHaveLength(0);
    expect(useEditorStore.getState().redo()).toBe(false);
  });
});
