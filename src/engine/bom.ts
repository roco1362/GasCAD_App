import { LIBRARY_CATEGORIES } from '../constants/categories';
import { getBlockSvgContent, getDefById } from '../data/blocks';
import type {
  BlockAttributesConfig,
  CustomBlockRecord,
  CustomLibraryCategory,
  LibraryBlockGroup,
} from '../types/block';
import type { CanvasElement } from '../types/element';
import { extractVisibleSvgColors, getColorRoleFromColors } from './elementColor';

export interface BomPipeRow {
  key: string;
  name: string;
  partCode: string;
  category: string;
  material: string;
  diameter: string;
  isExisting: boolean;
  totalLengthM: number;
  segmentCount: number;
}

export interface BomFittingRow {
  key: string;
  name: string;
  partCode: string;
  category: string;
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
  /** 遮罩內符合全紅但尚未填寫「編號」的圖塊數量（不記錄於 BOM） */
  unnumberedRedCount: number;
}

export interface BomResolveOptions {
  blockGroups?: LibraryBlockGroup[];
  blockMetadata?: Record<string, BlockAttributesConfig>;
  customCategories?: CustomLibraryCategory[];
}

const EXCLUDED_ANNOTATION_IDS = new Set([
  'building_line',
  'ditch_line',
  'spec_leader',
  'gps_of_dp',
  'compass_north',
]);

export function resolveCategoryDisplayName(
  categoryId: string | undefined,
  customCategories: CustomLibraryCategory[] = []
): string {
  const id = (categoryId || '').trim();
  if (!id || id === '_DRAW_') return '';
  const builtin = LIBRARY_CATEGORIES.find((c) => c.id === id);
  if (builtin) return builtin.shortLabel;
  const custom = customCategories.find((c) => c.id === id);
  if (custom) return custom.name;
  return id;
}

function resolveGroupSharedNameForBlock(
  defId: string,
  customBlocks: CustomBlockRecord[],
  blockGroups: LibraryBlockGroup[],
  blockMetadata: Record<string, BlockAttributesConfig>
): string | null {
  const grp = blockGroups.find((g) => g.memberIds.includes(defId));
  if (!grp) return null;
  if (grp.name?.trim()) return grp.name.trim();
  const coverId = grp.memberIds[0];
  if (!coverId) return null;
  if (blockMetadata[coverId]?.name?.trim()) return blockMetadata[coverId]!.name!.trim();
  return getDefById(coverId, customBlocks)?.name || null;
}

function addPipeLength(
  pipeMap: Map<string, BomPipeRow>,
  params: {
    name: string;
    partCode: string;
    category: string;
    material: string;
    diameter: string;
    lengthM: number;
  }
): void {
  const { name, partCode, category, material, diameter, lengthM } = params;
  // 編號一樣才是同一種管材，才可累計 M 數
  const key = partCode;
  const len = Math.max(0, Number(lengthM) || 0);
  const prev = pipeMap.get(key);
  if (prev) {
    prev.totalLengthM = Number((prev.totalLengthM + len).toFixed(3));
    prev.segmentCount += 1;
  } else {
    pipeMap.set(key, {
      key,
      name: name || (material ? `${material} 管` : '管線'),
      partCode,
      category,
      material: material || '-',
      diameter: diameter || '-',
      isExisting: false,
      totalLengthM: Number(len.toFixed(3)),
      segmentCount: 1,
    });
  }
}

function addFittingCount(
  fittingMap: Map<string, BomFittingRow>,
  params: {
    name: string;
    partCode: string;
    category: string;
    material: string;
    diameter: string;
  }
): void {
  const { name, partCode, category, material, diameter } = params;
  // 編號一樣才是同一個零件，才可累計數量
  const key = partCode;
  const prev = fittingMap.get(key);
  if (prev) {
    prev.count += 1;
  } else {
    fittingMap.set(key, {
      key,
      name,
      partCode,
      category,
      material: material || '-',
      diameter: diameter || '-',
      count: 1,
    });
  }
}

/**
 * 計算材料統計表 (BOM)：
 * 1. 只計算圖塊內物件為「全紅（新設）」的圖塊；藍（既設）與其他／多色圖塊全部不算
 * 2. 沒有填寫「編號」的紅圖塊不記錄 BOM
 * 3. 編號一樣才視為同一個零件／管材並進行累計
 * 4. 圖塊群只同步名稱，各圖塊的編號／規格／計量方式獨立判定
 * （呼叫端應傳入「出圖區遮罩範圍內」的圖塊集合）
 */
