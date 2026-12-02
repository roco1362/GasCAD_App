import { describe, expect, it } from 'vitest';
import type { LibraryBlockGroup } from '../types/block';
import type { CanvasElement } from '../types/element';
import { formatBomAsCsv, formatBomAsText, generateBomSummary } from './bom';
import { buildCustomBlockFromElements } from './customBlockBuilder';
import {
  createDefaultOutputConfig,
  filterElementsInOutputMask,
} from './outputComposer';

function makeEl(defId: string, patch: Partial<CanvasElement> = {}): CanvasElement {
  return {
    id: patch.id || `el_${Math.random().toString(36).slice(2, 8)}`,
    defId,
    x: patch.x ?? 0,
    y: patch.y ?? 0,
    angle: patch.angle ?? 0,
    flipX: false,
    flipY: false,
    locked: false,
    groupId: patch.groupId ?? null,
    material: patch.material ?? 'PE',
    diameter: patch.diameter ?? 'Ø25',
    lengthM: patch.lengthM ?? 2.0,
    omitDraw: false,
    customText: '',
    showLabel: false,
    labelAngle: 0,
    ...patch,
  };
}

describe('出圖區材料統計表 (BOM) 彙總引擎', () => {
  it('BOM 只計算全紅且已填寫編號的圖塊；藍／其他／多色與未填編號皆不計入', () => {
    const els: CanvasElement[] = [
      // 全紅且有編號的管線（M數）-> 計入 3.5M
      makeEl('pe_pipe_iso', { id: 'p1', partCode: 'P-PE25', lengthM: 3.5 }),
      // 藍色既設管線即使有編號也不計入 BOM
      makeEl('pe_existing_pipe', { id: 'p2', partCode: 'P-EX100', lengthM: 5.0 }),
      // 改成綠色的管線即使有編號也不計入 BOM
      makeEl('pe_pipe_iso', { id: 'p3', partCode: 'P-PE25', lengthM: 2.0, strokeColor: '#16a34a' }),
      // 全紅但沒有編號的管線 -> 不記錄 BOM（僅計入 unnumberedRedCount）
      makeEl('pe_pipe_iso', { id: 'p4', partCode: '', lengthM: 4.0 }),

      // 全紅且有編號的零件（個體）-> 計入 1 只
      makeEl('pe_ball_valve', { id: 'f1', partCode: 'F-BV25' }),
      // 全紅球塞閥改為藍色（既設）-> 不計入 BOM
      makeEl('pe_ball_valve', { id: 'f2', partCode: 'F-BV25', strokeColor: '#1d4ed8' }),
      // 多色圖塊（小閥箱原色含灰）即使有編號也非全紅 -> 不計入 BOM
      makeEl('valve_box_small', { id: 'f3', partCode: 'F-VB01' }),
      // 多色圖塊改成全紅且有編號 -> 計入 1 只
      makeEl('valve_box_small', { id: 'f4', partCode: 'F-VB01', strokeColor: '#dc2626' }),
      // 全紅但沒有編號的零件 -> 不記錄 BOM（計入 unnumberedRedCount）
      makeEl('pe_elbow_90', { id: 'f5', partCode: '' }),
    ];

    const summary = generateBomSummary(els);

    expect(summary.totalNewPipeM).toBeCloseTo(3.5, 2);
    expect(summary.totalExistingPipeM).toBe(0);
    expect(summary.totalFittingCount).toBe(2); // F-BV25 (1) + F-VB01 (1)
    expect(summary.unnumberedRedCount).toBe(2); // p4 + f5
    expect(summary.fittings.map((f) => `${f.partCode}:${f.count}`)).toEqual([
      'F-BV25:1',
      'F-VB01:1',
    ]);

    const txt = formatBomAsText('測試案件', summary);
    expect(txt).toContain('P-PE25');
    expect(txt).toContain('F-BV25');
    expect(txt).not.toContain('P-EX100');

    const csv = formatBomAsCsv(summary);
    expect(csv.startsWith('\uFEFF')).toBe(true);
    expect(csv).toContain('P-PE25');
    expect(csv).toContain('F-VB01');
  });

  it('以「編號」作為唯一累計鍵：同名稱不同編號不合併，同編號才累計；圖塊群只同步名稱', () => {
    const groups: LibraryBlockGroup[] = [
      {
        id: 'libgrp_elbow',
        category: 'PE',
        name: 'PE 電融彎頭',
        memberIds: ['pe_elbow_90', 'pe_elbow_45'],
        createdAt: '2026-01-01T00:00:00Z',
      },
    ];

    const els: CanvasElement[] = [
      // 同一個圖塊群裡的兩個不同規格與不同編號圖塊 -> 名稱皆為「PE 電融彎頭」，但編號不同故分開計算
      makeEl('pe_elbow_90', { id: 'e1', partCode: 'ELB-25', diameter: 'Ø25' }),
      makeEl('pe_elbow_90', { id: 'e2', partCode: 'ELB-25', diameter: 'Ø25' }),
      makeEl('pe_elbow_45', { id: 'e3', partCode: 'ELB-50', diameter: 'Ø50' }),
    ];

    const summary = generateBomSummary(els, [], { blockGroups: groups });
    expect(summary.fittings).toHaveLength(2);
    expect(summary.totalFittingCount).toBe(3);

    const row25 = summary.fittings.find((f) => f.partCode === 'ELB-25');
    const row50 = summary.fittings.find((f) => f.partCode === 'ELB-50');
    expect(row25?.name).toBe('PE 電融彎頭');
    expect(row25?.count).toBe(2);
    expect(row50?.name).toBe('PE 電融彎頭');
    expect(row50?.count).toBe(1);
  });

  it('自訂圖塊展開後的群組：僅當圖塊內所有線段皆為全紅且填寫編號才計入 BOM', () => {
    const scaleCtx = { scaleCm: 1, scaleM: 1 };
    const redLine1 = makeEl('draw_line', {
      id: 'dl1',
      x1: -20,
      y1: 0,
      x2: 20,
      y2: 0,
      strokeColor: '#dc2626',
    });
    const redLine2 = makeEl('draw_line', {
      id: 'dl2',
      x1: 0,
      y1: -20,
      x2: 0,
      y2: 20,
      strokeColor: '#dc2626',
    });
    const customRec = buildCustomBlockFromElements([redLine1, redLine2], 'PE', scaleCtx, [])!;
    customRec.name = '自訂十字接頭';

    // 實例 1：全紅 + 有編號 -> 計入 1 只
    const inst1A = makeEl('draw_line', {
      id: 'c1a',
      groupId: 'grp_1',
      sourceBlockId: customRec.id,
      sourceBlockName: customRec.name,
      partCode: 'CUST-01',
      strokeColor: '#dc2626',
    });
    const inst1B = makeEl('draw_line', {
      id: 'c1b',
      groupId: 'grp_1',
      sourceBlockId: customRec.id,
      sourceBlockName: customRec.name,
      partCode: 'CUST-01',
      strokeColor: '#dc2626',
    });

    // 實例 2：其中一條線為藍色（非全紅）-> 不計入
    const inst2A = makeEl('draw_line', {
      id: 'c2a',
      groupId: 'grp_2',
      sourceBlockId: customRec.id,
      sourceBlockName: customRec.name,
      partCode: 'CUST-01',
      strokeColor: '#dc2626',
    });
    const inst2B = makeEl('draw_line', {
      id: 'c2b',
      groupId: 'grp_2',
      sourceBlockId: customRec.id,
      sourceBlockName: customRec.name,
      partCode: 'CUST-01',
      strokeColor: '#1d4ed8',
    });

    const summary = generateBomSummary([inst1A, inst1B, inst2A, inst2B], [customRec]);
    expect(summary.totalFittingCount).toBe(1);
    expect(summary.fittings[0]?.partCode).toBe('CUST-01');
    expect(summary.fittings[0]?.name).toBe('自訂十字接頭');
  });

  it('只統計落在「出圖區主遮罩框內」的紅圖塊，超出遮罩框外的圖塊自動排除', () => {
    const config = createDefaultOutputConfig({
      templateId: 'frame_sinchung_std',
      paperSize: 'A4',
      artworkOffsetX: 0,
      artworkOffsetY: 0,
      artworkScale: 1,
    });
    const scaleCtx = { scaleCm: 1, scaleM: 1 };

    const insideEl = makeEl('pe_ball_valve', {
      id: 'in_1',
      x: 0,
      y: -50,
      partCode: 'F-IN',
    });
    // 放置在紙張遠遠外部（超出 A4 遮罩區）
    const outsideEl = makeEl('pe_ball_valve', {
      id: 'out_1',
      x: 1500,
      y: 1500,
      partCode: 'F-OUT',
    });

    const masked = filterElementsInOutputMask([insideEl, outsideEl], config, scaleCtx, []);
    const summary = generateBomSummary(masked);

    expect(masked.map((e) => e.id)).toEqual(['in_1']);
    expect(summary.totalFittingCount).toBe(1);
    expect(summary.fittings[0]?.partCode).toBe('F-IN');
  });
});
