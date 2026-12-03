import { describe, expect, it } from 'vitest';
import {
  chooseFloatingBarPlacement,
  chooseFloatingDrawerPlacement,
  clampFloatingDrawerPos,
} from './floatingDodge';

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

describe('物件／圖塊屬性展開面板智慧避讓引擎', () => {
  it('文字位於畫面上半／中央時，屬性面板優先開在物件正下方且完全不遮擋文字與膠囊列', () => {
    const selectionBox = { minX: 380, maxX: 540, minY: 180, maxY: 214 };
    const capsuleBox = { minX: 300, maxX: 620, minY: 126, maxY: 170 };
    const placed = chooseFloatingDrawerPlacement({
      selectionBox,
      capsuleBox,
      containerSize: { width: 1000, height: 700 },
      drawerSize: { width: 360, height: 300 },
    });

    expect(placed.side).toBe('bottom');
    expect(placed.top).toBeGreaterThanOrEqual(selectionBox.maxY + 14);
    expect(placed.top + 300).toBeLessThanOrEqual(700 - 10);
  });

  it('文字靠近畫面底部時，屬性面板自動開在膠囊列與文字正上方，完全不遮擋文字與膠囊列', () => {
    const selectionBox = { minX: 380, maxX: 540, minY: 540, maxY: 574 };
    const capsuleBox = { minX: 300, maxX: 620, minY: 486, maxY: 530 };
    const placed = chooseFloatingDrawerPlacement({
      selectionBox,
      capsuleBox,
      containerSize: { width: 1000, height: 700 },
      drawerSize: { width: 360, height: 300 },
    });

    expect(placed.side).toBe('top');
    expect(placed.top + 300).toBeLessThanOrEqual(capsuleBox.minY);
    expect(placed.top).toBeGreaterThanOrEqual(10);
  });

  it('高長型物件上下空間皆不足時，桌機寬螢幕自動避讓至右側（靠右緣時改左側）', () => {
    const tallCenter = { minX: 350, maxX: 430, minY: 90, maxY: 610 };
    const placedRight = chooseFloatingDrawerPlacement({
      selectionBox: tallCenter,
      capsuleBox: { minX: 250, maxX: 530, minY: 36, maxY: 80 },
      containerSize: { width: 1200, height: 700 },
      drawerSize: { width: 360, height: 300 },
    });
    expect(placedRight.side).toBe('right');
    expect(placedRight.left).toBeGreaterThanOrEqual(tallCenter.maxX + 14);

    const tallRight = { minX: 980, maxX: 1120, minY: 90, maxY: 610 };
    const placedLeft = chooseFloatingDrawerPlacement({
      selectionBox: tallRight,
      capsuleBox: { minX: 840, maxX: 1180, minY: 36, maxY: 80 },
      containerSize: { width: 1200, height: 700 },
      drawerSize: { width: 360, height: 300 },
    });
    expect(placedLeft.side).toBe('left');
    expect(placedLeft.left + 360).toBeLessThanOrEqual(tallRight.minX);
  });

  it('手機小螢幕文字在正中央時，自動縮限面板 maxHeight 維持零遮擋，而非往上擠壓蓋住文字', () => {
    const selectionBox = { minX: 120, maxX: 270, minY: 280, maxY: 312 };
    const capsuleBox = { minX: 30, maxX: 360, minY: 226, maxY: 270 };
    const placed = chooseFloatingDrawerPlacement({
      selectionBox,
      capsuleBox,
      containerSize: { width: 390, height: 620 },
      drawerSize: { width: 304, height: 320 },
    });

    expect(placed.side).toBe('bottom');
    expect(placed.top).toBeGreaterThanOrEqual(selectionBox.maxY + 14);
    expect(placed.top + placed.maxHeight).toBeLessThanOrEqual(620 - 10);
    expect(placed.maxHeight).toBeGreaterThanOrEqual(170);
  });

  it('手動拖移座標夾限保護：超出畫布四周時自動收斂回安全邊距內', () => {
    const clampedTopLeft = clampFloatingDrawerPos(
      { x: -120, y: -50 },
      { width: 320, height: 280 },
      { width: 800, height: 600 },
    );
    expect(clampedTopLeft).toEqual({ x: 10, y: 10 });

    const clampedBottomRight = clampFloatingDrawerPos(
      { x: 999, y: 999 },
      { width: 320, height: 280 },
      { width: 800, height: 600 },
    );
    expect(clampedBottomRight).toEqual({ x: 470, y: 310 });
  });
});

