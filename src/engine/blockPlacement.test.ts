import { beforeEach, describe, expect, it } from 'vitest';
import { PX_PER_MM } from '../constants/canvas';
import { useEditorStore } from '../store/useEditorStore';
import type { CustomBlockRecord, ScaleContext } from '../types/block';
import type { CanvasElement } from '../types/element';
import { computeBlockPlacement, type SafeViewportWorld } from './blockPlacement';

const scaleCtx: ScaleContext = { scaleCm: 1, scaleM: 1 };

const defaultSafeViewport: SafeViewportWorld = {
  center: { x: 0, y: 0 },
  bounds: { minX: -400, maxX: 400, minY: -300, maxY: 300 },
};

function makeCustomBlock(
  id: string,
  name: string,
  connectionPoints: Array<{ id: string; x: number; y: number }>,
  width = 40,
  height = 24
): CustomBlockRecord {
  return {
    id,
    name,
    category: 'PE',
    svgTemplate: `<rect x="${-width / 2}" y="${-height / 2}" width="${width}" height="${height}" />`,
    ports: [],
    connectionPoints,
    customBounds: { width, height },
    createdAt: '2026-01-01T00:00:00.000Z',
  };
}

function makeEl(
  id: string,
  defId: string,
  x: number,
  y: number,
  extra: Partial<CanvasElement> = {}
): CanvasElement {
  return {
    id,
    defId,
    x,
    y,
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
    ...extra,
  };
}