export function generateBomSummary(
  elements: CanvasElement[],
  customBlocks: CustomBlockRecord[] = [],
  options: BomResolveOptions = {}
): BomSummary {
  const blockGroups = options.blockGroups || [];
  const blockMetadata = options.blockMetadata || {};
  const customCategories = options.customCategories || [];

  const pipeMap = new Map<string, BomPipeRow>();
  const fittingMap = new Map<string, BomFittingRow>();
  const customBlockInstances = new Map<
    string,
    { blockId: string; fallbackName: string; members: CanvasElement[] }
  >();
  let unnumberedRedCount = 0;

  for (const el of elements) {
    const def = getDefById(el.defId, customBlocks);
    if (!def || def.isFrame) continue;

    // 收集由自訂圖塊展開置入的畫布群組／單件實例，於下方統一檢驗該圖塊內所有物件是否「全紅」
    if (el.sourceBlockId) {
      const instanceKey = el.groupId
        ? `grp:${el.groupId}|blk:${el.sourceBlockId}`
        : `single:${el.id}`;
      const bucket = customBlockInstances.get(instanceKey);
      if (bucket) {
        bucket.members.push(el);
      } else {
        customBlockInstances.set(instanceKey, {
          blockId: el.sourceBlockId,
          fallbackName: el.blockName || el.sourceBlockName || '自訂圖塊',
          members: [el],
        });
      }
    }

    if (def.isDrawShape) continue;
    if (EXCLUDED_ANNOTATION_IDS.has(def.id)) continue;

    const svg = getBlockSvgContent(def, el, false);
    const role = getColorRoleFromColors(extractVisibleSvgColors(svg));
    // BOM 只算全紅圖塊，其餘顏色（藍／其他／多色）一律不算
    if (role !== 'NEW') continue;

    const meta = blockMetadata[def.id];
    const partCode = (el.partCode ?? meta?.partCode ?? def.partCode ?? '').trim();
    // 沒有編號的紅圖塊不記錄 BOM
    if (!partCode) {
      unnumberedRedCount += 1;
      continue;
    }

    const groupSharedName = resolveGroupSharedNameForBlock(
      def.id,
      customBlocks,
      blockGroups,
      blockMetadata
    );
    const resolvedName =
      (el.blockName || '').trim() ||
      groupSharedName ||
      (meta?.name || '').trim() ||
      def.name;
    const rawCat = el.blockCategory || meta?.category || (def.category !== '_DRAW_' ? def.category : '');
    const category = resolveCategoryDisplayName(rawCat, customCategories);
    const material = (el.material || meta?.material || def.material || '').trim();
    const diameter = (el.diameter || meta?.spec || def.diameter || '').trim();
    const measureMode =
      el.measureMode || meta?.measureMode || def.measureMode || (def.isScalablePipe ? 'METER' : 'UNIT');

    if (measureMode === 'METER') {
      addPipeLength(pipeMap, {
        name: resolvedName,
        partCode,
        category,
        material,
        diameter,
        lengthM: Number(el.lengthM) || 0,
      });
    } else {
      addFittingCount(fittingMap, {
        name: resolvedName,
        partCode,
        category,
        material,
        diameter,
      });
    }
  }

  // 統計由手繪／基礎圖形組成的自訂圖塊實例：
  // 僅當圖塊內所有物件皆為全紅且具備編號時才計入 BOM
  for (const instance of customBlockInstances.values()) {
    const allDrawShapes = instance.members.every((m) => {
      const mDef = getDefById(m.defId, customBlocks);
      return Boolean(mDef?.isDrawShape);
    });
    if (!allDrawShapes) continue;

    const allColors: string[] = [];
    for (const member of instance.members) {
      const mDef = getDefById(member.defId, customBlocks);
      if (!mDef) continue;
      const svg = getBlockSvgContent(mDef, member, false);
      allColors.push(...extractVisibleSvgColors(svg));
    }

    if (getColorRoleFromColors(allColors) !== 'NEW') continue;

    const lead = instance.members[0];
    const latestDef = getDefById(instance.blockId, customBlocks);
    const meta = blockMetadata[instance.blockId];
    const partCode = (lead.partCode ?? meta?.partCode ?? latestDef?.partCode ?? '').trim();
    if (!partCode) {
      unnumberedRedCount += 1;
      continue;
    }

    const groupSharedName = resolveGroupSharedNameForBlock(
      instance.blockId,
      customBlocks,
      blockGroups,
      blockMetadata
    );
    const blockName =
      (lead.blockName || '').trim() ||
      groupSharedName ||
      (meta?.name || '').trim() ||
      latestDef?.name ||
      instance.fallbackName;
    const rawCat =
      lead.blockCategory ||
      meta?.category ||
      (latestDef?.category && latestDef.category !== '_DRAW_' ? latestDef.category : '');
    const category = resolveCategoryDisplayName(rawCat, customCategories);
    const material = (lead.material || meta?.material || latestDef?.material || '').trim();
    const diameter = (lead.diameter || meta?.spec || latestDef?.diameter || '').trim();
    const measureMode =
      lead.measureMode || meta?.measureMode || latestDef?.measureMode || 'UNIT';

    if (measureMode === 'METER') {
      addPipeLength(pipeMap, {
        name: blockName,
        partCode,
        category,
        material,
        diameter,
        lengthM: Number(lead.lengthM) || 0,
      });
    } else {
      addFittingCount(fittingMap, {
        name: blockName,
        partCode,
        category,
        material,
        diameter,
      });
    }
  }

  const pipes = Array.from(pipeMap.values()).sort((a, b) =>
    `${a.partCode}${a.name}`.localeCompare(`${b.partCode}${b.name}`, 'zh-Hant')
  );

  const fittings = Array.from(fittingMap.values()).sort((a, b) =>
    `${a.partCode}${a.name}`.localeCompare(`${b.partCode}${b.name}`, 'zh-Hant')
  );

  const totalNewPipeM = Number(
    pipes.reduce((acc, cur) => acc + cur.totalLengthM, 0).toFixed(2)
  );

  return {
    pipes,
    fittings,
    totalNewPipeM,
    totalExistingPipeM: 0,
    totalPipeM: totalNewPipeM,
    totalFittingCount: fittings.reduce((acc, cur) => acc + cur.count, 0),
    unnumberedRedCount,
  };
}

