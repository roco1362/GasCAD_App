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
