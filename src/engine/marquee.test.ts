import { describe, expect, it } from 'vitest';
import { useEditorStore } from '../store/useEditorStore';
import type { CanvasElement } from '../types/element';
import { buildMarqueeRect, selectElementsByLasso, selectElementsByMarquee } from './marquee';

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

  it('不規則套索選取（selectElementsByLasso）：凹多邊形精準繞過無關線段，僅選取圈內目標', () => {
    const targetA = makeLine('target_a', 15, 15, 35, 15);
    const targetB = makeLine('target_b', 15, 75, 35, 75);
    const bypassLine = makeLine('bypass_mid', 70, 45, 90, 45);
    // 凹 C 字形套索：包住左上 (targetA) 與左下 (targetB)，刻意繞開右側中間的 bypassLine
    const concaveLasso = [
      { x: 0, y: 0 },
      { x: 50, y: 0 },
      { x: 50, y: 30 },
      { x: 10, y: 30 },
      { x: 10, y: 60 },
      { x: 50, y: 60 },
      { x: 50, y: 95 },
      { x: 0, y: 95 },
    ];
    const hits = selectElementsByLasso([targetA, targetB, bypassLine], concaveLasso, scaleCtx);
    expect(hits).toEqual(['target_a', 'target_b']);
  });

  it('useEditorStore 選取子模式預設為框選 (RECT)，並可在框選與套索 (LASSO) 間切換且切換工具時保留記憶', () => {
    useEditorStore.setState({ workspaceMode: 'DRAW', activeTool: 'SELECT', selectMode: 'RECT' });
    expect(useEditorStore.getState().selectMode).toBe('RECT');
    useEditorStore.getState().setActiveTool('MARQUEE');
    expect(useEditorStore.getState().activeTool).toBe('MARQUEE');
    useEditorStore.getState().setSelectMode('LASSO');
    expect(useEditorStore.getState().selectMode).toBe('LASSO');
    // 切換繪圖工具後自動切回 SELECT 時，仍保留上次選擇的套索模式
    useEditorStore.getState().setActiveTool('LINE');
    useEditorStore.getState().setActiveTool('SELECT');
    expect(useEditorStore.getState().selectMode).toBe('LASSO');
    useEditorStore.getState().setSelectMode('RECT');
    expect(useEditorStore.getState().selectMode).toBe('RECT');
  });
});
