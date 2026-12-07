import { LIBRARY_CATEGORIES } from '../constants/categories';
import { getBlockSvgContent, getDefById } from '../data/blocks';
import type {
  BlockAttributesConfig,
  BlockDef,
  BlockMeasureMode,
  CustomBlockRecord,
  CustomLibraryCategory,
  LibraryBlockGroup,
  SpecSuffixCatalog,
  SpecSuffixEntry,
} from '../types/block';
import type { CanvasElement } from '../types/element';
import {
  classifyHexColor,
  extractVisibleSvgColors,
  getColorRoleFromColors,
  type ElementColorRole,
} from './elementColor';

/** 常見管徑規格快選清單（可快速點選亦可手動輸入任意規格） */
export const COMMON_SPEC_PRESETS = [
  'Ø20',
  'Ø25',
  'Ø32',
  'Ø40',
  'Ø50',
  'Ø65',
  'Ø80',
  'Ø100',
  'Ø125',
  'Ø150',
  'Ø200',
] as const;

/** 非零件類純註記圖塊（預設歸為無屬性圖塊） */
export const NON_MATERIAL_ANNOTATION_IDS = new Set([
  'building_line',
  'ditch_line',
  'spec_leader',
  'gps_of_dp',
  'compass_north',
]);

/** 正規化料號區段（去空白並轉大寫） */
export function normalizePartCodeSegment(raw: string | undefined | null): string {
  return (raw || '').replace(/\s+/g, '').toUpperCase();
}

/** 階段 1 物料編號-前4碼嚴格格式：1 碼大寫英文 + 3 碼數字（例：A100） */
export const PART_CODE_PREFIX_REGEX = /^[A-Z][0-9]{3}$/;

/**
 * 即時過濾「物料編號-前4碼」輸入與貼上字串：
 * - 第 1 碼僅允許英文字母 A-Z（小寫自動轉大寫），阻擋數字、空白與符號
 * - 第 2～4 碼僅允許數字 0-9，阻擋英文字母、空白與符號
 * - 最多保留 4 碼，嚴格符合 ^[A-Z][0-9]{0,3}$
 */
export function sanitizePartCodePrefixInput(raw: string | undefined | null): string {
  const src = raw || '';
  let out = '';
  for (let i = 0; i < src.length && out.length < 4; i += 1) {
    const ch = src[i];
    if (out.length === 0) {
      if (/^[A-Za-z]$/.test(ch)) {
        out += ch.toUpperCase();
      }
    } else if (/^[0-9]$/.test(ch)) {
      out += ch;
    }
  }
  return out;
}

export function isValidPartCodePrefix(raw: string | undefined | null): boolean {
  return PART_CODE_PREFIX_REGEX.test((raw || '').trim());
}

/** 組合前4碼與後5碼為完整物料編號（例：A010 + 00025 → A010-00025） */
export function combinePartCode(prefix: string | undefined, suffix: string | undefined): string {
  const p = normalizePartCodeSegment(prefix);
  const s = normalizePartCodeSegment(suffix);
  if (p && s) return `${p}-${s}`;
  return p || s || '';
}

/**
 * 向下相容舊版單欄 partCode 拆解：
 * - 若含連字號（如 A010-00025、P-PE25、F-BV25）：以第一個 '-' 拆成 [prefix, suffix]
 * - 若為純字串且長度 >= 9（如 A01000025）：前 4 碼為 prefix、其餘為 suffix
 * - 若為短字串且無連字號（如 A010）：視為僅有 prefix（尚未補齊後 5 碼）
 */
export function splitLegacyPartCode(rawPartCode: string | undefined | null): {
  prefix: string;
  suffix: string;
} {
  const cleaned = normalizePartCodeSegment(rawPartCode);
  if (!cleaned) return { prefix: '', suffix: '' };

  const dashIdx = cleaned.indexOf('-');
  if (dashIdx > 0) {
    return {
      prefix: cleaned.slice(0, dashIdx),
      suffix: cleaned.slice(dashIdx + 1),
    };
  }

  if (cleaned.length >= 9) {
    return {
      prefix: cleaned.slice(0, 4),
      suffix: cleaned.slice(4),
    };
  }

  return { prefix: cleaned, suffix: '' };
}