describe('圖塊放置三大分類規則（computeBlockPlacement）', () => {
  beforeEach(() => {
    useEditorStore.setState({
      elements: [],
      connections: [],
      selectedIds: [],
      past: [],
      future: [],
      nextId: 1,
      nextGroupId: 1,
    });
  });

  it('規則 A：無接續點圖塊在空白畫布直接放於安全可視正中央；中央被佔用時以 20mm 步進搜尋空白區', () => {
    const noCpBlock = makeCustomBlock('blk_no_cp', '表箱', [], 40, 24);

    const first = computeBlockPlacement({
      defId: noCpBlock.id,
      elements: [],
      connections: [],
      selectedIds: [],
      safeViewport: defaultSafeViewport,
      scaleCtx,
      customBlocks: [noCpBlock],
    });
    expect(first.rule).toBe('A_BLANK_AREA');
    expect(first.x).toBeCloseTo(0, 2);
    expect(first.y).toBeCloseTo(0, 2);

    const second = computeBlockPlacement({
      defId: noCpBlock.id,
      elements: [makeEl('el_1', noCpBlock.id, first.x, first.y)],
      connections: [],
      selectedIds: ['el_1'],
      safeViewport: defaultSafeViewport,
      scaleCtx,
      customBlocks: [noCpBlock],
    });
    expect(second.rule).toBe('A_BLANK_AREA');
    // 第一優先往右搜尋，寬度 40 + 5mm 間距 (~18.9px) → 20mm (~75.6px) 足夠完全不重疊
    expect(second.x).toBeCloseTo(20 * PX_PER_MM, 1);
    expect(second.y).toBeCloseTo(0, 1);
  });

  it('規則 A：安全可視範圍擁擠無空位時，保底放於正中央向右下偏移 (15mm, 15mm)', () => {
    const bigBlock = makeCustomBlock('blk_big', '大表箱', [], 80, 80);
    const tightViewport: SafeViewportWorld = {
      center: { x: 10, y: 20 },
      bounds: { minX: -45, maxX: 65, minY: -35, maxY: 75 },
    };

    const res = computeBlockPlacement({
      defId: bigBlock.id,
      elements: [makeEl('el_1', bigBlock.id, 10, 20)],
      connections: [],
      selectedIds: [],
      safeViewport: tightViewport,
      scaleCtx,
      customBlocks: [bigBlock],
    });
    expect(res.rule).toBe('A_BLANK_AREA');
    expect(res.x).toBeCloseTo(10 + 15 * PX_PER_MM, 1);
    expect(res.y).toBeCloseTo(20 + 15 * PX_PER_MM, 1);
  });

  it('規則 B：有接續點但無選取物件時放於正中央；中心重疊時向右下偏移 (10mm, 10mm)', () => {
    const valve = makeCustomBlock(
      'blk_valve',
      '球閥',
      [
        { id: 'cp_1', x: -20, y: 0 },
        { id: 'cp_2', x: 20, y: 0 },
      ],
      40,
      24
    );

    const first = computeBlockPlacement({
      defId: valve.id,
      elements: [],
      connections: [],
      selectedIds: [],
      safeViewport: defaultSafeViewport,
      scaleCtx,
      customBlocks: [valve],
    });
    expect(first.rule).toBe('B_VIEWPORT_CENTER');
    expect(first.x).toBeCloseTo(0, 2);
    expect(first.y).toBeCloseTo(0, 2);

    const second = computeBlockPlacement({
      defId: valve.id,
      elements: [makeEl('el_1', valve.id, 0, 0)],
      connections: [],
      selectedIds: [],
      safeViewport: defaultSafeViewport,
      scaleCtx,
      customBlocks: [valve],
    });
    expect(second.rule).toBe('B_VIEWPORT_CENTER');
    expect(second.x).toBeCloseTo(10 * PX_PER_MM, 1);
    expect(second.y).toBeCloseTo(10 * PX_PER_MM, 1);
  });

  it('規則 C：已選取具空閒接續點物件時自動吸附串接，轉移選取並寫入單筆原子 Undo', () => {
    const seg = makeCustomBlock(
      'blk_seg',
      '直管段',
      [
        { id: 'cp_1', x: -20, y: 0 },
        { id: 'cp_2', x: 20, y: 0 },
      ],
      40,
      20
    );

    const st = useEditorStore.getState();
    const el1 = st.createAndAddElement(seg.id, 0, 0, [seg], {}, true, true, {});
    expect(useEditorStore.getState().selectedIds).toEqual([el1.id]);

    // 第 2 個圖塊應自動對齊 el1 的出口端 cp_2 (20, 0) 與新圖塊入口端 cp_1 (-20, 0) → 中心位於 (40, 0)
    const p2 = computeBlockPlacement({
      defId: seg.id,
      elements: useEditorStore.getState().elements,
      connections: useEditorStore.getState().connections,
      selectedIds: useEditorStore.getState().selectedIds,
      safeViewport: defaultSafeViewport,
      scaleCtx,
      customBlocks: [seg],
    });
    expect(p2.rule).toBe('C_SNAP_CHAIN');
    expect(p2.x).toBeCloseTo(40, 2);
    expect(p2.y).toBeCloseTo(0, 2);
    expect(p2.connection).toEqual({
      targetElId: el1.id,
      targetCpId: 'cp_2',
      sourceCpId: 'cp_1',
      snapPointWorld: { x: 20, y: 0 },
    });

    const el2 = useEditorStore.getState().createAndAddElement(
      seg.id,
      p2.x,
      p2.y,
      [seg],
      {},
      true,
      true,
      {},
      p2.connection
        ? {
            targetElId: p2.connection.targetElId,
            targetCpId: p2.connection.targetCpId,
            sourceCpId: p2.connection.sourceCpId,
          }
        : undefined
    );
    expect(useEditorStore.getState().selectedIds).toEqual([el2.id]);
    expect(useEditorStore.getState().connections.length).toBe(1);

    // 第 3 個圖塊應持續從 el2 的出口端 cp_2 (60, 0) 串接至 (80, 0)
    const p3 = computeBlockPlacement({
      defId: seg.id,
      elements: useEditorStore.getState().elements,
      connections: useEditorStore.getState().connections,
      selectedIds: useEditorStore.getState().selectedIds,
      safeViewport: defaultSafeViewport,
      scaleCtx,
      customBlocks: [seg],
    });
    expect(p3.rule).toBe('C_SNAP_CHAIN');
    expect(p3.x).toBeCloseTo(80, 2);
    expect(p3.y).toBeCloseTo(0, 2);
    expect(p3.connection?.targetElId).toBe(el2.id);
    expect(p3.connection?.targetCpId).toBe('cp_2');

    // 執行一次 Undo 必須同時還原 el2、連線紀錄與選取焦點回 el1
    useEditorStore.getState().undo();
    expect(useEditorStore.getState().elements.map((e) => e.id)).toEqual([el1.id]);
    expect(useEditorStore.getState().connections.length).toBe(0);
    expect(useEditorStore.getState().selectedIds).toEqual([el1.id]);
  });

  it('規則 B 降級：選取物件的所有接續點均已配對佔用時，退回安全可視正中央放置', () => {
    const singleCp = makeCustomBlock('blk_cap', '管帽', [{ id: 'cp_1', x: -10, y: 0 }], 20, 20);
    const el1 = makeEl('el_1', singleCp.id, -100, 0);
    const el2 = makeEl('el_2', singleCp.id, -100, 0);

    const res = computeBlockPlacement({
      defId: singleCp.id,
      elements: [el1, el2],
      connections: [
        { id: 'c1', fromElId: 'el_1', fromCpId: 'cp_1', toElId: 'el_2', toCpId: 'cp_1' },
      ],
      selectedIds: ['el_2'],
      safeViewport: defaultSafeViewport,
      scaleCtx,
      customBlocks: [singleCp],
    });
    expect(res.rule).toBe('B_VIEWPORT_CENTER');
    expect(res.x).toBeCloseTo(0, 2);
    expect(res.y).toBeCloseTo(0, 2);
  });
});
