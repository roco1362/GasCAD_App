import { describe, expect, it } from 'vitest';
import { computeBlockPlacement } from './blockPlacement';
import {
  countSnapPreferenceEntries,
  extractSnapCorrectionObservation,
  findPreferredSnapMatch,
  mergeSnapPreferenceCatalogs,
  upsertSnapPreferenceMemory,
} from './snapPreferenceMemory';
import { normalizeLibraryPayload } from '../services/storage/persistence';
import { useEditorStore } from '../store/useEditorStore';
import { useLibraryStore } from '../store/useLibraryStore';
import { learnSnapCorrectionIfEligible } from '../utils/snapPreferenceLearning';
import type { CustomBlockRecord, ScaleContext } from '../types/block';
import type { CanvasElement } from '../types/element';

const SCALE_CTX: ScaleContext = { scaleCm: 1, scaleM: 1 };
const SAFE_VP = {
  center: { x: 0, y: 0 },
  bounds: { minX: -500, maxX: 500, minY: -500, maxY: 500 },
};

function makeCustomBlock(
  id: string,
  name: string,
  connectionPoints: CustomBlockRecord['connectionPoints'],
  svgTemplate = '<line x1="-20" y1="0" x2="20" y2="0" stroke="#dc2626" stroke-width="2" />'
): CustomBlockRecord {
  return {
    id,
    name,
    category: 'PE',
    svgTemplate,
    connectionPoints,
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
    material: 'PE',
    diameter: '',
    lengthM: 1,
    omitDraw: false,
    customText: '',
    showLabel: false,
    labelAngle: 0,
    ...extra,
  };
}

