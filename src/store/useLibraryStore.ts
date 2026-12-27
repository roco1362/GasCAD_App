import { create } from 'zustand';
import { DEFAULT_FAVORITE_BLOCK_IDS, LIBRARY_CATEGORIES } from '../constants/categories';
import { BUILTIN_BLOCK_DEFS, customRecordToBlockDef } from '../data/blocks';
import { migrateLibraryConnectionGenders } from '../engine/connectionPolarity';
import { migrateLibraryConnectionGuides } from '../engine/connectionGuide';
import {
  formatBlockAutoLabelText,
  resolveCategoryLabelForAutoText,
} from '../engine/geometry';
import {
  combinePartCode,
  mergeSpecSuffixCatalogs,
  migrateLibraryPartCodes,
  normalizePartCodeSegment,
  PART_CODE_MIGRATION_VERSION,
  splitLegacyPartCode,
  upsertSpecSuffixMemory,
} from '../engine/materialCatalog';
import {
  ensurePersistentStorageRequested,
  hasUserLibraryData,
  loadLibraryFromStorage,
  loadLibrarySyncFromLocalStorage,
  normalizeLibraryPayload,
  saveLibraryToStorage,
  writeLibrarySyncToLocalStorage,
} from '../services/storage/persistence';
import {
  mergeSnapPreferenceCatalogs,
  sanitizeSnapPreferenceCatalog,
  upsertSnapPreferenceMemory,
  type SnapPreferenceObservation,
} from '../engine/snapPreferenceMemory';
import type {
  BlockAttributesConfig,
  BlockDef,
  CustomBlockRecord,
  CustomLibraryCategory,
  GroupBaseMaterialAttributes,
  LibraryBlockGroup,
  LibraryCategoryId,
  LibraryDisplayEntry,
  LibraryStoragePayload,
  SnapPreferenceCatalog,
  SpecSuffixCatalog,
} from '../types/block';
import type { CanvasElement } from '../types/element';
import type { OutputTableLayoutConfig } from '../types/project';
import { createUniqueId } from '../utils/id';

interface LibraryState {
  loaded: boolean;
  revision: number;
  activeCategory: LibraryCategoryId;
  favorites: string[];
  deletedBuiltinIds: string[];
  customBlocks: CustomBlockRecord[];
  categoryOrder: Partial<Record<LibraryCategoryId, string[]>>;
  categoryListOrder: string[];
  blockGroups: LibraryBlockGroup[];
  customCategories: CustomLibraryCategory[];
  deletedBuiltinCategoryIds: string[];
  blockMetadata: Record<string, BlockAttributesConfig>;
  specSuffixCatalog: SpecSuffixCatalog;
  snapPreferenceCatalog: SnapPreferenceCatalog;

  hydrate: () => Promise<void>;
  flushToStorage: () => void;
  syncFromExternalSnapshot: (rawJson: string | null) => void;
  applyCloudSnapshot: (payload: LibraryStoragePayload) => void;
  setActiveCategory: (cat: LibraryCategoryId) => void;
  restoreCategoryForProject: (cat?: LibraryCategoryId) => LibraryCategoryId;
  addCustomCategory: (name: string) => CustomLibraryCategory | null;
  renameCustomCategory: (id: string, name: string) => boolean;
  deleteCustomCategory: (id: string) => void;
  deleteCategory: (id: LibraryCategoryId) => void;
  reorderCategories: (orderedIds: string[]) => void;
  toggleFavorite: (defId: string) => void;
  insertCustomBlock: (
    block: CustomBlockRecord,
    targetCategory: LibraryCategoryId,
    insertIndex: number,
    initialMetadata?: BlockAttributesConfig
  ) => void;
  reorderBlock: (draggedEntryId: string, targetCategory: LibraryCategoryId, toIndex: number) => void;
  deleteBlock: (defId: string) => void;

  // 圖塊階段 1 基礎 4 項屬性（名稱 / 物料編號-前4碼 / 分類 / 單位）與圖塊群繼承
  updateBlockMetadata: (defId: string, patch: Partial<BlockAttributesConfig>) => void;
  updateCustomBlockOutputLayout: (blockId: string, layout: OutputTableLayoutConfig) => boolean;
  updateBlockGroupBaseAttributes: (groupId: string, attrs: GroupBaseMaterialAttributes) => boolean;
  renameBlockGroup: (groupId: string, rawName: string) => boolean;
  recordSpecSuffixMapping: (prefix: string, spec: string, suffix: string) => void;
  recordSnapPreference: (obs: SnapPreferenceObservation) => void;
  clearSnapPreferences: () => void;
  getBlockEffectiveDefaults: (defId: string) => Partial<CanvasElement>;

  // 圖塊群管理（合併、展開列調整順序、設為封面、移出、解散）
  mergeIntoGroup: (
    sourceEntryId: string,
    targetEntryId: string,
    category: LibraryCategoryId
  ) => LibraryBlockGroup | null;
  removeBlockFromGroup: (groupId: string, blockId: string, insertIndex?: number) => void;
  dissolveGroup: (groupId: string) => void;
  reorderGroupMember: (groupId: string, blockId: string, toIndex: number) => void;
  setGroupCoverBlock: (groupId: string, blockId: string) => void;

  getVisibleEntries: () => LibraryDisplayEntry[];
  getVisibleBlocks: () => BlockDef[];
  exportPayload: () => LibraryStoragePayload;
  importPayload: (data: LibraryStoragePayload, merge?: boolean) => void;
}

export function resolveEffectiveBlockDef(
  base: BlockDef,
  blockMetadata: Record<string, BlockAttributesConfig> = {},
  blockGroups: LibraryBlockGroup[] = [],
  allBaseBlocks?: BlockDef[]
): BlockDef {
  const meta = blockMetadata[base.id];
  const ownerGroup = blockGroups.find((g) => g.memberIds.includes(base.id));

  let resolvedName = meta?.name !== undefined ? meta.name.trim() : base.name;
  if (ownerGroup && meta?.name === undefined) {
    if (ownerGroup.name !== undefined) {
      resolvedName = ownerGroup.name.trim();
    } else if (ownerGroup.memberIds[0]) {
      const coverId = ownerGroup.memberIds[0];
      const coverMeta = blockMetadata[coverId];
      if (coverMeta?.name !== undefined) {
        resolvedName = coverMeta.name.trim();
      } else if (allBaseBlocks) {
        const coverBase = allBaseBlocks.find((b) => b.id === coverId);
        if (coverBase) resolvedName = coverBase.name;
      }
    }
  }

  const resolvedConnectionPoints = Array.isArray(meta?.connectionPoints)
    ? meta.connectionPoints
    : Array.isArray(base.connectionPoints)
      ? base.connectionPoints
      : [];
  const resolvedIsResizablePipe =
    meta?.isResizablePipe !== undefined
      ? Boolean(meta.isResizablePipe)
      : Boolean(base.isResizablePipe);

  const legacyMeta = splitLegacyPartCode(meta?.partCode ?? base.partCode);
  const resolvedPartCodePrefix = normalizePartCodeSegment(
    meta?.partCodePrefix !== undefined
      ? meta.partCodePrefix
      : ownerGroup?.partCodePrefix !== undefined
        ? ownerGroup.partCodePrefix
        : base.partCodePrefix || legacyMeta.prefix
  );
  const resolvedPartCodeSuffix = normalizePartCodeSegment(
    meta?.partCodeSuffix !== undefined
      ? meta.partCodeSuffix
      : ownerGroup?.partCodeSuffix !== undefined
        ? ownerGroup.partCodeSuffix
        : base.partCodeSuffix || legacyMeta.suffix
  );
  const resolvedSpec =
    meta?.spec !== undefined
      ? meta.spec
      : ownerGroup?.spec !== undefined
        ? ownerGroup.spec
        : base.diameter;

  const resolvedHasMaterialAttrs =
    meta?.hasMaterialAttrs !== undefined
      ? Boolean(meta.hasMaterialAttrs)
      : ownerGroup?.hasMaterialAttrs !== undefined
        ? Boolean(ownerGroup.hasMaterialAttrs)
        : base.hasMaterialAttrs;

  const resolvedDefaultColor =
    meta?.defaultColor !== undefined
      ? meta.defaultColor
      : ownerGroup?.defaultColor !== undefined
        ? ownerGroup.defaultColor
        : base.defaultColor;

  // 注意：BlockDef.category 亦決定該圖塊所在的右側分類頁籤，避免被圖塊群的 baseCategory 移出原頁籤
  const resolvedCategory = meta?.category || base.category;
  const resolvedMeasureMode =
    meta?.measureMode ||
    ownerGroup?.measureMode ||
    (resolvedIsResizablePipe ? 'METER' : base.measureMode || (base.isScalablePipe ? 'METER' : 'UNIT'));

  return {
    ...base,
    name: resolvedName,
    category: resolvedCategory,
    partCode:
      resolvedPartCodePrefix || resolvedPartCodeSuffix
        ? combinePartCode(resolvedPartCodePrefix, resolvedPartCodeSuffix)
        : meta?.partCode !== undefined
          ? meta.partCode
          : base.partCode,
    partCodePrefix: resolvedPartCodePrefix || undefined,
    partCodeSuffix: resolvedPartCodeSuffix || undefined,
    hasMaterialAttrs: resolvedHasMaterialAttrs,
    diameter: resolvedSpec,
    material: meta?.material !== undefined ? meta.material : base.material,
    defaultColor: resolvedDefaultColor,
    defaultAngle: meta?.defaultAngle !== undefined ? meta.defaultAngle : base.defaultAngle,
    defaultStrokeWidth:
      meta?.defaultStrokeWidth !== undefined
        ? meta.defaultStrokeWidth
        : ownerGroup?.defaultStrokeWidth !== undefined
          ? ownerGroup.defaultStrokeWidth
          : base.defaultStrokeWidth,
    defaultLengthM:
      meta?.defaultLengthM !== undefined
        ? meta.defaultLengthM
        : ownerGroup?.defaultLengthM !== undefined
          ? ownerGroup.defaultLengthM
          : base.defaultLengthM,
    defaultText:
      meta?.defaultText !== undefined
        ? meta.defaultText
        : ownerGroup?.defaultText !== undefined
          ? ownerGroup.defaultText
          : base.defaultText,
    defaultShowLabel:
      meta?.defaultShowLabel !== undefined
        ? meta.defaultShowLabel
        : ownerGroup?.defaultShowLabel !== undefined
          ? ownerGroup.defaultShowLabel
          : base.defaultShowLabel,
    defaultLabelOrientation:
      meta?.defaultLabelOrientation !== undefined
        ? meta.defaultLabelOrientation
        : ownerGroup?.defaultLabelOrientation !== undefined
          ? ownerGroup.defaultLabelOrientation
          : base.defaultLabelOrientation,
    defaultFontSize:
      meta?.defaultFontSize !== undefined
        ? meta.defaultFontSize
        : ownerGroup?.defaultFontSize !== undefined
          ? ownerGroup.defaultFontSize
          : base.defaultFontSize,
    defaultFontFamily:
      meta?.defaultFontFamily !== undefined
        ? meta.defaultFontFamily
        : ownerGroup?.defaultFontFamily !== undefined
          ? ownerGroup.defaultFontFamily
          : base.defaultFontFamily,
    defaultFontWeight:
      meta?.defaultFontWeight !== undefined
        ? meta.defaultFontWeight
        : ownerGroup?.defaultFontWeight !== undefined
          ? ownerGroup.defaultFontWeight
          : base.defaultFontWeight,
    defaultLabelColor:
      meta?.defaultLabelColor !== undefined
        ? meta.defaultLabelColor
        : ownerGroup?.defaultLabelColor !== undefined
          ? ownerGroup.defaultLabelColor
          : base.defaultLabelColor,
    measureMode: resolvedMeasureMode,
    connectionPoints: resolvedConnectionPoints,
    isResizablePipe: resolvedIsResizablePipe,
  };
}

