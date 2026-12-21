import { ELEMENT_COLOR_EXISTING, ELEMENT_COLOR_NEW } from '../constants/canvas';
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
  extractVisibleSvgColors,
  getColorRoleFromColors,
  type ElementColorRole,
} from './elementColor';

/** 規格快選數字按鍵清單（17 顆，依序排列；含角度 45／90，移除 Ø 與 x，依序填入主口徑／支口徑） */
export const COMMON_SPEC_PRESETS = [
  '20',
  '25',
  '32',
  '40',
  '45',
  '50',
  '65',
  '75',
  '80',
  '90',
  '100',
  '110',
  '150',
  '160',
  '200',
  '225',
  '250',
] as const;

/**
 * 即時過濾規格單一輸入框（主口徑／支口徑）：
 * - 允許數字 0-9 與至多一個小數點（不可置於開頭），過濾其他非數字字元
 */
export function sanitizeSpecDiameterPartInput(raw: string | undefined | null): string {
  const src = raw || '';
  let out = '';
  let hasDot = false;
  for (let i = 0; i < src.length; i += 1) {
    const ch = src[i];
    if (ch >= '0' && ch <= '9') {
      out += ch;
    } else if (ch === '.' && !hasDot && out.length > 0) {
      hasDot = true;
      out += ch;
    }
  }
  return out;
}

/**
 * 解析規格字串為 [主口徑, 支口徑] 雙框值：
 * - 'Ø50x32' / 'Ø50×32' -> ['50', '32']
 * - 'Ø32' / '32' -> ['32', '']
 * - '' -> ['', '']
 * - 舊圖塊非數字規格（如 'R1'）保留原字於第一框不遺失
 */
export function parseSpecDiameterParts(
  spec: string | undefined | null
): [string, string] {
  const trimmed = (spec || '').trim();
  if (!trimmed) return ['', ''];
  const withoutPrefix = trimmed.replace(/^[ØøΦφ]+\s*/, '');
  const match = withoutPrefix.match(/^([^xX×*]+?)(?:\s*[xX×*]\s*([^xX×*]+))?$/);
  if (!match) return [withoutPrefix, ''];
  const part1 = (match[1] || '').trim().replace(/^[ØøΦφ]+\s*/, '');
  const part2 = (match[2] || '').trim().replace(/^[ØøΦφ]+\s*/, '');
  return [part1, part2];
}

/**
 * 將 [主口徑, 支口徑] 動態組合為標準規格字串：
 * - 僅主口徑有值（例：'32'）-> 'Ø32'
 * - 兩框皆有值（例：'50', '32'）-> 'Ø50x32'
 * - 皆為空（或缺少主口徑）-> ''
 */
export function composeSpecFromDiameterParts(
  part1: string | undefined | null,
  part2: string | undefined | null
): string {
  const p1 = (part1 || '').trim().replace(/^[ØøΦφ]+\s*/, '');
  const p2 = (part2 || '').trim().replace(/^[ØøΦφ]+\s*/, '');
  if (!p1) return '';
  return p2 ? `Ø${p1}x${p2}` : `Ø${p1}`;
}

/**
 * 依規格雙框數值一對一左側補零產生預設「物料編號-後6碼」：
 * - 第 1 框（主口徑）對應中 3 碼：1～3 碼整數左側補 0（padStart(3, '0')）
 * - 第 2 框（支口徑）對應末 3 碼：有值時 1～3 碼整數左側補 0；為空（單一口徑）固定補 '000'
 * - 若兩框皆空，或輸入為非 1～3 碼純整數（如小數、非數字）則回傳 ''
 * 例：('50', '32') -> '050032'；('100', '25') -> '100025'；('32', '') -> '032000'
 */
