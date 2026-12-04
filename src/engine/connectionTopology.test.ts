import { describe, expect, it } from 'vitest';
import type { BlockAttributesConfig, CustomBlockRecord, ScaleContext } from '../types/block';
import type { CanvasElement } from '../types/element';
import type { BlockConnectionEdge } from '../types/project';
import {
  applyElementTransformWithPivot,
  computeDirectionalDeltaDeg,
  computePipeResizeWithTopology,
  findTransformPivotForElement,
  getElementConnectionWorldPoints,
  getNextIsometricAngle,
  getNextTriAxisAngle,
  isBlockResizablePipe,
  reconcileConnections,
} from './connectionTopology';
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
});
