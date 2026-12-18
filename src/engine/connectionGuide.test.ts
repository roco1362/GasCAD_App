import { describe, expect, it } from 'vitest';
import {
  ALLOWED_GUIDE_ANGLES,
  areGuideAnglesOpposite,
  ensureConnectionPointGuides,
  GUIDE_DIRECTION_OPTIONS,
  isAllowedGuideAngle,
  migrateLibraryConnectionGuides,
  transformGuideAngle,
} from './connectionGuide';
import {
  areElementGuidesAllValidSixWay,
  buildLiveGeometricConnections,
  getElementConnectionWorldPoints,
  getPipeAxisGeometry,
  resolveNearestSixWayAngleForElement,
} from './connectionTopology';
import { findClosestEndpointSnapPair } from './nodes';
import { computeBlockPlacement } from './blockPlacement';
import type { CustomBlockRecord, ScaleContext } from '../types/block';
import type { CanvasElement } from '../types/element';

const SCALE_CTX: ScaleContext = { scaleCm: 1, scaleM: 1 };

function makeCustomBlock(
  overrides: Partial<CustomBlockRecord> & Pick<CustomBlockRecord, 'id' | 'name' | 'connectionPoints'>
): CustomBlockRecord {
  return {
    category: 'PE',
    svgTemplate: '<line x1="-20" y1="0" x2="20" y2="0" stroke="#000" stroke-width="2" />',
    createdAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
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
    diameter: '50',
    lengthM: 1,
    omitDraw: false,
    customText: '',
    showLabel: false,
    labelAngle: 0,
    ...extra,
  };
}

