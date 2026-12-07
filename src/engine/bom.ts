import { getBlockSvgContent, getDefById } from '../data/blocks';
import type {
  BlockAttributesConfig,
  CustomBlockRecord,
  CustomLibraryCategory,
  LibraryBlockGroup,
} from '../types/block';
import type { CanvasElement } from '../types/element';
import { extractVisibleSvgColors, getColorRoleFromColors } from './elementColor';
import { parsePipeLengthFromLabel } from './geometry';
import {
  combinePartCode,
  normalizePartCodeSegment,
  resolveCategoryDisplayLabel,
  resolveElementMaterialState,
  splitLegacyPartCode,
} from './materialCatalog';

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
  /** 遮罩內符合全紅（新設）有屬性但 6 項物料屬性尚未填完的圖塊數量（不記錄於 BOM） */
  unnumberedRedCount: number;
  /** 遮罩內新設（紅）有效管線圖塊中，尚未填入標示文字長度（`-數值`）的段數（強制排除畫布繪製線長，計為 0.00 M） */
  unlabeledPipeCount: number;
}

/**
 * 強制鎖定文字計量：
 * 計算新設管線長度時強制排除畫布實際繪製長度（el.lengthM），
 * 一律僅解析標示文字連字號 `-` 後方數值（優先）或屬性面板輸入之 `pipeLabelLength` 欄位值；
 * 若皆未填寫有效長度數值，回傳 0。
 */
export function resolveBomPipeLengthM(
  el: Pick<CanvasElement, 'customText' | 'pipeLabelLength'>
): { lengthM: number; hasDeclaredLength: boolean } {
  const fromLabel = parsePipeLengthFromLabel(el.customText);
  if (fromLabel !== null) {
    return { lengthM: fromLabel, hasDeclaredLength: true };
  }

  const rawField = (el.pipeLabelLength || '').trim();
  if (/^\d+(?:\.\d+)?$/.test(rawField)) {
    const val = Number(rawField);
    if (Number.isFinite(val) && val > 0) {
      return { lengthM: val, hasDeclaredLength: true };
    }
  }

  return { lengthM: 0, hasDeclaredLength: false };
}

export interface BomResolveOptions {
  blockGroups?: LibraryBlockGroup[];
  blockMetadata?: Record<string, BlockAttributesConfig>;
  customCategories?: CustomLibraryCategory[];
}

