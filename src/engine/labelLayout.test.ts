import { describe, expect, it } from 'vitest';
import { getDefById } from '../data/blocks';
import type { CanvasElement } from '../types/element';
import {
  computeLeaderLabelLayout,
  computeLinearLabelGrabOffset,
  computeLinearLabelLayout,
  computeLinearLabelNormalBaselineY,
  isLinearLabelElement,
  isNonLinearLeaderElement,
  projectPointerOntoLinearLabel,
  renderElementLabelAndLeaderSvg,
  updateLeaderElbowFromPointer,
  updateLeaderTextFromPointer,
} from './labelLayout';

const DEFAULT_SCALE = { scaleCm: 1, scaleM: 1 };

function makeEl(partial: Partial<CanvasElement>): CanvasElement {
  return {
    id: 'el_test',
    defId: 'pe_pipe_iso',
    x: 100,
    y: 100,
    angle: 0,
    flipX: false,
    flipY: false,
    locked: false,
    groupId: null,
    material: 'PE',
    diameter: 'Ø25',
    lengthM: 3,
    omitDraw: false,
    customText: '',
    showLabel: true,
    labelAngle: 0,
    pipeLabelLength: '3.0',
    ...partial,
  };
}

describe('線型圖塊文字平行自動對齊、沿線滑動與線寬安全間距', () => {
  it('正確區分線型圖塊（管線類）與非線性圖塊（閥類／管件／整壓器）', () => {
    const pipeDef = getDefById('pe_pipe_iso');
    const valveDef = getDefById('pe_ball_valve');
    const regDef = getDefById('regulator_r1');
    const specLeaderDef = getDefById('spec_leader');

    expect(isLinearLabelElement(makeEl({ defId: 'pe_pipe_iso' }), pipeDef)).toBe(true);
    expect(isNonLinearLeaderElement(makeEl({ defId: 'pe_pipe_iso' }), pipeDef)).toBe(false);

    expect(isLinearLabelElement(makeEl({ defId: 'pe_ball_valve' }), valveDef)).toBe(false);
    expect(isNonLinearLeaderElement(makeEl({ defId: 'pe_ball_valve' }), valveDef)).toBe(true);

    expect(isNonLinearLeaderElement(makeEl({ defId: 'regulator_r1' }), regDef)).toBe(true);
    expect(isNonLinearLeaderElement(makeEl({ defId: 'spec_leader' }), specLeaderDef)).toBe(false);
  });

  it('旋轉超過垂直角度時自動翻轉 180° 防止文字倒立', () => {
    const pipeDef = getDefById('pe_pipe_iso');
    expect(computeLinearLabelLayout(makeEl({ angle: 135 }), pipeDef, DEFAULT_SCALE).angleDeg).toBe(-45);
    expect(computeLinearLabelLayout(makeEl({ angle: 180 }), pipeDef, DEFAULT_SCALE).angleDeg).toBe(0);
    expect(computeLinearLabelLayout(makeEl({ angle: 225 }), pipeDef, DEFAULT_SCALE).angleDeg).toBe(45);
    expect(computeLinearLabelLayout(makeEl({ angle: 90 }), pipeDef, DEFAULT_SCALE).angleDeg).toBe(-90);
    expect(computeLinearLabelLayout(makeEl({ angle: -135 }), pipeDef, DEFAULT_SCALE).angleDeg).toBe(45);
  });

  it('手動沿線拖曳嚴格投影至線段平行軸線，並允許 [-0.25, 1.25] 適度滑出端點', () => {
    const lineDef = getDefById('draw_line');
    const el = makeEl({
      defId: 'draw_line',
      x: 100,
      y: 100,
      x1: -100,
      y1: 0,
      x2: 100,
      y2: 0,
      labelPosRatio: 0.5,
      labelSide: -1,
    });

    // 往右上方拉歪（y 偏離 60px），投影點仍嚴格落在水平軸線上（y = 100）
    const proj = projectPointerOntoLinearLabel({ x: 150, y: 40 }, el, lineDef, DEFAULT_SCALE);
    expect(proj.labelPosRatio).toBeCloseTo(0.75, 3);
    expect(proj.labelSide).toBe(-1);
    expect(proj.anchorWorld.x).toBeCloseTo(150, 2);
    expect(proj.anchorWorld.y).toBeCloseTo(100, 2);

    // 跨線拉到下側（y = 130 > 100 + 4）自動切換至下側 (+1)
    const flipped = projectPointerOntoLinearLabel({ x: 50, y: 130 }, el, lineDef, DEFAULT_SCALE);
    expect(flipped.labelPosRatio).toBeCloseTo(0.25, 3);
    expect(flipped.labelSide).toBe(1);

    // 拉超過右端點與左端點外，允許自由滑出線段端點之外（不受限於 [-0.25, 1.25]）
    const outRight = projectPointerOntoLinearLabel({ x: 300, y: 80 }, el, lineDef, DEFAULT_SCALE);
    expect(outRight.labelPosRatio).toBeCloseTo(1.5, 3);

    const outLeft = projectPointerOntoLinearLabel({ x: -100, y: 80 }, el, lineDef, DEFAULT_SCALE);
    expect(outLeft.labelPosRatio).toBeCloseTo(-0.5, 3);

    // 2D 拖曳可自由往法線方向拉離管線外，拉回接近標準貼線距離時自動磁吸回 labelNormalOffsetPx = 0
    const grab = computeLinearLabelGrabOffset({ x: 100, y: 88 }, el, lineDef, DEFAULT_SCALE);
    const pulledAway = projectPointerOntoLinearLabel(
      { x: 100, y: 38 },
      el,
      lineDef,
      DEFAULT_SCALE,
      {},
      grab
    );
    expect(pulledAway.labelNormalOffsetPx).toBeLessThan(-30);
    const layoutPulled = computeLinearLabelLayout(
      { ...el, ...pulledAway },
      lineDef,
      DEFAULT_SCALE
    );
    expect(layoutPulled.textCenterWorld.y).toBeCloseTo(38, 0);

    const snappedNear = projectPointerOntoLinearLabel(
      { x: 100, y: 90 },
      el,
      lineDef,
      DEFAULT_SCALE,
      {},
      grab
    );
    expect(snappedNear.labelNormalOffsetPx).toBe(0);
    expect(snappedNear.labelSide).toBe(-1);
  });

  it('依管線線寬動態維持上下兩側對稱不壓線安全間距', () => {
    const thinUp = computeLinearLabelNormalBaselineY(2.0, 12.5, -1);
    const thickUp = computeLinearLabelNormalBaselineY(8.0, 12.5, -1);
    // 線寬越粗，法線間距越遠離管線中心
    expect(Math.abs(thickUp)).toBeGreaterThan(Math.abs(thinUp));
    expect(thickUp).toBe(-10); // -(8/2 + 6)

    const thickDown = computeLinearLabelNormalBaselineY(8.0, 12.5, 1);
    // 字體頂緣（baseline - 0.78*fs）剛好位於 +(8/2 + 6) = +10，與上側完全對稱
    expect(thickDown - 12.5 * 0.78).toBeCloseTo(10, 2);
  });

  it('線段移動或旋轉後，相對比例位置與法線側向同步跟隨', () => {
    const lineDef = getDefById('draw_line');
    const base = makeEl({
      defId: 'draw_line',
      x: 0,
      y: 0,
      x1: -50,
      y1: 0,
      x2: 50,
      y2: 0,
      labelPosRatio: 0.8,
      labelSide: 1,
    });
    const moved = { ...base, x: 200, y: 150, angle: 90 };
    const pose = computeLinearLabelLayout(moved, lineDef, DEFAULT_SCALE);
    // 旋轉 90° 後 A=(200,100), B=(200,200)，t=0.8 應位於 (200, 180) 且角度翻正為 -90°
    expect(pose.x).toBeCloseTo(200, 2);
    expect(pose.y).toBeCloseTo(180, 2);
    expect(pose.angleDeg).toBe(-90);
    expect(pose.labelSide).toBe(1);
  });
});

