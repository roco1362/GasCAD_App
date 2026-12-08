import { describe, expect, it } from 'vitest';
import type { CanvasElement } from '../types/element';
import { applyColorOverrideToSvg, applyStrokeWidthOverrideToSvg } from './elementColor';
import { getElementScale, getElementWorldBounds } from './geometry';
import { applyAndBakeTransform, bakeElementGeometry } from './transformBake';

function makeEl(defId: string, patch: Partial<CanvasElement> = {}): CanvasElement {
  return {
    id: patch.id || 'el_1',
    defId,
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
    ...patch,
  };
}

describe('transformBake 幾何座標實體化與屬性歸零', () => {
  const scaleCtx = { scaleCm: 1, scaleM: 1 };

  it('將 draw_line 的 scale / angle 烘焙進端點座標並歸零 scale 與 angle', () => {
    const line = makeEl('draw_line', {
      id: 'l1',
      x: 100,
      y: 100,
      x1: -20,
      y1: 0,
      x2: 20,
      y2: 0,
      scale: 2,
      angle: 90,
    });

    const baked = bakeElementGeometry(line, scaleCtx);
    expect(baked.scale).toBeUndefined();
    expect(getElementScale(baked)).toBe(1);
    expect(baked.angle).toBe(0);
    expect(baked.flipX).toBe(false);
    expect(baked.flipY).toBe(false);
    // 2x 縮放 + 90° 旋轉 → 垂直線段長度 80px
    expect(baked.x1).toBeCloseTo(0, 2);
    expect(baked.y1).toBeCloseTo(-40, 2);
    expect(baked.x2).toBeCloseTo(0, 2);
    expect(baked.y2).toBeCloseTo(40, 2);
  });

  it('將 draw_rect 90° 旋轉與縮放烘焙進 w/h 並歸零 angle 與 scale', () => {
    const rect = makeEl('draw_rect', {
      id: 'r1',
      x: 50,
      y: 50,
      w: 40,
      h: 20,
      scale: 1.5,
      angle: 90,
    });

    const baked = bakeElementGeometry(rect, scaleCtx);
    expect(baked.defId).toBe('draw_rect');
    expect(baked.scale).toBeUndefined();
    expect(baked.angle).toBe(0);
    expect(baked.w).toBeCloseTo(30, 2);
    expect(baked.h).toBeCloseTo(60, 2);
  });

  it('applyAndBakeTransform 多選同時縮放、位移、旋轉並重置變形屬性為 100% / 0°', () => {
    const elA = makeEl('draw_circle', {
      id: 'c1',
      x: 0,
      y: 0,
      r: 10,
      strokeColor: '#1d4ed8',
    });
    const elB = makeEl('draw_circle', {
      id: 'c2',
      x: 100,
      y: 0,
      r: 10,
      strokeColor: '#16a34a',
    });

    const res = applyAndBakeTransform(
      [elA, elB],
      ['c1', 'c2'],
      { scalePercent: 200, dxPx: 30, dyPx: -20, rotateDeg: 90 },
      scaleCtx
    );
    expect(res.changed).toBe(true);
    const [bA, bB] = res.elements;
    expect(bA.scale).toBeUndefined();
    expect(bB.scale).toBeUndefined();
    expect(bA.angle).toBe(0);
    expect(bB.angle).toBe(0);
    expect(bA.r).toBeCloseTo(20, 2);
    expect(bB.r).toBeCloseTo(20, 2);

    // 原聯集中心為 (50, 0)，200% 縮放後相對中心為 (-100, 0) 與 (100, 0)
    // 旋轉 90° 後為 (0, -100) 與 (0, 100)，加上中心 (50, 0) 與位移 (30, -20) → (80, -120) 與 (80, 80)
    expect(bA.x).toBeCloseTo(80, 1);
    expect(bA.y).toBeCloseTo(-120, 1);
    expect(bB.x).toBeCloseTo(80, 1);
    expect(bB.y).toBeCloseTo(80, 1);

    const bounds = getElementWorldBounds(bA, scaleCtx);
    expect(bounds.maxX - bounds.minX).toBeCloseTo(40, 1);
  });

  it('applyColorOverrideToSvg 與 applyStrokeWidthOverrideToSvg 可正確覆寫含 <g> 群組的 SVG', () => {
    const svg = '<g stroke="#dc2626" stroke-width="2.2"><line x1="0" y1="0" x2="20" y2="0" /></g>';
    const colored = applyColorOverrideToSvg(svg, '#16a34a');
    expect(colored).toContain('stroke="#16a34a"');
    const weighted = applyStrokeWidthOverrideToSvg(colored, 4.2);
    expect(weighted).toContain('stroke-width="4.2"');
  });
});
