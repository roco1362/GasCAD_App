import type { Point } from '../types/element';

export type FloatingBarSide = 'top' | 'bottom' | 'right' | 'left';

export interface ScreenBox {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

export interface FloatingBarPlacement {
  side: FloatingBarSide;
  /** 水平中心 X（搭配 translateX(-50%)） */
  centerX: number;
  /** 上緣 Y */
  top: number;
}

interface CandidatePlacement extends FloatingBarPlacement {
  rect: ScreenBox;
  clampedIntoSelection: boolean;
  cursorDist: number;
}

/** 計算點到矩形的最短歐氏距離（點在矩形內時回傳 0） */
export function distanceToBox(pt: Point, box: ScreenBox): number {
  const dx = pt.x < box.minX ? box.minX - pt.x : pt.x > box.maxX ? pt.x - box.maxX : 0;
  const dy = pt.y < box.minY ? box.minY - pt.y : pt.y > box.maxY ? pt.y - box.maxY : 0;
  return Math.hypot(dx, dy);
}

function boxesOverlap(a: ScreenBox, b: ScreenBox): boolean {
  return a.minX < b.maxX && a.maxX > b.minX && a.minY < b.maxY && a.maxY > b.minY;
}

function overlapArea(a: ScreenBox, b: ScreenBox): number {
  const ox = Math.max(0, Math.min(a.maxX, b.maxX) - Math.max(a.minX, b.minX));
  const oy = Math.max(0, Math.min(a.maxY, b.maxY) - Math.max(a.minY, b.minY));
  return ox * oy;
}

function clampNum(val: number, min: number, max: number): number {
  if (max < min) return min;
  return Math.max(min, Math.min(max, val));
}

/**
 * 計算繪圖浮動功能列的最佳位置，支援自動閃避游標（含遲滯保護避免抖動）：
 * - 依據選取物件螢幕外框建立 上／下／右／左 四個候選位置
 * - 若目前方位未遭游標逼近（距離 > triggerPad），維持原方位不跳動
 * - 一旦游標進入閃避距離（<= triggerPad）或剛開啟，立即切換至距離游標最遠且不遮蓋選取物件的安全側
 */
export function chooseFloatingBarPlacement(params: {
  selectionBox: ScreenBox;
  containerSize: { width: number; height: number };
  barSize: { width: number; height: number };
  cursor: Point | null;
  currentSide: FloatingBarSide;
  allowLiveDodge: boolean;
  forcePickBest?: boolean;
  gap?: number;
  triggerPad?: number;
}): FloatingBarPlacement {
  const {
    selectionBox,
    containerSize,
    barSize,
    cursor,
    currentSide,
    allowLiveDodge,
    forcePickBest = false,
    gap = 26,
    triggerPad = 18,
  } = params;

  const cw = Math.max(containerSize.width || 800, 320);
  const ch = Math.max(containerSize.height || 600, 240);
  const bw = Math.max(barSize.width || 240, 120);
  const bh = Math.max(barSize.height || 44, 32);
  const halfW = bw / 2;
  const margin = 12;

  const midX = (selectionBox.minX + selectionBox.maxX) / 2;
  const midY = (selectionBox.minY + selectionBox.maxY) / 2;

  const clampCenterX = (x: number) => Math.max(halfW + margin, Math.min(cw - halfW - margin, x));
  const clampTop = (y: number) => Math.max(margin, Math.min(ch - bh - margin, y));

  const rawDefs: Array<{ side: FloatingBarSide; cx: number; top: number }> = [
    { side: 'top', cx: midX, top: selectionBox.minY - bh - gap },
    { side: 'bottom', cx: midX, top: selectionBox.maxY + gap },
    { side: 'right', cx: selectionBox.maxX + halfW + gap, top: midY - bh / 2 },
    { side: 'left', cx: selectionBox.minX - halfW - gap, top: midY - bh / 2 },
  ];

  const candidates: CandidatePlacement[] = rawDefs.map((def) => {
    const centerX = clampCenterX(def.cx);
    const top = clampTop(def.top);
    const rect: ScreenBox = {
      minX: centerX - halfW,
      maxX: centerX + halfW,
      minY: top,
      maxY: top + bh,
    };
    const clampedIntoSelection = boxesOverlap(rect, selectionBox);
    const cursorDist = cursor ? distanceToBox(cursor, rect) : Infinity;
    return {
      side: def.side,
      centerX,
      top,
      rect,
      clampedIntoSelection,
      cursorDist,
    };
  });

  const currentCand = candidates.find((c) => c.side === currentSide) || candidates[0];

  // 若不需即時閃避且非重新挑選，且目前位置沒有被視窗擠壓進物件內，維持原位
  if (!forcePickBest && !allowLiveDodge) {
    if (!currentCand.clampedIntoSelection) {
      return {
        side: currentCand.side,
        centerX: currentCand.centerX,
        top: currentCand.top,
      };
    }
  }

  // 若允許即時閃避但游標尚未逼近目前位置（且目前位置沒有被擠壓），保持穩定不亂跳
  if (
    !forcePickBest &&
    allowLiveDodge &&
    cursor &&
    currentCand.cursorDist > triggerPad &&
    !currentCand.clampedIntoSelection
  ) {
    return {
      side: currentCand.side,
      centerX: currentCand.centerX,
      top: currentCand.top,
    };
  }

  // 挑選最佳閃避方位：優先不與選取物件重疊、其次距離游標最遠，平手時偏好 top > bottom > right > left
  const sidePriority: Record<FloatingBarSide, number> = {
    top: 3,
    bottom: 2,
    right: 1,
    left: 0,
  };

  const sorted = [...candidates].sort((a, b) => {
    if (a.clampedIntoSelection !== b.clampedIntoSelection) {
      return a.clampedIntoSelection ? 1 : -1;
    }
    if (cursor) {
      const aSafe = a.cursorDist > triggerPad + 16;
      const bSafe = b.cursorDist > triggerPad + 16;
      if (aSafe !== bSafe) return aSafe ? -1 : 1;
      // 兩個方位皆已安全遠離游標時，依自然視覺順序（上 > 下 > 右 > 左）優先上下翻轉
      if (aSafe && bSafe) {
        return sidePriority[b.side] - sidePriority[a.side];
      }
      if (Math.abs(a.cursorDist - b.cursorDist) > 16) {
        return b.cursorDist - a.cursorDist;
      }
    }
    return sidePriority[b.side] - sidePriority[a.side];
  });

  const best = sorted[0];

  // 遲滯保護：非強制重選時，只有新方位確實顯著遠離游標（或解除物件遮擋）才切換，杜絕臨界點抖動
  if (
    !forcePickBest &&
    cursor &&
    best.side !== currentCand.side &&
    !currentCand.clampedIntoSelection &&
    best.cursorDist < currentCand.cursorDist + 20
  ) {
    return {
      side: currentCand.side,
      centerX: currentCand.centerX,
      top: currentCand.top,
    };
  }

  return {
    side: best.side,
    centerX: best.centerX,
    top: best.top,
  };
}

export interface FloatingDrawerPlacement {
  side: FloatingBarSide;
  /** 面板左上角 X */
  left: number;
  /** 面板左上角 Y */
  top: number;
  /** 面板可用最大高度（超過時內部自動捲動，避免被擠回遮蓋選取物件） */
  maxHeight: number;
}

interface DrawerCandidate extends FloatingDrawerPlacement {
  selOverlap: number;
  capOverlap: number;
  fitsFullHeight: boolean;
  usableHeight: number;
}

/** 將手動拖移後的屬性面板座標夾限在畫布可視區域內，避免拖出螢幕外 */
export function clampFloatingDrawerPos(
  pos: Point,
  drawerSize: { width: number; height: number },
  containerSize: { width: number; height: number },
  margin = 10,
): Point {
  const cw = Math.max(containerSize.width || 800, 320);
  const ch = Math.max(containerSize.height || 600, 240);
  const dw = Math.min(Math.max(drawerSize.width || 320, 200), cw - margin * 2);
  const dh = Math.min(Math.max(drawerSize.height || 240, 120), ch - margin * 2);
  return {
    x: clampNum(pos.x, margin, cw - margin - dw),
    y: clampNum(pos.y, margin, ch - margin - dh),
  };
}

/**
 * 計算「展開後的物件／圖塊屬性面板」智慧避讓位置：
 * - 優先放置於完全不遮擋選取物件（selectionBox）與主膠囊列（capsuleBox）的方位
 * - 視覺順序偏好：正下方（讓選取文字露在膠囊列與屬性面板之間）> 正上方（膠囊列之上）> 右側 > 左側
 * - 當上下空間不足以容納完整高度但仍有 >= 170px 可捲動高度時，以縮限 maxHeight 優先確保零遮擋
 * - 若有 preferredSide 且該側仍維持零遮擋與良好高度，優先保留避免編輯尺寸時面板跳側
 */
export function chooseFloatingDrawerPlacement(params: {
  selectionBox: ScreenBox;
  capsuleBox?: ScreenBox | null;
  containerSize: { width: number; height: number };
  drawerSize: { width: number; height: number };
  preferredSide?: FloatingBarSide | null;
  gap?: number;
  capsuleGap?: number;
  margin?: number;
}): FloatingDrawerPlacement {
  const {
    selectionBox,
    capsuleBox = null,
    containerSize,
    drawerSize,
    preferredSide = null,
    gap = 14,
    capsuleGap = 8,
    margin = 10,
  } = params;

  const cw = Math.max(containerSize.width || 800, 320);
  const ch = Math.max(containerSize.height || 600, 240);
  const maxAllowedH = Math.max(160, ch - margin * 2);
  const dw = Math.min(Math.max(drawerSize.width || 320, 220), cw - margin * 2);
  const dh = Math.min(Math.max(drawerSize.height || 280, 140), maxAllowedH);
  const minUsableH = Math.min(170, dh);

  const midX = (selectionBox.minX + selectionBox.maxX) / 2;
  const midY = (selectionBox.minY + selectionBox.maxY) / 2;

  const evalRect = (
    side: FloatingBarSide,
    left: number,
    top: number,
    effH: number,
    maxHeight: number,
    fitsFullHeight: boolean,
  ): DrawerCandidate => {
    const rect: ScreenBox = {
      minX: left,
      maxX: left + dw,
      minY: top,
      maxY: top + effH,
    };
    return {
      side,
      left,
      top,
      maxHeight: Math.round(maxHeight),
      selOverlap: overlapArea(rect, selectionBox),
      capOverlap: capsuleBox ? overlapArea(rect, capsuleBox) : 0,
      fitsFullHeight,
      usableHeight: maxHeight,
    };
  };

  // 1. bottom：開在選取物件正下方（若主膠囊列也在物件下方或與物件底緣重疊，一併避開）
  let bottomAnchor = selectionBox.maxY + gap;
  if (capsuleBox && capsuleBox.maxY > selectionBox.minY) {
    bottomAnchor = Math.max(bottomAnchor, capsuleBox.maxY + capsuleGap);
  }
  const bottomAvail = ch - margin - bottomAnchor;
  const bottomLeft = clampNum(midX - dw / 2, margin, cw - margin - dw);
  const bottomCand =
    bottomAvail >= minUsableH
      ? evalRect(
          'bottom',
          bottomLeft,
          bottomAnchor,
          Math.min(dh, bottomAvail),
          Math.min(maxAllowedH, bottomAvail),
          bottomAvail >= dh,
        )
      : evalRect(
          'bottom',
          bottomLeft,
          clampNum(bottomAnchor, margin, ch - margin - dh),
          dh,
          maxAllowedH,
          false,
        );

  // 2. top：開在選取物件與主膠囊列正上方
  let topAnchor = selectionBox.minY - gap;
  if (capsuleBox && capsuleBox.minY < selectionBox.maxY) {
    topAnchor = Math.min(topAnchor, capsuleBox.minY - capsuleGap);
  }
  const topAvail = topAnchor - margin;
  const topLeft = clampNum(midX - dw / 2, margin, cw - margin - dw);
  const topCand =
    topAvail >= minUsableH
      ? evalRect(
          'top',
          topLeft,
          topAnchor - Math.min(dh, topAvail),
          Math.min(dh, topAvail),
          Math.min(maxAllowedH, topAvail),
          topAvail >= dh,
        )
      : evalRect(
          'top',
          topLeft,
          clampNum(topAnchor - dh, margin, ch - margin - dh),
          dh,
          maxAllowedH,
          false,
        );

  // 3. right：開在選取物件右側
  const rightRawLeft = selectionBox.maxX + gap;
  const rightLeft = clampNum(rightRawLeft, margin, cw - margin - dw);
  const rightTop = clampNum(midY - dh / 2, margin, ch - margin - dh);
  const rightCand = evalRect(
    'right',
    rightLeft,
    rightTop,
    dh,
    maxAllowedH,
    cw - margin - rightRawLeft >= dw,
  );

  // 4. left：開在選取物件左側
  const leftRawLeft = selectionBox.minX - gap - dw;
  const leftLeft = clampNum(leftRawLeft, margin, cw - margin - dw);
  const leftTop = clampNum(midY - dh / 2, margin, ch - margin - dh);
  const leftCand = evalRect(
    'left',
    leftLeft,
    leftTop,
    dh,
    maxAllowedH,
    selectionBox.minX - gap - margin >= dw,
  );

  const candidates = [bottomCand, topCand, rightCand, leftCand];

  // 穩定性保護：使用者在面板內微調字級時，若目前方位依然完全無遮擋且高度充裕，避免面板突然翻到另一側
  if (preferredSide) {
    const cur = candidates.find((c) => c.side === preferredSide);
    if (
      cur &&
      cur.selOverlap === 0 &&
      cur.capOverlap === 0 &&
      (cur.fitsFullHeight || cur.usableHeight >= Math.min(dh - 32, 220))
    ) {
      return {
        side: cur.side,
        left: Math.round(cur.left),
        top: Math.round(cur.top),
        maxHeight: cur.maxHeight,
      };
    }
  }

  const sidePriority: Record<FloatingBarSide, number> = {
    bottom: 4,
    top: 3,
    right: 2,
    left: 1,
  };

  candidates.sort((a, b) => {
    const aSelClear = a.selOverlap === 0;
    const bSelClear = b.selOverlap === 0;
    if (aSelClear !== bSelClear) return aSelClear ? -1 : 1;

    if (aSelClear && bSelClear) {
      const aCapClear = a.capOverlap === 0;
      const bCapClear = b.capOverlap === 0;
      if (aCapClear !== bCapClear) return aCapClear ? -1 : 1;

      if (a.fitsFullHeight !== b.fitsFullHeight) return a.fitsFullHeight ? -1 : 1;

      // 若兩者皆需內部捲動，優先空間顯著較大的那一側（差距 <= 24px 時維持自然順序）
      if (!a.fitsFullHeight && !b.fitsFullHeight) {
        if (Math.abs(a.usableHeight - b.usableHeight) > 24) {
          return b.usableHeight - a.usableHeight;
        }
      }
      return sidePriority[b.side] - sidePriority[a.side];
    }

    // 所有方位都無法完全避開（例如超大圖框佔滿整個螢幕）：選遮擋選取物件面積最小者
    if (Math.abs(a.selOverlap - b.selOverlap) > 100) {
      return a.selOverlap - b.selOverlap;
    }
    if (Math.abs(a.capOverlap - b.capOverlap) > 100) {
      return a.capOverlap - b.capOverlap;
    }
    return sidePriority[b.side] - sidePriority[a.side];
  });

  const best = candidates[0];
  return {
    side: best.side,
    left: Math.round(best.left),
    top: Math.round(best.top),
    maxHeight: best.maxHeight,
  };
}

