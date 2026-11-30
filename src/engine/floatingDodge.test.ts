import { describe, expect, it } from 'vitest';
import { chooseFloatingBarPlacement } from './floatingDodge';

describe('繪圖浮動功能列智慧閃避游標引擎', () => {
  const containerSize = { width: 1000, height: 700 };
  const barSize = { width: 240, height: 44 };

  it('剛畫完線或選取物件時，若游標在上方，浮動功能列應自動出現在下方閃開游標', () => {
    const selectionBox = { minX: 400, maxX: 600, minY: 300, maxY: 340 };
    const placed = chooseFloatingBarPlacement({
      selectionBox,
      containerSize,
      barSize,
      cursor: { x: 500, y: 260 }, // 游標就在物件正上方
      currentSide: 'top',
      allowLiveDodge: true,
      forcePickBest: true,
    });
    expect(placed.side).toBe('bottom');
    expect(placed.top).toBeGreaterThan(selectionBox.maxY);
  });

  it('繪圖模式下即時閃避：游標從下方逼近位於下方的浮動列時，應自動翻轉至上方', () => {
    const selectionBox = { minX: 400, maxX: 600, minY: 300, maxY: 340 };
    const placed = chooseFloatingBarPlacement({
      selectionBox,
      containerSize,
      barSize,
      cursor: { x: 500, y: 375 }, // 逼近 bottom 浮動列 (340 + 26 = 366)
      currentSide: 'bottom',
      allowLiveDodge: true,
      forcePickBest: false,
    });
    expect(placed.side).toBe('top');
    expect(placed.top).toBeLessThan(selectionBox.minY);
  });

  it('防抖動遲滯保護：游標停在水平線中央時維持原側不來回跳動', () => {
    const selectionBox = { minX: 400, maxX: 600, minY: 300, maxY: 300 };
    const placedTop = chooseFloatingBarPlacement({
      selectionBox,
      containerSize,
      barSize,
      cursor: { x: 500, y: 300 },
      currentSide: 'top',
      allowLiveDodge: true,
      forcePickBest: false,
    });
    expect(placedTop.side).toBe('top');

    const placedBottom = chooseFloatingBarPlacement({
      selectionBox,
      containerSize,
      barSize,
      cursor: { x: 500, y: 300 },
      currentSide: 'bottom',
      allowLiveDodge: true,
      forcePickBest: false,
    });
    expect(placedBottom.side).toBe('bottom');
  });

  it('物件貼近畫布頂緣時自動改放下方，避免被邊界擠壓進物件內部擋住視線', () => {
    const selectionBox = { minX: 400, maxX: 600, minY: 20, maxY: 80 };
    const placed = chooseFloatingBarPlacement({
      selectionBox,
      containerSize,
      barSize,
      cursor: null,
      currentSide: 'top',
      allowLiveDodge: false,
      forcePickBest: false,
    });
    expect(placed.side).toBe('bottom');
    expect(placed.top).toBeGreaterThanOrEqual(selectionBox.maxY);
  });
});