function getAllPublicBlocks(
  deletedBuiltinIds: string[],
  customBlocks: CustomBlockRecord[],
  blockMetadata: Record<string, BlockAttributesConfig> = {},
  blockGroups: LibraryBlockGroup[] = []
): BlockDef[] {
  const raw: BlockDef[] = [
    ...BUILTIN_BLOCK_DEFS.filter((b) => !b.isDrawShape && !deletedBuiltinIds.includes(b.id)),
    ...customBlocks.map(customRecordToBlockDef),
  ];
  return raw.map((b) => resolveEffectiveBlockDef(b, blockMetadata, blockGroups, raw));
}

function getCategoryBaseBlocks(
  category: LibraryCategoryId,
  favorites: string[],
  deletedBuiltinIds: string[],
  customBlocks: CustomBlockRecord[],
  blockMetadata: Record<string, BlockAttributesConfig> = {},
  blockGroups: LibraryBlockGroup[] = []
): BlockDef[] {
  const allPublic = getAllPublicBlocks(deletedBuiltinIds, customBlocks, blockMetadata, blockGroups);
  if (category === 'FAVORITES') {
    return favorites
      .map((id) => allPublic.find((b) => b.id === id))
      .filter((b): b is BlockDef => Boolean(b));
  }
  return allPublic.filter((b) => b.category === category);
}

/** 計算指定分類的完整顯示項目順序（包含單一圖塊與圖塊群，不受搜尋關鍵字過濾） */
function buildCategoryEntries(
  category: LibraryCategoryId,
  favorites: string[],
  deletedBuiltinIds: string[],
  customBlocks: CustomBlockRecord[],
  categoryOrder: Partial<Record<LibraryCategoryId, string[]>>,
  blockGroups: LibraryBlockGroup[],
  blockMetadata: Record<string, BlockAttributesConfig> = {}
): LibraryDisplayEntry[] {
  const baseBlocks = getCategoryBaseBlocks(
    category,
    favorites,
    deletedBuiltinIds,
    customBlocks,
    blockMetadata,
    blockGroups
  );
  const byId = new Map(baseBlocks.map((b) => [b.id, b]));
  const baseRank = new Map(baseBlocks.map((b, i) => [b.id, i]));

  const entries: LibraryDisplayEntry[] = [];
  const groupedMemberIds = new Set<string>();

  // 「☆常用」分類固定僅呈現單獨圖塊，不設圖塊群
  if (category !== 'FAVORITES') {
    for (const g of blockGroups) {
      if (g.category !== category) continue;
      const members = g.memberIds
        .map((id) => byId.get(id))
        .filter((b): b is BlockDef => Boolean(b));
      if (members.length >= 2) {
        const sharedName = g.name?.trim() || members[0].name;
        const unifiedMembers = members.map((m) => ({ ...m, name: m.name || sharedName }));
        unifiedMembers.forEach((m) => groupedMemberIds.add(m.id));
        entries.push({
          kind: 'group',
          entryId: g.id,
          group: { ...g, name: sharedName, memberIds: unifiedMembers.map((m) => m.id) },
          members: unifiedMembers,
        });
      }
    }
  }

  for (const b of baseBlocks) {
    if (!groupedMemberIds.has(b.id)) {
      entries.push({
        kind: 'single',
        entryId: b.id,
        block: b,
      });
    }
  }

  const order = categoryOrder[category];
  if (order && order.length > 0) {
    const rank = new Map<string, number>();
    order.forEach((id, idx) => rank.set(id, idx));
    entries.sort((a, b) => {
      const ra = rank.has(a.entryId)
        ? rank.get(a.entryId)!
        : a.kind === 'group' && rank.has(a.members[0].id)
          ? rank.get(a.members[0].id)!
          : 99999 + (baseRank.get(a.kind === 'single' ? a.block.id : a.members[0].id) ?? 0);
      const rb = rank.has(b.entryId)
        ? rank.get(b.entryId)!
        : b.kind === 'group' && rank.has(b.members[0].id)
          ? rank.get(b.members[0].id)!
          : 99999 + (baseRank.get(b.kind === 'single' ? b.block.id : b.members[0].id) ?? 0);
      return ra - rb;
    });
  }

  return entries;
}

/** 清理已無效或成員剩 <= 1 的圖塊群，並將殘留的唯一成員放回原本順序位置 */
function cleanupGroupsAndOrders(
  blockGroups: LibraryBlockGroup[],
  categoryOrder: Partial<Record<LibraryCategoryId, string[]>>,
  favorites: string[],
  deletedBuiltinIds: string[],
  customBlocks: CustomBlockRecord[],
  blockMetadata: Record<string, BlockAttributesConfig> = {}
): {
  blockGroups: LibraryBlockGroup[];
  categoryOrder: Partial<Record<LibraryCategoryId, string[]>>;
} {
  const nextGroups: LibraryBlockGroup[] = [];
  const nextOrders: Partial<Record<LibraryCategoryId, string[]>> = { ...categoryOrder };

  for (const g of blockGroups) {
    // 常用區不設圖塊群：若舊資料中曾存在 FAVORITES 群組則自動攤開回單獨圖塊
    if (g.category === 'FAVORITES') {
      const curOrder = nextOrders.FAVORITES;
      if (curOrder) {
        nextOrders.FAVORITES = curOrder.flatMap((id) =>
          id === g.id ? g.memberIds : [id]
        );
      }
      continue;
    }
    const baseIds = new Set(
      getCategoryBaseBlocks(
        g.category,
        favorites,
        deletedBuiltinIds,
        customBlocks,
        blockMetadata,
        blockGroups
      ).map((b) => b.id)
    );
    const validMembers = Array.from(new Set(g.memberIds)).filter((id) => baseIds.has(id));
    if (validMembers.length >= 2) {
      nextGroups.push({ ...g, memberIds: validMembers });
    } else {
      const curOrder = nextOrders[g.category];
      if (curOrder) {
        nextOrders[g.category] = curOrder.flatMap((id) =>
          id === g.id ? validMembers : [id]
        );
      }
    }
  }

  return { blockGroups: nextGroups, categoryOrder: nextOrders };
}

function isCategoryNameTaken(
  name: string,
  customCategories: CustomLibraryCategory[],
  deletedBuiltinCategoryIds: string[],
  excludeId?: string
): boolean {
  const norm = name.trim().toLowerCase();
  if (!norm) return true;
  if (
    LIBRARY_CATEGORIES.some(
      (c) =>
        (c.id === 'FAVORITES' || !deletedBuiltinCategoryIds.includes(c.id)) &&
        (c.shortLabel.trim().toLowerCase() === norm || c.label.trim().toLowerCase() === norm)
    )
  ) {
    return true;
  }
  return customCategories.some(
    (c) => c.id !== excludeId && c.name.trim().toLowerCase() === norm
  );
}

function isValidCategoryId(
  catId: string | undefined,
  customCategories: CustomLibraryCategory[],
  deletedBuiltinCategoryIds: string[]
): catId is LibraryCategoryId {
  if (!catId) return false;
  if (catId === 'FAVORITES') return true;
  if (LIBRARY_CATEGORIES.some((c) => c.id === catId)) {
    return !deletedBuiltinCategoryIds.includes(catId);
  }
  return customCategories.some((c) => c.id === catId);
}

export interface OrderedLibraryCategory {
  id: Exclude<LibraryCategoryId, 'FAVORITES'>;
  label: string;
  isBuiltin: boolean;
}

/** 取得依照 categoryListOrder 排序後之所有可用類別（不含 FAVORITES） */
export function getOrderedLibraryCategories(
  customCategories: CustomLibraryCategory[] = [],
  deletedBuiltinCategoryIds: string[] = [],
  categoryListOrder: string[] = []
): OrderedLibraryCategory[] {
  const builtins: OrderedLibraryCategory[] = LIBRARY_CATEGORIES.filter(
    (c) => c.id !== 'FAVORITES' && !deletedBuiltinCategoryIds.includes(c.id)
  ).map((c) => ({
    id: c.id as Exclude<LibraryCategoryId, 'FAVORITES'>,
    label: c.shortLabel,
    isBuiltin: true,
  }));
  const customs: OrderedLibraryCategory[] = customCategories.map((c) => ({
    id: c.id as Exclude<LibraryCategoryId, 'FAVORITES'>,
    label: c.name,
    isBuiltin: false,
  }));
  const all = [...builtins, ...customs];
  if (!Array.isArray(categoryListOrder) || categoryListOrder.length === 0) {
    return all;
  }
  const orderIndex = new Map<string, number>();
  categoryListOrder.forEach((id, idx) => {
    if (!orderIndex.has(id)) orderIndex.set(id, idx);
  });
  return all
    .map((item, fallbackIdx) => ({
      item,
      rank: orderIndex.has(item.id) ? orderIndex.get(item.id)! : 10000 + fallbackIdx,
    }))
    .sort((a, b) => a.rank - b.rank)
    .map((x) => x.item);
}