describe('connectionGuide: 6 向導引線規則與驗收', () => {
  it('1. 嚴格限定 6 個方向（0, 45, 90, 180, 225, 270），排除 135/315 等角度', () => {
    expect(ALLOWED_GUIDE_ANGLES).toEqual([0, 45, 90, 180, 225, 270]);
    expect(GUIDE_DIRECTION_OPTIONS).toHaveLength(6);
    expect(isAllowedGuideAngle(135)).toBe(false);
    expect(isAllowedGuideAngle(315)).toBe(false);
    expect(isAllowedGuideAngle(30)).toBe(false);
  });

  it('2. 舊圖塊沒有導引線資料時採 fill-missing-only 自動推定最近 6 向，不覆寫已設定值', () => {
    const res = ensureConnectionPointGuides([
      { id: 'cp_1', x: -30, y: 0, gender: 'female' },
      { id: 'cp_2', x: 30, y: 0, gender: 'female', guideAngle: 90 },
    ]);
    expect(res.changed).toBe(true);
    expect(res.points[0].guideAngle).toBe(180);
    expect(res.points[1].guideAngle).toBe(90);

    // L 型 90° 彎頭以圖塊中心 (0, 0) 推定：(-25, 0) → 180°(左)、(0, -25) → 90°(上)
    const elbowRes = ensureConnectionPointGuides([
      { id: 'cp_1', x: -25, y: 0, gender: 'female' },
      { id: 'cp_2', x: 0, y: -25, gender: 'female' },
    ]);
    expect(elbowRes.points[0].guideAngle).toBe(180);
    expect(elbowRes.points[1].guideAngle).toBe(90);

    const pipeBlock = makeCustomBlock({
      id: 'legacy_pipe',
      name: '直管',
      isResizablePipe: true,
      connectionPoints: [
        { id: 'cp_1', x: -25, y: 0, gender: 'male' },
        { id: 'cp_2', x: 25, y: 0, gender: 'male' },
      ],
    });
    const migrated = migrateLibraryConnectionGuides({ customBlocks: [pipeBlock] });
    expect(migrated.changed).toBe(true);
    expect(migrated.payload.customBlocks?.[0].connectionPoints?.[0].guideAngle).toBe(180);
    expect(migrated.payload.customBlocks?.[0].connectionPoints?.[1].guideAngle).toBe(0);
  });

  it('3. 可變長管段兩端預設公且導引線沿管軸 6 向向外', () => {
    const diagPipe = makeCustomBlock({
      id: 'diag_pipe',
      name: '45度直管',
      isResizablePipe: true,
      connectionPoints: [
        { id: 'cp_1', x: -20, y: 20 },
        { id: 'cp_2', x: 20, y: -20 },
      ],
    });
    const geom = getPipeAxisGeometry({ lengthM: 1 }, { ...diagPipe, isCustom: true }, SCALE_CTX);
    expect(geom).not.toBeNull();
    expect(geom?.cpA.gender).toBe('male');
    expect(geom?.cpB.gender).toBe('male');
    expect(geom?.cpA.guideAngle).toBe(225);
    expect(geom?.cpB.guideAngle).toBe(45);
  });

  it('4. 旋轉與縮放維持在 6 向內；鏡射導致另一端變成 135°/315° 時判定脫離 6 向', () => {
    expect(transformGuideAngle(0, { angle: 90 }).worldGuide).toBe(270);
    expect(transformGuideAngle(45, { angle: 180 }).worldGuide).toBe(225);
    expect(areGuideAnglesOpposite(45, 225)).toBe(true);
    expect(areGuideAnglesOpposite(90, 0)).toBe(false);

    // 45° 彎頭：一端向下(270°)、另一端向右上(45°)
    const elbow45 = makeCustomBlock({
      id: 'elbow_45',
      name: '45度彎頭',
      connectionPoints: [
        { id: 'cp_1', x: 0, y: 20, gender: 'female', guideAngle: 270 },
        { id: 'cp_2', x: 14, y: -14, gender: 'female', guideAngle: 45 },
      ],
    });

    // flipX 後：270° 仍為 270°，但 45°(右上) 變成 135°(左上，非 6 向)
    const flippedEl = makeEl('e1', 'elbow_45', 0, 0, { flipX: true, scale: 2 });
    const worldPts = getElementConnectionWorldPoints(
      flippedEl,
      { ...elbow45, isCustom: true },
      SCALE_CTX
    );
    expect(worldPts[0].guideAngle).toBe(270);
    expect(worldPts[1].guideAngle).toBeNull();
    expect(worldPts[1].isGuideValidSixWay).toBe(false);
    expect(areElementGuidesAllValidSixWay(worldPts)).toBe(false);
  });

  it('5. 拖曳吸附與連線判定：公接公不可接、垂直對水平不可接、公母且對向共線可接（不看編號）', () => {
    const malePipe = makeCustomBlock({
      id: 'pipe_m',
      name: '公管',
      connectionPoints: [
        { id: 'cp_1', x: -20, y: 0, gender: 'male', guideAngle: 180 },
        { id: 'cp_2', x: 20, y: 0, gender: 'male', guideAngle: 0 },
      ],
    });
    const femaleValve = makeCustomBlock({
      id: 'valve_f',
      name: '母閥',
      connectionPoints: [
        { id: 'cp_1', x: -20, y: 0, gender: 'female', guideAngle: 180 },
        { id: 'cp_2', x: 20, y: 0, gender: 'female', guideAngle: 0 },
      ],
    });
    const maleValve = makeCustomBlock({
      id: 'valve_m',
      name: '公閥',
      connectionPoints: [
        { id: 'cp_1', x: -20, y: 0, gender: 'male', guideAngle: 180 },
      ],
    });
    const customBlocks = [malePipe, femaleValve, maleValve];

    // A. 基準母閥在 (0,0)，cp_2(0° 右) 在 (20, 0)
    const stationary = makeEl('s1', 'valve_f', 0, 0);

    // A1. 公管同編號 cp_1(180° 左) 靠近 (20, 0) → 公母相容 + 0° vs 180° 共線相對 → 可吸附與高亮
    const movingGood = makeEl('m_good', 'pipe_m', 42, 0);
    const snapGood = findClosestEndpointSnapPair(
      [movingGood],
      [stationary, movingGood],
      1,
      true,
      SCALE_CTX,
      customBlocks
    );
    expect(snapGood.sourceNode?.cpId).toBe('cp_1');
    expect(snapGood.targetNode?.cpId).toBe('cp_2');
    expect(snapGood.nearby.some((n) => n.cpId === 'cp_2')).toBe(true);

    // A2. 旋轉 90° 的公管（導引線為 270° 下 / 90° 上）靠近 (20, 0) → 垂直對水平不可接也不高亮
    const movingPerp = makeEl('m_perp', 'pipe_m', 20, 22, { angle: 90 });
    const snapPerp = findClosestEndpointSnapPair(
      [movingPerp],
      [stationary, movingPerp],
      1,
      true,
      SCALE_CTX,
      customBlocks
    );
    expect(snapPerp.sourceNode).toBeNull();
    expect(snapPerp.targetNode).toBeNull();
    expect(snapPerp.nearby).toHaveLength(0);

    // A3. 公接公不可接
    const movingMaleToMale = makeEl('m_m2m', 'valve_m', 0, 0);
    const pipeRef = makeEl('p_ref', 'pipe_m', -40, 0);
    const connsM2M = buildLiveGeometricConnections(
      [pipeRef, movingMaleToMale],
      customBlocks,
      {},
      SCALE_CTX
    );
    expect(connsM2M).toHaveLength(0);
  });

  it('6. 吸附圖塊後另一端導引線必須符合 6 向（鏡射產生 135° 時拒絕吸附與自動串接排除該姿態）', () => {
    const vPipe = makeCustomBlock({
      id: 'v_pipe',
      name: '垂直公管',
      connectionPoints: [
        { id: 'cp_1', x: 0, y: -20, gender: 'male', guideAngle: 90 },
        { id: 'cp_2', x: 0, y: 20, gender: 'male', guideAngle: 270 },
      ],
    });
    const elbow45 = makeCustomBlock({
      id: 'elbow_45',
      name: '45度彎頭',
      connectionPoints: [
        { id: 'cp_1', x: 0, y: 20, gender: 'female', guideAngle: 270 },
        { id: 'cp_2', x: 14, y: -14, gender: 'female', guideAngle: 45 },
      ],
    });
    const customBlocks = [vPipe, elbow45];

    const pipeEl = makeEl('p1', 'v_pipe', 0, 0);
    // 鏡射後 cp_1 雖是 270°(下) 可與 p1 的 cp_1 90°(上) 相對，但 cp_2 變成 135°(非 6 向) → 不可吸附
    const flippedElbow = makeEl('eb_flip', 'elbow_45', 0, -40, { flipX: true });
    const conns = buildLiveGeometricConnections([pipeEl, flippedElbow], customBlocks, {}, SCALE_CTX);
    expect(conns).toHaveLength(0);

    // 點擊自動串接（computeBlockPlacement）也不會選擇 flipX 後產生 135° 的姿態
    const placed = computeBlockPlacement({
      defId: 'elbow_45',
      elements: [pipeEl],
      connections: [],
      selectedIds: ['p1'],
      safeViewport: { center: { x: 0, y: 0 }, bounds: { minX: -300, maxX: 300, minY: -300, maxY: 300 } },
      scaleCtx: SCALE_CTX,
      customBlocks,
    });
    if (placed.rule === 'C_SNAP_CHAIN') {
      const placedEl = makeEl('eb_ok', 'elbow_45', placed.x, placed.y, {
        angle: placed.angle ?? 0,
        flipX: Boolean(placed.flipX),
        flipY: Boolean(placed.flipY),
      });
      const placedWorldPts = getElementConnectionWorldPoints(
        placedEl,
        { ...elbow45, isCustom: true },
        SCALE_CTX
      );
      expect(areElementGuidesAllValidSixWay(placedWorldPts)).toBe(true);
    }
  });

  it('7. 貼圖區旋轉／鏡射／翻轉自動保持 6 向導引線，其他區（enforceSixWayGuides: false）不受限', () => {
    const elbow45 = makeCustomBlock({
      id: 'elbow_45',
      name: '45度彎頭',
      connectionPoints: [
        { id: 'cp_1', x: 0, y: 20, gender: 'female', guideAngle: 270 },
        { id: 'cp_2', x: 14, y: -14, gender: 'female', guideAngle: 45 },
      ],
    });
    const customBlocks = [elbow45];

    // 貼圖區鏡射（flipX: true）：原本 45° 變成 135°，自動校正角度至最近的合法 6 向姿態（90° 或 270°）
    const flippedEl = makeEl('eb_flip', 'elbow_45', 0, 0, { flipX: true });
    const correctedAngle = resolveNearestSixWayAngleForElement(flippedEl, 0, customBlocks, {}, SCALE_CTX);
    const correctedPts = getElementConnectionWorldPoints(
      { ...flippedEl, angle: correctedAngle },
      { ...elbow45, isCustom: true },
      SCALE_CTX
    );
    expect(areElementGuidesAllValidSixWay(correctedPts)).toBe(true);

    // 貼圖區循環旋轉（cw）：45° 彎頭僅停在所有端點皆符合 6 向的角度 [0, 45, 180, 225]
    const baseEl = makeEl('eb_rot', 'elbow_45', 0, 0, { angle: 0 });
    const step1 = resolveNearestSixWayAngleForElement(baseEl, 0, customBlocks, {}, SCALE_CTX, 'cw');
    expect(step1).toBe(45);
    const step2 = resolveNearestSixWayAngleForElement(baseEl, step1, customBlocks, {}, SCALE_CTX, 'cw');
    expect(step2).toBe(180);
    const step3 = resolveNearestSixWayAngleForElement(baseEl, step2, customBlocks, {}, SCALE_CTX, 'cw');
    expect(step3).toBe(225);

    // 其他區（enforceSixWayGuides: false）：垂直對水平亦可吸附（不受 6 向導引線限制）
    const pipeM = makeCustomBlock({
      id: 'pipe_m',
      name: '公管',
      connectionPoints: [
        { id: 'cp_1', x: -20, y: 0, gender: 'male', guideAngle: 180 },
      ],
    });
    const valveF = makeCustomBlock({
      id: 'valve_f',
      name: '母閥',
      connectionPoints: [
        { id: 'cp_2', x: 20, y: 0, gender: 'female', guideAngle: 0 },
      ],
    });
    const stationary = makeEl('s1', 'valve_f', 0, 0);
    const movingPerp = makeEl('m_perp', 'pipe_m', 20, 22, { angle: 90 });
    const nonStampSnap = findClosestEndpointSnapPair(
      [movingPerp],
      [stationary, movingPerp],
      1,
      true,
      SCALE_CTX,
      [pipeM, valveF],
      {},
      { enforceSixWayGuides: false }
    );
    expect(nonStampSnap.targetNode?.cpId).toBe('cp_2');
  });
});
