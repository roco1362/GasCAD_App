import { describe, expect, it } from 'vitest';
import { getDefById } from '../data/blocks';
import { useEditorStore } from '../store/useEditorStore';
import type { CanvasElement } from '../types/element';
import { getElementLabelPose, isLineLikeElement, normalizeReadableLineAngle } from './geometry';

function makeBaseEl(partial: Partial<CanvasElement>): CanvasElement {
  return {
    id: 'test_1',
    defId: 'pe_pipe_iso',
    x: 100,
    y: 200,
    angle: 0,
    flipX: false,
    flipY: false,
    locked: false,
    groupId: null,
    material: 'PE',
    diameter: 'Ø25',
    lengthM: 2,
    omitDraw: false,
    customText: '',
    showLabel: false,
    labelAngle: 0,
    ...partial,
  };
}

describe('線段文字預設隱藏與永遠平行於線方向', () => {
  it('所有線段類物件（三向直線、管線、建築線、水溝線）建立時預設不顯示文字', () => {
    const store = useEditorStore.getState();
    store.replaceElements([]);

    const lineIds = ['draw_line', 'pe_pipe_iso', 'pe_pipe_vert', 'pe_pipe_omit', 'pe_existing_pipe', 'vi_ditch_sleeve', 'gip_riser_valve', 'cip_main_pipe', 'building_line', 'ditch_line'];
    for (const defId of lineIds) {
      const def = getDefById(defId);
      expect(isLineLikeElement(defId, def)).toBe(true);
      const created = store.createAndAddElement(defId, 0, 0, [], {}, false);
      expect(created.showLabel).toBe(false);
    }
  });

  it('圖塊區貼上管件／閥件／設備等所有圖塊後文字屬性一律預設隱藏，僅文字工具 draw_text 預設顯示', () => {
    const store = useEditorStore.getState();
    store.replaceElements([]);

    const blockIds = [
      'pe_socket',
      'pe_elbow_90',
      'pe_elbow_45',
      'pe_tee_saddle',
      'pe_reducer',
      'pe_ball_valve',
      'gip_flange_trans',
      'gip_screw_tee',
      'cip_saddle_branch',
      'valve_box_small',
      'regulator_r1',
      'spec_leader',
      'gps_of_dp',
    ];
    for (const defId of blockIds) {
      const created = store.createAndAddElement(defId, 0, 0, [], {}, false);
      expect(created.showLabel).toBe(false);
    }

    const textEl = store.createAndAddElement('draw_text', 0, 0, [], { customText: '測試文字' }, false);
    expect(textEl.showLabel).toBe(true);
  });

  it('三向角度歸一化後永遠平行於線且正向可讀（不倒立）', () => {
    expect(normalizeReadableLineAngle(0)).toBe(0);
    expect(normalizeReadableLineAngle(180)).toBe(0);
    expect(normalizeReadableLineAngle(-180)).toBe(0);
    expect(normalizeReadableLineAngle(-90)).toBe(-90);
    expect(normalizeReadableLineAngle(90)).toBe(-90);
    expect(normalizeReadableLineAngle(-45)).toBe(-45);
    expect(normalizeReadableLineAngle(135)).toBe(-45);
  });

  it('線段移動、改變端點方向或鏡像反轉後，文字標示角度永遠跟線平行', () => {
    const lineDef = getDefById('draw_line');
    // 45° 斜線（左下↔右上）
    const diagLine = makeBaseEl({ defId: 'draw_line', x: 50, y: 50, x1: -40, y1: 40, x2: 40, y2: -40 });
    expect(getElementLabelPose(diagLine, lineDef).angleDeg).toBe(-45);

    // 移動位置後仍平行 -45° 且中點跟隨移動
    const movedLine = { ...diagLine, x: 300, y: -120 };
    const movedPose = getElementLabelPose(movedLine, lineDef);
    expect(movedPose.x).toBe(300);
    expect(movedPose.y).toBe(-120);
    expect(movedPose.angleDeg).toBe(-45);

    // 端點拉成垂直線後，文字立刻轉為垂直平行 (-90°)
    const vertLine = { ...diagLine, x1: 0, y1: -60, x2: 0, y2: 60 };
    expect(getElementLabelPose(vertLine, lineDef).angleDeg).toBe(-90);

    // 管線左右鏡像反轉後，文字依然跟著新方向平行且不倒立
    const pipeDef = getDefById('pe_pipe_iso');
    const mirroredPipe = makeBaseEl({ defId: 'pe_pipe_iso', angle: 45, flipX: true });
    expect(getElementLabelPose(mirroredPipe, pipeDef).angleDeg).toBe(45);
  });
});