type PersistableLibrarySlice = Pick<
  LibraryState,
  | 'revision'
  | 'activeCategory'
  | 'favorites'
  | 'deletedBuiltinIds'
  | 'customBlocks'
  | 'categoryOrder'
  | 'categoryListOrder'
  | 'blockGroups'
  | 'customCategories'
  | 'deletedBuiltinCategoryIds'
  | 'blockMetadata'
  | 'specSuffixCatalog'
  | 'snapPreferenceCatalog'
>;

let dirtyBeforeHydrate = false;

function buildPayloadFromSlice(s: PersistableLibrarySlice, revision: number): LibraryStoragePayload {
  return {
    format: 'GISO_LIBRARY',
    version: '3.0',
    updatedAt: new Date().toISOString(),
    revision,
    partCodeMigrationVersion: PART_CODE_MIGRATION_VERSION,
    activeCategory: s.activeCategory,
    favorites: s.favorites,
    deletedBuiltinIds: s.deletedBuiltinIds,
    customBlocks: s.customBlocks,
    categoryOrder: s.categoryOrder,
    categoryListOrder: s.categoryListOrder,
    blockGroups: s.blockGroups,
    customCategories: s.customCategories,
    deletedBuiltinCategoryIds: s.deletedBuiltinCategoryIds,
    blockMetadata: s.blockMetadata,
    specSuffixCatalog: s.specSuffixCatalog,
    snapPreferenceCatalog: s.snapPreferenceCatalog,
  };
}

function persistState(s: PersistableLibrarySlice, options?: { bumpRevision?: boolean }) {
  const bump = options?.bumpRevision !== false;
  const current = useLibraryStore.getState();
  const baseRev = Math.max(s.revision || 0, current.revision || 0);
  const nextRev = bump ? baseRev + 1 : baseRev;

  if (bump) {
    if (!current.loaded) {
      dirtyBeforeHydrate = true;
    }
    if (current.revision !== nextRev) {
      useLibraryStore.setState({ revision: nextRev });
    }
    ensurePersistentStorageRequested();
  }

  void saveLibraryToStorage(buildPayloadFromSlice(s, nextRev));
}

const syncSeed = loadLibrarySyncFromLocalStorage();
const initialCustomCategories = syncSeed?.customCategories || [];
const initialDeletedBuiltinCats = syncSeed?.deletedBuiltinCategoryIds || [];
const initialActiveCategory: LibraryCategoryId = isValidCategoryId(
  syncSeed?.activeCategory,
  initialCustomCategories,
  initialDeletedBuiltinCats
)
  ? syncSeed!.activeCategory!
  : 'FAVORITES';

