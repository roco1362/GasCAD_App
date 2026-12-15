export interface TouchSample {
  id: number;
  x: number;
  y: number;
}

export type MultiFingerTapAction = 'UNDO' | 'REDO' | null;

export interface MultiFingerTapConfig {
  /** 首指落下後，其餘手指同步到位的最大容許時差 (ms) */
  maxFingerJoinSpreadMs: number;
  /** 自首指落下至最後一指離開的最大總時長 (ms) */
  maxTapDurationMs: number;
  /** 單指容許的最大移動位移 (px) */
  maxFingerMovePx: number;
  /** 雙指間距容許的最大變化量 (px)，超過即判定為捏合縮放 */
  maxPinchDeltaPx: number;
}

export const DEFAULT_MULTI_FINGER_TAP_CONFIG: MultiFingerTapConfig = {
  maxFingerJoinSpreadMs: 140,
  maxTapDurationMs: 320,
  maxFingerMovePx: 8,
  maxPinchDeltaPx: 8,
};

/** 雙指捏合縮放／旋轉／平移啟動死區 (px)，避免 2/3 指輕點復原重做時產生微幅畫面或物件抖動 */
export const PINCH_ACTIVATION_DEADZONE_PX = 8;

export function shouldActivatePinchTransform(
  startDist: number,
  curDist: number,
  startMid: { x: number; y: number },
  curMid: { x: number; y: number },
  maxFingerMovePx = 0
): boolean {
  const distDelta = Math.abs(curDist - startDist);
  const midDelta = Math.hypot(curMid.x - startMid.x, curMid.y - startMid.y);
  return (
    distDelta >= PINCH_ACTIVATION_DEADZONE_PX ||
    midDelta >= PINCH_ACTIVATION_DEADZONE_PX ||
    maxFingerMovePx >= PINCH_ACTIVATION_DEADZONE_PX
  );
}

export interface MultiFingerTapState {
  active: boolean;
  startTime: number;
  maxTouchCount: number;
  hasLifted: boolean;
  disqualified: boolean;
  startPoints: Map<number, { x: number; y: number }>;
  initialPairDist: number | null;
  pairIds: [number, number] | null;
}

export function createMultiFingerTapState(): MultiFingerTapState {
  return {
    active: false,
    startTime: 0,
    maxTouchCount: 0,
    hasLifted: false,
    disqualified: false,
    startPoints: new Map(),
    initialPairDist: null,
    pairIds: null,
  };
}

export function resetMultiFingerTapState(state: MultiFingerTapState): void {
  state.active = false;
  state.startTime = 0;
  state.maxTouchCount = 0;
  state.hasLifted = false;
  state.disqualified = false;
  state.startPoints.clear();
  state.initialPairDist = null;
  state.pairIds = null;
}

export function disqualifyMultiFingerTap(state: MultiFingerTapState): void {
  if (state.active) {
    state.disqualified = true;
  }
}

function checkTouchDisplacement(
  state: MultiFingerTapState,
  samples: TouchSample[],
  cfg: MultiFingerTapConfig
): void {
  if (state.disqualified) return;
  for (const t of samples) {
    const start = state.startPoints.get(t.id);
    if (!start) continue;
    if (Math.hypot(t.x - start.x, t.y - start.y) > cfg.maxFingerMovePx) {
      state.disqualified = true;
      return;
    }
  }
  if (state.pairIds && state.initialPairDist !== null) {
    const [idA, idB] = state.pairIds;
    const ptA = samples.find((s) => s.id === idA);
    const ptB = samples.find((s) => s.id === idB);
    if (ptA && ptB) {
      const curDist = Math.hypot(ptB.x - ptA.x, ptB.y - ptA.y);
      if (Math.abs(curDist - state.initialPairDist) > cfg.maxPinchDeltaPx) {
        state.disqualified = true;
      }
    }
  }
}

export function onMultiTouchStart(
  state: MultiFingerTapState,
  allTouches: TouchSample[],
  changedTouches: TouchSample[],
  nowMs: number,
  cfg: MultiFingerTapConfig = DEFAULT_MULTI_FINGER_TAP_CONFIG
): void {
  if (!state.active) {
    resetMultiFingerTapState(state);
    state.active = true;
    state.startTime = nowMs;
  } else if (state.hasLifted) {
    // 已有手指抬起後又補落下新指，不屬於同步輕點
    state.disqualified = true;
  } else if (nowMs - state.startTime > cfg.maxFingerJoinSpreadMs) {
    // 超過同步落地容許視窗（例如先單指按住拖曳再加第 2 指）
    state.disqualified = true;
  }

  for (const t of changedTouches) {
    if (!state.startPoints.has(t.id)) {
      state.startPoints.set(t.id, { x: t.x, y: t.y });
    }
  }

  const totalCount = Math.max(allTouches.length, state.startPoints.size);
  if (totalCount > state.maxTouchCount) {
    state.maxTouchCount = totalCount;
  }
  if (state.maxTouchCount > 3) {
    state.disqualified = true;
  }

  if (!state.pairIds && allTouches.length >= 2) {
    const a = allTouches[0];
    const b = allTouches[1];
    state.pairIds = [a.id, b.id];
    state.initialPairDist = Math.hypot(b.x - a.x, b.y - a.y);
  }
}

export function onMultiTouchMove(
  state: MultiFingerTapState,
  allTouches: TouchSample[],
  nowMs: number,
  cfg: MultiFingerTapConfig = DEFAULT_MULTI_FINGER_TAP_CONFIG
): void {
  if (!state.active || state.disqualified) return;
  if (nowMs - state.startTime > cfg.maxTapDurationMs) {
    state.disqualified = true;
    return;
  }
  checkTouchDisplacement(state, allTouches, cfg);
}

export function onMultiTouchEnd(
  state: MultiFingerTapState,
  remainingTouches: TouchSample[],
  changedTouches: TouchSample[],
  nowMs: number,
  cfg: MultiFingerTapConfig = DEFAULT_MULTI_FINGER_TAP_CONFIG
): MultiFingerTapAction {
  if (!state.active) return null;

  state.hasLifted = true;
  checkTouchDisplacement(state, changedTouches, cfg);

  if (remainingTouches.length > 0) {
    if (nowMs - state.startTime > cfg.maxTapDurationMs) {
      state.disqualified = true;
    }
    return null;
  }

  const duration = nowMs - state.startTime;
  const maxCount = state.maxTouchCount;
  const valid = !state.disqualified && duration <= cfg.maxTapDurationMs;
  resetMultiFingerTapState(state);

  if (!valid) return null;
  if (maxCount === 2) return 'UNDO';
  if (maxCount === 3) return 'REDO';
  return null;
}

export function onMultiTouchCancel(state: MultiFingerTapState): void {
  resetMultiFingerTapState(state);
}