describe('非線性圖塊兩段式折線引線標示與自動左右切換', () => {
  it('預設生成固定於圖塊中心之斜線＋向右水平底線，且文字位於水平線上方', () => {
    const valve = makeEl({ defId: 'pe_ball_valve', x: 100, y: 200, customText: 'Ø25球閥' });
    const ld = computeLeaderLabelLayout(valve, 'Ø25球閥');
    expect(ld.anchorWorld).toEqual({ x: 100, y: 200 });
    expect(ld.direction).toBe(1);
    expect(ld.shelfEndWorld.y).toBe(ld.elbowWorld.y);
    expect(ld.shelfEndWorld.x).toBeGreaterThan(ld.elbowWorld.x);
    expect(ld.textBaselineY).toBeLessThan(ld.elbowWorld.y);
  });

  it('拖曳末端文字越過折點左側時，水平線自動切換為向左延伸並維持嚴格水平', () => {
    const valve = makeEl({
      defId: 'pe_ball_valve',
      x: 100,
      y: 200,
      labelLeaderElbow: { x: 24, y: -24 },
      labelLeaderText: { x: 90, y: -24 },
    });

    // 將文字拖到折點左側且往下方移動至 y=240
    const next = updateLeaderTextFromPointer({ x: 60, y: 240 }, valve, 'Ø25球閥');
    expect(next.labelLeaderElbow.y).toBe(next.labelLeaderText.y);
    expect(next.labelLeaderElbow.y).toBe(40);

    const ld = computeLeaderLabelLayout({ ...valve, ...next }, 'Ø25球閥');
    expect(ld.direction).toBe(-1);
    expect(ld.shelfEndWorld.x).toBeLessThan(ld.elbowWorld.x);
    expect(ld.shelfEndWorld.y).toBe(ld.elbowWorld.y);
    expect(ld.textAnchor).toBe('start');
  });

  it('拖曳中間折點時同步更新水平段 Y 軸以保持第二段水平，且移動圖塊時整組引線同步跟隨', () => {
    const valve = makeEl({ defId: 'pe_ball_valve', x: 100, y: 200 });
    const next = updateLeaderElbowFromPointer({ x: 140, y: 150 }, valve, 'Ø25球閥');
    expect(next.labelLeaderElbow).toEqual({ x: 40, y: -50 });
    expect(next.labelLeaderText.y).toBe(-50);

    const movedValve = { ...valve, ...next, x: 300, y: 400 };
    const ld = computeLeaderLabelLayout(movedValve, 'Ø25球閥');
    expect(ld.anchorWorld).toEqual({ x: 300, y: 400 });
    expect(ld.elbowWorld).toEqual({ x: 340, y: 350 });
    expect(ld.shelfEndWorld.y).toBe(350);
  });

  it('SVG 輸出工具同時支援非線性折線引線與線型平行文字', () => {
    const valveDef = getDefById('pe_ball_valve');
    const valve = makeEl({ defId: 'pe_ball_valve', x: 100, y: 200, customText: 'Ø25球閥', fontSize: 14 });
    const valveSvg = renderElementLabelAndLeaderSvg(valve, valveDef, DEFAULT_SCALE);
    expect(valveSvg).toContain('<polyline');
    expect(valveSvg).toContain('font-size="14"');
    expect(valveSvg).toContain('Ø25球閥');

    const pipeDef = getDefById('pe_pipe_iso');
    const pipe = makeEl({ defId: 'pe_pipe_iso', angle: 180, labelSide: 1, fontSize: 15 });
    const pipeSvg = renderElementLabelAndLeaderSvg(pipe, pipeDef, DEFAULT_SCALE);
    expect(pipeSvg).toContain('rotate(0.00)');
    expect(pipeSvg).toContain('font-size="15"');
    expect(pipeSvg).toContain('PE Ø25-3.0');
  });

  it('支援獨立文字顏色（labelColor）與線型標註水平方向切換（labelOrientation）', () => {
    const pipeDef = getDefById('pe_pipe_iso');
    const angledPipe = makeEl({
      defId: 'pe_pipe_iso',
      angle: 45,
      strokeColor: '#dc2626',
      labelOrientation: 'horizontal',
      labelColor: '#1d4ed8',
    });

    const layout = computeLinearLabelLayout(angledPipe, pipeDef, DEFAULT_SCALE);
    expect(layout.angleDeg).toBe(0);

    const svg = renderElementLabelAndLeaderSvg(angledPipe, pipeDef, DEFAULT_SCALE);
    expect(svg).toContain('rotate(0.00)');
    expect(svg).toContain('fill="#1d4ed8"');
    expect(svg).not.toContain('fill="#dc2626"');

    // 未設定 labelColor 且切回 parallel 時，恢復跟隨線條顏色與沿線角度
    const parallelPipe = makeEl({
      defId: 'pe_pipe_iso',
      angle: 45,
      strokeColor: '#dc2626',
      labelOrientation: 'parallel',
    });
    expect(computeLinearLabelLayout(parallelPipe, pipeDef, DEFAULT_SCALE).angleDeg).toBe(45);
    expect(renderElementLabelAndLeaderSvg(parallelPipe, pipeDef, DEFAULT_SCALE)).toContain(
      'fill="#dc2626"'
    );
  });
});
