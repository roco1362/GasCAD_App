import { beforeEach, describe, expect, it } from 'vitest';
import { PX_PER_MM } from '../constants/canvas';
import { getDefById } from '../data/blocks';
import { useEditorStore } from '../store/useEditorStore';
import type {
  BlockAttributesConfig,
  ConnectionPoint,
  CustomBlockRecord,
  ScaleContext,
} from '../types/block';
import type { CanvasElement } from '../types/element';
import { computeBlockPlacement, type SafeViewportWorld } from './blockPlacement';
import { getElementConnectionWorldPoints } from './connectionTopology';
import { localToWorld } from './geometry';

const scaleCtx: ScaleContext = { scaleCm: 1, scaleM: 1 };

const defaultSafeViewport: SafeViewportWorld = {
  center: { x: 0, y: 0 },
  bounds: { minX: -400, maxX: 400, minY: -300, maxY: 300 },
};

function makeCustomBlock(
  id: string,
  name: string,
  connectionPoints: ConnectionPoint[],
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

    const el0 = makeEl('el_0', seg.id, -40, 0);

    // 若 el1 的入口 cp_1 已連接上游（僅剩 cp_2 空閒），第 2 個圖塊對齊 el1 的 cp_2 (20, 0) → 中心位於 (40, 0)
    const p2 = computeBlockPlacement({
      defId: seg.id,
      elements: [el0, ...useEditorStore.getState().elements],
      connections: [
        { id: 'c_upstream', fromElId: el0.id, fromCpId: 'cp_2', toElId: el1.id, toCpId: 'cp_1' },
      ],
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

    // 第 3 個圖塊應持續從 el2 唯一空閒端 cp_2 (60, 0) 串接至 (80, 0)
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

  it('貼圖區純向量精準貼附：已旋轉且非對稱接續點圖塊與新圖塊接續點及幾何端點世界座標 0px 誤差重合', () => {
    const elbow = makeCustomBlock(
      'blk_asym_elbow',
      '非對稱彎頭',
      [
        { id: 'cp_in', x: 5, y: -18 },
        { id: 'cp_out', x: 22, y: 4 },
      ],
      40,
      36
    );
    const pipe = makeCustomBlock(
      'blk_pipe_in',
      '接續管',
      [
        { id: 'p_in', x: -16, y: 2 },
        { id: 'p_out', x: 24, y: 2 },
      ],
      40,
      20
    );
    const cBlocks = [elbow, pipe];
    const el1 = makeEl('el_1', elbow.id, 120, -45, { angle: -45, flipX: true });
    const el1Def = getDefById(elbow.id, cBlocks);
    const el1OutWorld = localToWorld(el1, 22, 4);

    const el1InWorld = localToWorld(el1, 5, -18);
    const el0 = makeEl('el_0', pipe.id, el1InWorld.x - 24, el1InWorld.y - 2);
    const p2 = computeBlockPlacement({
      defId: pipe.id,
      elements: [el0, el1],
      connections: [
        { id: 'c_up', fromElId: el0.id, fromCpId: 'p_out', toElId: el1.id, toCpId: 'cp_in' },
      ],
      selectedIds: [el1.id],
      safeViewport: defaultSafeViewport,
      scaleCtx,
      customBlocks: cBlocks,
    });
    expect(p2.rule).toBe('C_SNAP_CHAIN');
    expect(p2.connection?.targetCpId).toBe('cp_out');
    const el2 = makeEl('el_2', pipe.id, p2.x, p2.y, {
      angle: p2.angle ?? 0,
      flipX: Boolean(p2.flipX),
      flipY: Boolean(p2.flipY),
    });
    const el2Def = getDefById(pipe.id, cBlocks);
    const el2CpsWorld = getElementConnectionWorldPoints(el2, el2Def, scaleCtx, {});
    const el1CpsWorld = getElementConnectionWorldPoints(el1, el1Def, scaleCtx, {});
    const matchedEl2Cp = el2CpsWorld.find((cp) => cp.id === p2.connection?.sourceCpId);
    expect(matchedEl2Cp).toBeDefined();
    const el2MatchedGeomWorld = localToWorld(el2, matchedEl2Cp!.localX, matchedEl2Cp!.localY);

    expect(el1CpsWorld[1].x).toBeCloseTo(el1OutWorld.x, 3);
    expect(el1CpsWorld[1].y).toBeCloseTo(el1OutWorld.y, 3);
    expect(el2MatchedGeomWorld.x).toBeCloseTo(el1OutWorld.x, 3);
    expect(el2MatchedGeomWorld.y).toBeCloseTo(el1OutWorld.y, 3);
    expect(matchedEl2Cp!.x).toBeCloseTo(el1OutWorld.x, 3);
    expect(matchedEl2Cp!.y).toBeCloseTo(el1OutWorld.y, 3);
  });

  it('貼圖區既有圖塊在更新 blockMetadata 接續點後，自動採用最新接續點世界座標（不被舊 snapPoints 快照造成錯位）', () => {
    const valve = makeCustomBlock(
      'blk_valve_meta',
      '球閥',
      [
        { id: 'cp_1', x: -10, y: 0 },
        { id: 'cp_2', x: 10, y: 0 },
      ],
      40,
      20
    );
    // 模擬已放置於貼圖區且帶有舊 snapPoints 快照的物件
    const el1 = makeEl('el_1', valve.id, 0, 0, {
      snapPoints: [
        { id: 'cp_1', x: -10, y: 0 },
        { id: 'cp_2', x: 10, y: 0 },
      ],
    });
    const el0 = makeEl('el_0', valve.id, -40, 0);
    // 使用者事後於「設定接續點」將 cp_1/cp_2 微調至 (-20, 0) 與 (20, 0)
    const blockMetadata: Record<string, BlockAttributesConfig> = {
      [valve.id]: {
        connectionPoints: [
          { id: 'cp_1', x: -20, y: 0 },
          { id: 'cp_2', x: 20, y: 0 },
        ],
      },
    };

    const p2 = computeBlockPlacement({
      defId: valve.id,
      elements: [el0, el1],
      connections: [
        { id: 'c_up', fromElId: el0.id, fromCpId: 'cp_2', toElId: el1.id, toCpId: 'cp_1' },
      ],
      selectedIds: [el1.id],
      safeViewport: defaultSafeViewport,
      scaleCtx,
      customBlocks: [valve],
      blockMetadata,
    });
    expect(p2.rule).toBe('C_SNAP_CHAIN');
    // 應對齊最新 cp_2 (20, 0) 與新圖塊最新 cp_1 (-20, 0) → 中心位於 (40, 0)，而非舊快照的 (30, 0)
    expect(p2.x).toBeCloseTo(40, 2);
    expect(p2.y).toBeCloseTo(0, 2);
  });

  it('可伸縮管段設定自訂預設管長（短於或長於原始圖塊長度）時，點擊置入與換接點位皆精準貼合目標出口不懸空', () => {
    const upstreamBlock = makeCustomBlock(
      'blk_upstream_male',
      '上游管段',
      [{ id: 'cp_top', x: 0, y: -20, gender: 'male', guideAngle: 270 }],
      20,
      40
    );
    const fitting = makeCustomBlock(
      'blk_elbow_up',
      '上向彎頭',
      [
        { id: 'cp_in', x: 0, y: 20, gender: 'female', guideAngle: 90 },
        { id: 'cp_out', x: 0, y: -20, gender: 'female', guideAngle: 270 },
      ],
      30,
      40
    );
    // 原始管段長度 100px（在 scaleCm=1, scaleM=1 下約 2.646m），但使用者將預設管長設為 0.5m（較短）
    const pipe: CustomBlockRecord = {
      ...makeCustomBlock(
        'blk_custom_pipe',
        '英制PE管',
        [
          { id: 'cp_a', x: -50, y: 0, gender: 'male', guideAngle: 180 },
          { id: 'cp_b', x: 50, y: 0, gender: 'male', guideAngle: 0 },
        ],
        100,
        10
      ),
      isResizablePipe: true,
    };

    const customBlocks = [upstreamBlock, fitting, pipe];
    const blockMetadata: Record<string, BlockAttributesConfig> = {
      [pipe.id]: {
        isResizablePipe: true,
        defaultLengthM: 0.5,
      },
    };

    useEditorStore.setState({
      scaleCm: scaleCtx.scaleCm,
      scaleM: scaleCtx.scaleM,
      workspaceMode: 'STAMP',
    });
    const st = useEditorStore.getState();
    const fittingEl = st.createAndAddElement(
      fitting.id,
      0,
      0,
      customBlocks,
      {},
      false,
      true,
      blockMetadata
    );
    // 上游公接頭對接於 (0, 20) 佔用 cp_in，使彎頭僅剩上方母出口 cp_out (0, -20) 空閒
    const upstreamEl = makeEl('el_up', upstreamBlock.id, 0, 40);

    const placement = computeBlockPlacement({
      defId: pipe.id,
      elements: [upstreamEl, fittingEl],
      connections: [],
      selectedIds: [fittingEl.id],
      safeViewport: defaultSafeViewport,
      scaleCtx,
      customBlocks,
      blockMetadata,
    });
    expect(placement.rule).toBe('C_SNAP_CHAIN');
    expect(placement.connection?.targetElId).toBe(fittingEl.id);
    expect(placement.connection?.targetCpId).toBe('cp_out');

    const createdPipe = useEditorStore.getState().createAndAddElement(
      pipe.id,
      placement.x,
      placement.y,
      customBlocks,
      {
        ...(placement.angle !== undefined ? { angle: placement.angle } : {}),
        ...(placement.flipX !== undefined ? { flipX: placement.flipX } : {}),
        ...(placement.flipY !== undefined ? { flipY: placement.flipY } : {}),
      },
      true,
      true,
      blockMetadata,
      placement.connection
        ? {
            targetElId: placement.connection.targetElId,
            targetCpId: placement.connection.targetCpId,
            sourceCpId: placement.connection.sourceCpId,
          }
        : undefined
    );

    expect(createdPipe.lengthM).toBeCloseTo(0.5, 4);

    // 驗證實際建立的管段連接端點世界座標與彎頭出口 (0, -20) 精準貼合（無懸空位移）
    const pipeDef = getDefById(pipe.id, customBlocks);
    const createdCps = getElementConnectionWorldPoints(createdPipe, pipeDef, scaleCtx, blockMetadata);
    const matchedCp = createdCps.find((c) => c.id === placement.connection!.sourceCpId);
    expect(matchedCp).toBeDefined();
    expect(matchedCp!.x).toBeCloseTo(0, 2);
    expect(matchedCp!.y).toBeCloseTo(-20, 2);

    // 且拓撲連線必須成功建立（不會因懸空而被 reconcileConnections 移除）
    expect(useEditorStore.getState().connections.length).toBeGreaterThanOrEqual(1);
    expect(
      useEditorStore
        .getState()
        .connections.some(
          (e) =>
            (e.fromElId === fittingEl.id && e.toElId === createdPipe.id) ||
            (e.fromElId === createdPipe.id && e.toElId === fittingEl.id)
        )
    ).toBe(true);
  });
});
