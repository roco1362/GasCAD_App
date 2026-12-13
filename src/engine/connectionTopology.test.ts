import { describe, expect, it } from 'vitest';
import type { BlockAttributesConfig, CustomBlockRecord, ScaleContext } from '../types/block';
import type { CanvasElement } from '../types/element';
import type { BlockConnectionEdge } from '../types/project';
import {
  applyElementTransformWithPivot,
  buildEffectiveConnectionsForTopology,
  computeDirectionalDeltaDeg,
  computePipeResizeWithTopology,
  findTransformPivotForElement,
  getElementConnectionWorldPoints,
  getNextIsometricAngle,
  getNextTriAxisAngle,
  isBlockResizablePipe,
  reconcileConnections,
  snapDragRotationAngle,
} from './connectionTopology';
import { localToWorld } from './geometry';
import { getElementNodes } from './nodes';
import { metersToPx } from './scale';

const scaleCtx: ScaleContext = { scaleCm: 1, scaleM: 1 };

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
    diameter: 'Ø25',
    lengthM: 2.0,
    omitDraw: false,
    customText: '',
    showLabel: false,
    labelAngle: 0,
    ...extra,
  };
}

function makeCustomBlock(
  id: string,
  name: string,
  connectionPoints: Array<{ id: string; x: number; y: number }>,
  isResizablePipe = false
): CustomBlockRecord {
  return {
    id,
    name,
    category: 'PE',
    svgTemplate: '<line x1="-30" y1="0" x2="30" y2="0" stroke="#dc2626" stroke-width="2" />',
    ports: [],
    connectionPoints,
    isResizablePipe,
    customBounds: { width: 60, height: 24 },
    createdAt: '2026-01-01T00:00:00.000Z',
  };
}