export function resolveCategoryDisplayName(
  categoryId: string | undefined,
  customCategories: CustomLibraryCategory[] = []
): string {
  return resolveCategoryDisplayLabel(categoryId, customCategories);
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
  // 完整物料編號（前4碼-後5碼）相同才是同一種管材，才可累計 M 數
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
  // 完整物料編號（前4碼-後5碼）相同才是同一個零件，才可累計數量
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
 * 1. 只計算「有屬性圖塊」且狀態為「新設（全紅）」之圖塊；既設（藍）與無屬性／其他顏色圖塊不計入領料統計
 * 2. 需湊齊全部 6 項物料屬性（名稱、前4碼、後5碼、分類、單位、規格）才算 1 個有效零件
 * 3. 以完整物料編號（前4碼-後5碼）作為唯一累計鍵
 * 4. 圖塊群的階段 1 基礎 4 項屬性自動繼承至群內成員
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
  let unlabeledPipeCount = 0;

  for (const el of elements) {
    const def = getDefById(el.defId, customBlocks);
    if (!def || def.isFrame || el.defId === 'draw_fill_region') continue;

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

    const matState = resolveElementMaterialState(el, def, {
      customBlocks,
      blockMetadata,
      blockGroups,
      customCategories,
    });
    // 無屬性圖塊（其他顏色）或既設（藍）不列入新設領料統計
    if (!matState.hasMaterialAttrs || matState.installStatus !== 'NEW') continue;

    // 6 項物料屬性尚未填完的新設圖塊不計入 BOM（累計提示數）
    if (!matState.countsInBom) {
      unnumberedRedCount += 1;
      continue;
    }

    const meta = blockMetadata[def.id];
    const material = (el.material || meta?.material || def.material || '').trim();

    if (matState.measureMode === 'METER') {
      const resolvedLen = resolveBomPipeLengthM(el);
      if (!resolvedLen.hasDeclaredLength) {
        unlabeledPipeCount += 1;
      }
      addPipeLength(pipeMap, {
        name: matState.name,
        partCode: matState.fullPartCode,
        category: matState.categoryLabel,
        material,
        diameter: matState.spec,
        lengthM: resolvedLen.lengthM,
      });
    } else {
      addFittingCount(fittingMap, {
        name: matState.name,
        partCode: matState.fullPartCode,
        category: matState.categoryLabel,
        material,
        diameter: matState.spec,
      });
    }
  }

  // 統計由手繪／基礎圖形組成的自訂圖塊展開實例（向下相容舊資料）：
  // 僅當圖塊內所有物件皆為全紅且具備完整 6 項屬性時才計入 BOM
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
    if (lead.hasMaterialAttrs === false) continue;

    const latestDef = getDefById(instance.blockId, customBlocks);
    const meta = blockMetadata[instance.blockId];
    const ownerGroup = blockGroups.find((g) => g.memberIds.includes(instance.blockId));

    const legacyLead = splitLegacyPartCode(lead.partCode);
    const legacyDef = splitLegacyPartCode(meta?.partCode ?? latestDef?.partCode);
    const isTwoStage =
      lead.partCodePrefix !== undefined || lead.partCodeSuffix !== undefined;
    const prefix = normalizePartCodeSegment(
      isTwoStage
        ? lead.partCodePrefix ||
            meta?.partCodePrefix ||
            ownerGroup?.partCodePrefix ||
            latestDef?.partCodePrefix ||
            legacyDef.prefix
        : lead.partCode !== undefined
          ? legacyLead.prefix
          : meta?.partCodePrefix ||
            ownerGroup?.partCodePrefix ||
            latestDef?.partCodePrefix ||
            legacyDef.prefix
    );
    const suffix = normalizePartCodeSegment(
      isTwoStage
        ? lead.partCodeSuffix || ''
        : lead.partCode !== undefined
          ? legacyLead.suffix
          : legacyDef.suffix
    );
    const fullPartCode = prefix && suffix ? combinePartCode(prefix, suffix) : '';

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
      ownerGroup?.baseCategory ||
      (latestDef?.category && latestDef.category !== '_DRAW_' ? latestDef.category : '');
    const category = resolveCategoryDisplayName(rawCat, customCategories);
    const material = (lead.material || meta?.material || latestDef?.material || '').trim();
    const diameter = (lead.diameter || meta?.spec || latestDef?.diameter || '').trim();
    const measureMode =
      lead.measureMode ||
      meta?.measureMode ||
      ownerGroup?.measureMode ||
      latestDef?.measureMode ||
      'UNIT';

    if (!fullPartCode || !blockName || !rawCat || !diameter) {
      unnumberedRedCount += 1;
      continue;
    }

    if (measureMode === 'METER') {
      let resolvedLen = resolveBomPipeLengthM(lead);
      if (!resolvedLen.hasDeclaredLength) {
        for (const m of instance.members) {
          const cand = resolveBomPipeLengthM(m);
          if (cand.hasDeclaredLength) {
            resolvedLen = cand;
            break;
          }
        }
      }
      if (!resolvedLen.hasDeclaredLength) {
        unlabeledPipeCount += 1;
      }
      addPipeLength(pipeMap, {
        name: blockName,
        partCode: fullPartCode,
        category,
        material,
        diameter,
        lengthM: resolvedLen.lengthM,
      });
    } else {
      addFittingCount(fittingMap, {
        name: blockName,
        partCode: fullPartCode,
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
    unlabeledPipeCount,
  };
}

export function formatBomAsText(projectName: string, summary: BomSummary): string {
  const lines: string[] = [
    `【瓦斯竣工圖材料統計表 (BOM)】`,
    `案件名稱：${projectName}`,
    `產生時間：${new Date().toLocaleString('zh-TW')}`,
    `統計範圍：僅計出圖區遮罩內之新設（紅）且 6 項物料屬性完整圖塊（管線長度依標示文字「-」後方數值計量，排除畫布繪製線長）`,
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
    if (summary.unlabeledPipeCount > 0) {
      lines.push(`  ※ 另有 ${summary.unlabeledPipeCount} 段新設管線尚未填入標示長度（已計為 0.00 M）`);
    }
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
