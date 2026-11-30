import { describe, expect, it } from 'vitest';
import {
  findGridSnapPoint,
  getGridStepPx,
  resolveConstrainedGridPoint,
} from './gridSnap';

describe('網格點磁性吸附引擎', () => {
  const spacingCm = 1;
  const s = getGridStepPx(spacingCm);

  it('網格關閉時不觸發任何網格吸附', () => {
    const res = findGridSnapPoint(
      { x: s + 1, y: s - 1 },
      { showGrid: false, gridStyle: 'TRI_AXIS', gridSpacingCm: spacingCm, zoom: 1 }
    );
    expect(res).toBeNull();
  });

  it('三向格線與方格在吸附半徑內能精準吸附交點，超出半徑不吸附', () => {
    const snapped = findGridSnapPoint(
      { x: 2 * s + 4, y: -s - 3 },
      { showGrid: true, gridStyle: 'TRI_AXIS', gridSpacingCm: spacingCm, zoom: 1 }
    );
    expect(snapped).not.toBeNull();
    expect(snapped!.x).toBeCloseTo(2 * s, 4);
    expect(snapped!.y).toBeCloseTo(-s, 4);

    // 落在格子正中央（距離最近交點約 0.707*s > 14px）不應吸附
    const midCell = findGridSnapPoint(
      { x: 0.5 * s, y: 0.5 * s },
      { showGrid: true, gridStyle: 'SQUARE', gridSpacingCm: spacingCm, zoom: 1 }
    );
    expect(midCell).toBeNull();
  });

  it('點陣網格（DOTS）吸附至每格中央點位 (i+0.5)*s', () => {
    const snapped = findGridSnapPoint(
      { x: 1.5 * s + 2, y: 0.5 * s - 2 },
      { showGrid: true, gridStyle: 'DOTS', gridSpacingCm: spacingCm, zoom: 1 }
    );
    expect(snapped).not.toBeNull();
    expect(snapped!.x).toBeCloseTo(1.5 * s, 4);
    expect(snapped!.y).toBeCloseTo(0.5 * s, 4);
  });

  it('30° 等角網格（ISO_30）能精準吸附菱形頂點', () => {
    const isoW = s * Math.sqrt(3);
    const isoH = s;
    // 子晶格 A: (0.5 * isoW, 1 * isoH)
    const snapA = findGridSnapPoint(
      { x: 0.5 * isoW + 3, y: isoH - 2 },
      { showGrid: true, gridStyle: 'ISO_30', gridSpacingCm: spacingCm, zoom: 1 }
    );
    expect(snapA).not.toBeNull();
    expect(snapA!.x).toBeCloseTo(0.5 * isoW, 4);
    expect(snapA!.y).toBeCloseTo(isoH, 4);

    // 子晶格 B: (1 * isoW, 0.5 * isoH)
    const snapB = findGridSnapPoint(
      { x: isoW - 2, y: 0.5 * isoH + 2 },
      { showGrid: true, gridStyle: 'ISO_30', gridSpacingCm: spacingCm, zoom: 1 }
    );
    expect(snapB).not.toBeNull();
    expect(snapB!.x).toBeCloseTo(isoW, 4);
    expect(snapB!.y).toBeCloseTo(0.5 * isoH, 4);
  });

  it('結合三向角度鎖定畫線時，終點能同時維持精準 -45° / 0° / 90° 並吸附網格點', () => {
    const cfg = { showGrid: true, gridStyle: 'TRI_AXIS' as const, gridSpacingCm: spacingCm, zoom: 1 };

    // 水平向右約 2 格
    const horiz = resolveConstrainedGridPoint({ x: 0, y: 0 }, { x: 2 * s - 3, y: 4 }, true, cfg);
    expect(horiz.gridSnap).not.toBeNull();
    expect(horiz.x).toBeCloseTo(2 * s, 4);
    expect(horiz.y).toBeCloseTo(0, 4);

    // 右上 -45° 約 2 格
    const diag = resolveConstrainedGridPoint({ x: 0, y: 0 }, { x: 2 * s - 2, y: -2 * s + 3 }, true, cfg);
    expect(diag.gridSnap).not.toBeNull();
    expect(diag.x).toBeCloseTo(2 * s, 4);
    expect(diag.y).toBeCloseTo(-2 * s, 4);
  });
});