describe('自製接續點、三向軸心旋轉翻轉與管段拓撲推移引擎', () => {
  it('未設定 connectionPoints 的內建圖塊與自訂圖塊不會產生任何自動幾何端點吸附', () => {
    const valve = makeEl('el_valve', 'pe_ball_valve', 100, 100);
    const builtinPipe = makeEl('el_pipe', 'pe_pipe_iso', 200, 100);
    const customNoCp = makeCustomBlock('custom_meter', '瓦斯表', [], false);
    const meter = makeEl('el_meter', customNoCp.id, 0, 100);

    expect(getElementNodes(valve, scaleCtx, [customNoCp], {})).toEqual([]);
    expect(getElementNodes(builtinPipe, scaleCtx, [customNoCp], {})).toEqual([]);
    expect(getElementNodes(meter, scaleCtx, [customNoCp], {})).toEqual([]);
  });

  it('非管子圖塊嚴禁伸縮變形；僅勾選 isResizablePipe 且具備 2 個接續點的管段才允許變更管長', () => {
    const valveRec = makeCustomBlock(
      'custom_valve',
      '球閥',
      [
        { id: 'cp_in', x: -20, y: 0 },
        { id: 'cp_out', x: 20, y: 0 },
      ],
      false
    );
    const pipeRec = makeCustomBlock(
      'custom_pipe',
      '雙線管段',
      [
        { id: 'cp_a', x: -40, y: 0 },
        { id: 'cp_b', x: 40, y: 0 },
      ],
      true
    );

    const valveEl = makeEl('el_v', valveRec.id, 100, 100);
    const pipeEl = makeEl('el_p', pipeRec.id, 200, 100, { lengthM: 2 });

    expect(isBlockResizablePipe({ ...valveRec, isCustom: true, category: 'PE' }, {})).toBe(false);
    expect(isBlockResizablePipe({ ...pipeRec, isCustom: true, category: 'PE' }, {})).toBe(true);

    const rejectValve = computePipeResizeWithTopology(
      valveEl.id,
      5,
      {},
      [valveEl, pipeEl],
      [],
      [valveRec, pipeRec],
      {},
      scaleCtx
    );
    expect(rejectValve.ok).toBe(false);
    expect(rejectValve.reason).toBe('NOT_RESIZABLE_PIPE');
  });

  it('三向角度鎖定雙向旋轉（順時針 ↻ / 逆時針 ↺）與非標準角吸附正確，且已接合時固定接合點不脫落', () => {
    // 順時針循環（SVG 角度遞增 = 畫面順時針）：0° → 45° → 90° → 180° → 225° → 270° → 0°
    expect(getNextIsometricAngle(0, 'cw')).toBe(45);
    expect(getNextIsometricAngle(45, 'cw')).toBe(90);
    expect(getNextIsometricAngle(90, 'cw')).toBe(180);
    expect(getNextIsometricAngle(180, 'cw')).toBe(225);
    expect(getNextIsometricAngle(225, 'cw')).toBe(270);
    expect(getNextIsometricAngle(270, 'cw')).toBe(0);
    expect(getNextTriAxisAngle(0)).toBe(45);

    // 逆時針循環（SVG 角度遞減 = 畫面逆時針）：0° → 270° → 225° → 180° → 90° → 45° → 0°
    expect(getNextIsometricAngle(0, 'ccw')).toBe(270);
    expect(getNextIsometricAngle(270, 'ccw')).toBe(225);
    expect(getNextIsometricAngle(225, 'ccw')).toBe(180);
    expect(getNextIsometricAngle(180, 'ccw')).toBe(90);
    expect(getNextIsometricAngle(90, 'ccw')).toBe(45);
    expect(getNextIsometricAngle(45, 'ccw')).toBe(0);

    // 負角與 360° 等價正規化
    expect(getNextIsometricAngle(-90, 'cw')).toBe(0);
    expect(getNextIsometricAngle(-90, 'ccw')).toBe(225);
    expect(getNextIsometricAngle(-135, 'cw')).toBe(270);
    expect(getNextIsometricAngle(360, 'cw')).toBe(45);

    // 非標準角度依方向吸附至最接近的下一個標準角
    expect(getNextIsometricAngle(12, 'cw')).toBe(45);
    expect(getNextIsometricAngle(12, 'ccw')).toBe(0);
    expect(getNextIsometricAngle(60, 'cw')).toBe(90);
    expect(getNextIsometricAngle(60, 'ccw')).toBe(45);
    expect(getNextIsometricAngle(135, 'cw')).toBe(180);
    expect(getNextIsometricAngle(135, 'ccw')).toBe(90);
    expect(getNextIsometricAngle(200, 'cw')).toBe(225);
    expect(getNextIsometricAngle(200, 'ccw')).toBe(180);
    expect(getNextIsometricAngle(315, 'cw')).toBe(0);
    expect(getNextIsometricAngle(315, 'ccw')).toBe(270);

    // 跨 0°/360° 方向角度差（順時針恆正、逆時針恆負）
    expect(computeDirectionalDeltaDeg(270, 0, 'cw')).toBe(90);
    expect(computeDirectionalDeltaDeg(0, 45, 'cw')).toBe(45);
    expect(computeDirectionalDeltaDeg(0, 270, 'ccw')).toBe(-90);
    expect(computeDirectionalDeltaDeg(45, 0, 'ccw')).toBe(-45);

    // 觸控拖曳連續旋轉吸附：三向鎖定吸附至最近標準角、解鎖時 1° 平滑自由旋轉
    expect(snapDragRotationAngle(18, true)).toBe(0);
    expect(snapDragRotationAngle(30, true)).toBe(45);
    expect(snapDragRotationAngle(70, true)).toBe(90);
    expect(snapDragRotationAngle(150, true)).toBe(180);
    expect(snapDragRotationAngle(210, true)).toBe(225);
    expect(snapDragRotationAngle(320, true)).toBe(0);
    expect(snapDragRotationAngle(-30, true)).toBe(0);
    expect(snapDragRotationAngle(-80, true)).toBe(270);
    expect(snapDragRotationAngle(37.4, false)).toBe(37);
    expect(snapDragRotationAngle(-15.2, false)).toBe(345);
    expect(snapDragRotationAngle(360, false)).toBe(0);

    const elbowRec = makeCustomBlock(
      'custom_elbow',
      '彎頭',
      [
        { id: 'cp_1', x: -25, y: 0 },
        { id: 'cp_2', x: 0, y: -25 },
      ],
      false
    );
    const meterRec = makeCustomBlock('custom_meter', '瓦斯表', [{ id: 'cp_out', x: 20, y: 0 }], false);
    const cBlocks = [meterRec, elbowRec];

    // 瓦斯表出口在 (120, 100)；彎頭 cp_1 在 (-25, 0) → 彎頭中心置於 (145, 100) 使兩點完全重合於 (120, 100)
    const meterEl = makeEl('el_m', meterRec.id, 100, 100);
    const elbowEl = makeEl('el_e', elbowRec.id, 145, 100);
    const { connections } = reconcileConnections([meterEl, elbowEl], [], cBlocks, {}, scaleCtx);
    expect(connections).toHaveLength(1);

    // 執行順時針三向旋轉（0° → 90°）：接合點 (120, 100) 必須保持原位完全不動
    const pivot = findTransformPivotForElement(elbowEl, connections, cBlocks, {}, scaleCtx);
    expect(pivot.kind).toBe('connection');
    expect(pivot.cpId).toBe('cp_1');
    expect(pivot.worldPt.x).toBeCloseTo(120, 3);
    expect(pivot.worldPt.y).toBeCloseTo(100, 3);

    const rotated = applyElementTransformWithPivot(
      elbowEl,
      { angle: 90, flipX: false, flipY: false },
      pivot,
      cBlocks,
      {},
      scaleCtx
    );
    const rotatedPts = getElementConnectionWorldPoints(
      rotated,
      { ...elbowRec, isCustom: true, category: 'PE' },
      scaleCtx,
      {}
    );
    expect(rotatedPts[0].x).toBeCloseTo(120, 3);
    expect(rotatedPts[0].y).toBeCloseTo(100, 3);

    // 再執行左右翻轉：接合點 (120, 100) 依然保持不動
    const flipped = applyElementTransformWithPivot(
      rotated,
      { angle: -rotated.angle, flipX: !rotated.flipX, flipY: rotated.flipY },
      pivot,
      cBlocks,
      {},
      scaleCtx
    );
    const flippedPts = getElementConnectionWorldPoints(
      flipped,
      { ...elbowRec, isCustom: true, category: 'PE' },
      scaleCtx,
      {}
    );
    expect(flippedPts[0].x).toBeCloseTo(120, 3);
    expect(flippedPts[0].y).toBeCloseTo(100, 3);
  });

  it('驗收情境：瓦斯表 → 管段 1 → 球閥 → 管段 2 依序對接後，將管段 1 從 2m 改為 4.5m，接續點全數不脫落且下游整串順移對齊', () => {
    const meterRec = makeCustomBlock('b_meter', '瓦斯表', [{ id: 'out', x: 20, y: 0 }], false);
    const pipeRec = makeCustomBlock(
      'b_pipe',
      'PE管段',
      [
        { id: 'a', x: -30, y: 0 },
        { id: 'b', x: 30, y: 0 },
      ],
      true
    );
    const valveRec = makeCustomBlock(
      'b_valve',
      '球閥',
      [
        { id: 'in', x: -18, y: 0 },
        { id: 'out', x: 18, y: 0 },
      ],
      false
    );
    const cBlocks = [meterRec, pipeRec, valveRec];
    const bMeta: Record<string, BlockAttributesConfig> = {};

    const len2mPx = metersToPx(2.0, scaleCtx);
    const len45mPx = metersToPx(4.5, scaleCtx);
    const len15mPx = metersToPx(1.5, scaleCtx);

    // 依序由左至右對接（皆為水平 0°）
    // 1. 瓦斯表中心 (100, 200) → 出口 (120, 200)
    const meter = makeEl('el_meter', 'b_meter', 100, 200);
    // 2. 管段 1（2.0m）：A 端對齊 (120, 200) → 中心 (120 + len2mPx/2, 200)，B 端 (120 + len2mPx, 200)
    const pipe1 = makeEl('el_pipe1', 'b_pipe', 120 + len2mPx / 2, 200, { lengthM: 2.0 });
    const pipe1B_old = 120 + len2mPx;
    // 3. 球閥：in(-18,0) 對齊 pipe1B_old → 中心 (pipe1B_old + 18, 200)，out (pipe1B_old + 36, 200)
    const valve = makeEl('el_valve', 'b_valve', pipe1B_old + 18, 200);
    const valveOut_old = pipe1B_old + 36;
    // 4. 管段 2（1.5m）：A 端對齊 valveOut_old → 中心 (valveOut_old + len15mPx/2, 200)
    const pipe2 = makeEl('el_pipe2', 'b_pipe', valveOut_old + len15mPx / 2, 200, { lengthM: 1.5 });

    const initialElements = [meter, pipe1, valve, pipe2];
    const { connections } = reconcileConnections(initialElements, [], cBlocks, bMeta, scaleCtx);
    // 應自動建立 3 條接續邊：meter↔pipe1, pipe1↔valve, valve↔pipe2
    expect(connections).toHaveLength(3);

    // 將管段 1 長度從 2.0m 改為 4.5m
    const res = computePipeResizeWithTopology(
      'el_pipe1',
      4.5,
      {},
      initialElements,
      connections,
      cBlocks,
      bMeta,
      scaleCtx
    );

    expect(res.ok).toBe(true);
    expect(res.fixedEndIndex).toBe(0); // 鎖定起點 A（瓦斯表側）
    expect(res.movedDownstreamIds.sort()).toEqual(['el_pipe2', 'el_valve']);

    const expectedDeltaX = len45mPx - len2mPx;
    expect(res.delta!.x).toBeCloseTo(expectedDeltaX, 2);
    expect(res.delta!.y).toBeCloseTo(0, 3);

    const byId = new Map(res.elements.map((e) => [e.id, e]));
    const nextMeter = byId.get('el_meter')!;
    const nextPipe1 = byId.get('el_pipe1')!;
    const nextValve = byId.get('el_valve')!;
    const nextPipe2 = byId.get('el_pipe2')!;

    // 1. 瓦斯表完全不動
    expect(nextMeter.x).toBeCloseTo(100, 3);
    expect(nextMeter.y).toBeCloseTo(200, 3);

    // 2. 管段 1 的 A 端與瓦斯表出口完全重合不脫落
    const meterPts = getElementConnectionWorldPoints(nextMeter, { ...meterRec, isCustom: true, category: 'PE' }, scaleCtx, bMeta);
    const pipe1Pts = getElementConnectionWorldPoints(nextPipe1, { ...pipeRec, isCustom: true, category: 'PE' }, scaleCtx, bMeta);
    const valvePts = getElementConnectionWorldPoints(nextValve, { ...valveRec, isCustom: true, category: 'PE' }, scaleCtx, bMeta);
    const pipe2Pts = getElementConnectionWorldPoints(nextPipe2, { ...pipeRec, isCustom: true, category: 'PE' }, scaleCtx, bMeta);

    expect(pipe1Pts[0].x).toBeCloseTo(meterPts[0].x, 3);
    expect(pipe1Pts[0].y).toBeCloseTo(meterPts[0].y, 3);

    // 3. 管段 1 新長度等於 4.5m 對應像素
    expect(Math.hypot(pipe1Pts[1].x - pipe1Pts[0].x, pipe1Pts[1].y - pipe1Pts[0].y)).toBeCloseTo(len45mPx, 2);

    // 4. 管段 1 的 B 端與球閥入口完全重合不脫落
    expect(pipe1Pts[1].x).toBeCloseTo(valvePts[0].x, 3);
    expect(pipe1Pts[1].y).toBeCloseTo(valvePts[0].y, 3);

    // 5. 球閥出口與管段 2 的 A 端完全重合不脫落
    expect(valvePts[1].x).toBeCloseTo(pipe2Pts[0].x, 3);
    expect(valvePts[1].y).toBeCloseTo(pipe2Pts[0].y, 3);

    // 6. 驗證整串拓撲連線 100% 保留無任何脫落
    const afterReconcile = reconcileConnections(res.elements, connections, cBlocks, bMeta, scaleCtx);
    expect(afterReconcile.removedCount).toBe(0);
    expect(afterReconcile.connections).toHaveLength(3);
  });

  it('偵測到封閉迴路時阻擋伸縮並回傳 CLOSED_LOOP', () => {
    const pipeRec = makeCustomBlock(
      'b_pipe',
      'PE管段',
      [
        { id: 'a', x: -30, y: 0 },
        { id: 'b', x: 30, y: 0 },
      ],
      true
    );
    const teeRec = makeCustomBlock(
      'b_tee',
      '接頭',
      [
        { id: 'p1', x: -10, y: 0 },
        { id: 'p2', x: 10, y: 0 },
      ],
      false
    );
    const cBlocks = [pipeRec, teeRec];
    const p1 = makeEl('el_p1', 'b_pipe', 0, 0, { lengthM: 2 });
    const t1 = makeEl('el_t1', 'b_tee', 50, 0);
    const t2 = makeEl('el_t2', 'b_tee', 100, 0);

    // 人工構造封閉迴路：p1.b -> t1.p1, t1.p2 -> t2.p1, t2.p2 -> p1.a
    const loopConnections: BlockConnectionEdge[] = [
      { id: 'c1', fromElId: 'el_p1', fromCpId: 'b', toElId: 'el_t1', toCpId: 'p1' },
      { id: 'c2', fromElId: 'el_t1', fromCpId: 'p2', toElId: 'el_t2', toCpId: 'p1' },
      { id: 'c3', fromElId: 'el_t2', fromCpId: 'p2', toElId: 'el_p1', toCpId: 'a' },
    ];

    const res = computePipeResizeWithTopology(
      'el_p1',
      4.0,
      {},
      [p1, t1, t2],
      loopConnections,
      cBlocks,
      {},
      scaleCtx
    );
    expect(res.ok).toBe(false);
    expect(res.reason).toBe('CLOSED_LOOP');
  });

  it('核心回歸：置入畫布已帶有靜態 snapPoints 快照的管段改長（2.0m → 6.5m → 1.2m），本體 snapPoints 同步更新且下游管網全程黏附不斷開', () => {
    const meterRec = makeCustomBlock('b_meter', '瓦斯表', [{ id: 'out', x: 20, y: 0 }], false);
    const pipeRec = makeCustomBlock(
      'b_pipe',
      'PE管段',
      [
        { id: 'a', x: -30, y: 0 },
        { id: 'b', x: 30, y: 0 },
      ],
      true
    );
    const elbowRec = makeCustomBlock(
      'b_elbow',
      '90°彎頭',
      [
        { id: 'in', x: -16, y: 0 },
        { id: 'out', x: 0, y: -16 },
      ],
      false
    );
    const cBlocks = [meterRec, pipeRec, elbowRec];
    const bMeta: Record<string, BlockAttributesConfig> = {};

    const len2mPx = metersToPx(2.0, scaleCtx);
    const len65mPx = metersToPx(6.5, scaleCtx);
    const len12mPx = metersToPx(1.2, scaleCtx);

    // 模擬 addElement 寫入原始未伸縮靜態 snapPoints（加上一顆沿線比例接續點 mid）
    const meter = makeEl('el_meter', 'b_meter', 100, 200, {
      snapPoints: [{ id: 'out', x: 20, y: 0 }],
    });
    const pipe1 = makeEl('el_pipe1', 'b_pipe', 120 + len2mPx / 2, 200, {
      lengthM: 2.0,
      snapPoints: [
        { id: 'a', x: -30, y: 0 },
        { id: 'b', x: 30, y: 0 },
        { id: 'mid', x: 0, y: 0 },
      ],
    });
    const pipe1B_old = 120 + len2mPx;
    const elbow = makeEl('el_elbow', 'b_elbow', pipe1B_old + 16, 200, {
      snapPoints: [
        { id: 'in', x: -16, y: 0 },
        { id: 'out', x: 0, y: -16 },
      ],
    });
    // 垂直管段 2 接在彎頭上方出口 (pipe1B_old + 16, 184)
    const pipe2 = makeEl('el_pipe2', 'b_pipe', pipe1B_old + 16, 184 - len2mPx / 2, {
      angle: -90,
      lengthM: 2.0,
      snapPoints: [
        { id: 'a', x: -30, y: 0 },
        { id: 'b', x: 30, y: 0 },
      ],
    });

    const initialElements = [meter, pipe1, elbow, pipe2];
    const { connections } = reconcileConnections(initialElements, [], cBlocks, bMeta, scaleCtx);
    expect(connections).toHaveLength(3);

    // 1. 拉長至 6.50 m
    const resExtend = computePipeResizeWithTopology(
      'el_pipe1',
      6.5,
      {},
      initialElements,
      connections,
      cBlocks,
      bMeta,
      scaleCtx
    );
    expect(resExtend.ok).toBe(true);
    expect(resExtend.fixedEndIndex).toBe(0);
    expect(resExtend.movedDownstreamIds.sort()).toEqual(['el_elbow', 'el_pipe2']);
    expect(resExtend.delta!.x).toBeCloseTo(len65mPx - len2mPx, 2);
    expect(resExtend.delta!.y).toBeCloseTo(0, 3);

    const extMap = new Map(resExtend.elements.map((e) => [e.id, e]));
    const extPipe1 = extMap.get('el_pipe1')!;
    const extElbow = extMap.get('el_elbow')!;
    const extPipe2 = extMap.get('el_pipe2')!;

    // 驗證管段本體 snapPoints 已實際更新至 6.5m 新管口（非舊 -30/+30），且固定端仍在 (120, 200)
    expect(extPipe1.snapPoints).toBeDefined();
    expect(extPipe1.snapPoints!.length).toBe(3);
    const snapAWorld = localToWorld(extPipe1, extPipe1.snapPoints![0].x, extPipe1.snapPoints![0].y);
    const snapBWorld = localToWorld(extPipe1, extPipe1.snapPoints![1].x, extPipe1.snapPoints![1].y);
    const snapMidWorld = localToWorld(extPipe1, extPipe1.snapPoints![2].x, extPipe1.snapPoints![2].y);
    expect(snapAWorld.x).toBeCloseTo(120, 2);
    expect(snapAWorld.y).toBeCloseTo(200, 2);
    expect(snapBWorld.x).toBeCloseTo(120 + len65mPx, 2);
    expect(snapBWorld.y).toBeCloseTo(200, 2);
    expect(snapMidWorld.x).toBeCloseTo(120 + len65mPx / 2, 2);

    // 驗證彎頭入口與管段 1 新出口 100% 貼合，且管段 2 入口與彎頭出口 100% 貼合
    const elbowPts = getElementConnectionWorldPoints(extElbow, { ...elbowRec, isCustom: true, category: 'PE' }, scaleCtx, bMeta);
    const pipe2Pts = getElementConnectionWorldPoints(extPipe2, { ...pipeRec, isCustom: true, category: 'PE' }, scaleCtx, bMeta);
    expect(elbowPts[0].x).toBeCloseTo(snapBWorld.x, 2);
    expect(elbowPts[0].y).toBeCloseTo(snapBWorld.y, 2);
    expect(pipe2Pts[0].x).toBeCloseTo(elbowPts[1].x, 2);
    expect(pipe2Pts[0].y).toBeCloseTo(elbowPts[1].y, 2);

    // 2. 接著縮短至 1.20 m：整個下游鏈必須回拉且 0 斷開
    const resShrink = computePipeResizeWithTopology(
      'el_pipe1',
      1.2,
      {},
      resExtend.elements,
      resExtend.connections ?? connections,
      cBlocks,
      bMeta,
      scaleCtx
    );
    expect(resShrink.ok).toBe(true);
    expect(resShrink.movedDownstreamIds.sort()).toEqual(['el_elbow', 'el_pipe2']);
    const shrinkRec = reconcileConnections(
      resShrink.elements,
      resShrink.connections ?? connections,
      cBlocks,
      bMeta,
      scaleCtx
    );
    expect(shrinkRec.removedCount).toBe(0);
    expect(shrinkRec.connections).toHaveLength(3);

    const shrinkPipe1 = resShrink.elements.find((e) => e.id === 'el_pipe1')!;
    const shrinkSnapB = localToWorld(shrinkPipe1, shrinkPipe1.snapPoints![1].x, shrinkPipe1.snapPoints![1].y);
    expect(shrinkSnapB.x).toBeCloseTo(120 + len12mPx, 2);
  });

  it('雙重保險：即使持久化 connections 尚未紀錄，只要接續點世界座標重合（<= 1.5px）仍即時判定黏附、推移下游並回寫接續邊', () => {
    const pipeRec = makeCustomBlock(
      'b_pipe',
      'PE管段',
      [
        { id: 'a', x: -30, y: 0 },
        { id: 'b', x: 30, y: 0 },
      ],
      true
    );
    const valveRec = makeCustomBlock(
      'b_valve',
      '球閥',
      [
        { id: 'in', x: -15, y: 0 },
        { id: 'out', x: 15, y: 0 },
      ],
      false
    );
    const cBlocks = [pipeRec, valveRec];
    const len2mPx = metersToPx(2.0, scaleCtx);
    const len35mPx = metersToPx(3.5, scaleCtx);

    const pipe1 = makeEl('el_p1', 'b_pipe', 200, 100, {
      lengthM: 2.0,
      snapPoints: [
        { id: 'a', x: -30, y: 0 },
        { id: 'b', x: 30, y: 0 },
      ],
    });
    // 球閥入口刻意偏移 0.8px（在 1.5px 雙重保險容差內），且外部不提供任何既有 connections
    const valve = makeEl('el_v1', 'b_valve', 200 + len2mPx / 2 + 15 + 0.8, 100, {
      snapPoints: [
        { id: 'in', x: -15, y: 0 },
        { id: 'out', x: 15, y: 0 },
      ],
    });

    const effective = buildEffectiveConnectionsForTopology([pipe1, valve], [], cBlocks, {}, scaleCtx);
    expect(effective).toHaveLength(1);

    // 管段僅 B 端接續 → 自動固定 B 端？若拖曳 B 端（forcedFixedEnd: 0）則固定 A 端、推移球閥
    const res = computePipeResizeWithTopology(
      'el_p1',
      3.5,
      { forcedFixedEnd: 0 },
      [pipe1, valve],
      [],
      cBlocks,
      {},
      scaleCtx
    );
    expect(res.ok).toBe(true);
    expect(res.movedDownstreamIds).toEqual(['el_v1']);
    expect(res.connections).toHaveLength(1);
    const nextValve = res.elements.find((e) => e.id === 'el_v1')!;
    expect(nextValve.x - valve.x).toBeCloseTo(len35mPx - len2mPx, 2);
  });

  it('45° 斜向管段兩端皆已接續（非閉環）時，可沿 45° 軸向精準推移活動端一側並維持固定端不動', () => {
    const meterRec = makeCustomBlock('b_meter', '表', [{ id: 'out', x: 0, y: 0 }], false);
    const pipeRec = makeCustomBlock(
      'b_pipe',
      '斜向管',
      [
        { id: 'a', x: -30, y: 0 },
        { id: 'b', x: 30, y: 0 },
      ],
      true
    );
    const capRec = makeCustomBlock('b_cap', '管帽', [{ id: 'in', x: 0, y: 0 }], false);
    const cBlocks = [meterRec, pipeRec, capRec];

    const len2mPx = metersToPx(2.0, scaleCtx);
    const len4mPx = metersToPx(4.0, scaleCtx);
    const rad = (-45 * Math.PI) / 180;
    const ux = Math.cos(rad);
    const uy = Math.sin(rad);

    const meter = makeEl('el_m', 'b_meter', 100, 300, { snapPoints: [{ id: 'out', x: 0, y: 0 }] });
    const pipe = makeEl(
      'el_p',
      'b_pipe',
      100 + (ux * len2mPx) / 2,
      300 + (uy * len2mPx) / 2,
      {
        angle: -45,
        lengthM: 2.0,
        snapPoints: [
          { id: 'a', x: -30, y: 0 },
          { id: 'b', x: 30, y: 0 },
        ],
      }
    );
    const cap = makeEl('el_c', 'b_cap', 100 + ux * len2mPx, 300 + uy * len2mPx, {
      snapPoints: [{ id: 'in', x: 0, y: 0 }],
    });

    const res = computePipeResizeWithTopology(
      'el_p',
      4.0,
      {},
      [meter, pipe, cap],
      [],
      cBlocks,
      {},
      scaleCtx
    );
    expect(res.ok).toBe(true);
    expect(res.fixedEndIndex).toBe(0);
    expect(res.movedDownstreamIds).toEqual(['el_c']);

    const nextMeter = res.elements.find((e) => e.id === 'el_m')!;
    const nextCap = res.elements.find((e) => e.id === 'el_c')!;
    expect(nextMeter.x).toBeCloseTo(100, 3);
    expect(nextMeter.y).toBeCloseTo(300, 3);
    expect(nextCap.x).toBeCloseTo(100 + ux * len4mPx, 2);
    expect(nextCap.y).toBeCloseTo(300 + uy * len4mPx, 2);
  });
});
