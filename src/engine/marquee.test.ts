import { describe, expect, it } from 'vitest';
import type { CanvasElement } from '../types/element';
import { buildMarqueeRect, selectElementsByMarquee } from './marquee';

const scaleCtx = { scaleCm: 1, scaleM: 1 };

function makeLine(id: string, x1: number, y1: number, x2: number, y2: number): CanvasElement {
  const cx = (x1 + x2) / 2;
  const cy = (y1 + y2) / 2;
  return {
    id,
    defId: 'draw_line',
    x: cx,
    y: cy,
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
    showLabel: true,
    labelAngle: 0,
    x1: x1 - cx,
    y1: y1 - cy,
    x2: x2 - cx,
    y2: y2 - cy,
  };
}

describe('AutoCAD 雙向框選', () => {
  const insideLine = makeLine('inside', 20, 20, 80, 20);
  const partialLine = makeLine('partial', 50, 50, 180, 50);

  it('左往右拖曳為藍框窗選（WINDOW），僅選取完全包含之物件', () => {
    const rect = buildMarqueeRect({ x: 0, y: 0 }, { x: 100, y: 100 });
    expect(rect.mode).toBe('WINDOW');
    const hits = selectElementsByMarquee([insideLine, partialLine], rect, scaleCtx);
    expect(hits).toEqual(['inside']);
  });

  it('右往左拖曳為綠框交錯框選（CROSSING），碰觸即選取', () => {
    const rect = buildMarqueeRect({ x: 100, y: 0 }, { x: 0, y: 100 });
    expect(rect.mode).toBe('CROSSING');
    const hits = selectElementsByMarquee([insideLine, partialLine], rect, scaleCtx);
    expect(hits).toEqual(['inside', 'partial']);
  });
});