describe('snapPreferenceMemory: 貼圖區吸附記憶學習功能', () => {
  const pipeM = makeCustomBlock(
    'blk_pipe_m',
    '公直管',
    [
      { id: 'cp_1', x: -20, y: 0, gender: 'male', guideAngle: 180 },
      { id: 'cp_2', x: 20, y: 0, gender: 'male', guideAngle: 0 },
    ],
    '<line x1="-20" y1="0" x2="20" y2="0" stroke="#dc2626" stroke-width="2" />'
  );
  const valveM = makeCustomBlock(
    'blk_valve_m',
    '公考克',
    [
      { id: 'v_1', x: -15, y: 0, gender: 'male', guideAngle: 180 },
      { id: 'v_2', x: 15, y: 0, gender: 'male', guideAngle: 0 },
    ],
    '<line x1="-15" y1="0" x2="15" y2="0" stroke="#dc2626" stroke-width="2" />'
  );
  // L 型 90° 彎頭（2 母）：cp_1 左(180°)、cp_2 上(90°)
  const elbowF = makeCustomBlock(
    'blk_elbow_f',
    '母90度彎頭',
    [
      { id: 'cp_1', x: -16, y: 0, gender: 'female', guideAngle: 180 },
      { id: 'cp_2', x: 0, y: -16, gender: 'female', guideAngle: 90 },
    ],
    '<path d="M -16 0 L 0 0 L 0 -16" fill="none" stroke="#dc2626" stroke-width="2" />'
  );
  const customBlocks = [pipeM, valveM, elbowF];

  it('1. 記錄精準層＋同方向泛化層記憶，最新更正覆寫舊記憶', () => {
    let catalog = upsertSnapPreferenceMemory(
      {},
      {
        targetDefId: 'blk_pipe_m',
        targetCpId: 'cp_2',
        targetGuideAngle: 0,
        sourceDefId: 'blk_elbow_f',
        sourceCpId: 'cp_1',
        angle: 0,
        flipX: false,
        flipY: true,
      },
      '2026-12-19T01:00:00.000Z'
    );

    const exactHit = findPreferredSnapMatch(catalog, {
      targetDefId: 'blk_pipe_m',
      targetCpId: 'cp_2',
      targetGuideAngle: 0,
      sourceDefId: 'blk_elbow_f',
    });
    expect(exactHit?.tier).toBe('exact');
    expect(exactHit?.entry.flipY).toBe(true);

    // 換成不同基準圖塊 blk_valve_m，只要出口方向同樣朝右 (0°) 也能命中同方向泛化記憶
    const dirHit = findPreferredSnapMatch(catalog, {
      targetDefId: 'blk_valve_m',
      targetCpId: 'v_2',
      targetGuideAngle: 0,
      sourceDefId: 'blk_elbow_f',
    });
    expect(dirHit?.tier).toBe('direction');
    expect(dirHit?.entry.flipY).toBe(true);

    // 再次更正覆寫成另一姿態（angle: 90, sourceCpId: 'cp_2', flipY: false）
    catalog = upsertSnapPreferenceMemory(
      catalog,
      {
        targetDefId: 'blk_pipe_m',
        targetCpId: 'cp_2',
        targetGuideAngle: 0,
        sourceDefId: 'blk_elbow_f',
        sourceCpId: 'cp_2',
        angle: 270,
        flipX: false,
        flipY: false,
      },
      '2026-12-19T02:00:00.000Z'
    );
    const updatedHit = findPreferredSnapMatch(catalog, {
      targetDefId: 'blk_pipe_m',
      targetCpId: 'cp_2',
      targetGuideAngle: 0,
      sourceDefId: 'blk_elbow_f',
    });
    expect(updatedHit?.entry.sourceCpId).toBe('cp_2');
    expect(updatedHit?.entry.angle).toBe(270);
    expect(updatedHit?.entry.flipY).toBe(false);
    expect(countSnapPreferenceEntries(catalog)).toEqual({
      exactCount: 1,
      directionCount: 1,
      totalCount: 2,
    });
  });

  it('2. computeBlockPlacement 優先套用記憶過的姿態（含精準與跨圖塊同方向泛化）', () => {
    const pipeEl = makeEl('p1', 'blk_pipe_m', 0, 0);
    const stopper = makeEl('s_left', 'blk_elbow_f', -36, 0, { flipX: true });
    // 先確認無記憶時預設吸附（cp_2 右出口 → elbow cp_1 以 angle=0, flipY=false 朝上）
    const defaultPlaced = computeBlockPlacement({
      defId: 'blk_elbow_f',
      elements: [stopper, pipeEl],
      connections: [],
      selectedIds: ['p1'],
      safeViewport: SAFE_VP,
      scaleCtx: SCALE_CTX,
      customBlocks,
    });
    expect(defaultPlaced.rule).toBe('C_SNAP_CHAIN');
    expect(Boolean(defaultPlaced.flipY)).toBe(false);

    // 使用者手動垂直翻轉（flipY: true，彎頭改朝下）後啟動記憶學習
    const correctedElbow = makeEl('eb_corr', 'blk_elbow_f', 36, 0, { flipY: true });
    const obs = extractSnapCorrectionObservation({
      placedElId: 'eb_corr',
      preferredTargetElId: 'p1',
      elements: [stopper, pipeEl, correctedElbow],
      connections: [],
      customBlocks,
      scaleCtx: SCALE_CTX,
    });
    expect(obs).not.toBeNull();
    expect(obs?.flipY).toBe(true);
    expect(obs?.targetGuideAngle).toBe(0);

    const catalog = upsertSnapPreferenceMemory({}, obs!);

    // 下次同一基準直管再吸附同款彎頭 → 直接優先套用 flipY: true（朝下）
    const memorizedPlaced = computeBlockPlacement({
      defId: 'blk_elbow_f',
      elements: [stopper, pipeEl],
      connections: [],
      selectedIds: ['p1'],
      safeViewport: SAFE_VP,
      scaleCtx: SCALE_CTX,
      customBlocks,
      snapPreferenceCatalog: catalog,
    });
    expect(memorizedPlaced.rule).toBe('C_SNAP_CHAIN');
    expect(memorizedPlaced.matchedMemoryTier).toBe('exact');
    expect(Boolean(memorizedPlaced.flipY)).toBe(true);

    // 換成不同基準圖塊 blk_valve_m（右出口同樣朝右 0°）→ 命中同方向泛化記憶並套用 flipY: true
    const valveEl = makeEl('v1', 'blk_valve_m', 0, 100);
    const valveLeftStop = makeEl('vs_left', 'blk_elbow_f', -31, 100, { flipX: true });
    const generalizedPlaced = computeBlockPlacement({
      defId: 'blk_elbow_f',
      elements: [valveLeftStop, valveEl],
      connections: [],
      selectedIds: ['v1'],
      safeViewport: SAFE_VP,
      scaleCtx: SCALE_CTX,
      customBlocks,
      snapPreferenceCatalog: catalog,
    });
    expect(generalizedPlaced.rule).toBe('C_SNAP_CHAIN');
    expect(generalizedPlaced.matchedMemoryTier).toBe('direction');
    expect(Boolean(generalizedPlaced.flipY)).toBe(true);
  });

  it('3. 端對端：貼圖區手動翻轉觸發 learnSnapCorrectionIfEligible 並持久化至圖庫與合併邏輯', () => {
    useLibraryStore.getState().clearSnapPreferences();
    useLibraryStore.setState({ customBlocks });

    const pipeEl = makeEl('p1', 'blk_pipe_m', 0, 0);
    const elbowEl = makeEl('e1', 'blk_elbow_f', 36, 0, { flipY: false });
    useEditorStore.setState({
      workspaceMode: 'STAMP',
      elements: [pipeEl, elbowEl],
      selectedIds: ['e1'],
      connections: [
        { id: 'c1', fromElId: 'p1', fromCpId: 'cp_2', toElId: 'e1', toCpId: 'cp_1' },
      ],
      recentSnapContext: { placedElId: 'e1', targetElId: 'p1' },
    });

    // 模擬使用者在貼圖區點擊垂直翻轉更正
    useEditorStore.getState().mirrorSelected('Y', customBlocks, {});
    const learned = learnSnapCorrectionIfEligible({ silentToast: true });
    expect(learned).not.toBeNull();
    expect(learned?.flipY).toBe(true);

    const savedCatalog = useLibraryStore.getState().snapPreferenceCatalog;
    expect(countSnapPreferenceEntries(savedCatalog).exactCount).toBe(1);

    // 序列化／反序列化與合併保留最新時間戳
    const normalized = normalizeLibraryPayload({ snapPreferenceCatalog: savedCatalog });
    expect(Object.keys(normalized.snapPreferenceCatalog || {}).length).toBe(2);

    const merged = mergeSnapPreferenceCatalogs(
      upsertSnapPreferenceMemory(
        {},
        { ...learned!, flipY: false },
        '2026-12-19T05:00:00.000Z'
      ),
      upsertSnapPreferenceMemory(
        {},
        { ...learned!, flipY: true },
        '2026-12-19T03:00:00.000Z'
      )
    );
    const hit = findPreferredSnapMatch(merged, {
      targetDefId: 'blk_pipe_m',
      targetCpId: 'cp_2',
      targetGuideAngle: 0,
      sourceDefId: 'blk_elbow_f',
    });
    expect(hit?.entry.flipY).toBe(false);
  });

  it('4. 45° 斜向接頭與水平直管：自動套用 315°/135° 對齊 6 向吸附，且手動拖曳吸附（無 recentSnapContext）仍可記憶並於第二次優先套用', () => {
    // 垂直雙母接頭（局部 cp_1 上 90°、cp_2 下 270°），順時針轉 45° 後 cp_1 朝右上 45°、cp_2 朝左下 225°
    const couplingF = makeCustomBlock(
      'blk_coupling_f',
      '雙母接頭',
      [
        { id: 'cp_1', x: 0, y: -10, gender: 'female', guideAngle: 90 },
        { id: 'cp_2', x: 0, y: 10, gender: 'female', guideAngle: 270 },
      ],
      '<line x1="0" y1="-10" x2="0" y2="10" stroke="#dc2626" stroke-width="2" />'
    );
    const localBlocks = [...customBlocks, couplingF];
    const s = Math.SQRT1_2;

    // 第一個 45° 接頭 c1（底部 cp_2 已被佔用，只剩頂部 cp_1 朝右上 45°）
    const c1 = makeEl('c1', 'blk_coupling_f', 0, 0, { angle: 45 });
    const prevPipe = makeEl('p0', 'blk_pipe_m', -30 * s, 30 * s, { angle: 315 });

    const autoSnap = computeBlockPlacement({
      defId: 'blk_pipe_m',
      elements: [prevPipe, c1],
      connections: [],
      selectedIds: ['c1'],
      safeViewport: SAFE_VP,
      scaleCtx: SCALE_CTX,
      customBlocks: localBlocks,
    });
    expect(autoSnap.rule).toBe('C_SNAP_CHAIN');
    expect([135, 315]).toContain(autoSnap.angle);
    expect(autoSnap.connection?.targetCpId).toBe('cp_1');

    // 模擬手動旋轉並拖曳對接至 c1（使用另一組同樣合法的 135° 姿態，且 recentSnapContext 為 null）
    useLibraryStore.getState().clearSnapPreferences();
    useLibraryStore.setState({ customBlocks: localBlocks });
    const manualPipe = makeEl('p_manual', 'blk_pipe_m', 30 * s, -30 * s, { angle: 135 });
    useEditorStore.setState({
      workspaceMode: 'STAMP',
      elements: [prevPipe, c1, manualPipe],
      selectedIds: ['p_manual'],
      connections: [
        { id: 'c_man', fromElId: 'c1', fromCpId: 'cp_1', toElId: 'p_manual', toCpId: 'cp_2' },
      ],
      recentSnapContext: null,
    });

    const learned = learnSnapCorrectionIfEligible({
      placedElId: 'p_manual',
      force: true,
      silentToast: true,
    });
    expect(learned).not.toBeNull();
    expect(learned?.targetGuideAngle).toBe(45);
    expect(learned?.angle).toBe(135);
    expect(learned?.sourceCpId).toBe('cp_2');

    // 第二個 45° 接頭 c2 上再次點擊水平管 → 自動吸附並命中剛記憶的 135° / cp_2 姿態
    const c2 = makeEl('c2', 'blk_coupling_f', 200, 0, { angle: 45 });
    const prevPipe2 = makeEl('p0_2', 'blk_pipe_m', 200 - 30 * s, 30 * s, { angle: 315 });
    const secondSnap = computeBlockPlacement({
      defId: 'blk_pipe_m',
      elements: [prevPipe2, c2],
      connections: [],
      selectedIds: ['c2'],
      safeViewport: SAFE_VP,
      scaleCtx: SCALE_CTX,
      customBlocks: localBlocks,
      snapPreferenceCatalog: useLibraryStore.getState().snapPreferenceCatalog,
    });
    expect(secondSnap.rule).toBe('C_SNAP_CHAIN');
    expect(secondSnap.matchedMemoryTier).toBe('exact');
    expect(secondSnap.angle).toBe(135);
    expect(secondSnap.connection?.sourceCpId).toBe('cp_2');
  });
});