export const useLibraryStore = create<LibraryState>((set, get) => ({
  loaded: Boolean(syncSeed),
  revision: syncSeed?.revision || 0,
  activeCategory: initialActiveCategory,
  favorites: syncSeed ? syncSeed.favorites : [...DEFAULT_FAVORITE_BLOCK_IDS],
  deletedBuiltinIds: syncSeed ? syncSeed.deletedBuiltinIds : [],
  customBlocks: syncSeed ? syncSeed.customBlocks : [],
  categoryOrder: syncSeed ? syncSeed.categoryOrder : {},
  categoryListOrder: syncSeed?.categoryListOrder || [],
  blockGroups: syncSeed?.blockGroups || [],
  customCategories: initialCustomCategories,
  deletedBuiltinCategoryIds: initialDeletedBuiltinCats,
  blockMetadata: syncSeed?.blockMetadata || {},
  specSuffixCatalog: syncSeed?.specSuffixCatalog || {},
  snapPreferenceCatalog: sanitizeSnapPreferenceCatalog(syncSeed?.snapPreferenceCatalog),

  hydrate: async () => {
    const data = await loadLibraryFromStorage();
    const cur = get();
    const wasDirtyBeforeHydrate = dirtyBeforeHydrate;
    dirtyBeforeHydrate = false;

    const storageCats = Array.isArray(data.customCategories) ? data.customCategories : [];
    const storageDeletedCats = Array.isArray(data.deletedBuiltinCategoryIds)
      ? data.deletedBuiltinCategoryIds
      : [];
    const storageMetadata =
      data.blockMetadata && typeof data.blockMetadata === 'object' ? data.blockMetadata : {};
    const storageCatalog =
      data.specSuffixCatalog && typeof data.specSuffixCatalog === 'object'
        ? data.specSuffixCatalog
        : {};
    const storageSnapPrefs = sanitizeSnapPreferenceCatalog(data.snapPreferenceCatalog);

    const storageBlockIds = new Set(data.customBlocks.map((b) => b.id));
    const storageGroupIds = new Set((data.blockGroups || []).map((g) => g.id));
    const storageCatIds = new Set(storageCats.map((c) => c.id));

    const hasUnsavedInMemoryAdditions =
      wasDirtyBeforeHydrate &&
      (cur.customBlocks.some((b) => !storageBlockIds.has(b.id)) ||
        cur.blockGroups.some((g) => !storageGroupIds.has(g.id)) ||
        cur.customCategories.some((c) => !storageCatIds.has(c.id)) ||
        Object.keys(cur.specSuffixCatalog || {}).length > 0 ||
        Object.keys(cur.snapPreferenceCatalog || {}).length > 0);

    let nextCustomBlocks = data.customBlocks;
    let nextBlockGroups = data.blockGroups || [];
    let nextCustomCategories = storageCats;
    let nextDeletedBuiltinCats = storageDeletedCats;
    let nextDeletedBuiltinIds = data.deletedBuiltinIds;
    let nextFavorites = data.favorites;
    let nextCategoryOrder = data.categoryOrder || {};
    let nextBlockMetadata = storageMetadata;
    let nextSpecSuffixCatalog = storageCatalog;
    let nextSnapPreferenceCatalog = storageSnapPrefs;

    // 若使用者在 hydrate 完成前就已建立新的圖塊／圖塊群／自訂分類／記憶庫，無損聯集合併（絕不遺失任何一邊）
    if (hasUnsavedInMemoryAdditions) {
      const seenBlockIds = new Set(cur.customBlocks.map((b) => b.id));
      nextCustomBlocks = [
        ...cur.customBlocks,
        ...data.customBlocks.filter((b) => !seenBlockIds.has(b.id)),
      ];

      const seenGroupIds = new Set(cur.blockGroups.map((g) => g.id));
      nextBlockGroups = [
        ...cur.blockGroups,
        ...(data.blockGroups || []).filter((g) => !seenGroupIds.has(g.id)),
      ];

      const seenCatIds = new Set(cur.customCategories.map((c) => c.id));
      nextCustomCategories = [
        ...cur.customCategories,
        ...storageCats.filter((c) => !seenCatIds.has(c.id)),
      ];

      nextFavorites = Array.from(new Set([...cur.favorites, ...data.favorites]));
      nextBlockMetadata = { ...storageMetadata, ...cur.blockMetadata };
      nextSpecSuffixCatalog = mergeSpecSuffixCatalogs(cur.specSuffixCatalog, storageCatalog);
      nextSnapPreferenceCatalog = mergeSnapPreferenceCatalogs(
        cur.snapPreferenceCatalog,
        storageSnapPrefs
      );
    }

    const cleaned = cleanupGroupsAndOrders(
      nextBlockGroups,
      nextCategoryOrder,
      nextFavorites,
      nextDeletedBuiltinIds,
      nextCustomBlocks,
      nextBlockMetadata
    );

    const nextActiveCategory: LibraryCategoryId = isValidCategoryId(
      data.activeCategory,
      nextCustomCategories,
      nextDeletedBuiltinCats
    )
      ? data.activeCategory
      : isValidCategoryId(cur.activeCategory, nextCustomCategories, nextDeletedBuiltinCats)
        ? cur.activeCategory
        : 'FAVORITES';

    const resolvedRevision = hasUnsavedInMemoryAdditions
      ? Math.max(cur.revision || 0, data.revision || 0) + 1
      : data.revision || 0;

    set({
      loaded: true,
      revision: resolvedRevision,
      activeCategory: nextActiveCategory,
      favorites: nextFavorites,
      deletedBuiltinIds: nextDeletedBuiltinIds,
      customBlocks: nextCustomBlocks,
      categoryOrder: cleaned.categoryOrder,
      categoryListOrder:
        hasUnsavedInMemoryAdditions && cur.categoryListOrder.length > 0
          ? cur.categoryListOrder
          : data.categoryListOrder || [],
      blockGroups: cleaned.blockGroups,
      customCategories: nextCustomCategories,
      deletedBuiltinCategoryIds: nextDeletedBuiltinCats,
      blockMetadata: nextBlockMetadata,
      specSuffixCatalog: nextSpecSuffixCatalog,
      snapPreferenceCatalog: nextSnapPreferenceCatalog,
    });

    if (hasUnsavedInMemoryAdditions) {
      void saveLibraryToStorage(buildPayloadFromSlice(get(), resolvedRevision));
    }
  },

  flushToStorage: () => {
    const s = get();
    const payload = buildPayloadFromSlice(s, s.revision);
    // 僅在已載入完成或確有使用者資料時落盤，絕不以空白未載入狀態覆蓋既定資料
    if (!s.loaded && !dirtyBeforeHydrate && !hasUserLibraryData(payload) && s.revision === 0) {
      return;
    }
    writeLibrarySyncToLocalStorage(payload);
    void saveLibraryToStorage(payload);
  },

  syncFromExternalSnapshot: (rawJson) => {
    if (!rawJson) return;
    try {
      const parsed = JSON.parse(rawJson) as Partial<LibraryStoragePayload>;
      if (!parsed || !Array.isArray(parsed.customBlocks)) return;
      const incoming = normalizeLibraryPayload(parsed);
      const cur = get();
      // 僅接收版本號嚴格較新的跨分頁異動，避免覆蓋本分頁更新的資料
      if ((incoming.revision || 0) <= (cur.revision || 0)) return;
      const nextCats = incoming.customCategories || [];
      const nextDelCats = incoming.deletedBuiltinCategoryIds || [];
      const nextMeta = incoming.blockMetadata || {};
      const nextCatalog = incoming.specSuffixCatalog || {};
      const nextSnapPrefs = sanitizeSnapPreferenceCatalog(incoming.snapPreferenceCatalog);
      const cleaned = cleanupGroupsAndOrders(
        incoming.blockGroups || [],
        incoming.categoryOrder || {},
        incoming.favorites,
        incoming.deletedBuiltinIds,
        incoming.customBlocks,
        nextMeta
      );
      const nextActiveCat: LibraryCategoryId = isValidCategoryId(
        cur.activeCategory,
        nextCats,
        nextDelCats
      )
        ? cur.activeCategory
        : isValidCategoryId(incoming.activeCategory, nextCats, nextDelCats)
          ? incoming.activeCategory
          : 'FAVORITES';
      set({
        loaded: true,
        revision: incoming.revision || 0,
        activeCategory: nextActiveCat,
        favorites: incoming.favorites,
        deletedBuiltinIds: incoming.deletedBuiltinIds,
        customBlocks: incoming.customBlocks,
        categoryOrder: cleaned.categoryOrder,
        categoryListOrder: incoming.categoryListOrder || [],
        blockGroups: cleaned.blockGroups,
        customCategories: nextCats,
        deletedBuiltinCategoryIds: nextDelCats,
        blockMetadata: nextMeta,
        specSuffixCatalog: nextCatalog,
        snapPreferenceCatalog: nextSnapPrefs,
      });
    } catch {
      // ignore invalid external JSON
    }
  },

  applyCloudSnapshot: (rawPayload) => {
    const incoming = normalizeLibraryPayload(rawPayload);
    const cur = get();
    const nextCats = incoming.customCategories || [];
    const nextDelCats = incoming.deletedBuiltinCategoryIds || [];
    const nextMeta = incoming.blockMetadata || {};
    const nextCatalog = incoming.specSuffixCatalog || {};
    const nextSnapPrefs = sanitizeSnapPreferenceCatalog(incoming.snapPreferenceCatalog);
    const cleaned = cleanupGroupsAndOrders(
      incoming.blockGroups || [],
      incoming.categoryOrder || {},
      incoming.favorites,
      incoming.deletedBuiltinIds,
      incoming.customBlocks,
      nextMeta
    );
    const nextActiveCat: LibraryCategoryId = isValidCategoryId(
      cur.activeCategory,
      nextCats,
      nextDelCats
    )
      ? cur.activeCategory
      : isValidCategoryId(incoming.activeCategory, nextCats, nextDelCats)
        ? incoming.activeCategory
        : 'FAVORITES';

    const finalRevision = incoming.revision || 0;
    set({
      loaded: true,
      revision: finalRevision,
      activeCategory: nextActiveCat,
      favorites: incoming.favorites,
      deletedBuiltinIds: incoming.deletedBuiltinIds,
      customBlocks: incoming.customBlocks,
      categoryOrder: cleaned.categoryOrder,
      categoryListOrder: incoming.categoryListOrder || [],
      blockGroups: cleaned.blockGroups,
      customCategories: nextCats,
      deletedBuiltinCategoryIds: nextDelCats,
      blockMetadata: nextMeta,
      specSuffixCatalog: nextCatalog,
      snapPreferenceCatalog: nextSnapPrefs,
    });
    void saveLibraryToStorage(buildPayloadFromSlice(get(), finalRevision));
  },

  setActiveCategory: (cat) => {
    const s = get();
    const resolved: LibraryCategoryId = isValidCategoryId(
      cat,
      s.customCategories,
      s.deletedBuiltinCategoryIds
    )
      ? cat
      : 'FAVORITES';
    if (s.activeCategory === resolved) return;
    set({ activeCategory: resolved });
    // 僅切換檢視頁籤不屬於圖塊庫資料異動，不得遞增 revision，避免誤觸發 GitHub 寫入限流或以舊資料覆蓋另一端
    persistState({ ...get(), activeCategory: resolved }, { bumpRevision: false });
  },

  restoreCategoryForProject: (cat) => {
    const s = get();
    const target: LibraryCategoryId = cat
      ? isValidCategoryId(cat, s.customCategories, s.deletedBuiltinCategoryIds)
        ? cat
        : 'FAVORITES'
      : isValidCategoryId(s.activeCategory, s.customCategories, s.deletedBuiltinCategoryIds)
        ? s.activeCategory
        : 'FAVORITES';
    if (s.activeCategory !== target) {
      set({ activeCategory: target });
      persistState({ ...get(), activeCategory: target }, { bumpRevision: false });
    }
    return target;
  },

  addCustomCategory: (rawName) => {
    const name = rawName.trim();
    const s = get();
    if (!name || isCategoryNameTaken(name, s.customCategories, s.deletedBuiltinCategoryIds)) {
      return null;
    }

    const created: CustomLibraryCategory = {
      id: createUniqueId('cat'),
      name,
      createdAt: new Date().toISOString(),
    };
    const nextCustomCategories = [...s.customCategories, created];
    const nextCategoryListOrder =
      s.categoryListOrder.length > 0 ? [...s.categoryListOrder, created.id] : s.categoryListOrder;
    set({
      customCategories: nextCustomCategories,
      categoryListOrder: nextCategoryListOrder,
      activeCategory: created.id,
    });
    persistState({
      ...get(),
      customCategories: nextCustomCategories,
      categoryListOrder: nextCategoryListOrder,
      activeCategory: created.id,
    });
    return created;
  },

  renameCustomCategory: (id, rawName) => {
    const name = rawName.trim();
    const s = get();
    if (!name || !s.customCategories.some((c) => c.id === id)) return false;
    if (isCategoryNameTaken(name, s.customCategories, s.deletedBuiltinCategoryIds, id)) {
      return false;
    }

    const nextCustomCategories = s.customCategories.map((c) =>
      c.id === id ? { ...c, name } : c
    );
    set({ customCategories: nextCustomCategories });
    persistState({ ...get(), customCategories: nextCustomCategories });
    return true;
  },

  deleteCustomCategory: (id) => {
    get().deleteCategory(id);
  },

  deleteCategory: (id) => {
    if (id === 'FAVORITES') return;
    const s = get();
    const isCustomCat = s.customCategories.some((c) => c.id === id);
    const isBuiltinCat = LIBRARY_CATEGORIES.some((c) => c.id === id);
    if (!isCustomCat && !isBuiltinCat) return;

    const nextCustomCategories = isCustomCat
      ? s.customCategories.filter((c) => c.id !== id)
      : s.customCategories;
    const nextDeletedBuiltinCats =
      isBuiltinCat && !s.deletedBuiltinCategoryIds.includes(id)
        ? [...s.deletedBuiltinCategoryIds, id]
        : s.deletedBuiltinCategoryIds;

    const removedCustomIds = new Set(
      s.customBlocks.filter((b) => b.category === id).map((b) => b.id)
    );
    const nextCustomBlocks = s.customBlocks.filter((b) => b.category !== id);
    const nextFavorites = s.favorites.filter((fid) => !removedCustomIds.has(fid));
    const nextBlockGroups = s.blockGroups.filter((g) => g.category !== id);
    const rawOrders: Partial<Record<LibraryCategoryId, string[]>> = {};
    for (const [k, ids] of Object.entries(s.categoryOrder)) {
      if (k === id || !Array.isArray(ids)) continue;
      rawOrders[k as LibraryCategoryId] = ids.filter((itemId) => !removedCustomIds.has(itemId));
    }

    const cleaned = cleanupGroupsAndOrders(
      nextBlockGroups,
      rawOrders,
      nextFavorites,
      s.deletedBuiltinIds,
      nextCustomBlocks,
      s.blockMetadata
    );
    const nextCategoryListOrder = s.categoryListOrder.filter((cid) => cid !== id);
    const nextActiveCategory = s.activeCategory === id ? 'FAVORITES' : s.activeCategory;

    set({
      customCategories: nextCustomCategories,
      deletedBuiltinCategoryIds: nextDeletedBuiltinCats,
      customBlocks: nextCustomBlocks,
      favorites: nextFavorites,
      blockGroups: cleaned.blockGroups,
      categoryOrder: cleaned.categoryOrder,
      categoryListOrder: nextCategoryListOrder,
      activeCategory: nextActiveCategory,
    });
    persistState({
      ...get(),
      activeCategory: nextActiveCategory,
      customCategories: nextCustomCategories,
      deletedBuiltinCategoryIds: nextDeletedBuiltinCats,
      customBlocks: nextCustomBlocks,
      favorites: nextFavorites,
      blockGroups: cleaned.blockGroups,
      categoryOrder: cleaned.categoryOrder,
      categoryListOrder: nextCategoryListOrder,
    });
  },

  reorderCategories: (orderedIds) => {
    const seen = new Set<string>();
    const nextList: string[] = [];
    for (const id of orderedIds) {
      if (!id || id === 'FAVORITES' || seen.has(id)) continue;
      seen.add(id);
      nextList.push(id);
    }
    set({ categoryListOrder: nextList });
    persistState({ ...get(), categoryListOrder: nextList });
  },

  toggleFavorite: (defId) => {
    const s = get();
    const exists = s.favorites.includes(defId);
    const nextFavorites = exists ? s.favorites.filter((id) => id !== defId) : [defId, ...s.favorites];

    const rawFavOrder = exists
      ? (s.categoryOrder.FAVORITES || s.favorites).filter((id) => id !== defId)
      : [defId, ...(s.categoryOrder.FAVORITES || s.favorites).filter((id) => id !== defId)];

    const cleaned = cleanupGroupsAndOrders(
      s.blockGroups,
      { ...s.categoryOrder, FAVORITES: rawFavOrder },
      nextFavorites,
      s.deletedBuiltinIds,
      s.customBlocks,
      s.blockMetadata
    );

    set({
      favorites: nextFavorites,
      categoryOrder: cleaned.categoryOrder,
      blockGroups: cleaned.blockGroups,
    });
    persistState({
      ...get(),
      favorites: nextFavorites,
      categoryOrder: cleaned.categoryOrder,
      blockGroups: cleaned.blockGroups,
    });
  },

  insertCustomBlock: (block, targetCategory, insertIndex, initialMetadata) => {
    const state = get();
    const nextCustomBlocks = [block, ...state.customBlocks];
    const nextBlockMetadata = initialMetadata
      ? {
          ...state.blockMetadata,
          [block.id]: {
            ...initialMetadata,
          },
        }
      : state.blockMetadata;
    let nextFavorites = state.favorites;

    if (targetCategory === 'FAVORITES' && !nextFavorites.includes(block.id)) {
      const favCopy = [...nextFavorites];
      const clamped = Math.max(0, Math.min(insertIndex, favCopy.length));
      favCopy.splice(clamped, 0, block.id);
      nextFavorites = favCopy;
    }

    const entriesBefore = buildCategoryEntries(
      targetCategory,
      state.favorites,
      state.deletedBuiltinIds,
      state.customBlocks,
      state.categoryOrder,
      state.blockGroups,
      state.blockMetadata
    );
    const nextCatOrderIds = entriesBefore.map((e) => e.entryId).filter((id) => id !== block.id);
    const clampedIdx = Math.max(0, Math.min(insertIndex, nextCatOrderIds.length));
    nextCatOrderIds.splice(clampedIdx, 0, block.id);

    const nextCategoryOrder: Partial<Record<LibraryCategoryId, string[]>> = {
      ...state.categoryOrder,
      [targetCategory]: nextCatOrderIds,
    };

    if (targetCategory === 'FAVORITES' && block.category !== 'FRAME_BLOCK') {
      const subBefore = buildCategoryEntries(
        block.category,
        state.favorites,
        state.deletedBuiltinIds,
        state.customBlocks,
        state.categoryOrder,
        state.blockGroups,
        state.blockMetadata
      ).map((e) => e.entryId);
      nextCategoryOrder[block.category] = [block.id, ...subBefore.filter((id) => id !== block.id)];
    }

    set({
      customBlocks: nextCustomBlocks,
      favorites: nextFavorites,
      categoryOrder: nextCategoryOrder,
      blockMetadata: nextBlockMetadata,
    });
    persistState({
      ...get(),
      customBlocks: nextCustomBlocks,
      favorites: nextFavorites,
      categoryOrder: nextCategoryOrder,
      blockMetadata: nextBlockMetadata,
    });
  },

  reorderBlock: (draggedEntryId, targetCategory, toIndex) => {
    const state = get();
    const fullIds = buildCategoryEntries(
      targetCategory,
      state.favorites,
      state.deletedBuiltinIds,
      state.customBlocks,
      state.categoryOrder,
      state.blockGroups,
      state.blockMetadata
    ).map((e) => e.entryId);

    const fromIndex = fullIds.indexOf(draggedEntryId);
    if (fromIndex === -1) return;

    const clampedRaw = Math.max(0, Math.min(toIndex, fullIds.length));
    if (clampedRaw === fromIndex || clampedRaw === fromIndex + 1) return;

    const nextOrder = [...fullIds];
    nextOrder.splice(fromIndex, 1);
    const insertAt = fromIndex < clampedRaw ? clampedRaw - 1 : clampedRaw;
    nextOrder.splice(insertAt, 0, draggedEntryId);

    const nextCategoryOrder: Partial<Record<LibraryCategoryId, string[]>> = {
      ...state.categoryOrder,
      [targetCategory]: nextOrder,
    };

    // 同步維護 favorites 列表，確保僅含單一圖塊 ID（避免把 groupId 誤塞入 favorites）
    let nextFavorites = state.favorites;
    if (targetCategory === 'FAVORITES') {
      const groupMap = new Map(
        state.blockGroups.filter((g) => g.category === 'FAVORITES').map((g) => [g.id, g.memberIds])
      );
      const flattened = nextOrder.flatMap((id) => groupMap.get(id) ?? [id]);
      nextFavorites = Array.from(new Set(flattened)).filter((id) => state.favorites.includes(id));
    }

    set({
      favorites: nextFavorites,
      categoryOrder: nextCategoryOrder,
    });
    persistState({
      ...get(),
      favorites: nextFavorites,
      categoryOrder: nextCategoryOrder,
    });
  },

  deleteBlock: (defId) => {
    const state = get();
    const isCustom = state.customBlocks.some((b) => b.id === defId);
    const nextCustomBlocks = isCustom ? state.customBlocks.filter((b) => b.id !== defId) : state.customBlocks;
    const nextDeletedBuiltins =
      !isCustom && !state.deletedBuiltinIds.includes(defId)
        ? [...state.deletedBuiltinIds, defId]
        : state.deletedBuiltinIds;
    const nextFavorites = state.favorites.filter((id) => id !== defId);

    const rawCategoryOrder: Partial<Record<LibraryCategoryId, string[]>> = {};
    for (const [k, ids] of Object.entries(state.categoryOrder)) {
      if (ids) {
        rawCategoryOrder[k as LibraryCategoryId] = ids.filter((id) => id !== defId);
      }
    }

    const cleaned = cleanupGroupsAndOrders(
      state.blockGroups.map((g) => ({
        ...g,
        memberIds: g.memberIds.filter((id) => id !== defId),
      })),
      rawCategoryOrder,
      nextFavorites,
      nextDeletedBuiltins,
      nextCustomBlocks,
      state.blockMetadata
    );

    set({
      customBlocks: nextCustomBlocks,
      deletedBuiltinIds: nextDeletedBuiltins,
      favorites: nextFavorites,
      categoryOrder: cleaned.categoryOrder,
      blockGroups: cleaned.blockGroups,
    });
    persistState({
      ...get(),
      customBlocks: nextCustomBlocks,
      deletedBuiltinIds: nextDeletedBuiltins,
      favorites: nextFavorites,
      categoryOrder: cleaned.categoryOrder,
      blockGroups: cleaned.blockGroups,
    });
  },

  updateBlockMetadata: (defId, patch) => {
    const state = get();
    const prevMeta = state.blockMetadata[defId] || {};
    const mergedMeta: BlockAttributesConfig = { ...prevMeta, ...patch };
    if (mergedMeta.name !== undefined) {
      mergedMeta.name = mergedMeta.name.trim();
    }
    if (mergedMeta.partCodePrefix !== undefined) {
      mergedMeta.partCodePrefix = normalizePartCodeSegment(mergedMeta.partCodePrefix);
    }
    if (mergedMeta.partCodeSuffix !== undefined) {
      mergedMeta.partCodeSuffix = normalizePartCodeSegment(mergedMeta.partCodeSuffix);
    }
    if (mergedMeta.spec !== undefined) {
      mergedMeta.spec = mergedMeta.spec.trim();
    }
    if (mergedMeta.partCodePrefix !== undefined || mergedMeta.partCodeSuffix !== undefined) {
      mergedMeta.partCode = combinePartCode(mergedMeta.partCodePrefix, mergedMeta.partCodeSuffix);
    }
    if (mergedMeta.defaultColor === '') {
      delete mergedMeta.defaultColor;
    }

    const nextMetadata: Record<string, BlockAttributesConfig> = {
      ...state.blockMetadata,
      [defId]: mergedMeta,
    };

    const hasNamePatch = patch.name !== undefined;
    const renamedTo = hasNamePatch ? patch.name!.trim() : undefined;
    const normalizedPrefix =
      patch.partCodePrefix !== undefined
        ? normalizePartCodeSegment(patch.partCodePrefix)
        : undefined;
    const normalizedSuffix =
      patch.partCodeSuffix !== undefined
        ? normalizePartCodeSegment(patch.partCodeSuffix)
        : undefined;

    // 若為自訂圖塊，同步更新 customBlocks 紀錄（個別圖塊微調不強行覆寫所屬圖塊群其他成員）
    const nextCustomBlocks = state.customBlocks.map((cb) => {
      if (cb.id !== defId) return cb;
      const nextP =
        normalizedPrefix !== undefined ? normalizedPrefix || undefined : cb.partCodePrefix;
      const nextS =
        normalizedSuffix !== undefined ? normalizedSuffix || undefined : cb.partCodeSuffix;
      return {
        ...cb,
        name: hasNamePatch ? renamedTo ?? '' : cb.name,
        category: patch.category || cb.category,
        partCode:
          patch.partCode !== undefined
            ? patch.partCode
            : normalizedPrefix !== undefined || normalizedSuffix !== undefined
              ? combinePartCode(nextP, nextS)
              : cb.partCode,
        partCodePrefix: nextP,
        partCodeSuffix: nextS,
        hasMaterialAttrs:
          patch.hasMaterialAttrs !== undefined
            ? Boolean(patch.hasMaterialAttrs)
            : cb.hasMaterialAttrs,
        spec: patch.spec !== undefined ? patch.spec.trim() : cb.spec,
        material: patch.material !== undefined ? patch.material : cb.material,
        defaultColor:
          patch.defaultColor !== undefined ? patch.defaultColor || undefined : cb.defaultColor,
        measureMode: patch.measureMode || (patch.isResizablePipe ? 'METER' : cb.measureMode),
        connectionPoints:
          patch.connectionPoints !== undefined ? patch.connectionPoints : cb.connectionPoints,
        isResizablePipe:
          patch.isResizablePipe !== undefined ? Boolean(patch.isResizablePipe) : cb.isResizablePipe,
      };
    });

    const cleaned = cleanupGroupsAndOrders(
      state.blockGroups,
      state.categoryOrder,
      state.favorites,
      state.deletedBuiltinIds,
      nextCustomBlocks,
      nextMetadata
    );

    set({
      blockMetadata: nextMetadata,
      customBlocks: nextCustomBlocks,
      blockGroups: cleaned.blockGroups,
      categoryOrder: cleaned.categoryOrder,
    });
    persistState({
      ...get(),
      blockMetadata: nextMetadata,
      customBlocks: nextCustomBlocks,
      blockGroups: cleaned.blockGroups,
      categoryOrder: cleaned.categoryOrder,
    });
  },

  updateCustomBlockOutputLayout: (blockId, layout) => {
    const state = get();
    const exists = state.customBlocks.some((cb) => cb.id === blockId);
    if (!exists) return false;
    const clonedLayout: OutputTableLayoutConfig = {
      ...(layout.paperSize ? { paperSize: layout.paperSize } : {}),
      ...(layout.tableScale !== undefined ? { tableScale: layout.tableScale } : {}),
      ...(layout.tableOffsetX !== undefined ? { tableOffsetX: layout.tableOffsetX } : {}),
      ...(layout.tableOffsetY !== undefined ? { tableOffsetY: layout.tableOffsetY } : {}),
      ...(layout.mainMask ? { mainMask: { ...layout.mainMask } } : {}),
      ...(layout.showMapMask !== undefined ? { showMapMask: layout.showMapMask } : {}),
      ...(layout.mapMask ? { mapMask: { ...layout.mapMask } } : {}),
      ...(Array.isArray(layout.dynamicFields)
        ? { dynamicFields: layout.dynamicFields.map((f) => ({ ...f })) }
        : {}),
    };
    const nextCustomBlocks = state.customBlocks.map((cb) =>
      cb.id === blockId ? { ...cb, outputLayout: clonedLayout } : cb
    );
    set({ customBlocks: nextCustomBlocks });
    persistState({
      ...get(),
      customBlocks: nextCustomBlocks,
    });
    return true;
  },

  updateBlockGroupBaseAttributes: (groupId, attrs) => {
    const state = get();
    const target = state.blockGroups.find((g) => g.id === groupId);
    if (!target) return false;

    const hasNamePatch = attrs.name !== undefined;
    const nextName = hasNamePatch ? attrs.name!.trim() : target.name;
    const nextPrefix =
      attrs.partCodePrefix !== undefined
        ? normalizePartCodeSegment(attrs.partCodePrefix)
        : target.partCodePrefix;
    const nextSuffix =
      attrs.partCodeSuffix !== undefined
        ? normalizePartCodeSegment(attrs.partCodeSuffix)
        : target.partCodeSuffix;
    const nextSpec = attrs.spec !== undefined ? attrs.spec.trim() : target.spec;
    const nextBaseCategory =
      attrs.baseCategory !== undefined
        ? attrs.baseCategory
        : attrs.category !== undefined
          ? attrs.category
          : target.baseCategory;
    const nextMeasureMode =
      attrs.measureMode !== undefined ? attrs.measureMode : target.measureMode;
    const nextHasMaterialAttrs =
      attrs.hasMaterialAttrs !== undefined
        ? Boolean(attrs.hasMaterialAttrs)
        : target.hasMaterialAttrs;

    const nextDefaultColor =
      attrs.defaultColor !== undefined
        ? attrs.defaultColor.trim() || undefined
        : target.defaultColor;
    const has = (k: keyof GroupBaseMaterialAttributes) =>
      Object.prototype.hasOwnProperty.call(attrs, k);

    const nextDefaultStrokeWidth = has('defaultStrokeWidth')
      ? attrs.defaultStrokeWidth
      : target.defaultStrokeWidth;
    const nextDefaultLengthM = has('defaultLengthM')
      ? attrs.defaultLengthM
      : target.defaultLengthM;
    const nextDefaultText = has('defaultText') ? attrs.defaultText : target.defaultText;
    const nextDefaultShowLabel = has('defaultShowLabel')
      ? attrs.defaultShowLabel
      : target.defaultShowLabel;
    const nextDefaultLabelOrientation = has('defaultLabelOrientation')
      ? attrs.defaultLabelOrientation
      : target.defaultLabelOrientation;
    const nextDefaultFontSize = has('defaultFontSize')
      ? attrs.defaultFontSize
      : target.defaultFontSize;
    const nextDefaultFontFamily = has('defaultFontFamily')
      ? attrs.defaultFontFamily
      : target.defaultFontFamily;
    const nextDefaultFontWeight = has('defaultFontWeight')
      ? attrs.defaultFontWeight
      : target.defaultFontWeight;
    const nextDefaultLabelColor = has('defaultLabelColor')
      ? attrs.defaultLabelColor
      : target.defaultLabelColor;

    const updatedGroup: LibraryBlockGroup = {
      ...target,
      name: nextName,
      partCodePrefix: nextPrefix || undefined,
      partCodeSuffix: nextSuffix || undefined,
      spec: nextSpec !== undefined ? nextSpec : target.spec,
      baseCategory: nextBaseCategory,
      measureMode: nextMeasureMode,
      hasMaterialAttrs: nextHasMaterialAttrs,
      defaultColor: nextDefaultColor,
      defaultStrokeWidth: nextDefaultStrokeWidth,
      defaultLengthM: nextDefaultLengthM,
      defaultText: nextDefaultText,
      defaultShowLabel: nextDefaultShowLabel,
      defaultLabelOrientation: nextDefaultLabelOrientation,
      defaultFontSize: nextDefaultFontSize,
      defaultFontFamily: nextDefaultFontFamily,
      defaultFontWeight: nextDefaultFontWeight,
      defaultLabelColor: nextDefaultLabelColor,
    };

    const nextGroups = state.blockGroups.map((g) => (g.id === groupId ? updatedGroup : g));

    // 圖塊群層級設定的屬性自動同步套用至群內全體成員（保留個別接續點與管段設定）
    const nextMetadata: Record<string, BlockAttributesConfig> = { ...state.blockMetadata };
    const stylePatchKeys: Array<keyof GroupBaseMaterialAttributes> = [
      'defaultColor',
      'defaultStrokeWidth',
      'defaultLengthM',
      'defaultText',
      'defaultShowLabel',
      'defaultLabelOrientation',
      'defaultFontSize',
      'defaultFontFamily',
      'defaultFontWeight',
      'defaultLabelColor',
    ];
    const hasAnyStyleKey = stylePatchKeys.some((k) => has(k));
    for (const memberId of target.memberIds) {
      const prev = nextMetadata[memberId];
      if (!prev && !hasAnyStyleKey) continue;
      const cleanedMeta: BlockAttributesConfig = prev ? { ...prev } : {};
      if (attrs.name !== undefined) delete cleanedMeta.name;
      if (attrs.partCodePrefix !== undefined) delete cleanedMeta.partCodePrefix;
      if (attrs.partCodeSuffix !== undefined) delete cleanedMeta.partCodeSuffix;
      if (attrs.spec !== undefined) delete cleanedMeta.spec;
      if (attrs.partCodePrefix !== undefined || attrs.partCodeSuffix !== undefined) {
        delete cleanedMeta.partCode;
      }
      if (attrs.category !== undefined || attrs.baseCategory !== undefined) {
        delete cleanedMeta.category;
        delete cleanedMeta.baseCategory;
      }
      if (attrs.measureMode !== undefined) delete cleanedMeta.measureMode;
      if (attrs.hasMaterialAttrs !== undefined) delete cleanedMeta.hasMaterialAttrs;
      if (has('defaultColor')) {
        if (nextDefaultColor !== undefined) cleanedMeta.defaultColor = nextDefaultColor;
        else delete cleanedMeta.defaultColor;
      }
      if (has('defaultStrokeWidth')) {
        if (nextDefaultStrokeWidth !== undefined) cleanedMeta.defaultStrokeWidth = nextDefaultStrokeWidth;
        else delete cleanedMeta.defaultStrokeWidth;
      }
      if (has('defaultLengthM')) {
        if (nextDefaultLengthM !== undefined) cleanedMeta.defaultLengthM = nextDefaultLengthM;
        else delete cleanedMeta.defaultLengthM;
      }
      if (has('defaultText')) {
        if (nextDefaultText !== undefined) cleanedMeta.defaultText = nextDefaultText;
        else delete cleanedMeta.defaultText;
      }
      if (has('defaultShowLabel')) {
        if (nextDefaultShowLabel !== undefined) cleanedMeta.defaultShowLabel = nextDefaultShowLabel;
        else delete cleanedMeta.defaultShowLabel;
      }
      if (has('defaultLabelOrientation')) {
        if (nextDefaultLabelOrientation !== undefined) cleanedMeta.defaultLabelOrientation = nextDefaultLabelOrientation;
        else delete cleanedMeta.defaultLabelOrientation;
      }
      if (has('defaultFontSize')) {
        if (nextDefaultFontSize !== undefined) cleanedMeta.defaultFontSize = nextDefaultFontSize;
        else delete cleanedMeta.defaultFontSize;
      }
      if (has('defaultFontFamily')) {
        if (nextDefaultFontFamily !== undefined) cleanedMeta.defaultFontFamily = nextDefaultFontFamily;
        else delete cleanedMeta.defaultFontFamily;
      }
      if (has('defaultFontWeight')) {
        if (nextDefaultFontWeight !== undefined) cleanedMeta.defaultFontWeight = nextDefaultFontWeight;
        else delete cleanedMeta.defaultFontWeight;
      }
      if (has('defaultLabelColor')) {
        if (nextDefaultLabelColor !== undefined) cleanedMeta.defaultLabelColor = nextDefaultLabelColor;
        else delete cleanedMeta.defaultLabelColor;
      }
      nextMetadata[memberId] = cleanedMeta;
    }

    const memberSet = new Set(target.memberIds);
    const nextCustomBlocks = state.customBlocks.map((cb) => {
      if (!memberSet.has(cb.id)) return cb;
      const memberP =
        attrs.partCodePrefix !== undefined ? nextPrefix || undefined : cb.partCodePrefix;
      const memberS =
        attrs.partCodeSuffix !== undefined ? nextSuffix || undefined : cb.partCodeSuffix;
      return {
        ...cb,
        name: hasNamePatch ? nextName ?? '' : cb.name,
        partCodePrefix: memberP,
        partCodeSuffix: memberS,
        partCode:
          attrs.partCodePrefix !== undefined || attrs.partCodeSuffix !== undefined
            ? combinePartCode(memberP, memberS)
            : cb.partCode,
        spec: attrs.spec !== undefined ? nextSpec : cb.spec,
        measureMode: nextMeasureMode || cb.measureMode,
        hasMaterialAttrs:
          nextHasMaterialAttrs !== undefined ? nextHasMaterialAttrs : cb.hasMaterialAttrs,
        defaultColor: attrs.defaultColor !== undefined ? nextDefaultColor : cb.defaultColor,
      };
    });

    set({
      blockGroups: nextGroups,
      blockMetadata: nextMetadata,
      customBlocks: nextCustomBlocks,
    });
    persistState({
      ...get(),
      blockGroups: nextGroups,
      blockMetadata: nextMetadata,
      customBlocks: nextCustomBlocks,
    });
    return true;
  },

  renameBlockGroup: (groupId, rawName) => {
    const name = rawName.trim();
    if (!name) return false;
    return get().updateBlockGroupBaseAttributes(groupId, { name });
  },

  recordSpecSuffixMapping: (prefix, spec, suffix) => {
    const p = normalizePartCodeSegment(prefix);
    const sp = (spec || '').trim();
    const sf = normalizePartCodeSegment(suffix);
    if (!p || !sp || !sf) return;

    const state = get();
    const nextCatalog = upsertSpecSuffixMemory(state.specSuffixCatalog, p, sp, sf);
    set({ specSuffixCatalog: nextCatalog });
    persistState({ ...get(), specSuffixCatalog: nextCatalog });
  },

  recordSnapPreference: (obs) => {
    const state = get();
    const nextSnapPrefs = upsertSnapPreferenceMemory(state.snapPreferenceCatalog, obs);
    set({ snapPreferenceCatalog: nextSnapPrefs });
    persistState({ ...get(), snapPreferenceCatalog: nextSnapPrefs });
  },

  clearSnapPreferences: () => {
    set({ snapPreferenceCatalog: {} });
    persistState({ ...get(), snapPreferenceCatalog: {} });
  },

  getBlockEffectiveDefaults: (defId) => {
    const state = get();
    const raw: BlockDef[] = [
      ...BUILTIN_BLOCK_DEFS,
      ...state.customBlocks.map(customRecordToBlockDef),
    ];
    const base = raw.find((b) => b.id === defId);
    if (!base) return {};
    const resolved = resolveEffectiveBlockDef(base, state.blockMetadata, state.blockGroups, raw);
    const meta = state.blockMetadata[defId];
    const ownerGroup = state.blockGroups.find((g) => g.memberIds.includes(defId));

    const resolvedCategory =
      meta?.baseCategory !== undefined
        ? meta.baseCategory
        : meta?.category !== undefined
          ? meta.category
          : ownerGroup?.baseCategory !== undefined
            ? ownerGroup.baseCategory
            : resolved.category !== '_DRAW_'
              ? resolved.category
              : '';
    const resolvedMeasureMode =
      resolved.measureMode ||
      (resolved.isResizablePipe || resolved.isScalablePipe ? 'METER' : 'UNIT');

    const legacy = splitLegacyPartCode(resolved.partCode);
    const prefix = normalizePartCodeSegment(resolved.partCodePrefix || legacy.prefix);
    const isSpecialLabelBlock =
      Boolean(resolved.isDrawShape || resolved.isFrame || resolved.defaultText) ||
      ['spec_leader', 'gps_of_dp', 'compass_north', 'building_line', 'ditch_line'].includes(
        resolved.id
      );
    const autoCategoryLabel = resolveCategoryLabelForAutoText(
      resolvedCategory,
      state.customCategories
    );
    const autoCustomText = isSpecialLabelBlock
      ? undefined
      : formatBlockAutoLabelText({
          category: autoCategoryLabel,
          diameter: '',
          pipeLabelLength: '',
        });

    return {
      blockName: resolved.name,
      // 圖塊庫繼承 4 項基礎屬性（名稱 / 前3碼 / 分類 / 單位）；規格與後6碼留待貼圖區畫布補齊
      // 未集齊全部 6 項屬性前一律視為「既設」（不計 BOM），並保留圖塊原有顏色不做強制覆寫
      partCode: '',
      partCodePrefix: prefix,
      partCodeSuffix: '',
      diameter: '',
      material: resolved.material ?? '',
      strokeColor: resolved.defaultColor || undefined,
      blockCategory: resolvedCategory,
      measureMode: resolvedMeasureMode,
      hasMaterialAttrs: true,
      installStatus: 'EXISTING',
      ...(resolved.defaultLengthM !== undefined ? { lengthM: resolved.defaultLengthM } : {}),
      ...(resolved.defaultAngle !== undefined ? { angle: resolved.defaultAngle } : {}),
      ...(autoCustomText !== undefined
        ? { customText: autoCustomText, isLabelManuallyEdited: false }
        : {}),
    };
  },

  mergeIntoGroup: (sourceEntryId, targetEntryId, category) => {
    if (category === 'FAVORITES') return null;
    if (!sourceEntryId || !targetEntryId || sourceEntryId === targetEntryId) return null;
    const state = get();
    const entries = buildCategoryEntries(
      category,
      state.favorites,
      state.deletedBuiltinIds,
      state.customBlocks,
      state.categoryOrder,
      state.blockGroups,
      state.blockMetadata
    );
    const currentOrder = entries.map((e) => e.entryId);

    // 支援傳入群組內某成員 ID（例如從展開列把成員拖到另一張卡片上合併）
    const sourceEntry = entries.find((e) => e.entryId === sourceEntryId);
    const sourceOwnerGroup = !sourceEntry
      ? state.blockGroups.find((g) => g.category === category && g.memberIds.includes(sourceEntryId))
      : undefined;
    const targetEntry = entries.find((e) => e.entryId === targetEntryId);
    if (!targetEntry) return null;
    if (!sourceEntry && !sourceOwnerGroup) return null;
    if (sourceOwnerGroup && targetEntry.kind === 'group' && sourceOwnerGroup.id === targetEntry.group.id) {
      return null;
    }

    const incomingIds = sourceEntry
      ? sourceEntry.kind === 'group'
        ? sourceEntry.group.memberIds
        : [sourceEntry.block.id]
      : [sourceEntryId];

    let nextGroups = [...state.blockGroups];
    let nextOrder = [...currentOrder];

    // 若來源是某個既有群組裡的單顆成員，先把它從原群組移出
    if (sourceOwnerGroup) {
      nextGroups = nextGroups.map((g) =>
        g.id === sourceOwnerGroup.id
          ? { ...g, memberIds: g.memberIds.filter((id) => id !== sourceEntryId) }
          : g
      );
    }

    // 若來源本身是另一個圖塊群，將其解散併入目標
    if (sourceEntry?.kind === 'group') {
      nextGroups = nextGroups.filter((g) => g.id !== sourceEntry.group.id);
      nextOrder = nextOrder.filter((id) => id !== sourceEntry.group.id);
    } else if (sourceEntry?.kind === 'single') {
      nextOrder = nextOrder.filter((id) => id !== sourceEntry.block.id);
    }

    let resultGroup: LibraryBlockGroup;
    if (targetEntry.kind === 'group') {
      const mergedMembers = Array.from(new Set([...targetEntry.group.memberIds, ...incomingIds]));
      const sharedName = targetEntry.group.name?.trim() || targetEntry.members[0]?.name || '圖塊群';
      resultGroup = { ...targetEntry.group, name: sharedName, memberIds: mergedMembers };
      nextGroups = nextGroups.map((g) => (g.id === resultGroup.id ? resultGroup : g));
    } else {
      // 目標為單一圖塊：目標固定排在第 0 格當封面，且全群共享目標圖塊名稱
      resultGroup = {
        id: createUniqueId('libgrp'),
        category,
        name: targetEntry.block.name,
        memberIds: Array.from(new Set([targetEntry.block.id, ...incomingIds])),
        createdAt: new Date().toISOString(),
      };
      nextGroups.push(resultGroup);
      nextOrder = nextOrder.map((id) => (id === targetEntry.block.id ? resultGroup.id : id));
    }

    const cleaned = cleanupGroupsAndOrders(
      nextGroups,
      { ...state.categoryOrder, [category]: nextOrder },
      state.favorites,
      state.deletedBuiltinIds,
      state.customBlocks,
      state.blockMetadata
    );

    set({
      blockGroups: cleaned.blockGroups,
      categoryOrder: cleaned.categoryOrder,
    });
    persistState({
      ...get(),
      blockGroups: cleaned.blockGroups,
      categoryOrder: cleaned.categoryOrder,
    });
    return cleaned.blockGroups.find((g) => g.id === resultGroup.id) || resultGroup;
  },

  removeBlockFromGroup: (groupId, blockId, insertIndex) => {
    const state = get();
    const target = state.blockGroups.find((g) => g.id === groupId);
    if (!target || !target.memberIds.includes(blockId)) return;

    const category = target.category;
    const entries = buildCategoryEntries(
      category,
      state.favorites,
      state.deletedBuiltinIds,
      state.customBlocks,
      state.categoryOrder,
      state.blockGroups,
      state.blockMetadata
    );
    const currentOrder = entries.map((e) => e.entryId);
    const remaining = target.memberIds.filter((id) => id !== blockId);

    let nextGroups: LibraryBlockGroup[];
    let nextOrder = [...currentOrder];
    const groupIdx = nextOrder.indexOf(groupId);

    if (remaining.length <= 1) {
      // 僅剩 1 顆以下 → 自動解散群組，將殘留單顆放回群組原位
      nextGroups = state.blockGroups.filter((g) => g.id !== groupId);
      if (groupIdx >= 0) {
        nextOrder.splice(groupIdx, 1, ...remaining);
      } else {
        nextOrder.push(...remaining);
      }
    } else {
      nextGroups = state.blockGroups.map((g) =>
        g.id === groupId ? { ...g, memberIds: remaining } : g
      );
    }

    // 將移出的圖塊插入到指定位置（或緊接在原群組後面）
    nextOrder = nextOrder.filter((id) => id !== blockId);
    const resolvedIdx =
      insertIndex !== undefined
        ? Math.max(0, Math.min(insertIndex, nextOrder.length))
        : groupIdx >= 0
          ? Math.min(groupIdx + 1, nextOrder.length)
          : nextOrder.length;
    nextOrder.splice(resolvedIdx, 0, blockId);

    const nextCategoryOrder: Partial<Record<LibraryCategoryId, string[]>> = {
      ...state.categoryOrder,
      [category]: nextOrder,
    };

    set({
      blockGroups: nextGroups,
      categoryOrder: nextCategoryOrder,
    });
    persistState({
      ...get(),
      blockGroups: nextGroups,
      categoryOrder: nextCategoryOrder,
    });
  },

  dissolveGroup: (groupId) => {
    const state = get();
    const target = state.blockGroups.find((g) => g.id === groupId);
    if (!target) return;

    const category = target.category;
    const entries = buildCategoryEntries(
      category,
      state.favorites,
      state.deletedBuiltinIds,
      state.customBlocks,
      state.categoryOrder,
      state.blockGroups,
      state.blockMetadata
    );
    const currentOrder = entries.map((e) => e.entryId);
    const nextOrder = currentOrder.flatMap((id) => (id === groupId ? target.memberIds : [id]));

    const nextGroups = state.blockGroups.filter((g) => g.id !== groupId);
    const nextCategoryOrder: Partial<Record<LibraryCategoryId, string[]>> = {
      ...state.categoryOrder,
      [category]: nextOrder,
    };

    set({
      blockGroups: nextGroups,
      categoryOrder: nextCategoryOrder,
    });
    persistState({
      ...get(),
      blockGroups: nextGroups,
      categoryOrder: nextCategoryOrder,
    });
  },

  reorderGroupMember: (groupId, blockId, toIndex) => {
    const state = get();
    const target = state.blockGroups.find((g) => g.id === groupId);
    if (!target) return;

    const fromIndex = target.memberIds.indexOf(blockId);
    if (fromIndex === -1) return;

    const clampedRaw = Math.max(0, Math.min(toIndex, target.memberIds.length));
    if (clampedRaw === fromIndex || clampedRaw === fromIndex + 1) return;

    const nextMembers = [...target.memberIds];
    nextMembers.splice(fromIndex, 1);
    const insertAt = fromIndex < clampedRaw ? clampedRaw - 1 : clampedRaw;
    nextMembers.splice(insertAt, 0, blockId);

    const nextGroups = state.blockGroups.map((g) =>
      g.id === groupId ? { ...g, memberIds: nextMembers } : g
    );

    set({ blockGroups: nextGroups });
    persistState({ ...get(), blockGroups: nextGroups });
  },

  setGroupCoverBlock: (groupId, blockId) => {
    const state = get();
    const target = state.blockGroups.find((g) => g.id === groupId);
    if (!target || !target.memberIds.includes(blockId) || target.memberIds[0] === blockId) return;

    const nextMembers = [blockId, ...target.memberIds.filter((id) => id !== blockId)];
    const nextGroups = state.blockGroups.map((g) =>
      g.id === groupId ? { ...g, memberIds: nextMembers } : g
    );

    set({ blockGroups: nextGroups });
    persistState({ ...get(), blockGroups: nextGroups });
  },

  getVisibleEntries: () => {
    const {
      activeCategory,
      favorites,
      deletedBuiltinIds,
      customBlocks,
      categoryOrder,
      blockGroups,
      blockMetadata,
    } = get();

    return buildCategoryEntries(
      activeCategory,
      favorites,
      deletedBuiltinIds,
      customBlocks,
      categoryOrder,
      blockGroups,
      blockMetadata
    );
  },

  getVisibleBlocks: () => {
    const entries = get().getVisibleEntries();
    return entries.flatMap((e) => (e.kind === 'single' ? [e.block] : e.members));
  },

  exportPayload: () => {
    const s = get();
    return {
      format: 'GISO_LIBRARY',
      version: '3.0',
      updatedAt: new Date().toISOString(),
      revision: s.revision,
      partCodeMigrationVersion: PART_CODE_MIGRATION_VERSION,
      activeCategory: s.activeCategory,
      favorites: s.favorites,
      deletedBuiltinIds: s.deletedBuiltinIds,
      customBlocks: s.customBlocks,
      categoryOrder: s.categoryOrder,
      categoryListOrder: s.categoryListOrder,
      blockGroups: s.blockGroups,
      customCategories: s.customCategories,
      deletedBuiltinCategoryIds: s.deletedBuiltinCategoryIds,
      blockMetadata: s.blockMetadata,
      specSuffixCatalog: s.specSuffixCatalog,
      snapPreferenceCatalog: s.snapPreferenceCatalog,
    };
  },

  importPayload: (rawData, merge = true) => {
    const partMigrated = migrateLibraryPartCodes(rawData);
    const genderMigrated = migrateLibraryConnectionGenders(partMigrated, BUILTIN_BLOCK_DEFS).payload;
    const data = migrateLibraryConnectionGuides(genderMigrated, BUILTIN_BLOCK_DEFS).payload;
    const s = get();
    const incomingCustom = Array.isArray(data.customBlocks) ? data.customBlocks : [];
    const incomingCustomById = new Map(incomingCustom.map((b) => [b.id, b] as const));
    const existingIds = new Set(s.customBlocks.map((b) => b.id));
    const nextCustomBlocks = merge
      ? [
          ...incomingCustom.filter((b) => !existingIds.has(b.id)),
          ...s.customBlocks.map((b) => incomingCustomById.get(b.id) ?? b),
        ]
      : incomingCustom;

    const nextFavorites = merge
      ? Array.from(new Set([...(data.favorites || []), ...s.favorites]))
      : data.favorites || [...DEFAULT_FAVORITE_BLOCK_IDS];

    const nextDeletedBuiltins = merge
      ? s.deletedBuiltinIds
      : Array.isArray(data.deletedBuiltinIds)
        ? data.deletedBuiltinIds
        : [];

    const nextCategoryOrder = merge
      ? { ...s.categoryOrder, ...(data.categoryOrder || {}) }
      : data.categoryOrder || {};

    const incomingCatListOrder = Array.isArray(data.categoryListOrder) ? data.categoryListOrder : [];
    const nextCategoryListOrder = merge
      ? s.categoryListOrder.length > 0
        ? Array.from(new Set([...s.categoryListOrder, ...incomingCatListOrder]))
        : incomingCatListOrder
      : incomingCatListOrder;

    const incomingGroups = Array.isArray(data.blockGroups) ? data.blockGroups : [];
    const incomingGroupById = new Map(incomingGroups.map((g) => [g.id, g] as const));
    const existingGroupIds = new Set(s.blockGroups.map((g) => g.id));
    const nextBlockGroups = merge
      ? [
          ...s.blockGroups.map((g) => incomingGroupById.get(g.id) ?? g),
          ...incomingGroups.filter((g) => !existingGroupIds.has(g.id)),
        ]
      : incomingGroups;

    const incomingCats = Array.isArray(data.customCategories) ? data.customCategories : [];
    const incomingCatById = new Map(incomingCats.map((c) => [c.id, c] as const));
    const existingCatIds = new Set(s.customCategories.map((c) => c.id));
    const nextCustomCategories = merge
      ? [
          ...s.customCategories.map((c) => incomingCatById.get(c.id) ?? c),
          ...incomingCats.filter((c) => !existingCatIds.has(c.id)),
        ]
      : incomingCats;

    const nextDeletedBuiltinCats = merge
      ? s.deletedBuiltinCategoryIds
      : Array.isArray(data.deletedBuiltinCategoryIds)
        ? data.deletedBuiltinCategoryIds
        : [];

    const incomingMetadata =
      data.blockMetadata && typeof data.blockMetadata === 'object' ? data.blockMetadata : {};
    let nextBlockMetadata = incomingMetadata;
    if (merge) {
      nextBlockMetadata = { ...s.blockMetadata };
      for (const [metaId, metaVal] of Object.entries(incomingMetadata)) {
        nextBlockMetadata[metaId] = {
          ...(s.blockMetadata[metaId] || {}),
          ...metaVal,
        };
      }
    }

    const incomingCatalog =
      data.specSuffixCatalog && typeof data.specSuffixCatalog === 'object'
        ? data.specSuffixCatalog
        : {};
    const nextSpecSuffixCatalog = merge
      ? mergeSpecSuffixCatalogs(s.specSuffixCatalog, incomingCatalog)
      : incomingCatalog;

    const incomingSnapPrefs = sanitizeSnapPreferenceCatalog(data.snapPreferenceCatalog);
    const nextSnapPreferenceCatalog = merge
      ? mergeSnapPreferenceCatalogs(s.snapPreferenceCatalog, incomingSnapPrefs)
      : incomingSnapPrefs;

    const cleaned = cleanupGroupsAndOrders(
      nextBlockGroups,
      nextCategoryOrder,
      nextFavorites,
      nextDeletedBuiltins,
      nextCustomBlocks,
      nextBlockMetadata
    );

    const nextActiveCategory: LibraryCategoryId =
      !merge && isValidCategoryId(data.activeCategory, nextCustomCategories, nextDeletedBuiltinCats)
        ? data.activeCategory
        : isValidCategoryId(s.activeCategory, nextCustomCategories, nextDeletedBuiltinCats)
          ? s.activeCategory
          : 'FAVORITES';

    set({
      activeCategory: nextActiveCategory,
      customBlocks: nextCustomBlocks,
      favorites: nextFavorites,
      deletedBuiltinIds: nextDeletedBuiltins,
      categoryOrder: cleaned.categoryOrder,
      categoryListOrder: nextCategoryListOrder,
      blockGroups: cleaned.blockGroups,
      customCategories: nextCustomCategories,
      deletedBuiltinCategoryIds: nextDeletedBuiltinCats,
      blockMetadata: nextBlockMetadata,
      specSuffixCatalog: nextSpecSuffixCatalog,
      snapPreferenceCatalog: nextSnapPreferenceCatalog,
    });
    persistState({
      ...get(),
      activeCategory: nextActiveCategory,
      customBlocks: nextCustomBlocks,
      favorites: nextFavorites,
      deletedBuiltinIds: nextDeletedBuiltins,
      categoryOrder: cleaned.categoryOrder,
      categoryListOrder: nextCategoryListOrder,
      blockGroups: cleaned.blockGroups,
      customCategories: nextCustomCategories,
      deletedBuiltinCategoryIds: nextDeletedBuiltinCats,
      blockMetadata: nextBlockMetadata,
      specSuffixCatalog: nextSpecSuffixCatalog,
      snapPreferenceCatalog: nextSnapPreferenceCatalog,
    });
  },
}));
