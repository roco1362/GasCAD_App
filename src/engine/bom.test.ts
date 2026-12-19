import { describe, expect, it } from 'vitest';
import type { LibraryBlockGroup } from '../types/block';
import type { CanvasElement } from '../types/element';
import { formatBomAsCsv, formatBomAsText, generateBomSummary, resolveBomPipeLengthM } from './bom';
import { buildCustomBlockFromElements } from './customBlockBuilder';
import {
  extractPipeLengthTokenFromLabel,
  formatPipeLabelText,
  getElementLabelText,
  parsePipeLengthFromLabel,
} from './geometry';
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
  it('BOM 唯一依據為「集齊全部 6 項屬性」（不限顏色），未集齊者視為既設不計入；管線強制以標示文字長度計量', () => {
    const els: CanvasElement[] = [
      // 集齊 6 項屬性的管線（畫布長 9.5M，但標示文字為 PE Ø25-3.5 -> 強制計入 3.5M）
      makeEl('pe_pipe_iso', {
        id: 'p1',
        partCode: 'P-PE25',
        lengthM: 9.5,
        customText: 'PE Ø25-3.5',
        pipeLabelLength: '3.5',
      }),
      // 缺少後 6 碼（未集齊 6 屬性）-> 視為既設，不計入 BOM
      makeEl('pe_existing_pipe', {
        id: 'p2',
        partCodePrefix: 'G01',
        partCodeSuffix: '',
        lengthM: 5.0,
        customText: 'PE Ø100-5.0',
      }),
      // 綠色但完整集齊 6 項屬性的管線 -> 依純 6 屬性規則計入 2.0M
      makeEl('pe_pipe_iso', {
        id: 'p3',
        partCode: 'P-PE25',
        lengthM: 2.0,
        customText: 'PE Ø25-2.0',
        strokeColor: '#16a34a',
      }),
      // 未填物料編號的管線 -> 視為既設，不計入 BOM
      makeEl('pe_pipe_iso', { id: 'p4', partCode: '', lengthM: 4.0, customText: 'PE Ø25-4.0' }),

      // 集齊 6 項屬性的零件（個體）-> 計入 1 只
      makeEl('pe_ball_valve', { id: 'f1', partCode: 'F-BV25' }),
      // 藍色但同樣集齊 6 項屬性 -> 依純 6 屬性規則計入 1 只
      makeEl('pe_ball_valve', { id: 'f2', partCode: 'F-BV25', strokeColor: '#1d4ed8' }),
      // 多色圖塊（小閥箱原色含灰）集齊 6 項屬性 -> 計入 1 只
      makeEl('valve_box_small', { id: 'f3', partCode: 'F-VB01' }),
      // 缺少規格（diameter=''）-> 視為既設，不計入 BOM
      makeEl('valve_box_small', { id: 'f4', partCode: 'F-VB01', diameter: '' }),
      // 未填物料編號的零件 -> 視為既設，不計入 BOM
      makeEl('pe_elbow_90', { id: 'f5', partCode: '' }),
    ];

    const summary = generateBomSummary(els);

    expect(summary.totalNewPipeM).toBeCloseTo(5.5, 2); // 3.5 + 2.0
    expect(summary.totalExistingPipeM).toBe(0);
    expect(summary.totalFittingCount).toBe(3); // F-BV25 (2) + F-VB01 (1)
    expect(summary.unnumberedRedCount).toBe(0);
    expect(summary.unlabeledPipeCount).toBe(0);
    expect(summary.fittings.map((f) => `${f.partCode}:${f.count}`)).toEqual([
      'F-BV25:2',
      'F-VB01:1',
    ]);

    const txt = formatBomAsText('測試案件', summary);
    expect(txt).toContain('P-PE25');
    expect(txt).toContain('F-BV25');
    expect(txt).not.toContain('G01');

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

  it('自訂圖塊展開後的群組：唯一依據為是否集齊 6 項屬性（不限顏色），未集齊視為既設不計入 BOM', () => {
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

    // 實例 1：集齊全部 6 項屬性（含藍色線段也不影響）-> 計入 1 只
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
      strokeColor: '#1d4ed8',
    });

    // 實例 2：未填完整物料編號（缺後6碼）-> 視為既設，不計入
    const inst2A = makeEl('draw_line', {
      id: 'c2a',
      groupId: 'grp_2',
      sourceBlockId: customRec.id,
      sourceBlockName: customRec.name,
      partCodePrefix: 'A01',
      partCodeSuffix: '',
      strokeColor: '#dc2626',
    });
    const inst2B = makeEl('draw_line', {
      id: 'c2b',
      groupId: 'grp_2',
      sourceBlockId: customRec.id,
      sourceBlockName: customRec.name,
      partCodePrefix: 'A01',
      partCodeSuffix: '',
      strokeColor: '#dc2626',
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

  it('線型圖塊標示文字嚴格組合為 `[分類/材質] Ø[尺寸]-[長度]`（不附加 M），BOM 強制抓取長度數值並排除畫布線長', () => {
    // 1. 精確格式組合（自動避免 ØØ 重複且不顯示尾碼 M）
    expect(formatPipeLabelText('PE', 'Ø25', '3.0')).toBe('PE Ø25-3.0');
    expect(formatPipeLabelText('PE', '25', '3.0')).toBe('PE Ø25-3.0');
    expect(formatPipeLabelText('GIP', 'Ø50', '12.5')).toBe('GIP Ø50-12.5');

    // 2. 連字號後方長度解析（含材質內建連字號與尾端單位容錯）
    expect(parsePipeLengthFromLabel('PE Ø25-3.0')).toBeCloseTo(3.0, 4);
    expect(extractPipeLengthTokenFromLabel('PE Ø25-3.0')).toBe('3.0');
    expect(parsePipeLengthFromLabel('PE-HD Ø25-4.25')).toBeCloseTo(4.25, 4);
    expect(parsePipeLengthFromLabel('PE Ø25-6.5M')).toBeCloseTo(6.5, 4);
    expect(parsePipeLengthFromLabel('PE Ø25')).toBeNull();
    expect(parsePipeLengthFromLabel('')).toBeNull();

    // 3. getElementLabelText 自動依 pipeLabelLength 組合，絕不帶出畫布繪製長度 lengthM
    const pipeWithLen = makeEl('pe_pipe_iso', {
      material: 'PE',
      diameter: 'Ø25',
      lengthM: 8.8,
      pipeLabelLength: '3.0',
      customText: '',
    });
    expect(
      getElementLabelText(pipeWithLen, {
        id: 'pe_pipe_iso',
        name: 'PE 斜向直管',
        category: 'PE',
        material: 'PE',
        diameter: 'Ø25',
        isScalablePipe: true,
      })
    ).toBe('PE Ø25-3.0');

    // 4. BOM 強制鎖定文字計量：畫布 lengthM 設為 99.0 也不得計入
    const els: CanvasElement[] = [
      // 有標示文字 `PE Ø25-3.0`（畫布長 99.0 必須被忽略 -> 計 3.0M）
      makeEl('pe_pipe_iso', {
        id: 'pipe_a',
        partCode: 'A010-00025',
        diameter: 'Ø25',
        lengthM: 99.0,
        customText: 'PE Ø25-3.0',
        pipeLabelLength: '3.0',
      }),
      // 僅填屬性面板長度欄位 `pipeLabelLength: '4.5'`（畫布長 12.0 被忽略 -> 計 4.5M）
      makeEl('pe_pipe_vert', {
        id: 'pipe_b',
        partCode: 'A010-00025',
        diameter: 'Ø25',
        lengthM: 12.0,
        customText: '',
        pipeLabelLength: '4.5',
      }),
      // 未填標示文字且未填長度欄位（畫布長 7.5 強制排除 -> 計 0M，且計入 unlabeledPipeCount）
      makeEl('pe_pipe_iso', {
        id: 'pipe_c',
        partCode: 'A010-00025',
        diameter: 'Ø25',
        lengthM: 7.5,
        customText: '',
      }),
    ];

    expect(resolveBomPipeLengthM(els[0])).toEqual({ lengthM: 3.0, hasDeclaredLength: true });
    expect(resolveBomPipeLengthM(els[1])).toEqual({ lengthM: 4.5, hasDeclaredLength: true });
    expect(resolveBomPipeLengthM(els[2])).toEqual({ lengthM: 0, hasDeclaredLength: false });

    const summary = generateBomSummary(els);
    expect(summary.totalNewPipeM).toBeCloseTo(7.5, 2); // 3.0 + 4.5 + 0.0
    expect(summary.unlabeledPipeCount).toBe(1);
    expect(summary.pipes[0]?.segmentCount).toBe(3);
    expect(formatBomAsText('測試', summary)).toContain('尚未填入標示長度');
  });
});
