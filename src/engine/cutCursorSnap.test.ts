import { describe, expect, it } from 'vitest';
import type { CanvasElement } from '../types/element';
import {
  applyCutTouchScreenOffset,
  CUT_MOBILE_TOUCH_OFFSET_Y,
  resolveCutCursorSnap,
} from './cutCursorSnap';
import { getGridStepPx } from './gridSnap';

const SCALE = { scaleCm: 1, scaleM: 1 };

function makeEl(partial: Partial<CanvasElement>): CanvasElement {
  return {
    id: 'el_1',
    defId: 'draw_line',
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
    strokeColor: '#dc2626',
    strokeWidth: 2.2,
    ...partial,
  };
}

const DEFAULT_GRID_OFF = {
  showGrid: false,
  gridStyle: 'SQUARE' as const,
  gridSpacingCm: 1,
  zoom: 1,
};

const DEFAULT_GRID_ON = {
  showGrid: true,
  gridStyle: 'SQUARE' as const,
  gridSpacingCm: 1,
  zoom: 1,
};

describe('拉線切割工具（方式 B）游標磁吸捕捉引擎', () => {
  it('支援吸附線段端點、中點與多邊形頂點，且端點優先於相近中點與背景網點', () => {
    const step = getGridStepPx(1);
    const line = makeEl({
      id: 'l1',
      defId: 'draw_line',
      x: step,
      y: step,
      x1: -60,
      y1: 0,
      x2: 60,
      y2: 0,
    });
    const rect = makeEl({
      id: 'r1',
      defId: 'draw_rect',
      x: 200,
      y: 200,
      w: 80,
      h: 60,
    });

    // 接近端點 (step - 60, step)
    const endSnap = resolveCutCursorSnap(
      { x: step - 55, y: step + 4 },
      [line, rect],
      { zoom: 1, snapEnabled: true, scaleCtx: SCALE, gridCfg: DEFAULT_GRID_ON }
    );
    expect(endSnap.snapped).toBe(true);
    expect(endSnap.kind).toBe('endpoint');
    expect(endSnap.point.x).toBeCloseTo(step - 60, 2);
    expect(endSnap.point.y).toBeCloseTo(step, 2);

    // 接近中點 (step, step)
    const midSnap = resolveCutCursorSnap(
      { x: step + 5, y: step - 4 },
      [line],
      { zoom: 1, snapEnabled: true, scaleCtx: SCALE, gridCfg: DEFAULT_GRID_ON }
    );
    expect(midSnap.snapped).toBe(true);
    expect(midSnap.kind).toBe('midpoint');
    expect(midSnap.point.x).toBeCloseTo(step, 2);
    expect(midSnap.point.y).toBeCloseTo(step, 2);

    // 接近多邊形頂點 (240, 170)
    const vertSnap = resolveCutCursorSnap(
      { x: 236, y: 173 },
      [rect],
      { zoom: 1, snapEnabled: true, scaleCtx: SCALE, gridCfg: DEFAULT_GRID_ON }
    );
    expect(vertSnap.snapped).toBe(true);
    expect(vertSnap.kind).toBe('endpoint');
    expect(vertSnap.point.x).toBeCloseTo(240, 2);
    expect(vertSnap.point.y).toBeCloseTo(170, 2);
  });

  it('支援吸附線段交點（線↔線、線↔圓、圓↔圓）且交點優先於線上最近點與網點', () => {
    const hLine = makeEl({ id: 'h1', defId: 'draw_line', x: 50, y: 40, x1: -100, y1: 0, x2: 100, y2: 0 });
    const vLine = makeEl({ id: 'v1', defId: 'draw_line', x: 20, y: 80, x1: 0, y1: -100, x2: 0, y2: 100 });
    // 兩線真實交點為 (20, 40)，非任一端點或中點
    const interSnap = resolveCutCursorSnap(
      { x: 24, y: 43 },
      [hLine, vLine],
      { zoom: 1, snapEnabled: true, scaleCtx: SCALE, gridCfg: DEFAULT_GRID_ON }
    );
    expect(interSnap.snapped).toBe(true);
    expect(interSnap.kind).toBe('intersection');
    expect(interSnap.point.x).toBeCloseTo(20, 2);
    expect(interSnap.point.y).toBeCloseTo(40, 2);

    // 線與圓交點：圓心 (200, 0), r=50 與 y=30 水平線交於 (160, 30) 與 (240, 30)
    const circle = makeEl({ id: 'c1', defId: 'draw_circle', x: 200, y: 0, r: 50 });
    const chord = makeEl({ id: 'l2', defId: 'draw_line', x: 200, y: 30, x1: -100, y1: 0, x2: 100, y2: 0 });
    const lcSnap = resolveCutCursorSnap(
      { x: 237, y: 33 },
      [circle, chord],
      { zoom: 1, snapEnabled: true, scaleCtx: SCALE, gridCfg: DEFAULT_GRID_OFF }
    );
    expect(lcSnap.snapped).toBe(true);
    expect(lcSnap.kind).toBe('intersection');
    expect(lcSnap.point.x).toBeCloseTo(240, 1);
    expect(lcSnap.point.y).toBeCloseTo(30, 1);
  });

  it('支援吸附線上最近點（線段與圓周），並於離開物件後平滑吸附背景網點與脫離防黏滯', () => {
    const line = makeEl({ id: 'l1', defId: 'draw_line', x: 100, y: 100, x1: -100, y1: 0, x2: 100, y2: 0 });

    // 在線段非端點／非中點處附近（x=135, y=105）→ 精準吸附至線上 (135, 100)
    const nearestSnap = resolveCutCursorSnap(
      { x: 135, y: 105 },
      [line],
      { zoom: 1, snapEnabled: true, scaleCtx: SCALE, gridCfg: DEFAULT_GRID_ON }
    );
    expect(nearestSnap.snapped).toBe(true);
    expect(nearestSnap.kind).toBe('nearest');
    expect(nearestSnap.point.x).toBeCloseTo(135, 2);
    expect(nearestSnap.point.y).toBeCloseTo(100, 2);

    // 原始游標微幅滑離線段超過吸附半徑且未開啟網格 → 順暢脫離回到 rawWorld，絕不黏滯
    const freeRaw = { x: 135, y: 120 };
    const released = resolveCutCursorSnap(freeRaw, [line], {
      zoom: 1,
      snapEnabled: true,
      scaleCtx: SCALE,
      gridCfg: DEFAULT_GRID_OFF,
    });
    expect(released.snapped).toBe(false);
    expect(released.kind).toBeNull();
    expect(released.point).toEqual(freeRaw);

    // 空白處開啟網格時 → 吸附至最近背景網點
    const step = getGridStepPx(1);
    const gridSnap = resolveCutCursorSnap(
      { x: step * 5 + 3, y: step * 8 - 2 },
      [],
      { zoom: 1, snapEnabled: true, scaleCtx: SCALE, gridCfg: DEFAULT_GRID_ON }
    );
    expect(gridSnap.snapped).toBe(true);
    expect(gridSnap.kind).toBe('grid');
    expect(gridSnap.point.x).toBeCloseTo(step * 5, 2);
    expect(gridSnap.point.y).toBeCloseTo(step * 8, 2);
  });

  it('關閉磁吸開關（snapEnabled=false）時跳過物件節點與交點吸附，僅保留背景網點（若已開格線）', () => {
    const line = makeEl({ id: 'l1', defId: 'draw_line', x: 50, y: 50, x1: -50, y1: 0, x2: 50, y2: 0 });
    const res = resolveCutCursorSnap(
      { x: 2, y: 52 },
      [line],
      { zoom: 1, snapEnabled: false, scaleCtx: SCALE, gridCfg: DEFAULT_GRID_OFF }
    );
    expect(res.snapped).toBe(false);
    expect(res.point).toEqual({ x: 2, y: 52 });
  });

  it('僅在 mobile 模式且輸入為 touch 時套用固定 screenY - 45 向上偏移，desktop 或滑鼠嚴格維持 0px 偏移', () => {
    expect(CUT_MOBILE_TOUCH_OFFSET_Y).toBe(45);

    // iPhone / 行動觸控模式 + touch：起點、拖曳、放開一律精準上移 45px
    const mobileTouchStart = applyCutTouchScreenOffset(
      { x: 180, y: 300 },
      { deviceMode: 'mobile', pointerType: 'touch', rectWidth: 390, rectHeight: 700 }
    );
    expect(mobileTouchStart).toEqual({ x: 180, y: 255 });

    const mobileTouchEnd = applyCutTouchScreenOffset(
      { x: 260, y: 420 },
      { deviceMode: 'mobile', pointerType: 'touch', rectWidth: 390, rectHeight: 700 }
    );
    expect(mobileTouchEnd).toEqual({ x: 260, y: 375 });

    // 貼近畫布頂部時安全夾於 8px 不超出邊界
    const clampedTop = applyCutTouchScreenOffset(
      { x: 100, y: 20 },
      { deviceMode: 'mobile', pointerType: 'touch', rectWidth: 390, rectHeight: 700 }
    );
    expect(clampedTop).toEqual({ x: 100, y: 8 });

    // 電腦桌面模式 + mouse：嚴格維持 0px 偏移
    const desktopMouse = applyCutTouchScreenOffset(
      { x: 500, y: 300 },
      { deviceMode: 'desktop', pointerType: 'mouse', rectWidth: 1280, rectHeight: 800 }
    );
    expect(desktopMouse).toEqual({ x: 500, y: 300 });

    // 電腦桌面模式即使收到 touch 或 mobile 收到 mouse：均維持 0px 偏移
    const desktopTouch = applyCutTouchScreenOffset(
      { x: 500, y: 300 },
      { deviceMode: 'desktop', pointerType: 'touch', rectWidth: 1280, rectHeight: 800 }
    );
    expect(desktopTouch).toEqual({ x: 500, y: 300 });

    const mobileMouse = applyCutTouchScreenOffset(
      { x: 180, y: 300 },
      { deviceMode: 'mobile', pointerType: 'mouse', rectWidth: 390, rectHeight: 700 }
    );
    expect(mobileMouse).toEqual({ x: 180, y: 300 });
  });

  it('畫線與測量工具三層級吸附（skipNearest=true）：端點 ＞ 兩物件交點 ＞ 背景網格交點', () => {
    const hLine = makeEl({ id: 'h1', defId: 'draw_line', x: 50, y: 40, x1: -100, y1: 0, x2: 100, y2: 0 });
    const vLine = makeEl({ id: 'v1', defId: 'draw_line', x: 20, y: 80, x1: 0, y1: -100, x2: 0, y2: 100 });

    // 1. 優先級 1：端點（-50, 40）優先於一切
    const ep = resolveCutCursorSnap(
      { x: -46, y: 42 },
      [hLine, vLine],
      { zoom: 1, snapEnabled: true, scaleCtx: SCALE, gridCfg: DEFAULT_GRID_ON, skipNearest: true }
    );
    expect(ep.kind).toBe('endpoint');
    expect(ep.point.x).toBeCloseTo(-50, 2);

    // 2. 優先級 2：兩線交點（20, 40）
    const inter = resolveCutCursorSnap(
      { x: 23, y: 42 },
      [hLine, vLine],
      { zoom: 1, snapEnabled: true, scaleCtx: SCALE, gridCfg: DEFAULT_GRID_ON, skipNearest: true }
    );
    expect(inter.kind).toBe('intersection');
    expect(inter.point.x).toBeCloseTo(20, 2);
    expect(inter.point.y).toBeCloseTo(40, 2);

    // 3. 略過線上最近點，改吸附背景網格交點
    const gridOnly = resolveCutCursorSnap(
      { x: 0, y: 39 },
      [hLine],
      { zoom: 1, snapEnabled: true, scaleCtx: SCALE, gridCfg: DEFAULT_GRID_ON, skipNearest: true }
    );
    expect(gridOnly.kind).not.toBe('nearest');
    expect(gridOnly.kind).toBe('grid');
  });

  it('支援吸附橢圓形（draw_polygon sides=0, w≠h）與線段之交點', () => {
    const ellipse = makeEl({
      id: 'el_ep',
      defId: 'draw_polygon',
      sides: 0,
      x: 100,
      y: 100,
      r: 80,
      w: 160,
      h: 80,
    });
    const vLine = makeEl({
      id: 'v_ep',
      defId: 'draw_line',
      x: 100,
      y: 100,
      x1: 0,
      y1: -100,
      x2: 0,
      y2: 100,
    });
    // 垂直線 x=100 與橢圓上緣 (100, 60) 交會
    const hit = resolveCutCursorSnap(
      { x: 102, y: 63 },
      [ellipse, vLine],
      { zoom: 1, snapEnabled: true, scaleCtx: SCALE, gridCfg: DEFAULT_GRID_OFF }
    );
    expect(hit.snapped).toBe(true);
    expect(hit.kind).toBe('intersection');
    expect(hit.point.x).toBeCloseTo(100, 1);
    expect(hit.point.y).toBeCloseTo(60, 1);
  });
});
