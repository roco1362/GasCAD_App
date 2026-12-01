import { describe, expect, it } from 'vitest';
import {
  computePinchViewport,
  worldToContainerPoint,
} from './viewport';

describe('雙指觸控縮放手勢 (computePinchViewport)', () => {
  it('2 指外撥（距離變大）會放大畫布，且雙指中點鎖定同一世界座標', () => {
    const anchorWorld = { x: 120, y: -80 };
    const next = computePinchViewport(1.0, 0, anchorWorld, 100, 180, 300, 260);
    expect(next.zoom).toBeCloseTo(1.8, 4);

    const mapped = worldToContainerPoint(anchorWorld.x, anchorWorld.y, {
      panX: next.panX,
      panY: next.panY,
      zoom: next.zoom,
      canvasAngle: 0,
    });
    expect(mapped.x).toBeCloseTo(300, 2);
    expect(mapped.y).toBeCloseTo(260, 2);
  });

  it('2 指往內（距離變小）會縮小畫布，且在畫布旋轉角度下仍精準鎖定中心', () => {
    const anchorWorld = { x: -60, y: 95 };
    const canvasAngle = 30;
    const next = computePinchViewport(1.2, canvasAngle, anchorWorld, 200, 100, 180, 320);
    expect(next.zoom).toBeCloseTo(0.6, 4);

    const mapped = worldToContainerPoint(anchorWorld.x, anchorWorld.y, {
      panX: next.panX,
      panY: next.panY,
      zoom: next.zoom,
      canvasAngle,
    });
    expect(mapped.x).toBeCloseTo(180, 2);
    expect(mapped.y).toBeCloseTo(320, 2);
  });

  it('縮放比例會安全限制在最小與最大範圍內', () => {
    const zoomedOut = computePinchViewport(0.2, 0, { x: 0, y: 0 }, 300, 10, 100, 100);
    expect(zoomedOut.zoom).toBe(0.05);

    const zoomedIn = computePinchViewport(5, 0, { x: 0, y: 0 }, 20, 500, 100, 100);
    expect(zoomedIn.zoom).toBe(20);
  });
});