/** 正規化規格文字供比對使用（忽略大小寫與空白，且 Ø / ø / Φ / φ 統一為 Ø） */
export function normalizeSpecKey(raw: string | undefined | null): string {
  return (raw || '')
    .trim()
    .replace(/[øΦφ]/g, 'Ø')
    .replace(/\s+/g, '')
    .toUpperCase();
}

/** 依圖塊定義、覆寫設定與圖塊群，判定該圖塊於圖塊庫中是否為「有屬性圖塊（紅／藍）」 */
export function resolveBlockHasMaterialAttrs(
  def: BlockDef | undefined,
  blockMetadata: Record<string, BlockAttributesConfig> = {},
  blockGroups: LibraryBlockGroup[] = []
): boolean {
  if (!def || def.isDrawShape || def.isFrame) return false;
  if (NON_MATERIAL_ANNOTATION_IDS.has(def.id)) {
    const meta = blockMetadata[def.id];
    if (meta?.hasMaterialAttrs !== undefined) return Boolean(meta.hasMaterialAttrs);
    return false;
  }

  const meta = blockMetadata[def.id];
  if (meta?.hasMaterialAttrs !== undefined) return Boolean(meta.hasMaterialAttrs);

  const ownerGroup = blockGroups.find((g) => g.memberIds.includes(def.id));
  if (ownerGroup?.hasMaterialAttrs !== undefined) return Boolean(ownerGroup.hasMaterialAttrs);

  if (def.hasMaterialAttrs !== undefined) return Boolean(def.hasMaterialAttrs);

  // 未明確設定開關時，依預設顏色或原始 SVG 顏色語意自動判定（全紅／全藍 = 有屬性；其他顏色 = 無屬性）
  const colorOverride = meta?.defaultColor || ownerGroup?.defaultColor || def.defaultColor;
  if (colorOverride) {
    const role = classifyHexColor(colorOverride);
    return role === 'NEW' || role === 'EXISTING';
  }

  const svg = getBlockSvgContent(def, null, false);
  const role = getColorRoleFromColors(extractVisibleSvgColors(svg));
  return role === 'NEW' || role === 'EXISTING';
}

export interface ElementMaterialState {
  /** 是否為有屬性圖塊（無屬性圖塊不顯示進階物料欄位、不提示未完成、不統計） */
  hasMaterialAttrs: boolean;
  /** 畫布實際顏色語意角色（NEW=紅、EXISTING=藍、OTHER=其他） */
  colorRole: ElementColorRole;
  /** 施工狀態：僅有屬性圖塊為 NEW（新設・紅）或 EXISTING（既設・藍） */
  installStatus: 'NEW' | 'EXISTING' | 'NONE';
  /** 6 項屬性（階段 1 繼承 4 項 + 階段 2 補齊 2 項） */
  name: string;
  partCodePrefix: string;
  partCodeSuffix: string;
  fullPartCode: string;
  category: string;
  categoryLabel: string;
  measureMode: BlockMeasureMode;
  spec: string;
  /** 缺少的屬性欄位名稱清單（供未完成提示使用） */
  missingFields: string[];
  /** 是否湊齊全部 6 項屬性（有效零件判定） */
  isCompletePart: boolean;
  /** 是否應列入新設材料領料統計清單（有屬性 + 紅色新設 + 6項完整） */
  countsInBom: boolean;
  /** 是否應顯示低調「屬性未完成」提示（有屬性但尚未填完 6 項，尤指規格／後5碼） */
  showIncompleteHint: boolean;
}

