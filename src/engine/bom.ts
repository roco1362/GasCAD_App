import { getDefById } from '../data/blocks';
import type { CustomBlockRecord } from '../types/block';
import type { CanvasElement } from '../types/element';

export interface BomPipeRow {
  key: string;
  material: string;
  diameter: string;
  isExisting: boolean;
  totalLengthM: number;
  segmentCount: number;
}

export interface BomFittingRow {
  key: string;
  name: string;
  material: string;
  diameter: string;
  count: number;
}

export interface BomSummary {
  pipes: BomPipeRow[];
  fittings: BomFittingRow[];
  totalNewPipeM: number;
  totalExistingPipeM: number;
  totalPipeM: number;
  totalFittingCount: number;
}

export function generateBomSummary(
  elements: CanvasElement[],
  customBlocks: CustomBlockRecord[] = []
): BomSummary {
  const pipeMap = new Map<string, BomPipeRow>();
  const fittingMap = new Map<string, BomFittingRow>();

  for (const el of elements) {
    const def = getDefById(el.defId, customBlocks);
    if (!def || def.isFrame || def.isDrawShape) continue;
    if (['building_line', 'ditch_line', 'spec_leader', 'gps_of_dp', 'compass_north'].includes(def.id)) {
      continue;
    }

    const material = (el.material || def.material || '').trim();
    const diameter = (el.diameter || def.diameter || '').trim();

    if (def.isScalablePipe) {
      const isExisting = def.id === 'pe_existing_pipe' || def.id === 'cip_main_pipe';
      const key = `${isExisting ? 'EXIST' : 'NEW'}|${material}|${diameter}`;
      const len = Math.max(0, Number(el.lengthM) || 0);
      const prev = pipeMap.get(key);
      if (prev) {
        prev.totalLengthM = Number((prev.totalLengthM + len).toFixed(3));
        prev.segmentCount += 1;
      } else {
        pipeMap.set(key, {
          key,
          material: material || '管線',
          diameter: diameter || '-',
          isExisting,
          totalLengthM: Number(len.toFixed(3)),
          segmentCount: 1,
        });
      }
    } else {
      const key = `${def.name}|${material}|${diameter}`;
      const prev = fittingMap.get(key);
      if (prev) {
        prev.count += 1;
      } else {
        fittingMap.set(key, {
          key,
          name: def.name,
          material: material || '-',
          diameter: diameter || '-',
          count: 1,
        });
      }
    }
  }

  const pipes = Array.from(pipeMap.values()).sort((a, b) => {
    if (a.isExisting !== b.isExisting) return a.isExisting ? 1 : -1;
    return `${a.material}${a.diameter}`.localeCompare(`${b.material}${b.diameter}`, 'zh-Hant');
  });

  const fittings = Array.from(fittingMap.values()).sort((a, b) =>
    a.name.localeCompare(b.name, 'zh-Hant')
  );

  const totalNewPipeM = Number(
    pipes
      .filter((p) => !p.isExisting)
      .reduce((acc, cur) => acc + cur.totalLengthM, 0)
      .toFixed(2)
  );
  const totalExistingPipeM = Number(
    pipes
      .filter((p) => p.isExisting)
      .reduce((acc, cur) => acc + cur.totalLengthM, 0)
      .toFixed(2)
  );

  return {
    pipes,
    fittings,
    totalNewPipeM,
    totalExistingPipeM,
    totalPipeM: Number((totalNewPipeM + totalExistingPipeM).toFixed(2)),
    totalFittingCount: fittings.reduce((acc, cur) => acc + cur.count, 0),
  };
}

export function formatBomAsText(projectName: string, summary: BomSummary): string {
  const lines: string[] = [
    `【瓦斯竣工圖材料統計表 (BOM)】`,
    `案件名稱：${projectName}`,
    `產生時間：${new Date().toLocaleString('zh-TW')}`,
    ``,
    `一、管線長度彙總`,
  ];

  if (summary.pipes.length === 0) {
    lines.push('  （無管線資料）');
  } else {
    for (const p of summary.pipes) {
      const tag = p.isExisting ? '[既設]' : '[新設]';
      lines.push(`  - ${tag} ${p.material} ${p.diameter}：${p.totalLengthM.toFixed(2)} M（${p.segmentCount} 段）`);
    }
    lines.push(`  ▶ 新設管合計：${summary.totalNewPipeM.toFixed(2)} M`);
    if (summary.totalExistingPipeM > 0) {
      lines.push(`  ▶ 既設管標示：${summary.totalExistingPipeM.toFixed(2)} M`);
    }
  }

  lines.push('', '二、管件 / 閥件數量統計');
  if (summary.fittings.length === 0) {
    lines.push('  （無管件資料）');
  } else {
    for (const f of summary.fittings) {
      const spec = [f.material !== '-' ? f.material : '', f.diameter !== '-' ? f.diameter : '']
        .filter(Boolean)
        .join(' ');
      lines.push(`  - ${f.name}${spec ? ` (${spec})` : ''} × ${f.count} 只`);
    }
    lines.push(`  ▶ 管件總計：${summary.totalFittingCount} 只`);
  }

  return lines.join('\n');
}

export function formatBomAsCsv(summary: BomSummary): string {
  const rows: string[][] = [['類別', '項目名稱', '材質', '管徑/規格', '數量/長度', '單位']];
  for (const p of summary.pipes) {
    rows.push([
      p.isExisting ? '既設管線' : '新設管線',
      `${p.material} 管`,
      p.material,
      p.diameter,
      p.totalLengthM.toFixed(2),
      'M',
    ]);
  }
  for (const f of summary.fittings) {
    rows.push(['管件/設備', f.name, f.material, f.diameter, String(f.count), '只']);
  }
  const csvBody = rows
    .map((r) => r.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(','))
    .join('\r\n');
  // 加上 UTF-8 BOM，讓 Windows Excel 直接開啟繁體中文不亂碼
  return `\uFEFF${csvBody}`;
}
