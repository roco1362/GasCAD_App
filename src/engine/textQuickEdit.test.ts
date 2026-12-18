import { describe, expect, it } from 'vitest';
import { getBlockSvgContent, getDefById } from '../data/blocks';
import type { CanvasElement } from '../types/element';
import {
  buildTextEditElementPatch,
  isWithinLongPressMoveThreshold,
  resolveInitialEditableText,
  TEXT_LONG_PRESS_MOVE_LIMIT_PX,
  TEXT_LONG_PRESS_MS,
} from './textQuickEdit';

function makeEl(overrides: Partial<CanvasElement> = {}): CanvasElement {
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
    diameter: '25',
    lengthM: 3,
    omitDraw: false,
    customText: '',
    showLabel: true,
    labelAngle: 0,
    ...overrides,
  };
}

describe('textQuickEdit', () => {
  it('長按時間與位移門檻常數符合 500ms 與 8px 規格', () => {
    expect(TEXT_LONG_PRESS_MS).toBe(500);
    expect(TEXT_LONG_PRESS_MOVE_LIMIT_PX).toBe(8);
    expect(isWithinLongPressMoveThreshold({ x: 10, y: 10 }, { x: 15, y: 15 })).toBe(true);
    expect(isWithinLongPressMoveThreshold({ x: 10, y: 10 }, { x: 18, y: 10 })).toBe(false);
  });

  it('resolveInitialEditableText 能正確取得獨立文字、管線自動標註與引線圖塊預設文字', () => {
    const drawTextEl = makeEl({ defId: 'draw_text', customText: 'Pe-100' });
    expect(resolveInitialEditableText(drawTextEl, getDefById('draw_text'))).toBe('Pe-100');

    const pipeEl = makeEl({
      defId: 'pe_pipe_iso',
      material: 'PE',
      diameter: '25',
      pipeLabelLength: '3.0',
      customText: '',
    });
    expect(resolveInitialEditableText(pipeEl, getDefById('pe_pipe_iso'))).toBe('PE Ø25-3.0M');

    const specLeaderEl = makeEl({ defId: 'spec_leader', customText: '' });
    expect(resolveInitialEditableText(specLeaderEl, getDefById('spec_leader'))).toBe('Ø100x25');

    const gpsEl = makeEl({ defId: 'gps_of_dp', customText: '' });
    expect(resolveInitialEditableText(gpsEl, getDefById('gps_of_dp'))).toBe('OF:1.1 / DP:0.2');
  });

  it('buildTextEditElementPatch 修改管線標註長度時同步 pipeLabelLength，但一般文字如 PE-150 不誤改長度', () => {
    const pipeEl = makeEl({
      defId: 'pe_pipe_iso',
      material: 'PE',
      diameter: '25',
      pipeLabelLength: '3.0',
    });
    const pipeDef = getDefById('pe_pipe_iso');

    const patch1 = buildTextEditElementPatch(pipeEl, pipeDef, 'PE Ø25-4.5');
    expect(patch1).toEqual({
      customText: 'PE Ø25-4.5',
      showLabel: true,
      pipeLabelLength: '4.5',
    });

    const patch2 = buildTextEditElementPatch(pipeEl, pipeDef, 'PE-150');
    expect(patch2).toEqual({
      customText: 'PE-150',
      showLabel: true,
    });
  });

  it('draw_text 支援多行文字 tspan 渲染並輸出 data-text-edit-hit 屬性', () => {
    const def = getDefById('draw_text')!;
    const el = makeEl({ defId: 'draw_text', customText: '第一行\n第二行' });
    const svg = getBlockSvgContent(def, el, false);
    expect(svg).toContain('data-text-edit-hit="1"');
    expect(svg).toContain('<tspan');
    expect(svg).toContain('第一行');
    expect(svg).toContain('第二行');
  });
});