export function resolveCategoryDisplayLabel(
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

/**
 * 統一解析畫布上單一圖塊的 6 項物料屬性、新設/既設狀態與「有效零件」判定結果：
 * 供 CanvasViewport（未完成提示）、FloatingActionBar（進階屬性面板）與 bom.ts（新設領料統計）共用，
 * 確保所有介面與統計表 100% 一致。
 */
export function resolveElementMaterialState(
  el: CanvasElement,
  def: BlockDef | undefined,
  options: {
    customBlocks?: CustomBlockRecord[];
    blockMetadata?: Record<string, BlockAttributesConfig>;
    blockGroups?: LibraryBlockGroup[];
    customCategories?: CustomLibraryCategory[];
  } = {}
): ElementMaterialState {
  const emptyState: ElementMaterialState = {
    hasMaterialAttrs: false,
    colorRole: 'OTHER',
    installStatus: 'NONE',
    name: '',
    partCodePrefix: '',
    partCodeSuffix: '',
    fullPartCode: '',
    category: '',
    categoryLabel: '',
    measureMode: 'UNIT',
    spec: '',
    missingFields: [],
    isCompletePart: false,
    countsInBom: false,
    showIncompleteHint: false,
  };

  if (!def || def.isFrame || def.isDrawShape) {
    return emptyState;
  }

  const blockMetadata = options.blockMetadata || {};
  const blockGroups = options.blockGroups || [];
  const customCategories = options.customCategories || [];
  const customBlocks = options.customBlocks || [];

  const svg = getBlockSvgContent(def, el, false);
  const colorRole = getColorRoleFromColors(extractVisibleSvgColors(svg));

  const meta = blockMetadata[def.id];
  const ownerGroup = blockGroups.find((g) => g.memberIds.includes(def.id));

  // 判定是否為「有屬性圖塊」：
  // 1. 若畫布實例已明確標記 hasMaterialAttrs，以實例為準（但若顏色已改為非紅/藍其他色則視為無屬性）
  // 2. 否則以圖塊定義與顏色語意（紅/藍 = 有屬性，其他顏色 = 無屬性）判定
  let hasMaterialAttrs = false;
  if (NON_MATERIAL_ANNOTATION_IDS.has(def.id)) {
    hasMaterialAttrs =
      el.hasMaterialAttrs === true && (colorRole === 'NEW' || colorRole === 'EXISTING');
  } else if (colorRole === 'OTHER') {
    hasMaterialAttrs = false;
  } else if (el.hasMaterialAttrs !== undefined) {
    hasMaterialAttrs = Boolean(el.hasMaterialAttrs);
  } else {
    hasMaterialAttrs =
      resolveBlockHasMaterialAttrs(def, blockMetadata, blockGroups) ||
      colorRole === 'NEW' ||
      colorRole === 'EXISTING';
  }

  if (!hasMaterialAttrs) {
    return {
      ...emptyState,
      colorRole,
    };
  }

  const installStatus: 'NEW' | 'EXISTING' =
    colorRole === 'EXISTING' ? 'EXISTING' : 'NEW';

  // 1. 名稱（階段 1 繼承：元素覆寫 > 群組名稱 > 圖塊設定 > 圖塊定義）
  let groupCoverName = '';
  if (ownerGroup) {
    if (ownerGroup.name?.trim()) {
      groupCoverName = ownerGroup.name.trim();
    } else if (ownerGroup.memberIds[0]) {
      const coverId = ownerGroup.memberIds[0];
      groupCoverName =
        blockMetadata[coverId]?.name?.trim() ||
        getDefById(coverId, customBlocks)?.name ||
        '';
    }
  }
  const name =
    (el.blockName || '').trim() ||
    groupCoverName ||
    (meta?.name || '').trim() ||
    def.name ||
    '';

  // 2 & 3. 物料編號-前4碼 & 物料編號-後5碼（完整相容新兩階段欄位與舊版單欄 partCode）
  const legacyFromEl = splitLegacyPartCode(el.partCode);
  const legacyFromMeta = splitLegacyPartCode(meta?.partCode ?? def.partCode);
  const isTwoStageElement =
    el.partCodePrefix !== undefined || el.partCodeSuffix !== undefined;

  let partCodePrefix = '';
  let partCodeSuffix = '';
  if (isTwoStageElement) {
    partCodePrefix = normalizePartCodeSegment(
      el.partCodePrefix ||
        meta?.partCodePrefix ||
        ownerGroup?.partCodePrefix ||
        def.partCodePrefix ||
        legacyFromMeta.prefix
    );
    partCodeSuffix = normalizePartCodeSegment(el.partCodeSuffix || '');
  } else if (el.partCode !== undefined) {
    partCodePrefix = legacyFromEl.prefix;
    partCodeSuffix = legacyFromEl.suffix;
  } else {
    partCodePrefix = normalizePartCodeSegment(
      meta?.partCodePrefix ||
        ownerGroup?.partCodePrefix ||
        def.partCodePrefix ||
        legacyFromMeta.prefix
    );
    partCodeSuffix = legacyFromMeta.suffix;
  }

  const fullPartCode =
    partCodePrefix && partCodeSuffix ? `${partCodePrefix}-${partCodeSuffix}` : '';

  // 4. 分類（階段 1 繼承）
  const category = (
    el.blockCategory ||
    meta?.category ||
    ownerGroup?.baseCategory ||
    (def.category !== '_DRAW_' ? def.category : '') ||
    ''
  ).trim();
  const categoryLabel = resolveCategoryDisplayLabel(category, customCategories);

  // 5. 單位（階段 1 繼承：M / 只）
  const measureMode: BlockMeasureMode =
    el.measureMode ||
    meta?.measureMode ||
    ownerGroup?.measureMode ||
    def.measureMode ||
    (def.isResizablePipe || def.isScalablePipe ? 'METER' : 'UNIT');

  // 6. 規格（階段 2 畫布補齊）
  const spec = (el.diameter ?? '').trim();

  // 完整零件判定：全部 6 項必須齊全
  const missingFields: string[] = [];
  if (!name) missingFields.push('名稱');
  if (!partCodePrefix) missingFields.push('物料編號-前4碼');
  if (!category) missingFields.push('分類');
  if (!measureMode) missingFields.push('單位');
  if (!spec) missingFields.push('規格');
  if (!partCodeSuffix) missingFields.push('物料編號-後5碼');

  const isCompletePart = missingFields.length === 0;
  const countsInBom = isCompletePart && installStatus === 'NEW';
  const showIncompleteHint = !isCompletePart;

  return {
    hasMaterialAttrs: true,
    colorRole,
    installStatus,
    name,
    partCodePrefix,
    partCodeSuffix,
    fullPartCode,
    category,
    categoryLabel,
    measureMode,
    spec,
    missingFields,
    isCompletePart,
    countsInBom,
    showIncompleteHint,
  };
}

// ==================== 規格 ↔ 物料編號-後5碼 雙向對照記憶引擎 ====================

/** 取得指定前4碼底下所有已記憶的 (規格 ↔ 後5碼) 清單（最新使用優先） */
export function getCatalogEntriesForPrefix(
  catalog: SpecSuffixCatalog | undefined,
  rawPrefix: string | undefined
): SpecSuffixEntry[] {
  const prefix = normalizePartCodeSegment(rawPrefix);
  if (!prefix || !catalog) return [];
  const list = catalog[prefix];
  if (!Array.isArray(list)) return [];
  return list.filter((e) => Boolean(e && e.spec?.trim() && e.suffix?.trim()));
}

/** 依「前4碼 + 規格」自動查找對應的「物料編號-後5碼」 */
export function lookupSuffixBySpec(
  catalog: SpecSuffixCatalog | undefined,
  rawPrefix: string | undefined,
  rawSpec: string | undefined
): string | null {
  const entries = getCatalogEntriesForPrefix(catalog, rawPrefix);
  const specKey = normalizeSpecKey(rawSpec);
  if (!specKey || entries.length === 0) return null;

  const exact = entries.find((e) => normalizeSpecKey(e.spec) === specKey);
  if (exact) return normalizePartCodeSegment(exact.suffix);

  // 若使用者只輸入純數字（例如 "25"），自動比對 "Ø25"
  if (/^\d+(?:\.\d+)?$/.test(specKey)) {
    const withDia = entries.find((e) => normalizeSpecKey(e.spec) === `Ø${specKey}`);
    if (withDia) return normalizePartCodeSegment(withDia.suffix);
  }
  return null;
}

/** 依「前4碼 + 物料編號-後5碼」反向自動查找對應的「規格」 */
export function lookupSpecBySuffix(
  catalog: SpecSuffixCatalog | undefined,
  rawPrefix: string | undefined,
  rawSuffix: string | undefined
): string | null {
  const entries = getCatalogEntriesForPrefix(catalog, rawPrefix);
  const suffixKey = normalizePartCodeSegment(rawSuffix);
  if (!suffixKey || entries.length === 0) return null;

  const exact = entries.find((e) => normalizePartCodeSegment(e.suffix) === suffixKey);
  return exact ? exact.spec.trim() : null;
}

/**
 * 寫入或更新一組「同前4碼下的 規格 ↔ 後5碼」記憶：
 * - 若同一前4碼下已有相同規格，更新其對應後5碼並置頂
 * - 若有其他項目佔用同一後5碼（被使用者改配對），同步更新避免衝突
 */
export function upsertSpecSuffixMemory(
  catalog: SpecSuffixCatalog | undefined,
  rawPrefix: string | undefined,
  rawSpec: string | undefined,
  rawSuffix: string | undefined,
  nowIso = new Date().toISOString()
): SpecSuffixCatalog {
  const base: SpecSuffixCatalog = catalog ? { ...catalog } : {};
  const prefix = normalizePartCodeSegment(rawPrefix);
  const spec = (rawSpec || '').trim();
  const suffix = normalizePartCodeSegment(rawSuffix);
  if (!prefix || !spec || !suffix) return base;

  const specKey = normalizeSpecKey(spec);
  const prevList = Array.isArray(base[prefix]) ? base[prefix] : [];
  const filtered = prevList.filter(
    (entry) =>
      normalizeSpecKey(entry.spec) !== specKey &&
      normalizePartCodeSegment(entry.suffix) !== suffix
  );

  const nextEntry: SpecSuffixEntry = {
    spec,
    suffix,
    updatedAt: nowIso,
  };

  base[prefix] = [nextEntry, ...filtered].slice(0, 60);
  return base;
}

/** 合併兩份對照記憶庫（供 .gisolib 匯入與雲端同步合併使用；preferred 優先） */
export function mergeSpecSuffixCatalogs(
  preferred: SpecSuffixCatalog | undefined,
  secondary: SpecSuffixCatalog | undefined
): SpecSuffixCatalog {
  const merged: SpecSuffixCatalog = {};
  const allPrefixes = new Set([
    ...Object.keys(secondary || {}),
    ...Object.keys(preferred || {}),
  ]);

  for (const rawKey of allPrefixes) {
    const key = normalizePartCodeSegment(rawKey);
    if (!key) continue;
    const prefList = Array.isArray(preferred?.[rawKey]) ? preferred![rawKey] : [];
    const secList = Array.isArray(secondary?.[rawKey]) ? secondary![rawKey] : [];
    const seenSpecs = new Set<string>();
    const seenSuffixes = new Set<string>();
    const combined: SpecSuffixEntry[] = [];

    for (const item of [...prefList, ...secList]) {
      if (!item || !item.spec?.trim() || !item.suffix?.trim()) continue;
      const sk = normalizeSpecKey(item.spec);
      const sfk = normalizePartCodeSegment(item.suffix);
      if (seenSpecs.has(sk) || seenSuffixes.has(sfk)) continue;
      seenSpecs.add(sk);
      seenSuffixes.add(sfk);
      combined.push({
        spec: item.spec.trim(),
        suffix: sfk,
        updatedAt: item.updatedAt || new Date(0).toISOString(),
      });
    }

    if (combined.length > 0) {
      merged[key] = combined.slice(0, 60);
    }
  }

  return merged;
}
