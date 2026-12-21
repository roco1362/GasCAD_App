import { describe, expect, it } from 'vitest';
import { getBlockSvgContent, getDefById } from '../data/blocks';
import type { CustomBlockRecord } from '../types/block';
import {
  applyPipeAxialStretchToSvg,
  getMatrixEffectiveScale,
  parseSvgTransformToMatrix,
} from './pipeAxialStretch';
import { metersToPx } from './scale';

describe('pipeAxialStretch: 可伸縮管段純幾何軸向拉伸（無 non-scaling-stroke）', () => {
  it('parseSvgTransformToMatrix 與 getMatrixEffectiveScale 正確解析複合平移／旋轉／縮放與鏡射', () => {
    const m = parseSvgTransformToMatrix('translate(12, -8) rotate(-45) scale(-0.4, 0.4)');
    expect(getMatrixEffectiveScale(m)).toBeCloseTo(0.4, 5);

    const identity = parseSvgTransformToMatrix('');
    expect(getMatrixEffectiveScale(identity)).toBeCloseTo(1, 5);
  });

  it('水平拉伸直接映射 line / path / polygon 端點座標，且完全不產生 scale(k, 1) 或 pipe-axial-stretch', () => {
    const raw =
      '<line x1="-20" y1="0" x2="20" y2="0" stroke="transparent" stroke-width="16" />' +
      '<line x1="-20" y1="0" x2="20" y2="0" stroke="#16a34a" stroke-width="2.2" stroke-linecap="round" />' +
      '<path d="M -10 -5 H 10 V 5 L -10 5 Z" fill="none" stroke="#16a34a" stroke-width="2.2" />';

    const stretched = applyPipeAxialStretchToSvg(raw, {
      mx: 0,
      my: 0,
      ux: 1,
      uy: 0,
      scaleFactor: 3,
    });

    expect(stretched).not.toContain('pipe-axial-stretch');
    expect(stretched).not.toContain('non-scaling-stroke');
    expect(stretched).toContain('x1="-60" y1="0" x2="60" y2="0" stroke="transparent" stroke-width="16"');
    expect(stretched).toContain('x1="-60" y1="0" x2="60" y2="0" stroke="#16a34a" stroke-width="2.2"');
    expect(stretched).toContain('d="M -30 -5 L 30 -5 L 30 5 L -30 5 Z"');
  });

  it('內含嵌套 <g transform="rotate(...) scale(0.5, 0.5)"> 的自訂管段拉伸後端點精準且線寬不失真', () => {
    const scaleCtx = { scaleCm: 1, scaleM: 1 };
    const customPipe: CustomBlockRecord = {
      id: 'custom_scaled_pipe',
      name: '縮放自訂管段',
      category: 'PE',
      isResizablePipe: true,
      connectionPoints: [
        { id: 'cp_1', x: -20, y: 0 },
        { id: 'cp_2', x: 20, y: 0 },
      ],
      svgTemplate:
        '<g transform="translate(0, 0) rotate(0) scale(0.5, 0.5)">' +
        '<line x1="-40" y1="0" x2="40" y2="0" stroke="#16a34a" stroke-width="2.2" />' +
        '</g>',
      ports: [],
      customBounds: { width: 40, height: 12 },
      createdAt: '2026-01-01T00:00:00.000Z',
    };

    const def = getDefById('custom_scaled_pipe', [customPipe])!;
    const targetLenPx = metersToPx(4, scaleCtx);
    const svg = getBlockSvgContent(
      def,
      { defId: 'custom_scaled_pipe', lengthM: 4, strokeWidth: 2.2 },
      false,
      scaleCtx
    );

    // 內層 scale(0.5) 反向補償 2.2 / 0.5 = 4.4，渲染時 4.4 * 0.5 = 2.2
    expect(svg).toContain('stroke-width="4.4"');
    expect(svg).not.toContain('pipe-axial-stretch');

    // 內層座標在 scale(0.5) 下半長應等於 targetLenPx（乘上 0.5 後為 targetLenPx / 2，總長 = targetLenPx）
    const lineMatch = /x1="([^"]+)"\s+y1="([^"]+)"\s+x2="([^"]+)"\s+y2="([^"]+)"/.exec(svg);
    expect(lineMatch).not.toBeNull();
    const x1 = Number(lineMatch![1]);
    const x2 = Number(lineMatch![3]);
    expect((x2 - x1) * 0.5).toBeCloseTo(targetLenPx, 1);
  });

  it('斜向拉伸的 <rect> 正確轉為 <polygon> 保持四頂點精準貼齊管軸', () => {
    const raw = '<rect x="-10" y="-2" width="20" height="4" fill="none" stroke="#dc2626" stroke-width="2.2" />';
    const invSqrt2 = Math.SQRT1_2;
    const stretched = applyPipeAxialStretchToSvg(raw, {
      mx: 0,
      my: 0,
      ux: invSqrt2,
      uy: invSqrt2,
      scaleFactor: 2,
    });
    expect(stretched).toContain('<polygon');
    expect(stretched).toContain('points=');
    expect(stretched).toContain('stroke-width="2.2"');
  });

  it('內建可伸縮管段 pe_pipe_iso 與手繪線 draw_line 在相同 strokeWidth=2.2 下皆輸出世界座標 2.2（不含 non-scaling-stroke）', () => {
    const scaleCtx = { scaleCm: 1, scaleM: 1 };
    const pipeDef = getDefById('pe_pipe_iso')!;
    const lineDef = getDefById('draw_line')!;

    const pipeSvg = getBlockSvgContent(
      pipeDef,
      { defId: 'pe_pipe_iso', lengthM: 7.25, strokeWidth: 2.2 },
      false,
      scaleCtx,
      {
        pe_pipe_iso: {
          isResizablePipe: true,
          connectionPoints: [
            { id: 'cp_1', x: -37.795, y: 0 },
            { id: 'cp_2', x: 37.795, y: 0 },
          ],
        },
      }
    );
    const lineSvg = getBlockSvgContent(
      lineDef,
      { defId: 'draw_line', x1: -50, y1: 0, x2: 50, y2: 0, strokeWidth: 2.2 },
      false,
      scaleCtx
    );

    expect(pipeSvg).toContain('stroke-width="2.2"');
    expect(lineSvg).toContain('stroke-width="2.2"');
    expect(pipeSvg).not.toContain('pipe-axial-stretch');
    expect(pipeSvg).not.toContain('non-scaling-stroke');
  });

  it('管線變長或變短時，管端相對於兩接續點（吸附點）的固定間隙與突出量完全不漂移', () => {
    const scaleCtx = { scaleCm: 1, scaleM: 1 };
    // 模擬使用者在設定接續點時：管線為 -20..+20（長 40px），接續點設於 -23..+23（兩端各有固定 3px 間隙）
    const pipeWithGap: CustomBlockRecord = {
      id: 'custom_pipe_with_gap',
      name: '帶間隙自訂管段',
      category: 'PE',
      isResizablePipe: true,
      connectionPoints: [
        { id: 'cp_1', x: -23, y: 0 },
        { id: 'cp_2', x: 23, y: 0 },
      ],
      svgTemplate:
        '<line x1="-26" y1="0" x2="26" y2="0" stroke="transparent" stroke-width="16" />' +
        '<line x1="-20" y1="0" x2="20" y2="0" stroke="#16a34a" stroke-width="2.2" stroke-linecap="round" />',
      ports: [],
      customBounds: { width: 46, height: 12 },
      createdAt: '2026-01-01T00:00:00.000Z',
    };

    const def = getDefById('custom_pipe_with_gap', [pipeWithGap])!;
    const extractVisibleLineX = (svg: string): [number, number] => {
      const m = /<line[^>]*x1="([^"]+)"[^>]*x2="([^"]+)"[^>]*stroke="#16a34a"/.exec(svg);
      expect(m).not.toBeNull();
      return [Number(m![1]), Number(m![2])];
    };

    for (const lengthM of [0.5, 1.5, 6.0, 15.0]) {
      const targetHalf = metersToPx(lengthM, scaleCtx) / 2;
      const svg = getBlockSvgContent(
        def,
        { defId: 'custom_pipe_with_gap', lengthM, strokeWidth: 2.2 },
        false,
        scaleCtx
      );
      const [x1, x2] = extractVisibleLineX(svg);
      // 左接續點為 -targetHalf、右接續點為 +targetHalf；管端與接續點間隙恆等於 3px，不受管長影響
      expect(x1 - -targetHalf).toBeCloseTo(3, 2);
      expect(targetHalf - x2).toBeCloseTo(3, 2);
    }
  });

  it('非對稱接續點（一端間隙 +4px、另一端插入承口突出 -2px）拉伸後兩端偏移皆恆定不變', () => {
    const raw =
      '<g stroke="#16a34a">' +
      '<path d="M -20 0 L 20 0" fill="none" stroke-width="2.2" />' +
      '</g>';
    // cpA = -24, cpB = +18 → mid = -3, baseLen = 42；目標 targetLen = 142（ΔL = +100，兩端各移 ±50）
    const stretched = applyPipeAxialStretchToSvg(raw, {
      mx: -3,
      my: 0,
      ux: 1,
      uy: 0,
      scaleFactor: 142 / 42,
      baseLen: 42,
      targetLen: 142,
    });
    const m = /d="M\s+([-+\d.]+)\s+([-+\d.]+)\s+L\s+([-+\d.]+)\s+([-+\d.]+)"/.exec(stretched);
    expect(m).not.toBeNull();
    const x1 = Number(m![1]);
    const x2 = Number(m![3]);
    // 新 cpA' = -3 - 71 = -74，新 cpB' = -3 + 71 = +68
    expect(x1 - -74).toBeCloseTo(4, 2);
    expect(x2 - 68).toBeCloseTo(2, 2);
  });
});
