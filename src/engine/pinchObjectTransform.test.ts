import { describe, expect, it } from 'vitest';
import { getDefById } from '../data/blocks';
import type { CanvasElement } from '../types/element';
import {
  buildLiveGeometricConnections,
  getElementConnectionWorldPoints,
} from './connectionTopology';
import {
  applyMultiTouchObjectTransform,
  getTwoFingerAngleDeg,
  shortestAngleDeltaDeg,
} from './pinchObjectTransform';

const DEFAULT_SCALE = { scaleCm: 1, scaleM: 1 };

function makeEl(overrides: Partial<CanvasElement> = {}): CanvasElement {
  return {
    id: 'el_1',
    defId: 'pe_ball_valve',
    x: 100,
    y: 100,
    angle: 0,
    flipX: false,
    flipY: false,
    locked: false,
    rotationLocked: false,
    stretchUnlocked: false,
    groupId: null,
    material: 'PE',
    diameter: '25',
    lengthM: 1,
    omitDraw: false,
    customText: '',
    showLabel: false,
    labelAngle: 0,
    ...overrides,
  };
}

describe('pinchObjectTransform（貼圖區雙指物件縮放與旋轉）', () => {
  it('伸縮鎖定時維持不縮放；開啟 stretchUnlocked 後無論顏色／6屬性皆可等比例縮放並同步 scale 數值', () => {
    const lockedScaleEl = makeEl({
      id: 'el_locked_scale',
      stretchUnlocked: false,
      rotationLocked: true,
      strokeColor: '#dc2626',
    });
    const resLocked = applyMultiTouchObjectTransform({
      baseElements: [lockedScaleEl],
      selectedIds: ['el_locked_scale'],
      scaleFactor: 1.5,
      deltaAngleDeg: 0,
      triAxisLock: true,
      scaleCtx: DEFAULT_SCALE,
    });
    expect(resLocked.changed).toBe(false);
    expect(resLocked.elements[0].scale).toBeUndefined();

    const unlockedScaleEl = makeEl({
      id: 'el_unlocked_scale',
      stretchUnlocked: true,
      rotationLocked: true,
      strokeColor: '#dc2626',
      installStatus: 'NEW',
    });
    const resUnlocked = applyMultiTouchObjectTransform({
      baseElements: [unlockedScaleEl],
      selectedIds: ['el_unlocked_scale'],
      scaleFactor: 1.5,
      deltaAngleDeg: 0,
      triAxisLock: true,
      scaleCtx: DEFAULT_SCALE,
    });
    expect(resUnlocked.changed).toBe(true);
    expect(resUnlocked.scaled).toBe(true);
    expect(resUnlocked.elements[0].scale).toBeCloseTo(1.5, 3);
    expect(resUnlocked.scalePercent).toBe(150);
  });

  it('雙指轉動受 rotationLocked 控制；開啟 triAxisLock 時依三向角度吸附（排除 315°）', () => {
    const rotLockedEl = makeEl({ id: 'el_rot_locked', rotationLocked: true });
    const resLocked = applyMultiTouchObjectTransform({
      baseElements: [rotLockedEl],
      selectedIds: ['el_rot_locked'],
      scaleFactor: 1,
      deltaAngleDeg: 45,
      triAxisLock: true,
      scaleCtx: DEFAULT_SCALE,
    });
    expect(resLocked.changed).toBe(false);

    const rotFreeEl = makeEl({ id: 'el_rot_free', angle: 0, rotationLocked: false });
    // 接近 45° -> 吸附 45°
    const res45 = applyMultiTouchObjectTransform({
      baseElements: [rotFreeEl],
      selectedIds: ['el_rot_free'],
      scaleFactor: 1,
      deltaAngleDeg: 38,
      triAxisLock: true,
      scaleCtx: DEFAULT_SCALE,
    });
    expect(res45.rotated).toBe(true);
    expect(res45.elements[0].angle).toBe(45);

    // 接近 315°（-45°）-> 嚴格排除 315°，吸附至 0° 或 270°
    const res315 = applyMultiTouchObjectTransform({
      baseElements: [rotFreeEl],
      selectedIds: ['el_rot_free'],
      scaleFactor: 1,
      deltaAngleDeg: -40,
      triAxisLock: true,
      scaleCtx: DEFAULT_SCALE,
    });
    expect(res315.elements[0].angle).not.toBe(315);
    expect([0, 270]).toContain(res315.elements[0].angle);

    // 關閉三向吸附 -> 平滑 1° 自由旋轉
    const resSmooth = applyMultiTouchObjectTransform({
      baseElements: [rotFreeEl],
      selectedIds: ['el_rot_free'],
      scaleFactor: 1,
      deltaAngleDeg: 37.4,
      triAxisLock: false,
      scaleCtx: DEFAULT_SCALE,
    });
    expect(resSmooth.elements[0].angle).toBe(37);
  });

  it('群組多選可於同一次雙指手勢中同時等比例縮放與旋轉', () => {
    const elA = makeEl({
      id: 'g_a',
      x: 100,
      y: 100,
      stretchUnlocked: true,
      rotationLocked: false,
    });
    const elB = makeEl({
      id: 'g_b',
      x: 200,
      y: 100,
      stretchUnlocked: true,
      rotationLocked: false,
    });
    const res = applyMultiTouchObjectTransform({
      baseElements: [elA, elB],
      selectedIds: ['g_a', 'g_b'],
      scaleFactor: 2,
      deltaAngleDeg: 90,
      triAxisLock: true,
      scaleCtx: DEFAULT_SCALE,
    });
    expect(res.changed).toBe(true);
    expect(res.scaled).toBe(true);
    expect(res.rotated).toBe(true);
    expect(res.elements[0].scale).toBeCloseTo(2, 3);
    expect(res.elements[1].scale).toBeCloseTo(2, 3);
    expect(res.elements[0].angle).toBe(90);
    expect(res.elements[1].angle).toBe(90);
  });

  it('雙指縮放時，兩端吸附的下游管件與延伸分支同步平移跟隨、保持接續不脫離', () => {
    const pipeDef = getDefById('pe_pipe_iso')!;
    const valveDef = getDefById('pe_ball_valve')!;
    const midPipe = makeEl({
      id: 'mid_pipe',
      defId: 'pe_pipe_iso',
      x: 200,
      y: 200,
      stretchUnlocked: true,
      rotationLocked: true,
      snapPoints: [
        { id: 'cp_a', x: -30, y: 0 },
        { id: 'cp_b', x: 30, y: 0 },
      ],
    });
    const midCps = getElementConnectionWorldPoints(midPipe, pipeDef, DEFAULT_SCALE);
    const leftCp = midCps[0];
    const rightCp = midCps[1];

    // 左端與右端各自接上閥件／延伸物件（利用 snapPoints 對齊接續點）
    const leftBranch = makeEl({
      id: 'left_branch',
      defId: 'pe_ball_valve',
      x: leftCp.x - 18,
      y: leftCp.y,
      snapPoints: [{ id: 'cp_r', x: 18, y: 0 }],
    });
    const rightBranch = makeEl({
      id: 'right_branch',
      defId: 'pe_ball_valve',
      x: rightCp.x + 18,
      y: rightCp.y,
      snapPoints: [{ id: 'cp_l', x: -18, y: 0 }],
    });

    const baseElements = [midPipe, leftBranch, rightBranch];
    const baseConnections = buildLiveGeometricConnections(baseElements, [], {}, DEFAULT_SCALE, 2.5);
    expect(baseConnections.length).toBe(2);

    const res = applyMultiTouchObjectTransform({
      baseElements,
      selectedIds: ['mid_pipe'],
      scaleFactor: 1.5,
      deltaAngleDeg: 0,
      triAxisLock: true,
      scaleCtx: DEFAULT_SCALE,
      baseConnections,
    });

    expect(res.changed).toBe(true);
    expect(res.movedDownstreamIds).toContain('left_branch');
    expect(res.movedDownstreamIds).toContain('right_branch');

    const newMid = res.elements.find((e) => e.id === 'mid_pipe')!;
    const newLeft = res.elements.find((e) => e.id === 'left_branch')!;
    const newRight = res.elements.find((e) => e.id === 'right_branch')!;
    const newMidCps = getElementConnectionWorldPoints(newMid, pipeDef, DEFAULT_SCALE);
    const newLeftCps = getElementConnectionWorldPoints(newLeft, valveDef, DEFAULT_SCALE);
    const newRightCps = getElementConnectionWorldPoints(newRight, valveDef, DEFAULT_SCALE);

    // 縮放後兩端連接點仍與左右下游分支緊密重合（距離 < 0.1px），且下游自身 scale 維持不變
    expect(Math.hypot(newMidCps[0].x - newLeftCps[0].x, newMidCps[0].y - newLeftCps[0].y)).toBeLessThan(0.1);
    expect(Math.hypot(newMidCps[1].x - newRightCps[0].x, newMidCps[1].y - newRightCps[0].y)).toBeLessThan(0.1);
    expect(newLeft.scale).toBeUndefined();
    expect(newRight.scale).toBeUndefined();
  });

  it('貼圖區啟用 enforceSixWayGuides 時，雙指旋轉水平管可正確吸附至 315°（對齊 45°/225° 斜軸）', () => {
    const horizPipeBlock = {
      id: 'custom_horiz_pipe',
      name: '水平直管',
      category: 'PE',
      svgTemplate: '<line x1="-20" y1="0" x2="20" y2="0" stroke="#dc2626" stroke-width="2" />',
      connectionPoints: [
        { id: 'cp_1', x: -20, y: 0, gender: 'male' as const, guideAngle: 180 as const },
        { id: 'cp_2', x: 20, y: 0, gender: 'male' as const, guideAngle: 0 as const },
      ],
      createdAt: '2026-01-01T00:00:00.000Z',
    };
    const pipeEl = makeEl({ id: 'pipe_h', defId: 'custom_horiz_pipe', angle: 0, rotationLocked: false });
    const res = applyMultiTouchObjectTransform({
      baseElements: [pipeEl],
      selectedIds: ['pipe_h'],
      scaleFactor: 1,
      deltaAngleDeg: -40,
      triAxisLock: true,
      scaleCtx: DEFAULT_SCALE,
      customBlocks: [horizPipeBlock],
      enforceSixWayGuides: true,
    });
    expect(res.rotated).toBe(true);
    expect(res.elements[0].angle).toBe(315);
    const pts = getElementConnectionWorldPoints(
      res.elements[0],
      getDefById('custom_horiz_pipe', [horizPipeBlock]),
      DEFAULT_SCALE
    );
    expect(pts.map((p) => p.guideAngle).sort((a, b) => (a ?? -1) - (b ?? -1))).toEqual([45, 225]);
  });

  it('角度工具函式正確計算雙指連線角與最短有號角差', () => {
    expect(getTwoFingerAngleDeg({ x: 0, y: 0 }, { x: 0, y: 100 })).toBe(90);
    expect(shortestAngleDeltaDeg(170, -170)).toBeCloseTo(20, 4);
    expect(shortestAngleDeltaDeg(-170, 170)).toBeCloseTo(-20, 4);
  });
});

