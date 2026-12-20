import { describe, expect, it } from 'vitest';
import { customRecordToBlockDef } from '../data/blocks';
import { useEditorStore } from '../store/useEditorStore';
import type { BlockAttributesConfig, CustomBlockRecord } from '../types/block';
import type { CanvasElement } from '../types/element';
import {
  buildCustomBlockFromElements,
  buildLibraryBlockFromCanvasElements,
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

  it('貼圖區既有圖塊拖入目標類別時會建立新圖塊、保留屬性與轉換後接續點並覆寫圖塊類別，且禁止拖入常用類別', () => {
    const sourceBlock: CustomBlockRecord = {
      id: 'custom_pe_pipe_src',
      name: 'PE直管',
      category: 'PE',
      svgTemplate: '<g><line x1="-40" y1="0" x2="40" y2="0" stroke="#16a34a" stroke-width="2" /></g>',
      ports: [],
      connectionPoints: [
        { id: 'cp_1', x: -40, y: 0, gender: 'male', guideAngle: 180 },
        { id: 'cp_2', x: 40, y: 0, gender: 'female', guideAngle: 0 },
      ],
      isResizablePipe: true,
      customBounds: { width: 80, height: 24 },
      createdAt: '2026-12-20T00:00:00.000Z',
    };

    const blockMetadata: Record<string, BlockAttributesConfig> = {
      [sourceBlock.id]: {
        name: 'PE直管',
        partCodePrefix: 'A01',
        partCodeSuffix: '000050',
        category: 'PE',
        baseCategory: 'PE',
        measureMode: 'METER',
        spec: '50',
        isResizablePipe: true,
        connectionPoints: sourceBlock.connectionPoints,
        defaultColor: '#16a34a',
        defaultStrokeWidth: 2.5,
        defaultLengthM: 1,
        defaultShowLabel: true,
        defaultFontSize: 13,
        defaultLabelColor: '#1e293b',
      },
    };

    // 畫布上已旋轉 90° 的既有圖塊實例
    const placedEl: CanvasElement = {
      id: 'el_stamp_1',
      defId: sourceBlock.id,
      x: 300,
      y: 220,
      angle: 90,
      flipX: false,
      flipY: false,
      locked: false,
      groupId: null,
      material: 'PE',
      diameter: '50',
      lengthM: 2.5,
      omitDraw: false,
      customText: '',
      showLabel: true,
      labelAngle: 0,
      strokeColor: '#16a34a',
      strokeWidth: 2.5,
      fontSize: 13,
      labelColor: '#1e293b',
    };

    // 1. 常用類別（FAVORITES）嚴格禁止拖入
    const favBlocked = buildLibraryBlockFromCanvasElements(
      [placedEl],
      'FAVORITES',
      scaleCtx,
      [sourceBlock],
      blockMetadata,
      []
    );
    expect(favBlocked).toBeNull();

    // 2. 拖入目標類別「VI」（cat_vi）→ 建立新圖塊、類別改為 cat_vi、保留全屬性與旋轉後的接續點
    const built = buildLibraryBlockFromCanvasElements(
      [placedEl],
      'cat_vi',
      scaleCtx,
      [sourceBlock],
      blockMetadata,
      []
    );
    expect(built).not.toBeNull();
    const { block, metadata } = built!;

    expect(block.id).not.toBe(sourceBlock.id);
    expect(block.category).toBe('cat_vi');
    expect(metadata.category).toBe('cat_vi');
    expect(metadata.baseCategory).toBe('cat_vi');
    expect(metadata.name).toBe('PE直管');
    expect(metadata.partCodePrefix).toBe('A01');
    expect(metadata.partCodeSuffix).toBe('000050');
    expect(metadata.measureMode).toBe('METER');
    expect(metadata.spec).toBe('50');
    expect(block.isResizablePipe).toBe(true);
    expect(metadata.isResizablePipe).toBe(true);
    expect(metadata.defaultLengthM).toBe(2.5);
    expect(metadata.defaultLabelColor).toBe('#1e293b');
    expect(metadata.defaultAngle).toBe(0);
    // 不應把動態標籤 <text> 烘焙進 svgTemplate 避免二次置入時重疊
    expect(block.svgTemplate).not.toContain('<text');

    // 原 (-40, 0) / (40, 0) 旋轉 90° 後變為 (0, -40) 朝上(90) 與 (0, 40) 朝下(270)
    expect(block.connectionPoints).toHaveLength(2);
    expect(block.connectionPoints![0]).toMatchObject({
      id: 'cp_1',
      x: 0,
      y: -40,
      gender: 'male',
      guideAngle: 90,
    });
    expect(block.connectionPoints![1]).toMatchObject({
      id: 'cp_2',
      x: 0,
      y: 40,
      gender: 'female',
      guideAngle: 270,
    });

    // 3. 多物件拖入目標類別同樣同步設定 category 與 baseCategory
    const multiBuilt = buildLibraryBlockFromCanvasElements(
      [makeLine('m1', 0, 0, 50, 0), makeLine('m2', 50, 0, 50, 50)],
      'cat_vi',
      scaleCtx,
      [sourceBlock],
      blockMetadata,
      []
    );
    expect(multiBuilt).not.toBeNull();
    expect(multiBuilt!.block.category).toBe('cat_vi');
    expect(multiBuilt!.metadata.category).toBe('cat_vi');
    expect(multiBuilt!.metadata.baseCategory).toBe('cat_vi');
  });
});
