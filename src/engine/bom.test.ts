import { describe, expect, it } from 'vitest';
import { createDemoProjectPayload } from '../data/demoProjects';
import { formatBomAsCsv, formatBomAsText, generateBomSummary } from './bom';

describe('材料統計表 (BOM) 彙總引擎', () => {
  it('能正確區分新設/既設管線米數與各類管件數量', () => {
    const demo = createDemoProjectPayload({
      zone: '711區',
      date: '115.11.29',
      permitNo: 'U151060173',
      dispatchNo: '第D301020479號',
      jobNo: '工 - 15 540344-1',
      address: '西屯路二段103-12號',
      mainDia: 'Ø100',
      pipeLen: 4.0,
    });

    const summary = generateBomSummary(demo.elements);
    // 新設管：PE Ø25 4.0M + VI Ø50 0.8M + VI Ø25 0.55M = 5.35M
    expect(summary.totalNewPipeM).toBeCloseTo(5.35, 2);
    // 既設管：PE Ø100 3.0M
    expect(summary.totalExistingPipeM).toBeCloseTo(3.0, 2);
    // 管件：鞍型分歧 + 球塞閥 + 小閥箱 = 3 只（不包含建築線、水溝線、引線、OF/DP、指北針與圖框）
    expect(summary.totalFittingCount).toBe(3);

    const txt = formatBomAsText('測試案件', summary);
    expect(txt).toContain('測試案件');
    expect(txt).toContain('5.35 M');

    const csv = formatBomAsCsv(summary);
    expect(csv.startsWith('\uFEFF')).toBe(true);
    expect(csv).toContain('新設管線');
  });
});
