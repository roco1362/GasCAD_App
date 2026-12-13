import { describe, expect, it } from 'vitest';
import type { CanvasElement } from '../types/element';
import { generateBomSummary } from './bom';
import {
  areSelectedElementsScalableNonRed,
  computeScaledElements,
} from './elementScale';
import { getElementScale, getElementWorldBounds, getUnionBounds } from './geometry';

function makeEl(defId: string, patch: Partial<CanvasElement> = {}): CanvasElement {
  return {
    id: patch.id || `el_${Math.random().toString(36).slice(2, 8)}`,
    defId,
    x: patch.x ?? 0,
    y: patch.y ?? 0,
    angle: patch.angle ?? 0,
    flipX: false,
    flipY: false,
    locked: false,
    groupId: patch.groupId ?? null,
    material: patch.material ?? 'PE',
    diameter: patch.diameter ?? '',
    lengthM: patch.lengthM ?? 2.5,
    omitDraw: false,
    customText: '',
    showLabel: false,
    labelAngle: 0,
    ...patch,
  };
}

describe('非「紅・新設」物件等比例放大縮小', () => {
  const scaleCtx = { scaleCm: 1, scaleM: 1 };

  it('僅允許「藍・既設」與「其他顏色」縮放，紅・新設／混合／圖框／全鎖定皆禁止', () => {
    const blueValve = makeEl('pe_ball_valve', {
      id: 'b1',
      strokeColor: '#1d4ed8',
      installStatus: 'EXISTING',
    });
    const otherRect = makeEl('draw_rect', {
      id: 'o1',
      x: 100,
      y: 100,
      points: [
        { x: -20, y: -10 },
        { x: 20, y: 10 },
      ],
      strokeColor: '#16a34a',
    });
    const redValve = makeEl('pe_ball_valve', {
      id: 'r1',
      strokeColor: '#dc2626',
      installStatus: 'NEW',
    });
    const frame = makeEl('frame_a4_l', { id: 'f1' });
    const lockedBlue = makeEl('pe_ball_valve', {
      id: 'lb1',
      strokeColor: '#1d4ed8',
      installStatus: 'EXISTING',
      locked: true,
    });

    expect(areSelectedElementsScalableNonRed([blueValve], scaleCtx)).toBe(true);
    expect(areSelectedElementsScalableNonRed([otherRect], scaleCtx)).toBe(true);
    expect(areSelectedElementsScalableNonRed([blueValve, otherRect], scaleCtx)).toBe(true);

    // 紅色或混合紅色不可縮放
    expect(areSelectedElementsScalableNonRed([redValve], scaleCtx)).toBe(false);
    expect(areSelectedElementsScalableNonRed([blueValve, redValve], scaleCtx)).toBe(false);

    // 圖框與全鎖定不可縮放
    expect(areSelectedElementsScalableNonRed([frame], scaleCtx)).toBe(false);
    expect(areSelectedElementsScalableNonRed([lockedBlue], scaleCtx)).toBe(false);
  });

  it('單選百分比縮放與多選中心點等比例縮放，並限制在 20%～500% 範圍', () => {
    const elA = makeEl('draw_rect', {
      id: 'a',
      x: 100,
      y: 100,
      w: 20,
      h: 20,
      strokeColor: '#1d4ed8',
    });
    const elB = makeEl('draw_rect', {
      id: 'b',
      x: 200,
      y: 100,
      w: 20,
      h: 20,
      strokeColor: '#16a34a',
    });

    // 單選設為 150%
    const singleRes = computeScaledElements(
      [elA],
      ['a'],
      'percent',
      150,
      scaleCtx
    );
    expect(singleRes.changed).toBe(true);
    expect(singleRes.leadScalePercent).toBe(150);
    const scaledA = singleRes.elements[0];
    expect(getElementScale(scaledA)).toBeCloseTo(1.5, 4);
    expect(scaledA.x).toBeCloseTo(100, 4);
    expect(scaledA.y).toBeCloseTo(100, 4);
    const boundsA = getElementWorldBounds(scaledA, scaleCtx);
    expect(boundsA.maxX - boundsA.minX).toBeCloseTo(30, 3);
    expect(boundsA.maxY - boundsA.minY).toBeCloseTo(30, 3);

    // 多選以中心點 (150, 100) 放大 2 倍 -> a.x=50, b.x=250
    const multiRes = computeScaledElements(
      [elA, elB],
      ['a', 'b'],
      'factor',
      2,
      scaleCtx
    );
    expect(multiRes.changed).toBe(true);
    expect(multiRes.elements[0].x).toBeCloseTo(50, 3);
    expect(multiRes.elements[1].x).toBeCloseTo(250, 3);
    expect(getElementScale(multiRes.elements[0])).toBeCloseTo(2, 4);
    expect(getElementScale(multiRes.elements[1])).toBeCloseTo(2, 4);
    const union = getUnionBounds(multiRes.elements, scaleCtx);
    expect(union?.minX).toBeCloseTo(30, 3);
    expect(union?.maxX).toBeCloseTo(270, 3);

    // 超出上下限會自動夾限在 10%～1000%
    const maxClamp = computeScaledElements([elA], ['a'], 'percent', 1500, scaleCtx);
    expect(maxClamp.leadScalePercent).toBe(1000);
    const minClamp = computeScaledElements([elA], ['a'], 'percent', 2, scaleCtx);
    expect(minClamp.leadScalePercent).toBe(10);
  });

  it('未集齊 6 屬性（既設）物件縮放後不計入 BOM；集齊 6 屬性新設零件不論顏色仍正常計入', () => {
    const scaledIncompleteBlue = makeEl('pe_ball_valve', {
      id: 'bv1',
      strokeColor: '#1d4ed8',
      partCodePrefix: 'B02',
      partCodeSuffix: '',
      diameter: 'Ø50',
      scale: 2.0,
    });
    const scaledIncompleteOther = makeEl('pe_ball_valve', {
      id: 'ov1',
      strokeColor: '#16a34a',
      scale: 0.5,
    });
    const scaledCompleteBlue = makeEl('pe_ball_valve', {
      id: 'bv2',
      strokeColor: '#1d4ed8',
      partCodePrefix: 'B02',
      partCodeSuffix: '000050',
      partCode: 'B02-000050',
      diameter: 'Ø50',
      scale: 1.5,
    });

    const bom = generateBomSummary([
      scaledIncompleteBlue,
      scaledIncompleteOther,
      scaledCompleteBlue,
    ]);
    expect(bom.totalFittingCount).toBe(1);
    expect(bom.fittings[0]?.partCode).toBe('B02-000050');
    expect(bom.unnumberedRedCount).toBe(0);
    expect(bom.pipes.length).toBe(0);
  });
});