export function derivePartCodeSuffixFromDiameterParts(
  part1: string | undefined | null,
  part2: string | undefined | null
): string {
  const p1 = (part1 || '').trim();
  const p2 = (part2 || '').trim();
  if (!p1 || !/^\d{1,3}$/.test(p1)) return '';
  const seg1 = p1.padStart(3, '0');
  if (!p2) return `${seg1}000`;
  if (!/^\d{1,3}$/.test(p2)) return '';
  return `${seg1}${p2.padStart(3, '0')}`;
}

/**
 * 由規格字串（如 'Ø50x32'、'Ø100×25'、'Ø32'）解析並產生對應補零後 6 碼預設值
 */
export function derivePartCodeSuffixFromSpec(spec: string | undefined | null): string {
  const [p1, p2] = parseSpecDiameterParts(spec);
  return derivePartCodeSuffixFromDiameterParts(p1, p2);
}

/** 彎頭角度例外值：第二框為 45 或 90 時不受「第一框 > 第二框」限制 */
export const SPEC_ANGLE_EXCEPTION_VALUES = new Set([45, 90]);

function isSpecAngleExceptionValue(val: number): boolean {
  return SPEC_ANGLE_EXCEPTION_VALUES.has(val);
}

/**
 * 驗證規格雙框大小規則：
 * - 皆為空：有效
 * - 僅第一框有值：有效
 * - 僅第二框有值（缺第一框）：無效
 * - 兩框皆有值：
 *   - 若第二框為 45 或 90（代表彎頭角度，如 Ø32x45、Ø20x90、Ø45x45）：豁免大小限制，只要第一框為有效數字即合法
 *   - 其餘一般異徑管徑：第一框數值必須嚴格大於第二框數值（n1 > n2）
 */
export function isValidSpecDiameterOrder(
  part1: string | undefined | null,
  part2: string | undefined | null
): boolean {
  const p1 = (part1 || '').trim();
  const p2 = (part2 || '').trim();
  if (!p1 && !p2) return true;
  if (!p1) return false;
  if (!p2) return true;
  const n1 = Number(p1);
  const n2 = Number(p2);
  if (!Number.isFinite(n1) || !Number.isFinite(n2)) return false;
  if (isSpecAngleExceptionValue(n2)) return true;
  return n1 > n2;
}

/** 判斷點擊規格快選數字按鍵時應填入第一框或第二框 */
export function getSpecQuickPickTargetSegment(
  currentParts: readonly [string, string],
  activeSegment: 1 | 2 | null
): 1 | 2 {
  const hasPart1 = Boolean(currentParts[0].trim());
  if (!hasPart1) return 1;
  if (activeSegment === 1) return 1;
  return 2;
}

/** 判斷特定快選數字按鍵是否因「第一框須大於第二框（角度 45、90 除外）」規則而應標示為阻擋狀態 */
export function isSpecQuickPickTokenDisabled(
  token: string,
  currentParts: readonly [string, string],
  activeSegment: 1 | 2 | null
): boolean {
  const val = Number(token);
  if (!Number.isFinite(val)) return false;
  const target = getSpecQuickPickTargetSegment(currentParts, activeSegment);
  if (target === 2) {
    if (isSpecAngleExceptionValue(val)) return false;
    const n1 = Number(currentParts[0].trim());
    return Number.isFinite(n1) && val >= n1;
  }
  const p2 = currentParts[1].trim();
  if (!p2) return false;
  const n2 = Number(p2);
  if (Number.isFinite(n2) && isSpecAngleExceptionValue(n2)) return false;
  return Number.isFinite(n2) && val <= n2;
}