export function formatBomAsText(projectName: string, summary: BomSummary): string {
  const lines: string[] = [
    `【瓦斯竣工圖材料統計表 (BOM)】`,
    `案件名稱：${projectName}`,
    `產生時間：${new Date().toLocaleString('zh-TW')}`,
    `統計範圍：僅計出圖區遮罩內之全紅且已填物料編號圖塊（同物料編號累計）`,
    ``,
    `一、管線長度彙總（M）`,
  ];

  if (summary.pipes.length === 0) {
    lines.push('  （無符合條件之管線資料）');
  } else {
    for (const p of summary.pipes) {
      const spec = [p.material !== '-' ? p.material : '', p.diameter !== '-' ? p.diameter : '']
        .filter(Boolean)
        .join(' ');
      const cat = p.category ? `<${p.category}> ` : '';
      lines.push(
        `  - [${p.partCode}] ${cat}${p.name}${spec ? ` (${spec})` : ''}：${p.totalLengthM.toFixed(2)} M（${p.segmentCount} 段）`
      );
    }
    lines.push(`  ▶ 新設管合計：${summary.totalNewPipeM.toFixed(2)} M`);
  }

  lines.push('', '二、零件數量統計（只）');
  if (summary.fittings.length === 0) {
    lines.push('  （無符合條件之零件資料）');
  } else {
    for (const f of summary.fittings) {
      const spec = [f.material !== '-' ? f.material : '', f.diameter !== '-' ? f.diameter : '']
        .filter(Boolean)
        .join(' ');
      const cat = f.category ? `<${f.category}> ` : '';
      lines.push(`  - [${f.partCode}] ${cat}${f.name}${spec ? ` (${spec})` : ''} × ${f.count} 只`);
    }
    lines.push(`  ▶ 零件總計：${summary.totalFittingCount} 只`);
  }

  return lines.join('\n');
}

export function formatBomAsCsv(summary: BomSummary): string {
  const rows: string[][] = [['計量', '物料編號', '分類', '名稱', '規格', '數量/長度', '單位']];
  for (const p of summary.pipes) {
    const spec = [p.material !== '-' ? p.material : '', p.diameter !== '-' ? p.diameter : '']
      .filter(Boolean)
      .join(' ') || '-';
    rows.push([
      'M數',
      p.partCode,
      p.category || '-',
      p.name,
      spec,
      p.totalLengthM.toFixed(2),
      'M',
    ]);
  }
  for (const f of summary.fittings) {
    const spec = [f.material !== '-' ? f.material : '', f.diameter !== '-' ? f.diameter : '']
      .filter(Boolean)
      .join(' ') || '-';
    rows.push([
      '個體',
      f.partCode,
      f.category || '-',
      f.name,
      spec,
      String(f.count),
      '只',
    ]);
  }
  const csvBody = rows
    .map((r) => r.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(','))
    .join('\r\n');
  // 加上 UTF-8 BOM，讓 Windows Excel 直接開啟繁體中文不亂碼
  return `\uFEFF${csvBody}`;
}
