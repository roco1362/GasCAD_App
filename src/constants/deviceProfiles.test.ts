import { describe, expect, it } from 'vitest';
import { resolveCutCursorSnap } from '../engine/cutCursorSnap';
import { findGridSnapPoint, getGridStepPx } from '../engine/gridSnap';
import { findClosestEndpointSnapPair, findNearbyAndSnapNode } from '../engine/nodes';
import type { CanvasElement } from '../types/element';
import {
  DEFAULT_DESKTOP_SNAP_PROFILE,
  DEFAULT_MOBILE_SNAP_PROFILE,
  detectDeviceMode,
  resolveDeviceProfile,
} from './deviceProfiles';

const SCALE = { scaleCm: 1, scaleM: 1 };

function makeLine(id: string, x: number, y: number): CanvasElement {
  return {
    id,
    defId: 'draw_line',
    x,
    y,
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
    x1: -50,
    y1: 0,
    x2: 50,
    y2: 0,
  };
}

describe('雙端裝置純自動偵測與獨立參數分流引擎', () => {
  it('能準確區分 iPhone（含 iOS Chrome／Safari 直橫屏）、行動觸控與 Windows 電腦（含窄視窗）', () => {
    // iPhone Chrome 直屏
    expect(
      detectDeviceMode({
        userAgent:
          'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/129.0 Mobile/15E148 Safari/604.1',
        viewportWidth: 393,
        pointerCoarse: true,
        pointerFine: false,
        maxTouchPoints: 5,
      })
    ).toBe('mobile');

    // iPhone Safari 橫屏（寬度 >= 768px 仍須維持 mobile 底部 Dock）
    expect(
      detectDeviceMode({
        userAgent:
          'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
        viewportWidth: 932,
        pointerCoarse: true,
        pointerFine: false,
        maxTouchPoints: 5,
      })
    ).toBe('mobile');

    // Android 窄螢幕手機
    expect(
      detectDeviceMode({
        userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/128.0 Mobile Safari/537.36',
        viewportWidth: 412,
        pointerCoarse: true,
        pointerFine: false,
        maxTouchPoints: 5,
      })
    ).toBe('mobile');

    // Windows 桌面寬螢幕
    expect(
      detectDeviceMode({
        userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/129.0.0.0 Safari/537.36',
        viewportWidth: 1920,
        pointerCoarse: false,
        pointerFine: true,
        maxTouchPoints: 0,
      })
    ).toBe('desktop');

    // Windows 桌面窄視窗半屏（pointer: fine、無觸控 → 仍穩定維持 desktop 右側欄）
    expect(
      detectDeviceMode({
        userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/129.0.0.0 Safari/537.36',
        viewportWidth: 640,
        pointerCoarse: false,
        pointerFine: true,
        maxTouchPoints: 0,
      })
    ).toBe('desktop');

    // 大螢幕平板（寬度 >= 768px 且非 iPhone → 依規格維持 desktop 寬螢幕佈局）
    expect(
      detectDeviceMode({
        userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Safari/605.1.15',
        viewportWidth: 1024,
        pointerCoarse: true,
        pointerFine: false,
        maxTouchPoints: 5,
      })
    ).toBe('desktop');
  });

  it('雙端佈局設定與磁吸半徑徹底獨立：手機為底部 Dock＋寬鬆觸控半徑，電腦為右側面板＋精準滑鼠半徑', () => {
    const mobile = resolveDeviceProfile('mobile');
    const desktop = resolveDeviceProfile('desktop');

    expect(mobile.layout.libraryPlacement).toBe('bottom-dock');
    expect(mobile.layout.defaultDrawToolbarPinned).toBe(false);
    expect(mobile.layout.enableHoverTooltips).toBe(false);
    expect(mobile.layout.showKeyboardHints).toBe(false);
    expect(mobile.layout.useSafeAreaBottom).toBe(true);

    expect(desktop.layout.libraryPlacement).toBe('right-panel');
    expect(desktop.layout.defaultDrawToolbarPinned).toBe(true);
    expect(desktop.layout.enableHoverTooltips).toBe(true);
    expect(desktop.layout.showKeyboardHints).toBe(true);
    expect(desktop.layout.useSafeAreaBottom).toBe(false);

    // 手機 18~22px vs 電腦 8~10px
    expect(DEFAULT_MOBILE_SNAP_PROFILE.nodeSnapRadiusPx).toBeGreaterThanOrEqual(18);
    expect(DEFAULT_MOBILE_SNAP_PROFILE.objectPairSnapRadiusPx).toBeLessThanOrEqual(24);
    expect(DEFAULT_DESKTOP_SNAP_PROFILE.nodeSnapRadiusPx).toBeGreaterThanOrEqual(8);
    expect(DEFAULT_DESKTOP_SNAP_PROFILE.objectPairSnapRadiusPx).toBeLessThanOrEqual(10);

    // 單獨微調手機端不影響電腦端預設與解析結果
    const tunedMobile = resolveDeviceProfile('mobile', { nodeSnapRadiusPx: 26, gridSnapRadiusPx: 24 });
    const untouchedDesktop = resolveDeviceProfile('desktop');
    expect(tunedMobile.snap.nodeSnapRadiusPx).toBe(26);
    expect(tunedMobile.snap.gridSnapRadiusPx).toBe(24);
    expect(untouchedDesktop.snap.nodeSnapRadiusPx).toBe(DEFAULT_DESKTOP_SNAP_PROFILE.nodeSnapRadiusPx);
    expect(untouchedDesktop.snap.gridSnapRadiusPx).toBe(DEFAULT_DESKTOP_SNAP_PROFILE.gridSnapRadiusPx);
  });

  it('繪圖節點、物件配對、背景網點與切割工具游標皆實際套用對應裝置磁吸半徑（15px 處手機吸住、電腦不干擾）', () => {
    const mobile = resolveDeviceProfile('mobile');
    const desktop = resolveDeviceProfile('desktop');
    const line = makeLine('l1', 100, 100); // 右端點位於 (150, 100)
    const probeAt15px = { x: 165, y: 100 }; // 距離端點 15px

    // 1. 一般節點磁吸
    const mNode = findNearbyAndSnapNode(probeAt15px, [line], 1, true, SCALE, [], new Set(), {}, {
      snapRadiusPx: mobile.snap.nodeSnapRadiusPx,
      showRadiusPx: mobile.snap.nearbyShowRadiusPx,
    });
    const dNode = findNearbyAndSnapNode(probeAt15px, [line], 1, true, SCALE, [], new Set(), {}, {
      snapRadiusPx: desktop.snap.nodeSnapRadiusPx,
      showRadiusPx: desktop.snap.nearbyShowRadiusPx,
    });
    expect(mNode.snap).not.toBeNull();
    expect(dNode.snap).toBeNull();

    // 2. 物件拖曳兩端點結合磁吸（左端點距離右端點 15px）
    const movingLine = makeLine('l2', 215, 100); // 左端點位於 (165, 100)
    const mPair = findClosestEndpointSnapPair([movingLine], [line, movingLine], 1, true, SCALE, [], {}, {
      snapRadiusPx: mobile.snap.objectPairSnapRadiusPx,
      showRadiusPx: mobile.snap.nearbyShowRadiusPx,
    });
    const dPair = findClosestEndpointSnapPair([movingLine], [line, movingLine], 1, true, SCALE, [], {}, {
      snapRadiusPx: desktop.snap.objectPairSnapRadiusPx,
      showRadiusPx: desktop.snap.nearbyShowRadiusPx,
    });
    expect(mPair.targetNode).not.toBeNull();
    expect(dPair.targetNode).toBeNull();

    // 3. 背景網點磁吸（距離格點 12px）
    const step = getGridStepPx(1); // ~37.8px (0.45*s ≈ 17px)
    const gridProbe = { x: step * 4 + 12, y: step * 4 };
    const mGrid = findGridSnapPoint(gridProbe, {
      showGrid: true,
      gridStyle: 'SQUARE',
      gridSpacingCm: 1,
      zoom: 1,
      snapRadiusPx: mobile.snap.gridSnapRadiusPx,
    });
    const dGrid = findGridSnapPoint(gridProbe, {
      showGrid: true,
      gridStyle: 'SQUARE',
      gridSpacingCm: 1,
      zoom: 1,
      snapRadiusPx: desktop.snap.gridSnapRadiusPx,
    });
    expect(mGrid).not.toBeNull();
    expect(dGrid).toBeNull();

    // 4. 拉線切割工具游標磁吸（15px 處手機吸住端點、電腦不吸住）
    const baseGridOff = { showGrid: false, gridStyle: 'SQUARE' as const, gridSpacingCm: 1, zoom: 1 };
    const mCut = resolveCutCursorSnap(probeAt15px, [line], {
      zoom: 1,
      snapEnabled: true,
      scaleCtx: SCALE,
      gridCfg: baseGridOff,
      snapProfile: mobile.snap,
    });
    const dCut = resolveCutCursorSnap(probeAt15px, [line], {
      zoom: 1,
      snapEnabled: true,
      scaleCtx: SCALE,
      gridCfg: baseGridOff,
      snapProfile: desktop.snap,
    });
    expect(mCut.snapped).toBe(true);
    expect(mCut.kind).toBe('endpoint');
    expect(dCut.snapped).toBe(false);
  });
});