/** 依目前焦點與數值規則計算點擊快選數字按鍵後的結果 */
export function resolveSpecQuickPickApply(
  token: string,
  currentParts: readonly [string, string],
  activeSegment: 1 | 2 | null
): {
  valid: boolean;
  parts: [string, string];
  composed: string;
  targetSegment: 1 | 2;
} {
  const targetSegment = getSpecQuickPickTargetSegment(currentParts, activeSegment);
  const nextParts: [string, string] =
    targetSegment === 1
      ? [token, currentParts[1].trim()]
      : [currentParts[0].trim(), token];
  const valid = isValidSpecDiameterOrder(nextParts[0], nextParts[1]);
  return {
    valid,
    parts: valid ? nextParts : [currentParts[0].trim(), currentParts[1].trim()],
    composed: valid
      ? composeSpecFromDiameterParts(nextParts[0], nextParts[1])
      : composeSpecFromDiameterParts(currentParts[0], currentParts[1]),
    targetSegment,
  };
}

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

/** 階段 1 物料編號-前3碼嚴格格式：1 碼大寫英文 + 2 碼數字（例：A01） */
export const PART_CODE_PREFIX_REGEX = /^[A-Z][0-9]{2}$/;

/** 階段 2 物料編號-後6碼嚴格格式：6 碼數字（例：000025） */
export const PART_CODE_SUFFIX_REGEX = /^[0-9]{6}$/;

/**
 * 即時過濾「物料編號-前3碼」輸入與貼上字串：
 * - 第 1 碼僅允許英文字母 A-Z（小寫自動轉大寫），阻擋數字、空白與符號
 * - 第 2～3 碼僅允許數字 0-9，阻擋英文字母、空白與符號
 * - 最多保留 3 碼，嚴格符合 ^[A-Z][0-9]{0,2}$
 */
