import { describe, expect, it } from 'vitest';
import type { CanvasElement } from '../types/element';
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

  it('角度工具函式正確計算雙指連線角與最短有號角差', () => {
    expect(getTwoFingerAngleDeg({ x: 0, y: 0 }, { x: 0, y: 100 })).toBe(90);
    expect(shortestAngleDeltaDeg(170, -170)).toBeCloseTo(20, 4);
    expect(shortestAngleDeltaDeg(-170, 170)).toBeCloseTo(-20, 4);
  });
});
