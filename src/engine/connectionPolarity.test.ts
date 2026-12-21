import { describe, expect, it } from 'vitest';
import type { BlockAttributesConfig, BlockDef, CustomBlockRecord, ScaleContext } from '../types/block';
import type { CanvasElement } from '../types/element';
import { computeBlockPlacement } from './blockPlacement';
import {
  areConnectionGendersCompatible,
  classifyBlockConnectionGenders,
  ensureConnectionPointGenders,
  migrateLibraryConnectionGenders,
} from './connectionPolarity';
import { computePipeResizeWithTopology, getElementConnectionWorldPoints, reconcileConnections } from './connectionTopology';
import { doElementPrimitivesIntersect } from './dragIntersections';
import { findClosestEndpointSnapPair, findNearbyAndSnapNode, getElementNodes } from './nodes';

describe('connectionPolarity', () => {
  it('直管類（isResizablePipe 或直管名稱）兩端預設為公（male）', () => {
    expect(classifyBlockConnectionGenders({ name: '英制PE管', isResizablePipe: true }, 2)).toEqual([
      'male',
      'male',
    ]);
    expect(classifyBlockConnectionGenders({ name: 'GIP直管' }, 2)).toEqual(['male', 'male']);
  });

  it('一般管件類（彎頭、三通、四通、大小頭、套管、管帽）預設為母（female）', () => {
    expect(classifyBlockConnectionGenders({ name: '90度彎頭' }, 2)).toEqual(['female', 'female']);
    expect(classifyBlockConnectionGenders({ name: 'PE電融三通' }, 3)).toEqual([
      'female',
      'female',
      'female',
    ]);
    expect(classifyBlockConnectionGenders({ name: '大小頭' }, 2)).toEqual(['female', 'female']);
    expect(classifyBlockConnectionGenders({ name: '由令套管' }, 2)).toEqual(['female', 'female']);
    expect(classifyBlockConnectionGenders({ name: '管帽' }, 1)).toEqual(['female']);
  });

  it('內外牙彎頭 / 街頭 / 補心：第 1 點為公（male），其餘為母（female）', () => {
    expect(classifyBlockConnectionGenders({ name: '內外牙彎頭' }, 2)).toEqual(['male', 'female']);
    expect(classifyBlockConnectionGenders({ name: '大小頭補心' }, 2)).toEqual(['male', 'female']);
    expect(classifyBlockConnectionGenders({ name: '內外牙三通' }, 3)).toEqual([
      'male',
      'female',
      'female',
    ]);
  });

  it('閥件與設備：一般內牙預設母（female），外牙考克 / 表接頭首點預設公（male）', () => {
    expect(classifyBlockConnectionGenders({ name: 'PE球塞閥' }, 2)).toEqual(['female', 'female']);
    expect(classifyBlockConnectionGenders({ name: '整壓器' }, 2)).toEqual(['female', 'female']);
    expect(classifyBlockConnectionGenders({ name: '外牙考克' }, 2)).toEqual(['male', 'female']);
    expect(classifyBlockConnectionGenders({ name: '表接頭' }, 1)).toEqual(['male']);
  });

  it('未明確命名之圖塊：1 個點設公（male），2 個以上設母（female）', () => {
    expect(classifyBlockConnectionGenders({ name: '自訂符號A' }, 1)).toEqual(['male']);
    expect(classifyBlockConnectionGenders({ name: '自訂符號B' }, 2)).toEqual(['female', 'female']);
  });

  it('ensureConnectionPointGenders 僅補齊未設定 gender 的點，不覆寫已有設定', () => {
    const res = ensureConnectionPointGenders(
      [
        { id: 'cp_1', x: 0, y: 0, gender: 'female' },
        { id: 'cp_2', x: 20, y: 0 },
      ],
      { name: '直管', isResizablePipe: true }
    );
    expect(res.changed).toBe(true);
    expect(res.points).toEqual([
      { id: 'cp_1', x: 0, y: 0, gender: 'female' },
      { id: 'cp_2', x: 20, y: 0, gender: 'male' },
    ]);
  });

  it('migrateLibraryConnectionGenders 同時遷移 customBlocks 與 blockMetadata', () => {
    const builtinDefs: BlockDef[] = [
      {
        id: 'pe_elbow_90',
        name: 'PE 90°彎頭',
        category: 'PE',
        defaultAngle: 0,
        ports: [],
        svgTemplate: '',
      },
    ];
    const customBlocks: CustomBlockRecord[] = [
      {
        id: 'custom_pipe_1',
        name: '測試直管',
        category: 'PE',
        svgTemplate: '',
        isResizablePipe: true,
        connectionPoints: [
          { id: 'cp_1', x: -10, y: 0 },
          { id: 'cp_2', x: 10, y: 0 },
        ],
        createdAt: '2026-01-01T00:00:00.000Z',
      },
    ];
    const blockMetadata: Record<string, BlockAttributesConfig> = {
      pe_elbow_90: {
        connectionPoints: [
          { id: 'cp_1', x: 0, y: -10 },
          { id: 'cp_2', x: 10, y: 0 },
        ],
      },
    };
    const payload = {
      customBlocks,
      blockMetadata,
    };

    const migrated = migrateLibraryConnectionGenders(payload, builtinDefs);
    expect(migrated.changed).toBe(true);
    expect(migrated.summaries.length).toBe(2);
    expect(migrated.payload.customBlocks?.[0].connectionPoints?.map((p) => p.gender)).toEqual([
      'male',
      'male',
    ]);
    expect(
      migrated.payload.blockMetadata?.pe_elbow_90?.connectionPoints?.map((p) => p.gender)
    ).toEqual(['female', 'female']);
  });

  it('areConnectionGendersCompatible 強制公接母相吸、同性相斥、未設定者向後相容', () => {
    expect(areConnectionGendersCompatible('male', 'female')).toBe(true);
    expect(areConnectionGendersCompatible('female', 'male')).toBe(true);
    expect(areConnectionGendersCompatible('male', 'male')).toBe(false);
    expect(areConnectionGendersCompatible('female', 'female')).toBe(false);
    expect(areConnectionGendersCompatible('male', undefined)).toBe(true);
    expect(areConnectionGendersCompatible(undefined, undefined)).toBe(true);
  });

  it('computeBlockPlacement 規則 C 依公／母相容配對，即使新圖塊首點同性也能對接相容端點', () => {
    const scaleCtx: ScaleContext = { scaleCm: 1, scaleM: 1 };
    const pipeBlock: CustomBlockRecord = {
      id: 'blk_pipe_m',
      name: '直管',
      category: 'PE',
      svgTemplate: '<line x1="-20" y1="0" x2="20" y2="0" stroke="red" />',
      connectionPoints: [
        { id: 'cp_1', x: -20, y: 0, gender: 'male' },
        { id: 'cp_2', x: 20, y: 0, gender: 'male' },
      ],
      createdAt: '2026-01-01T00:00:00.000Z',
    };
    const streetElbow: CustomBlockRecord = {
      id: 'blk_street_elbow',
      name: '內外牙彎頭',
      category: 'GIP',
      svgTemplate: '<line x1="-15" y1="0" x2="15" y2="0" stroke="red" />',
      connectionPoints: [
        { id: 'cp_1', x: -15, y: 0, gender: 'male' },
        { id: 'cp_2', x: 15, y: 0, gender: 'female' },
      ],
      createdAt: '2026-01-01T00:00:00.000Z',
    };
    const el1: CanvasElement = {
      id: 'el_1',
      defId: pipeBlock.id,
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
    };

    const placement = computeBlockPlacement({
      defId: streetElbow.id,
      elements: [el1],
      connections: [],
      selectedIds: [el1.id],
      safeViewport: {
        center: { x: 0, y: 0 },
        bounds: { minX: -200, maxX: 200, minY: -200, maxY: 200 },
      },
      scaleCtx,
      customBlocks: [pipeBlock, streetElbow],
    });

    expect(placement.rule).toBe('C_SNAP_CHAIN');
    // 依 #1 → #2 序號優先，el1.cp_1 (-20,0, male) 優先於 cp_2，且跳過 streetElbow.cp_1 (male)，對接 streetElbow.cp_2 (+15,0, female) → 中心 (-35, 0)
    expect(placement.connection?.targetCpId).toBe('cp_1');
    expect(placement.connection?.sourceCpId).toBe('cp_2');
    expect(placement.x).toBeCloseTo(-35, 2);
    expect(placement.y).toBeCloseTo(0, 2);
  });

  it('findClosestEndpointSnapPair 與 reconcileConnections 拒絕同性相吸並略過已佔用點', () => {
    const scaleCtx: ScaleContext = { scaleCm: 1, scaleM: 1 };
    const fittingF: CustomBlockRecord = {
      id: 'blk_fit_f',
      name: '母彎頭',
      category: 'PE',
      svgTemplate: '<line x1="-10" y1="0" x2="10" y2="0" stroke="red" />',
      connectionPoints: [
        { id: 'cp_1', x: -10, y: 0, gender: 'female' },
        { id: 'cp_2', x: 10, y: 0, gender: 'female' },
      ],
      createdAt: '2026-01-01T00:00:00.000Z',
    };
    const pipeM: CustomBlockRecord = {
      id: 'blk_pipe_m2',
      name: '公直管',
      category: 'PE',
      svgTemplate: '<line x1="-10" y1="0" x2="10" y2="0" stroke="red" />',
      connectionPoints: [
        { id: 'cp_1', x: -10, y: 0, gender: 'male' },
        { id: 'cp_2', x: 10, y: 0, gender: 'male' },
      ],
      createdAt: '2026-01-01T00:00:00.000Z',
    };

    const elF1: CanvasElement = {
      id: 'el_f1',
      defId: fittingF.id,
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
    };
    const elF2: CanvasElement = { ...elF1, id: 'el_f2', x: 20, y: 0 };
    const elM1: CanvasElement = { ...elF1, id: 'el_m1', defId: pipeM.id, x: 22, y: 0 };

    // 母 vs 母（雖完全重合）不得吸附也不得建立拓撲連線
    const sameSexSnap = findClosestEndpointSnapPair([elF2], [elF1, elF2], 1, true, scaleCtx, [
      fittingF,
    ]);
    expect(sameSexSnap.targetNode).toBeNull();
    const recSame = reconcileConnections([elF1, elF2], [], [fittingF], {}, scaleCtx);
    expect(recSame.connections).toHaveLength(0);

    // 公 vs 母：若 el_f1::cp_2 已佔用，則不得吸附到 cp_2
    const occ = new Set(['el_f1::cp_2']);
    const occSnap = findClosestEndpointSnapPair(
      [elM1],
      [elF1, elM1],
      1,
      true,
      scaleCtx,
      [fittingF, pipeM],
      {},
      { snapRadiusPx: 20, occupiedCpKeys: occ }
    );
    expect(occSnap.targetNode).toBeNull();

    // 未佔用時公接母可正常吸附
    const freeSnap = findClosestEndpointSnapPair(
      [elM1],
      [elF1, elM1],
      1,
      true,
      scaleCtx,
      [fittingF, pipeM],
      {},
      { snapRadiusPx: 20 }
    );
    expect(freeSnap.targetNode?.cpId).toBe('cp_2');
    expect(freeSnap.sourceNode?.cpId).toBe('cp_1');
  });

  it('凹陷處接續點即使外接矩形重疊，只要實際線段無交叉仍判定為合法吸附（開關＋短接情境）', () => {
    const scaleCtx: ScaleContext = { scaleCm: 1, scaleM: 1 };
    // 開關左側有一條向下延伸至 y=40 的線段，使其外接矩形向下包住位於 (0, 10) 的母接續點
    const switchBlock: CustomBlockRecord = {
      id: 'blk_switch',
      name: '開關',
      category: 'PE',
      svgTemplate:
        '<line x1="-20" y1="-10" x2="-20" y2="40" stroke="red" /><line x1="0" y1="-10" x2="0" y2="10" stroke="red" />',
      connectionPoints: [
        { id: 'cp_top', x: 0, y: -10, gender: 'female' },
        { id: 'cp_bottom', x: 0, y: 10, gender: 'female' },
      ],
      createdAt: '2026-01-01T00:00:00.000Z',
    };
    const nippleBlock: CustomBlockRecord = {
      id: 'blk_nipple',
      name: '短接',
      category: 'PE',
      svgTemplate: '<line x1="0" y1="-10" x2="0" y2="10" stroke="red" />',
      connectionPoints: [
        { id: 'cp_1', x: 0, y: -10, gender: 'male' },
        { id: 'cp_2', x: 0, y: 10, gender: 'male' },
      ],
      createdAt: '2026-01-01T00:00:00.000Z',
    };

    const elSwitch: CanvasElement = {
      id: 'el_switch',
      defId: switchBlock.id,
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
    };
    // 短接置於 (0, 20)，其頂端 (0, 10) 精準對接開關下方母點 (0, 10)，兩者外接矩形高度重疊但實際線段不交叉
    const elNippleAtBottom: CanvasElement = {
      ...elSwitch,
      id: 'el_nipple',
      defId: nippleBlock.id,
      x: 0,
      y: 20,
    };

    expect(
      doElementPrimitivesIntersect(
        elNippleAtBottom,
        elSwitch,
        scaleCtx,
        [switchBlock, nippleBlock],
        {},
        { ignoreNearPoint: { x: 0, y: 10 }, ignoreRadiusPx: 2.5, touchEps: 0.5 }
      )
    ).toBe(false);

    // 基準圖塊空閒點依 #1 → #2 順序：cp_top (#1) 未佔用時優先吸附 cp_top
    const placementTop = computeBlockPlacement({
      defId: nippleBlock.id,
      elements: [elSwitch],
      connections: [],
      selectedIds: [elSwitch.id],
      safeViewport: {
        center: { x: 0, y: 0 },
        bounds: { minX: -200, maxX: 200, minY: -200, maxY: 200 },
      },
      scaleCtx,
      customBlocks: [switchBlock, nippleBlock],
    });
    expect(placementTop.rule).toBe('C_SNAP_CHAIN');
    expect(placementTop.connection?.targetCpId).toBe('cp_top');

    // 當 cp_top (#1) 已被真實幾何貼合佔用時，自動順延至凹陷處的 cp_bottom (#2) 並通過真實線段無碰撞檢查
    const elPrevTop: CanvasElement = { ...elSwitch, id: 'el_prev', defId: nippleBlock.id, x: 0, y: -20 };
    const placementBottom = computeBlockPlacement({
      defId: nippleBlock.id,
      elements: [elPrevTop, elSwitch],
      connections: [
        { id: 'c_top', fromElId: 'el_prev', fromCpId: 'cp_2', toElId: elSwitch.id, toCpId: 'cp_top' },
      ],
      selectedIds: [elSwitch.id],
      safeViewport: {
        center: { x: 0, y: 0 },
        bounds: { minX: -200, maxX: 200, minY: -200, maxY: 200 },
      },
      scaleCtx,
      customBlocks: [switchBlock, nippleBlock],
    });
    expect(placementBottom.rule).toBe('C_SNAP_CHAIN');
    expect(placementBottom.connection?.targetCpId).toBe('cp_bottom');
    expect(placementBottom.connection?.sourceCpId).toBe('cp_1');
    expect(placementBottom.x).toBeCloseTo(0, 2);
    expect(placementBottom.y).toBeCloseTo(20, 2);
  });

  it('多對多 M × N 配對：2 母配 4 公與 2 母配 1 公皆依序號 #1→#2 與公母相容配對', () => {
    const scaleCtx: ScaleContext = { scaleCm: 1, scaleM: 1 };
    const valve2F: CustomBlockRecord = {
      id: 'blk_valve_2f',
      name: '雙母凡而',
      category: 'PE',
      svgTemplate: '<line x1="-15" y1="0" x2="15" y2="0" stroke="red" />',
      connectionPoints: [
        { id: 'cp_1', x: -15, y: 0, gender: 'female' },
        { id: 'cp_2', x: 15, y: 0, gender: 'female' },
      ],
      createdAt: '2026-01-01T00:00:00.000Z',
    };
    const cross4M: CustomBlockRecord = {
      id: 'blk_cross_4m',
      name: '四公短接',
      category: 'PE',
      svgTemplate:
        '<line x1="-10" y1="0" x2="10" y2="0" stroke="red" /><line x1="0" y1="-10" x2="0" y2="10" stroke="red" />',
      connectionPoints: [
        { id: 'cp_1', x: -10, y: 0, gender: 'male' },
        { id: 'cp_2', x: 10, y: 0, gender: 'male' },
        { id: 'cp_3', x: 0, y: -10, gender: 'male' },
        { id: 'cp_4', x: 0, y: 10, gender: 'male' },
      ],
      createdAt: '2026-01-01T00:00:00.000Z',
    };
    const vBlock1M: CustomBlockRecord = {
      id: 'blk_v_1m',
      name: 'V形單公',
      category: 'PE',
      svgTemplate: '<line x1="0" y1="0" x2="12" y2="-12" stroke="red" />',
      connectionPoints: [{ id: 'cp_1', x: 0, y: 0, gender: 'male' }],
      createdAt: '2026-01-01T00:00:00.000Z',
    };

    const elValve: CanvasElement = {
      id: 'el_v',
      defId: valve2F.id,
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
    };

    // 2 母配 4 公：cp_1 未佔用時先選 cp_1，若 cp_1 佔用則選 cp_2，並從 4 公選最先合法無碰撞的端點
    const elPrevValve: CanvasElement = { ...elValve, id: 'el_prev', defId: cross4M.id, x: -25, y: 0 };
    const res2x4 = computeBlockPlacement({
      defId: cross4M.id,
      elements: [elPrevValve, elValve],
      connections: [
        { id: 'c_occ', fromElId: 'el_prev', fromCpId: 'cp_2', toElId: elValve.id, toCpId: 'cp_1' },
      ],
      selectedIds: [elValve.id],
      safeViewport: {
        center: { x: 0, y: 0 },
        bounds: { minX: -200, maxX: 200, minY: -200, maxY: 200 },
      },
      scaleCtx,
      customBlocks: [valve2F, cross4M],
    });
    expect(res2x4.rule).toBe('C_SNAP_CHAIN');
    expect(res2x4.connection?.targetCpId).toBe('cp_2');
    expect(res2x4.connection?.sourceCpId).toBe('cp_1');
    expect(res2x4.x).toBeCloseTo(25, 2);

    // 2 母配 1 公：cp_1 空閒時直接配對 (valve.cp_1, vBlock.cp_1)
    const res2x1 = computeBlockPlacement({
      defId: vBlock1M.id,
      elements: [elValve],
      connections: [],
      selectedIds: [elValve.id],
      safeViewport: {
        center: { x: 0, y: 0 },
        bounds: { minX: -200, maxX: 200, minY: -200, maxY: 200 },
      },
      scaleCtx,
      customBlocks: [valve2F, vBlock1M],
    });
    expect(res2x1.rule).toBe('C_SNAP_CHAIN');
    expect(res2x1.connection?.targetCpId).toBe('cp_1');
    expect(res2x1.connection?.sourceCpId).toBe('cp_1');
    // 應同時收集 cp_1 與 cp_2 兩個合法候選落點供「換接下一個點位」循環切換
    expect(res2x1.candidates?.map((c) => c.connection?.targetCpId)).toEqual(['cp_1', 'cp_2']);

    // 動態即時幾何判定：即使 connections 仍殘留歷史舊邊，只要兩物件已拉開（距離 > 1.5px），cp_1 立即恢復空閒可吸附
    const elPulledAway: CanvasElement = { ...elValve, id: 'el_pulled', defId: cross4M.id, x: -60, y: 0 };
    const resAfterPull = computeBlockPlacement({
      defId: vBlock1M.id,
      elements: [elPulledAway, elValve],
      connections: [
        { id: 'c_stale', fromElId: elPulledAway.id, fromCpId: 'cp_2', toElId: elValve.id, toCpId: 'cp_1' },
      ],
      selectedIds: [elValve.id],
      safeViewport: {
        center: { x: 0, y: 0 },
        bounds: { minX: -200, maxX: 200, minY: -200, maxY: 200 },
      },
      scaleCtx,
      customBlocks: [valve2F, cross4M, vBlock1M],
    });
    expect(resAfterPull.rule).toBe('C_SNAP_CHAIN');
    expect(resAfterPull.connection?.targetCpId).toBe('cp_1');
  });

  it('圖塊群過濾內部相接端點且雙線管口／彎頭組合預設極性為母（female）', () => {
    expect(classifyBlockConnectionGenders({ name: '雙線管口' }, 2)).toEqual(['female', 'female']);
    expect(classifyBlockConnectionGenders({ name: '彎頭組合' }, 2)).toEqual(['female', 'female']);

    const scaleCtx: ScaleContext = { scaleCm: 1, scaleM: 1 };
    const subA: CanvasElement = {
      id: 'sub_a',
      defId: 'draw_line',
      x: 0,
      y: 0,
      x1: -10,
      y1: 0,
      x2: 0,
      y2: 0,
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
    };
    const subB: CanvasElement = {
      ...subA,
      id: 'sub_b',
      x: 0,
      y: 0,
      x1: 0,
      y1: 0,
      x2: 10,
      y2: 0,
    };
    const comboGroup: CustomBlockRecord = {
      id: 'blk_combo_grp',
      name: '彎頭組合',
      category: 'PE',
      svgTemplate: '<line x1="-20" y1="0" x2="10" y2="0" stroke="red" />',
      connectionPoints: [],
      sourceElements: [subA, subB],
      createdAt: '2026-01-01T00:00:00.000Z',
    };
    const elCombo: CanvasElement = {
      ...subA,
      id: 'el_combo',
      defId: comboGroup.id,
      x: 0,
      y: 0,
      hasMaterialAttrs: false,
    };
    const nodes = getElementNodes(elCombo, scaleCtx, [comboGroup], {});
    // subA 與 subB 在 (0, 0) 相接為內部點，必須被過濾掉，不應暴露於外部節點清單
    const hasInternalJunction = nodes.some((n) => Math.hypot(n.x - 0, n.y - 0) <= 1.5);
    expect(hasInternalJunction).toBe(false);
  });

  it('門型管路（左彎頭－水平直管－右彎頭＋下游管）調整中間直管長度時，右彎頭與下游整串同步平移不脫開', () => {
    const scaleCtx: ScaleContext = { scaleCm: 1, scaleM: 1 };
    const elbowF: CustomBlockRecord = {
      id: 'blk_elbow_f',
      name: '90度彎頭',
      category: 'PE',
      svgTemplate: '<line x1="-10" y1="0" x2="0" y2="0" stroke="red" /><line x1="0" y1="0" x2="0" y2="10" stroke="red" />',
      connectionPoints: [
        { id: 'cp_h', x: -10, y: 0, gender: 'female' },
        { id: 'cp_v', x: 0, y: 10, gender: 'female' },
      ],
      createdAt: '2026-01-01T00:00:00.000Z',
    };
    const hPipeM: CustomBlockRecord = {
      id: 'blk_h_pipe_m',
      name: 'PE直管',
      category: 'PE',
      isResizablePipe: true,
      svgTemplate: '<line x1="-50" y1="0" x2="50" y2="0" stroke="red" />',
      connectionPoints: [
        { id: 'cp_1', x: -50, y: 0, gender: 'male' },
        { id: 'cp_2', x: 50, y: 0, gender: 'male' },
      ],
      createdAt: '2026-01-01T00:00:00.000Z',
    };

    const base: Omit<CanvasElement, 'id' | 'defId' | 'x' | 'y'> = {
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
    };

    const midPipe: CanvasElement = { ...base, id: 'el_mid', defId: hPipeM.id, x: 50, y: 0, lengthM: 1 };
    const [midLeftPt, midRightPt] = getElementConnectionWorldPoints(midPipe, hPipeM, scaleCtx, {});
    const leftElbow: CanvasElement = { ...base, id: 'el_left', defId: elbowF.id, x: midLeftPt.x - 10, y: 0, flipX: true };
    const rightElbow: CanvasElement = { ...base, id: 'el_right', defId: elbowF.id, x: midRightPt.x + 10, y: 0 };
    const downPipeBase: CanvasElement = { ...base, id: 'el_down', defId: hPipeM.id, x: rightElbow.x, y: 0, angle: 90, lengthM: 1 };
    const [downTopPt] = getElementConnectionWorldPoints(downPipeBase, hPipeM, scaleCtx, {});
    const downPipe: CanvasElement = { ...downPipeBase, y: 10 - downTopPt.y };

    // 即使傳入空的 connections，純即時幾何拓撲仍能串起右彎頭與下游垂直管
    const res = computePipeResizeWithTopology(
      midPipe.id,
      1.5,
      { forcedFixedEnd: 0 },
      [leftElbow, midPipe, rightElbow, downPipe],
      [],
      [elbowF, hPipeM],
      {},
      scaleCtx
    );
    expect(res.ok).toBe(true);
    expect(res.movedDownstreamIds).toEqual(expect.arrayContaining(['el_right', 'el_down']));
    const nextLeft = res.elements.find((e) => e.id === 'el_left')!;
    const nextRight = res.elements.find((e) => e.id === 'el_right')!;
    const nextDown = res.elements.find((e) => e.id === 'el_down')!;
    expect(nextLeft.x).toBeCloseTo(leftElbow.x, 2);
    expect(nextRight.x - rightElbow.x).toBeCloseTo(res.delta!.x, 2);
    expect(nextDown.x - downPipe.x).toBeCloseTo(res.delta!.x, 2);
  });

  it('自檢 3：開關(2母) → 短接(4公) → 三通(3母) → 管段(2公) → 彎頭(2母) 連續 5 顆自動接龍吸附不斷開', () => {
    const scaleCtx: ScaleContext = { scaleCm: 1, scaleM: 1 };
    const sw2F: CustomBlockRecord = {
      id: 'blk_sw2f',
      name: '開關',
      category: 'PE',
      svgTemplate: '<line x1="-15" y1="0" x2="15" y2="0" stroke="red" />',
      connectionPoints: [
        { id: 'cp_1', x: -15, y: 0, gender: 'female' },
        { id: 'cp_2', x: 15, y: 0, gender: 'female' },
      ],
      createdAt: '2026-01-01T00:00:00.000Z',
    };
    const cross4M: CustomBlockRecord = {
      id: 'blk_cross4m',
      name: '短接',
      category: 'PE',
      svgTemplate:
        '<line x1="-10" y1="0" x2="10" y2="0" stroke="red" /><line x1="0" y1="-10" x2="0" y2="10" stroke="red" />',
      connectionPoints: [
        { id: 'cp_1', x: -10, y: 0, gender: 'male' },
        { id: 'cp_2', x: 10, y: 0, gender: 'male' },
        { id: 'cp_3', x: 0, y: -10, gender: 'male' },
        { id: 'cp_4', x: 0, y: 10, gender: 'male' },
      ],
      createdAt: '2026-01-01T00:00:00.000Z',
    };
    const tee3F: CustomBlockRecord = {
      id: 'blk_tee3f',
      name: '三通',
      category: 'PE',
      svgTemplate:
        '<line x1="-12" y1="0" x2="12" y2="0" stroke="red" /><line x1="0" y1="0" x2="0" y2="12" stroke="red" />',
      connectionPoints: [
        { id: 'cp_1', x: -12, y: 0, gender: 'female' },
        { id: 'cp_2', x: 12, y: 0, gender: 'female' },
        { id: 'cp_3', x: 0, y: 12, gender: 'female' },
      ],
      createdAt: '2026-01-01T00:00:00.000Z',
    };
    const pipe2M: CustomBlockRecord = {
      id: 'blk_pipe2m',
      name: 'PE直管',
      category: 'PE',
      isResizablePipe: true,
      svgTemplate: '<line x1="-20" y1="0" x2="20" y2="0" stroke="red" />',
      connectionPoints: [
        { id: 'cp_1', x: -20, y: 0, gender: 'male' },
        { id: 'cp_2', x: 20, y: 0, gender: 'male' },
      ],
      createdAt: '2026-01-01T00:00:00.000Z',
    };
    const elbow2F: CustomBlockRecord = {
      id: 'blk_elbow2f',
      name: '90度彎頭',
      category: 'PE',
      svgTemplate:
        '<line x1="-10" y1="0" x2="0" y2="0" stroke="red" /><line x1="0" y1="0" x2="0" y2="10" stroke="red" />',
      connectionPoints: [
        { id: 'cp_1', x: -10, y: 0, gender: 'female' },
        { id: 'cp_2', x: 0, y: 10, gender: 'female' },
      ],
      createdAt: '2026-01-01T00:00:00.000Z',
    };
    const cBlocks = [sw2F, cross4M, tee3F, pipe2M, elbow2F];
    const safeViewport = {
      center: { x: 0, y: 0 },
      bounds: { minX: -500, maxX: 500, minY: -500, maxY: 500 },
    };
    const makePlaced = (
      id: string,
      defId: string,
      x: number,
      y: number,
      extra: Partial<CanvasElement> = {}
    ): CanvasElement => ({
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
    });

    const elements: CanvasElement[] = [makePlaced('el_1', sw2F.id, 0, 0)];
    const sequence = [cross4M.id, tee3F.id, pipe2M.id, elbow2F.id];
    for (let i = 0; i < sequence.length; i += 1) {
      const prevEl = elements[elements.length - 1];
      const placement = computeBlockPlacement({
        defId: sequence[i],
        elements,
        connections: [],
        selectedIds: [prevEl.id],
        safeViewport,
        scaleCtx,
        customBlocks: cBlocks,
      });
      expect(placement.rule).toBe('C_SNAP_CHAIN');
      expect(placement.connection?.targetElId).toBe(prevEl.id);
      elements.push(
        makePlaced(`el_${i + 2}`, sequence[i], placement.x, placement.y, {
          angle: placement.angle ?? 0,
          flipX: Boolean(placement.flipX),
          flipY: Boolean(placement.flipY),
        })
      );
    }
    expect(elements).toHaveLength(5);
  });

  it('自檢 6：findNearbyAndSnapNode 於管段端點拖曳時，僅吸附相反極性且未佔用之接續點', () => {
    const scaleCtx: ScaleContext = { scaleCm: 1, scaleM: 1 };
    const fittingMix: CustomBlockRecord = {
      id: 'blk_fit_mix',
      name: '雙口接頭',
      category: 'PE',
      svgTemplate: '<line x1="-20" y1="0" x2="20" y2="0" stroke="red" />',
      connectionPoints: [
        { id: 'cp_m', x: -20, y: 0, gender: 'male' },
        { id: 'cp_f_occ', x: 0, y: 0, gender: 'female' },
        { id: 'cp_f_free', x: 20, y: 0, gender: 'female' },
      ],
      createdAt: '2026-01-01T00:00:00.000Z',
    };
    const elTarget: CanvasElement = {
      id: 'el_target',
      defId: fittingMix.id,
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
    };
    const occupied = new Set<string>(['el_target::cp_f_occ']);

    // 靠近同性 male 端點 (-20, 0) 時不可吸附
    const nearMale = findNearbyAndSnapNode(
      { x: -18, y: 0 },
      [elTarget],
      1,
      true,
      scaleCtx,
      [fittingMix],
      new Set(),
      {},
      { snapRadiusPx: 28, sourceGender: 'male', occupiedCpKeys: occupied }
    );
    expect(nearMale.snap).toBeNull();

    // 靠近已佔用的 female 端點 (0, 0) 時不可吸附
    const nearOcc = findNearbyAndSnapNode(
      { x: 1, y: 0 },
      [elTarget],
      1,
      true,
      scaleCtx,
      [fittingMix],
      new Set(),
      {},
      { snapRadiusPx: 10, sourceGender: 'male', occupiedCpKeys: occupied }
    );
    expect(nearOcc.snap).toBeNull();

    // 靠近空閒的 female 端點 (20, 0) 時順利磁吸
    const nearFree = findNearbyAndSnapNode(
      { x: 15, y: 0 },
      [elTarget],
      1,
      true,
      scaleCtx,
      [fittingMix],
      new Set(),
      {},
      { snapRadiusPx: 28, sourceGender: 'male', occupiedCpKeys: occupied }
    );
    expect(nearFree.snap?.cpId).toBe('cp_f_free');
  });

  it('可變長度管段雙端保留 male 極性，拉伸右端時下游三通與水平管整串同步平移', () => {
    const scaleCtx: ScaleContext = { scaleCm: 1, scaleM: 1 };
    const pipeNoGender: CustomBlockRecord = {
      id: 'blk_pipe_no_g',
      name: 'PE直管',
      category: 'PE',
      isResizablePipe: true,
      svgTemplate: '<line x1="-50" y1="0" x2="50" y2="0" stroke="red" />',
      connectionPoints: [
        { id: 'cp_1', x: -50, y: 0 },
        { id: 'cp_2', x: 50, y: 0 },
      ],
      createdAt: '2026-01-01T00:00:00.000Z',
    };
    const teeF: CustomBlockRecord = {
      id: 'blk_tee_down',
      name: '三通',
      category: 'PE',
      svgTemplate: '<line x1="-10" y1="0" x2="10" y2="0" stroke="red" />',
      connectionPoints: [
        { id: 'cp_l', x: -10, y: 0, gender: 'female' },
        { id: 'cp_r', x: 10, y: 0, gender: 'female' },
      ],
      createdAt: '2026-01-01T00:00:00.000Z',
    };

    const base: Omit<CanvasElement, 'id' | 'defId' | 'x' | 'y'> = {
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
    };

    const mainPipe: CanvasElement = { ...base, id: 'el_main', defId: pipeNoGender.id, x: 0, y: 0, lengthM: 1 };
    const [, mainRight] = getElementConnectionWorldPoints(mainPipe, pipeNoGender, scaleCtx, {});
    expect(mainRight.gender).toBe('male');

    const teeEl: CanvasElement = { ...base, id: 'el_tee', defId: teeF.id, x: mainRight.x + 10, y: 0 };
    const tailPipeBase: CanvasElement = { ...base, id: 'el_tail', defId: pipeNoGender.id, x: 0, y: 0, lengthM: 1 };
    const [tailLeft] = getElementConnectionWorldPoints(tailPipeBase, pipeNoGender, scaleCtx, {});
    const tailPipe: CanvasElement = { ...tailPipeBase, x: teeEl.x + 10 - tailLeft.x };

    const res = computePipeResizeWithTopology(
      mainPipe.id,
      2.0,
      { forcedFixedEnd: 0 },
      [mainPipe, teeEl, tailPipe],
      [],
      [pipeNoGender, teeF],
      {},
      scaleCtx
    );
    expect(res.ok).toBe(true);
    expect(res.movedDownstreamIds).toEqual(expect.arrayContaining(['el_tee', 'el_tail']));

    const nextMain = res.elements.find((e) => e.id === 'el_main')!;
    const nextTee = res.elements.find((e) => e.id === 'el_tee')!;
    const nextTail = res.elements.find((e) => e.id === 'el_tail')!;
    const nextMainPts = getElementConnectionWorldPoints(nextMain, pipeNoGender, scaleCtx, {});
    expect(nextMainPts[0].gender).toBe('male');
    expect(nextMainPts[1].gender).toBe('male');
    expect(nextTee.x - teeEl.x).toBeCloseTo(res.delta!.x, 2);
    expect(nextTail.x - tailPipe.x).toBeCloseTo(res.delta!.x, 2);
  });

  it('母點（female）靠近 draw_line 線段中段時可吸附投影在線上滑動佇點，且公點不吸線段、端點仍優先於線段', () => {
    const scaleCtx = { scaleCm: 100, scaleM: 1 };
    const saddleFemale: CustomBlockRecord = {
      id: 'blk_saddle_f',
      name: '分歧鞍座',
      category: 'PE',
      svgTemplate: '<line x1="0" y1="0" x2="0" y2="-16" stroke="red" />',
      connectionPoints: [{ id: 'cp_f', x: 0, y: 0, gender: 'female' }],
      createdAt: '2026-01-01T00:00:00.000Z',
    };
    const maleOnly: CustomBlockRecord = {
      id: 'blk_male_only',
      name: '單公接頭',
      category: 'PE',
      svgTemplate: '<line x1="0" y1="0" x2="0" y2="-16" stroke="red" />',
      connectionPoints: [{ id: 'cp_m', x: 0, y: 0, gender: 'male' }],
      createdAt: '2026-01-01T00:00:00.000Z',
    };
    const base: Omit<CanvasElement, 'id' | 'defId' | 'x' | 'y'> = {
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
    };
    const drawLine: CanvasElement = {
      ...base,
      id: 'el_line',
      defId: 'draw_line',
      x: 0,
      y: 0,
      x1: -100,
      y1: 0,
      x2: 100,
      y2: 0,
    };

    // 1. 母點靠近線段中段 (33, 6) -> 吸附投影至 (33, 0)，dy = -6
    const movingFemale: CanvasElement = { ...base, id: 'el_f', defId: saddleFemale.id, x: 33, y: 6 };
    const resLine = findClosestEndpointSnapPair(
      [movingFemale],
      [drawLine, movingFemale],
      1,
      true,
      scaleCtx,
      [saddleFemale],
      {},
      { snapRadiusPx: 20 }
    );
    expect(resLine.targetNode?.onLine).toBe(true);
    expect(resLine.targetNode?.x).toBeCloseTo(33, 2);
    expect(resLine.targetNode?.y).toBeCloseTo(0, 2);
    expect(resLine.dy).toBeCloseTo(-6, 2);

    // 2. 公點靠近線段中段 (33, 6) -> 不觸發吸線
    const movingMale: CanvasElement = { ...base, id: 'el_m', defId: maleOnly.id, x: 33, y: 6 };
    const resMale = findClosestEndpointSnapPair(
      [movingMale],
      [drawLine, movingMale],
      1,
      true,
      scaleCtx,
      [maleOnly],
      {},
      { snapRadiusPx: 20 }
    );
    expect(resMale.targetNode).toBeNull();

    // 3. 母點靠近線段端點 (-97, 3) -> 點對點端點優先於線上投影
    const movingNearEnd: CanvasElement = { ...base, id: 'el_f_end', defId: saddleFemale.id, x: -97, y: 3 };
    const resEnd = findClosestEndpointSnapPair(
      [movingNearEnd],
      [drawLine, movingNearEnd],
      1,
      true,
      scaleCtx,
      [saddleFemale],
      {},
      { snapRadiusPx: 20 }
    );
    expect(resEnd.targetNode?.onLine).toBeUndefined();
    expect(resEnd.targetNode?.x).toBeCloseTo(-100, 2);
    expect(resEnd.targetNode?.y).toBeCloseTo(0, 2);
  });

  it('接續點位於圖塊外框內部（如圓筒／閥箱頂部中央）時，吸附後移開再拖回仍可透過保底機制重新吸附', () => {
    const scaleCtx: ScaleContext = { scaleCm: 1, scaleM: 1 };
    // 模擬閥箱／圓筒：外框頂緣在 y=-14，母接續點位於外框內部中央 (0, 0)，導引朝上 (-90°)
    const valveBoxBlock: CustomBlockRecord = {
      id: 'blk_valve_box_inner_cp',
      name: '閥箱圓筒',
      category: 'PE',
      svgTemplate:
        '<rect x="-18" y="-14" width="36" height="44" fill="none" stroke="#94a3b8" stroke-width="1.5" />' +
        '<circle cx="0" cy="0" r="3" fill="none" stroke="#ea580c" stroke-width="1.5" />',
      connectionPoints: [{ id: 'cp_top', x: 0, y: 0, gender: 'female', guideAngle: 270 }],
      createdAt: '2026-01-01T00:00:00.000Z',
    };
    // 垂直虛線管段：底部公點在 (0, 25)，導引朝下 (+90°)；接到 (0, 0) 時線段必穿過 y=-14 頂框
    const vertPipeBlock: CustomBlockRecord = {
      id: 'blk_vert_drop_pipe',
      name: '垂直引線管段',
      category: 'PE',
      svgTemplate: '<line x1="0" y1="-25" x2="0" y2="25" stroke="#a16207" stroke-width="2.2" />',
      connectionPoints: [{ id: 'cp_bottom', x: 0, y: 25, gender: 'male', guideAngle: 90 }],
      createdAt: '2026-01-01T00:00:00.000Z',
    };

    const base: Omit<CanvasElement, 'id' | 'defId' | 'x' | 'y'> = {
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
    };

    const boxEl: CanvasElement = { ...base, id: 'el_box', defId: valveBoxBlock.id, x: 0, y: 0 };

    // 1. 初次點擊放置（computeBlockPlacement）可正常吸附於 (0, 0) → 管中心落於 (0, -25)
    const initialPlacement = computeBlockPlacement({
      defId: vertPipeBlock.id,
      elements: [boxEl],
      connections: [],
      selectedIds: [boxEl.id],
      safeViewport: {
        center: { x: 0, y: 0 },
        bounds: { minX: -200, maxX: 200, minY: -200, maxY: 200 },
      },
      scaleCtx,
      customBlocks: [valveBoxBlock, vertPipeBlock],
    });
    expect(initialPlacement.rule).toBe('C_SNAP_CHAIN');
    expect(initialPlacement.y).toBeCloseTo(-25, 2);

    // 2. 移開後再拖回靠近 (0, 0)（底端在 (3, -6)，距目標點約 6.7px < snapRadius=20）
    //    雖線段穿過頂緣 y=-14，findClosestEndpointSnapPair 仍透過保底機制精準吸回 (0, 0)
    const draggedPipe: CanvasElement = {
      ...base,
      id: 'el_pipe',
      defId: vertPipeBlock.id,
      x: 3,
      y: -31,
    };
    const resnap = findClosestEndpointSnapPair(
      [draggedPipe],
      [boxEl, draggedPipe],
      1,
      true,
      scaleCtx,
      [valveBoxBlock, vertPipeBlock],
      {},
      { snapRadiusPx: 20, enforceSixWayGuides: true }
    );
    expect(resnap.sourceNode?.cpId).toBe('cp_bottom');
    expect(resnap.targetNode?.cpId).toBe('cp_top');
    expect(draggedPipe.x + resnap.dx).toBeCloseTo(0, 2);
    expect(draggedPipe.y + resnap.dy).toBeCloseTo(-25, 2);
  });

  it('雙向吸線：移動手繪線段或可伸縮直管靠近靜止空閒母點時自動吸附，靠近公點或已佔用母點則不觸發', () => {
    const scaleCtx: ScaleContext = { scaleCm: 1, scaleM: 1 };
    const saddleFemale: CustomBlockRecord = {
      id: 'blk_saddle_f_target',
      name: '分歧鞍帶',
      category: 'PE',
      svgTemplate:
        '<line x1="-10" y1="0" x2="10" y2="0" stroke="#16a34a" stroke-width="2" />' +
        '<line x1="0" y1="0" x2="0" y2="-24" stroke="#16a34a" stroke-width="2" />',
      connectionPoints: [{ id: 'cp_f', x: 0, y: 0, gender: 'female', guideAngle: 270 }],
      createdAt: '2026-01-01T00:00:00.000Z',
    };
    const maleOnly: CustomBlockRecord = {
      id: 'blk_male_target',
      name: '單公接頭',
      category: 'PE',
      svgTemplate: '<line x1="0" y1="0" x2="0" y2="-16" stroke="#16a34a" stroke-width="2" />',
      connectionPoints: [{ id: 'cp_m', x: 0, y: 0, gender: 'male', guideAngle: 270 }],
      createdAt: '2026-01-01T00:00:00.000Z',
    };
    const customPipe: CustomBlockRecord = {
      id: 'blk_horiz_pipe_moving',
      name: '水平直管',
      category: 'PE',
      isResizablePipe: true,
      svgTemplate: '<line x1="-40" y1="0" x2="40" y2="0" stroke="#16a34a" stroke-width="2.2" />',
      connectionPoints: [
        { id: 'cp_l', x: -40, y: 0, gender: 'male', guideAngle: 180 },
        { id: 'cp_r', x: 40, y: 0, gender: 'male', guideAngle: 0 },
      ],
      createdAt: '2026-01-01T00:00:00.000Z',
    };

    const base: Omit<CanvasElement, 'id' | 'defId' | 'x' | 'y'> = {
      angle: 0,
      flipX: false,
      flipY: false,
      locked: false,
      groupId: null,
      material: '',
      diameter: '',
      lengthM: 2,
      omitDraw: false,
      customText: '',
      showLabel: false,
      labelAngle: 0,
    };

    const stationaryFemale: CanvasElement = {
      ...base,
      id: 'el_sf',
      defId: saddleFemale.id,
      x: 30,
      y: 0,
    };
    const stationaryMale: CanvasElement = {
      ...base,
      id: 'el_sm',
      defId: maleOnly.id,
      x: 30,
      y: 0,
    };

    // 1. 移動手繪線段靠近靜止母點 (30, 0)（線段位於 y = -6）→ 吸附並往下偏移 dy = +6
    const movingDrawLine: CanvasElement = {
      ...base,
      id: 'el_dl',
      defId: 'draw_line',
      x: 0,
      y: -6,
      x1: -100,
      y1: 0,
      x2: 100,
      y2: 0,
    };
    const resDrawLine = findClosestEndpointSnapPair(
      [movingDrawLine],
      [stationaryFemale, movingDrawLine],
      1,
      true,
      scaleCtx,
      [saddleFemale],
      {},
      { snapRadiusPx: 20 }
    );
    expect(resDrawLine.sourceNode?.onLine).toBe(true);
    expect(resDrawLine.targetNode?.onLine).toBe(true);
    expect(resDrawLine.targetNode?.cpId).toBe('cp_f');
    expect(resDrawLine.dx).toBeCloseTo(0, 2);
    expect(resDrawLine.dy).toBeCloseTo(6, 2);

    // 2. 移動自訂可伸縮直管中段靠近靜止母點 (30, 0)（管軸位於 y = +7）→ 吸附並往上偏移 dy = -7
    const movingPipe: CanvasElement = {
      ...base,
      id: 'el_pipe',
      defId: customPipe.id,
      x: 10,
      y: 7,
      lengthM: 3,
    };
    const resPipe = findClosestEndpointSnapPair(
      [movingPipe],
      [stationaryFemale, movingPipe],
      1,
      true,
      scaleCtx,
      [saddleFemale, customPipe],
      {},
      { snapRadiusPx: 20 }
    );
    expect(resPipe.sourceNode?.onLine).toBe(true);
    expect(resPipe.targetNode?.onLine).toBe(true);
    expect(resPipe.targetNode?.cpId).toBe('cp_f');
    expect(resPipe.dx).toBeCloseTo(0, 2);
    expect(resPipe.dy).toBeCloseTo(-7, 2);

    // 3. 靜止母點已被佔用時不觸發吸附
    const resOccupied = findClosestEndpointSnapPair(
      [movingPipe],
      [stationaryFemale, movingPipe],
      1,
      true,
      scaleCtx,
      [saddleFemale, customPipe],
      {},
      { snapRadiusPx: 20, occupiedCpKeys: new Set(['el_sf::cp_f']) }
    );
    expect(resOccupied.targetNode).toBeNull();

    // 4. 移動線段中段靠近靜止公點時不觸發吸線
    const resToMale = findClosestEndpointSnapPair(
      [movingPipe],
      [stationaryMale, movingPipe],
      1,
      true,
      scaleCtx,
      [maleOnly, customPipe],
      {},
      { snapRadiusPx: 20 }
    );
    expect(resToMale.targetNode).toBeNull();
  });
});