export function sanitizePartCodePrefixInput(raw: string | undefined | null): string {
  const src = raw || '';
  let out = '';
  for (let i = 0; i < src.length && out.length < 3; i += 1) {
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

/**
 * 即時過濾「物料編號-後6碼」輸入與貼上字串：
 * - 僅允許數字 0-9，最多保留 6 碼
 */
export function sanitizePartCodeSuffixInput(raw: string | undefined | null): string {
  return (raw || '').replace(/\D/g, '').slice(0, 6);
}

export function isValidPartCodeSuffix(raw: string | undefined | null): boolean {
  return PART_CODE_SUFFIX_REGEX.test((raw || '').trim());
}

/**
 * 即時過濾「物料編號-後6碼」單一 3 碼區段（中 3 碼或末 3 碼）：
 * - 僅允許數字 0-9，最多保留 3 碼
 */
export function sanitizePartCodeSuffixPartInput(raw: string | undefined | null): string {
  return (raw || '').replace(/\D/g, '').slice(0, 3);
}

/**
 * 將「物料編號-後6碼」字串拆分為 [中3碼, 末3碼] 兩段純數字字串
 * 例：'000025' -> ['000', '025']；'000' -> ['000', '']；'' -> ['', '']
 */
export function splitPartCodeSuffixParts(
  suffix: string | undefined | null
): [string, string] {
  const clean = sanitizePartCodeSuffixInput(suffix);
  return [clean.slice(0, 3), clean.slice(3, 6)];
}

/**
 * 將 [中3碼, 末3碼] 合併為完整「物料編號-後6碼」純數字字串（例：'000' + '025' -> '000025'）
 */
export function mergePartCodeSuffixParts(
  part1: string | undefined | null,
  part2: string | undefined | null
): string {
  return `${sanitizePartCodeSuffixPartInput(part1)}${sanitizePartCodeSuffixPartInput(part2)}`;
}

/**
 * 處理「後6碼」拆分為兩組 3 碼輸入框時的鍵入與貼上拆分邏輯：
 * - 第一組（segment = 1）：
 *   - 過濾非數字；若貼上超過 3 碼數字（例：'000025' 或 '000-025'），自動拆為前 3 碼與後 3 碼並要求跳至第二組
 *   - 若未超過 3 碼，寫入第一組並保留原有第二組；當第一組由不足 3 碼填滿至 3 碼時要求自動跳格至第二組
 * - 第二組（segment = 2）：
 *   - 過濾非數字；若第一組為空且貼上超過 3 碼數字，一併自動拆為前 3 碼＋後 3 碼；否則截斷至 3 碼寫入第二組
 */
export function resolvePartCodeSuffixSegmentInput(
  segment: 1 | 2,
  rawInput: string | undefined | null,
  currentParts: readonly [string, string],
  isPaste = false
): {
  parts: [string, string];
  shouldFocusSecond: boolean;
  combined: string;
} {
  const digits = (rawInput || '').replace(/\D/g, '');
  const prevPart1 = sanitizePartCodeSuffixPartInput(currentParts[0]);
  const prevPart2 = sanitizePartCodeSuffixPartInput(currentParts[1]);

  if (segment === 1) {
    if (digits.length > 3) {
      const nextPart1 = digits.slice(0, 3);
      if (isPaste || !prevPart2 || digits.length >= 6) {
        const nextPart2 = digits.slice(3, 6);
        return {
          parts: [nextPart1, nextPart2],
          shouldFocusSecond: true,
          combined: `${nextPart1}${nextPart2}`,
        };
      }
      return {
        parts: [nextPart1, prevPart2],
        shouldFocusSecond: false,
        combined: `${nextPart1}${prevPart2}`,
      };
    }
    const nextPart1 = digits;
    const shouldFocusSecond = nextPart1.length === 3 && nextPart1 !== prevPart1;
    return {
      parts: [nextPart1, prevPart2],
      shouldFocusSecond,
      combined: `${nextPart1}${prevPart2}`,
    };
  }

  if (digits.length > 3 && !prevPart1) {
    const nextPart1 = digits.slice(0, 3);
    const nextPart2 = digits.slice(3, 6);
    return {
      parts: [nextPart1, nextPart2],
      shouldFocusSecond: false,
      combined: `${nextPart1}${nextPart2}`,
    };
  }

  const nextPart2 = digits.slice(0, 3);
  return {
    parts: [prevPart1, nextPart2],
    shouldFocusSecond: false,
    combined: `${prevPart1}${nextPart2}`,
  };
}

/** 組合前3碼與後6碼為完整物料編號（例：A01 + 000025 → A01-000025） */
export function combinePartCode(prefix: string | undefined, suffix: string | undefined): string {
  const p = normalizePartCodeSegment(prefix);
  const s = normalizePartCodeSegment(suffix);
  if (p && s) return `${p}-${s}`;
  return p || s || '';
}

/**
 * 向下相容舊版單欄 partCode 拆解：
 * - 若含連字號（如 A01-000025、P-PE25、F-BV25）：以第一個 '-' 拆成 [prefix, suffix]
 * - 若為純字串且長度 >= 9（如 A01000025）：前 3 碼為 prefix、其餘為 suffix
 * - 若為短字串且無連字號（如 A01）：視為僅有 prefix（尚未補齊後 6 碼）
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
      prefix: cleaned.slice(0, 3),
      suffix: cleaned.slice(3),
    };
  }

  return { prefix: cleaned, suffix: '' };
}

/** 正規化規格文字供比對使用（忽略大小寫與空白，且 Ø / ø / Φ / φ 統一為 Ø、× / * 統一為 X） */
export function normalizeSpecKey(raw: string | undefined | null): string {
  return (raw || '')
    .trim()
    .replace(/[øΦφ]/g, 'Ø')
    .replace(/[×*]/g, 'x')
    .replace(/\s+/g, '')
    .toUpperCase();
}

/** 判定該圖塊定義是否可參與 6 項物料屬性編輯（排除圖框與繪圖區基礎圖元；不再區分有／無屬性圖塊） */
export function resolveBlockHasMaterialAttrs(
  def: BlockDef | undefined,
  _blockMetadata: Record<string, BlockAttributesConfig> = {},
  _blockGroups: LibraryBlockGroup[] = []
): boolean {
  if (!def || def.isDrawShape || def.isFrame) return false;
  return true;
}

export interface ElementMaterialState {
  /** 是否可編輯 6 項物料屬性（非圖框且非純手繪基礎圖元皆為 true） */
  hasMaterialAttrs: boolean;
  /** 畫布實際顏色語意角色（僅供視覺參考，不再影響 BOM 判定） */
  colorRole: ElementColorRole;
  /** 施工狀態：集齊全部 6 項屬性為 NEW（新設零件・計入 BOM）；其餘未集齊一律為 EXISTING（既設・不計 BOM） */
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
  /** 缺少的屬性欄位名稱清單（供貼圖區提示還差哪幾項即可轉為新設零件） */
  missingFields: string[];
  /** 是否湊齊全部 6 項有效屬性（新設零件判定） */
  isCompletePart: boolean;
  /** 是否應列入新設材料領料統計清單（需完整集齊全部 6 項屬性且未手動標記不計入 BOM） */
  countsInBom: boolean;
  /** 是否手動標記為「不計入 BOM 零件」 */
  excludeFromBom: boolean;
  /** 未集齊 6 屬性者一律視為正常「既設」，不顯示異常未完成警告 */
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
 * 統一解析畫布上單一圖塊的 6 項物料屬性與「新設零件 / 既設」判定結果：
 * - 唯一判定標準：基礎 4 項（名稱、物料編號-前3碼、分類、單位）＋ 畫布後 2 項（規格、物料編號-後6碼）
 *   完整集齊全部 6 項非空白有效值時，自動判定為「新設零件」並納入材料表（BOM）統計計數；
 * - 凡未集齊 6 項屬性者，其餘一律視為「既設」（不計入材料表統計），不再依顏色或舊有屬性種類開關判定。
 */
export interface ElementMaterialResolveOptions {
  customBlocks?: CustomBlockRecord[];
  blockMetadata?: Record<string, BlockAttributesConfig>;
  blockGroups?: LibraryBlockGroup[];
  customCategories?: CustomLibraryCategory[];
}

export function resolveElementMaterialState(
  el: CanvasElement,
  def: BlockDef | undefined,
  options: ElementMaterialResolveOptions = {}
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
    excludeFromBom: false,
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

  // 1. 名稱（階段 1 繼承：元素覆寫 > 個別圖塊覆寫 > 群組名稱 > 群組封面 > 圖塊定義；支援明確留白 ""）
  let name = '';
  if (el.blockName !== undefined) {
    name = el.blockName.trim();
  } else if (meta?.name !== undefined) {
    name = meta.name.trim();
  } else if (ownerGroup?.name !== undefined) {
    name = ownerGroup.name.trim();
  } else {
    let groupCoverName = '';
    if (ownerGroup?.memberIds[0]) {
      const coverId = ownerGroup.memberIds[0];
      const coverMeta = blockMetadata[coverId];
      if (coverMeta?.name !== undefined) {
        groupCoverName = coverMeta.name.trim();
      } else {
        groupCoverName = getDefById(coverId, customBlocks)?.name || '';
      }
    }
    name = (groupCoverName || def.name || '').trim();
  }

  // 2 & 3. 物料編號-前3碼 & 物料編號-後6碼（完整相容新欄位與舊版單欄 partCode）
  const legacyFromEl = splitLegacyPartCode(el.partCode);
  const legacyFromMeta = splitLegacyPartCode(meta?.partCode ?? def.partCode);
  const isTwoStageElement =
    el.partCodePrefix !== undefined || el.partCodeSuffix !== undefined;

  let partCodePrefix = '';
  let partCodeSuffix = '';
  if (isTwoStageElement) {
    const resolvedMetaPrefix =
      meta?.partCodePrefix !== undefined
        ? meta.partCodePrefix
        : ownerGroup?.partCodePrefix !== undefined
          ? ownerGroup.partCodePrefix
          : def.partCodePrefix || legacyFromMeta.prefix;
    partCodePrefix = normalizePartCodeSegment(
      el.partCodePrefix !== undefined && el.partCodePrefix !== ''
        ? el.partCodePrefix
        : el.partCodePrefix === ''
          ? ''
          : resolvedMetaPrefix
    );
    partCodeSuffix = normalizePartCodeSegment(el.partCodeSuffix || '');
  } else if (el.partCode !== undefined) {
    partCodePrefix = legacyFromEl.prefix;
    partCodeSuffix = legacyFromEl.suffix;
  } else {
    partCodePrefix = normalizePartCodeSegment(
      meta?.partCodePrefix !== undefined
        ? meta.partCodePrefix
        : ownerGroup?.partCodePrefix !== undefined
          ? ownerGroup.partCodePrefix
          : def.partCodePrefix || legacyFromMeta.prefix
    );
    partCodeSuffix = legacyFromMeta.suffix;
  }

  const fullPartCode =
    partCodePrefix && partCodeSuffix ? `${partCodePrefix}-${partCodeSuffix}` : '';

  // 4. 分類（支援明確留白 ""，不影響右側圖塊庫所在頁籤）
  let category = '';
  if (el.blockCategory !== undefined) {
    category = el.blockCategory.trim();
  } else if (meta?.baseCategory !== undefined) {
    category = meta.baseCategory.trim();
  } else if (meta?.category !== undefined) {
    category = meta.category.trim();
  } else if (ownerGroup?.baseCategory !== undefined) {
    category = ownerGroup.baseCategory.trim();
  } else if (def.category && def.category !== '_DRAW_') {
    category = def.category.trim();
  }
  const categoryLabel = resolveCategoryDisplayLabel(category, customCategories);

  // 5. 單位（M / 只）
  const measureMode: BlockMeasureMode =
    el.measureMode ||
    meta?.measureMode ||
    ownerGroup?.measureMode ||
    def.measureMode ||
    (def.isResizablePipe || def.isScalablePipe ? 'METER' : 'UNIT');

  // 6. 規格（貼圖區畫布進階屬性補齊）
  const spec = (el.diameter ?? '').trim();

  // 新設零件判定：全部 6 項必須為有效非空白值
  const missingFields: string[] = [];
  if (!name) missingFields.push('名稱');
  if (!partCodePrefix) missingFields.push('物料編號-前3碼');
  if (!category) missingFields.push('分類');
  if (!measureMode) missingFields.push('單位');
  if (!spec) missingFields.push('規格');
  if (!partCodeSuffix) missingFields.push('物料編號-後6碼');

  const isCompletePart = missingFields.length === 0;
  const excludeFromBom = Boolean(el.excludeFromBom);
  const installStatus: 'NEW' | 'EXISTING' =
    isCompletePart && !excludeFromBom ? 'NEW' : 'EXISTING';
  const countsInBom = isCompletePart && !excludeFromBom;
  const showIncompleteHint = false;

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
    excludeFromBom,
    showIncompleteHint,
  };
}

/**
 * 解析貼圖區物件（不含標註文字）渲染時應套用的物件線色：
 * - 完整集齊 6 項物料屬性且計入 BOM（countsInBom === true）→ 強制以新設紅（#dc2626）渲染物件
 * - 已手動轉為不計 BOM（excludeFromBom === true）→ 保留物件自身 strokeColor（預設既設藍 #1d4ed8）
 * - 未集齊 6 項屬性 → 維持物件自身原色（不強制覆寫）
 * 注意：僅套用於物件圖形本身，標註文字仍讀取原始 `el` 以維持文字顏色不變。
 */
export function resolveStampElementRenderStrokeColor(
  el: CanvasElement,
  def: BlockDef | null | undefined,
  options: ElementMaterialResolveOptions = {}
): string | undefined {
  if (!def || def.isFrame || def.isDrawShape) return el.strokeColor;
  const matState = resolveElementMaterialState(el, def, options);
  if (matState.countsInBom) {
    return ELEMENT_COLOR_NEW;
  }
  if (matState.excludeFromBom) {
    return el.strokeColor && el.strokeColor.trim() ? el.strokeColor : ELEMENT_COLOR_EXISTING;
  }
  return el.strokeColor;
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

// ==================== 舊版物料編號（前 4 碼 + 後 5 碼 → 前 3 碼 + 後 6 碼）一次性自動遷移 ====================

export const PART_CODE_MIGRATION_VERSION = 1;

function migrateLegacyPrefixTo3(rawPrefix: string | undefined | null): string {
  const cleaned = normalizePartCodeSegment(rawPrefix);
  if (!cleaned) return '';
  if (cleaned.length === 4) {
    return cleaned.slice(0, -1);
  }
  if (cleaned.length > 4) {
    return cleaned.slice(0, -1).slice(0, 3);
  }
  return cleaned;
}

function migrateLegacySuffixTo6(rawSuffix: string | undefined | null): string {
  const cleaned = normalizePartCodeSegment(rawSuffix);
  if (!cleaned) return '';
  return cleaned.slice(0, -1).slice(0, 6);
}

function splitOld4And5PartCode(rawPartCode: string | undefined | null): {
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

/**
 * 一次性將圖塊庫儲存結構中的舊版物料編號（前 4 碼 / 後 5 碼）自動遷移為「前 3 碼 + 後 6 碼」：
 * - 若 payload.partCodeMigrationVersion >= 1，直接原樣回傳（絕不重複截斷新輸入的 3 碼 / 6 碼）
 * - 前碼：長度為 4 碼（或 > 3 碼）時自動移除最後 1 碼（slice(0, -1)）
 * - 後碼：非空時移除最後 1 碼（slice(0, -1)）並限制最多 6 碼（slice(0, 6)）
 * - 同步遷移 customBlocks、blockGroups、blockMetadata 與 specSuffixCatalog
 */
export function migrateLibraryPartCodes<
  T extends {
    partCodeMigrationVersion?: number;
    customBlocks?: CustomBlockRecord[];
    blockGroups?: LibraryBlockGroup[];
    blockMetadata?: Record<string, BlockAttributesConfig>;
    specSuffixCatalog?: SpecSuffixCatalog;
  },
>(payload: T): T {
  if ((payload.partCodeMigrationVersion || 0) >= PART_CODE_MIGRATION_VERSION) {
    return payload;
  }

  const nextCustomBlocks = Array.isArray(payload.customBlocks)
    ? payload.customBlocks.map((cb) => {
        if (!cb) return cb;
        const nextPrefix = cb.partCodePrefix ? migrateLegacyPrefixTo3(cb.partCodePrefix) : cb.partCodePrefix;
        const nextSuffix = cb.partCodeSuffix ? migrateLegacySuffixTo6(cb.partCodeSuffix) : cb.partCodeSuffix;
        let nextPartCode = cb.partCode;
        if (cb.partCode) {
          const { prefix, suffix } = splitOld4And5PartCode(cb.partCode);
          nextPartCode = combinePartCode(
            migrateLegacyPrefixTo3(prefix),
            migrateLegacySuffixTo6(suffix)
          );
        }
        if (
          nextPrefix === cb.partCodePrefix &&
          nextSuffix === cb.partCodeSuffix &&
          nextPartCode === cb.partCode
        ) {
          return cb;
        }
        return {
          ...cb,
          ...(cb.partCodePrefix !== undefined ? { partCodePrefix: nextPrefix || undefined } : {}),
          ...(cb.partCodeSuffix !== undefined ? { partCodeSuffix: nextSuffix || undefined } : {}),
          ...(cb.partCode !== undefined ? { partCode: nextPartCode } : {}),
        };
      })
    : payload.customBlocks;

  const nextBlockGroups = Array.isArray(payload.blockGroups)
    ? payload.blockGroups.map((g) => {
        if (!g || (!g.partCodePrefix && !g.partCodeSuffix)) return g;
        const nextPrefix = g.partCodePrefix ? migrateLegacyPrefixTo3(g.partCodePrefix) : g.partCodePrefix;
        const nextSuffix = g.partCodeSuffix ? migrateLegacySuffixTo6(g.partCodeSuffix) : g.partCodeSuffix;
        if (nextPrefix === g.partCodePrefix && nextSuffix === g.partCodeSuffix) return g;
        return {
          ...g,
          ...(g.partCodePrefix !== undefined ? { partCodePrefix: nextPrefix || undefined } : {}),
          ...(g.partCodeSuffix !== undefined ? { partCodeSuffix: nextSuffix || undefined } : {}),
        };
      })
    : payload.blockGroups;

  let nextBlockMetadata = payload.blockMetadata;
  if (payload.blockMetadata && typeof payload.blockMetadata === 'object') {
    const outMeta: Record<string, BlockAttributesConfig> = {};
    for (const [id, meta] of Object.entries(payload.blockMetadata)) {
      if (!meta) continue;
      const nextPrefix = meta.partCodePrefix
        ? migrateLegacyPrefixTo3(meta.partCodePrefix)
        : meta.partCodePrefix;
      const nextSuffix = meta.partCodeSuffix
        ? migrateLegacySuffixTo6(meta.partCodeSuffix)
        : meta.partCodeSuffix;
      let nextPartCode = meta.partCode;
      if (meta.partCode) {
        const { prefix, suffix } = splitOld4And5PartCode(meta.partCode);
        nextPartCode = combinePartCode(
          migrateLegacyPrefixTo3(prefix),
          migrateLegacySuffixTo6(suffix)
        );
      }
      outMeta[id] = {
        ...meta,
        ...(meta.partCodePrefix !== undefined ? { partCodePrefix: nextPrefix || undefined } : {}),
        ...(meta.partCodeSuffix !== undefined ? { partCodeSuffix: nextSuffix || undefined } : {}),
        ...(meta.partCode !== undefined ? { partCode: nextPartCode } : {}),
      };
    }
    nextBlockMetadata = outMeta;
  }

  let nextCatalog = payload.specSuffixCatalog;
  if (payload.specSuffixCatalog && typeof payload.specSuffixCatalog === 'object') {
    const outCatalog: SpecSuffixCatalog = {};
    for (const [rawKey, entries] of Object.entries(payload.specSuffixCatalog)) {
      const nextKey = migrateLegacyPrefixTo3(rawKey);
      if (!nextKey || !Array.isArray(entries)) continue;
      const migratedEntries: SpecSuffixEntry[] = [];
      for (const entry of entries) {
        if (!entry || !entry.spec?.trim() || !entry.suffix?.trim()) continue;
        const nextSuffix = migrateLegacySuffixTo6(entry.suffix);
        if (!nextSuffix) continue;
        migratedEntries.push({
          ...entry,
          suffix: nextSuffix,
        });
      }
      if (migratedEntries.length > 0) {
        outCatalog[nextKey] = outCatalog[nextKey]
          ? [...outCatalog[nextKey], ...migratedEntries].slice(0, 60)
          : migratedEntries.slice(0, 60);
      }
    }
    nextCatalog = outCatalog;
  }

  return {
    ...payload,
    ...(nextCustomBlocks !== undefined ? { customBlocks: nextCustomBlocks } : {}),
    ...(nextBlockGroups !== undefined ? { blockGroups: nextBlockGroups } : {}),
    ...(nextBlockMetadata !== undefined ? { blockMetadata: nextBlockMetadata } : {}),
    ...(nextCatalog !== undefined ? { specSuffixCatalog: nextCatalog } : {}),
    partCodeMigrationVersion: PART_CODE_MIGRATION_VERSION,
  };
}
