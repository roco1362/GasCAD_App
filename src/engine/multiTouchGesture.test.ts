import { describe, expect, it } from 'vitest';
import {
  createMultiFingerTapState,
  disqualifyMultiFingerTap,
  onMultiTouchCancel,
  onMultiTouchEnd,
  onMultiTouchMove,
  onMultiTouchStart,
  shouldActivatePinchTransform,
} from './multiTouchGesture';

describe('多指同時輕點復原／重做手勢狀態機（防誤觸與雙指縮放隔離）', () => {
  it('2 指同時短時間原地輕點 -> 觸發 UNDO', () => {
    const st = createMultiFingerTapState();
    const f1 = { id: 1, x: 100, y: 200 };
    const f2 = { id: 2, x: 160, y: 205 };

    onMultiTouchStart(st, [f1], [f1], 1000);
    onMultiTouchStart(st, [f1, f2], [f2], 1020);
    onMultiTouchMove(st, [{ id: 1, x: 102, y: 201 }, { id: 2, x: 161, y: 204 }], 1060);

    expect(onMultiTouchEnd(st, [f2], [{ id: 1, x: 103, y: 201 }], 1110)).toBeNull();
    expect(onMultiTouchEnd(st, [], [{ id: 2, x: 162, y: 206 }], 1125)).toBe('UNDO');
  });

  it('3 指同時短時間原地輕點 -> 觸發 REDO', () => {
    const st = createMultiFingerTapState();
    const f1 = { id: 1, x: 100, y: 200 };
    const f2 = { id: 2, x: 160, y: 205 };
    const f3 = { id: 3, x: 220, y: 210 };

    onMultiTouchStart(st, [f1], [f1], 2000);
    onMultiTouchStart(st, [f1, f2], [f2], 2015);
    onMultiTouchStart(st, [f1, f2, f3], [f3], 2035);

    expect(onMultiTouchEnd(st, [f2, f3], [f1], 2120)).toBeNull();
    expect(onMultiTouchEnd(st, [f3], [f2], 2135)).toBeNull();
    expect(onMultiTouchEnd(st, [], [f3], 2150)).toBe('REDO');
  });

  it('單指輕點 1 下不會觸發任何 UNDO / REDO', () => {
    const st = createMultiFingerTapState();
    const f1 = { id: 1, x: 100, y: 200 };
    onMultiTouchStart(st, [f1], [f1], 3000);
    expect(onMultiTouchEnd(st, [], [f1], 3080)).toBeNull();
  });

  it('雙指縮放（Pinch-to-Zoom）或雙指平移畫布完全排除誤觸', () => {
    // 1. 雙指外撥縮放（每指位移不大但間距拉大 > 12px）
    const stZoom = createMultiFingerTapState();
    onMultiTouchStart(stZoom, [{ id: 1, x: 100, y: 200 }, { id: 2, x: 160, y: 200 }], [
      { id: 1, x: 100, y: 200 },
      { id: 2, x: 160, y: 200 },
    ], 4000);
    onMultiTouchMove(stZoom, [{ id: 1, x: 92, y: 200 }, { id: 2, x: 170, y: 200 }], 4080);
    expect(onMultiTouchEnd(stZoom, [], [{ id: 1, x: 92, y: 200 }, { id: 2, x: 170, y: 200 }], 4130)).toBeNull();

    // 2. 雙指同步平移（位移 > 16px）
    const stPan = createMultiFingerTapState();
    onMultiTouchStart(stPan, [{ id: 1, x: 100, y: 200 }, { id: 2, x: 160, y: 200 }], [
      { id: 1, x: 100, y: 200 },
      { id: 2, x: 160, y: 200 },
    ], 5000);
    onMultiTouchMove(stPan, [{ id: 1, x: 125, y: 200 }, { id: 2, x: 185, y: 200 }], 5090);
    expect(onMultiTouchEnd(stPan, [], [{ id: 1, x: 125, y: 200 }, { id: 2, x: 185, y: 200 }], 5140)).toBeNull();

    // 3. 外部 PINCH 標記作廢
    const stExt = createMultiFingerTapState();
    onMultiTouchStart(stExt, [{ id: 1, x: 100, y: 200 }, { id: 2, x: 160, y: 200 }], [
      { id: 1, x: 100, y: 200 },
      { id: 2, x: 160, y: 200 },
    ], 6000);
    disqualifyMultiFingerTap(stExt);
    expect(onMultiTouchEnd(stExt, [], [{ id: 1, x: 100, y: 200 }, { id: 2, x: 160, y: 200 }], 6090)).toBeNull();
  });

  it('長按超時、先單指按住再補第 2 指、4 指或 touchcancel 皆不誤觸', () => {
    // 1. 超過 320ms 長按
    const stLong = createMultiFingerTapState();
    const pair = [{ id: 1, x: 100, y: 200 }, { id: 2, x: 160, y: 200 }];
    onMultiTouchStart(stLong, pair, pair, 7000);
    expect(onMultiTouchEnd(stLong, [], pair, 7420)).toBeNull();

    // 2. 先單指按住超過 140ms 後才加入第 2 指
    const stLate = createMultiFingerTapState();
    onMultiTouchStart(stLate, [pair[0]], [pair[0]], 8000);
    onMultiTouchStart(stLate, pair, [pair[1]], 8200);
    expect(onMultiTouchEnd(stLate, [], pair, 8250)).toBeNull();

    // 3. 4 指同時輕點作廢
    const stFour = createMultiFingerTapState();
    const four = [
      { id: 1, x: 10, y: 10 },
      { id: 2, x: 40, y: 10 },
      { id: 3, x: 70, y: 10 },
      { id: 4, x: 100, y: 10 },
    ];
    onMultiTouchStart(stFour, four, four, 9000);
    expect(onMultiTouchEnd(stFour, [], four, 9100)).toBeNull();

    // 4. touchcancel 重置
    const stCancel = createMultiFingerTapState();
    onMultiTouchStart(stCancel, pair, pair, 10000);
    onMultiTouchCancel(stCancel);
    expect(onMultiTouchEnd(stCancel, [], pair, 10080)).toBeNull();
  });

  it('雙指縮放死區判斷正確保護微小抖動並即時放行真實縮放、平移與旋轉（8px 門檻）', () => {
    expect(shouldActivatePinchTransform(100, 103, { x: 50, y: 50 }, { x: 52, y: 51 }, 3)).toBe(false);
    expect(shouldActivatePinchTransform(100, 108, { x: 50, y: 50 }, { x: 50, y: 50 })).toBe(true);
    expect(shouldActivatePinchTransform(100, 100, { x: 50, y: 50 }, { x: 58, y: 50 })).toBe(true);
    expect(shouldActivatePinchTransform(100, 100, { x: 50, y: 50 }, { x: 50, y: 50 }, 9)).toBe(true);
  });
});
