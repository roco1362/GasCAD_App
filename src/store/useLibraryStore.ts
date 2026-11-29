import { create } from 'zustand';
import { DEFAULT_FAVORITE_BLOCK_IDS } from '../constants/categories';
import { BUILTIN_BLOCK_DEFS, customRecordToBlockDef } from '../data/blocks';
import {
  loadLibraryFromStorage,
  loadLibrarySyncFromLocalStorage,
  saveLibraryToStorage,
} from '../services/storage/persistence';
import type { BlockDef, CustomBlockRecord, LibraryCategoryId, LibraryStoragePayload } from '../types/block';

interface LibraryState {
  loaded: boolean;
  activeCategory: LibraryCategoryId;
  searchQuery: string;
  favorites: string[];
  deletedBuiltinIds: string[];
  customBlocks: CustomBlockRecord[];
  categoryOrder: Partial<Record<LibraryCategoryId, string[]>>;

  hydrate: () => Promise<void>;
  setActiveCategory: (cat: LibraryCategoryId) => void;
  setSearchQuery: (q: string) => void;
  toggleFavorite: (defId: string) => void;
  insertCustomBlock: (block: CustomBlockRecord, targetCategory: LibraryCategoryId, insertIndex: number) => void;
  reorderBlock: (draggedId: string, targetCategory: LibraryCategoryId, toIndex: number) => void;
  deleteBlock: (defId: string) => void;
  getVisibleBlocks: () => BlockDef[];
  exportPayload: () => LibraryStoragePayload;
  importPayload: (data: LibraryStoragePayload, merge?: boolean) => void;
}

function getCategoryOrderedIds(
  category: LibraryCategoryId,
  favorites: string[],
  deletedBuiltinIds: string[],
  customBlocks: CustomBlockRecord[],
  categoryOrder: Partial<Record<LibraryCategoryId, string[]>>
): string[] {
  const allPublic: BlockDef[] = [
    ...BUILTIN_BLOCK_DEFS.filter((b) => !b.isDrawShape && !deletedBuiltinIds.includes(b.id)),
    ...customBlocks.map(customRecordToBlockDef),
  ];

  let list: BlockDef[];
  if (category === 'FAVORITES') {
    list = favorites
      .map((id) => allPublic.find((b) => b.id === id))
      .filter((b): b is BlockDef => Boolean(b));
  } else {
    list = allPublic.filter((b) => b.category === category);
  }

  const order = categoryOrder[category];
  if (order && order.length > 0) {
    const rank = new Map<string, number>();
    order.forEach((id, idx) => rank.set(id, idx));
    list.sort((a, b) => {
      const ra = rank.has(a.id) ? rank.get(a.id)! : 99999;
      const rb = rank.has(b.id) ? rank.get(b.id)! : 99999;
      return ra - rb;
    });
  }

  return list.map((b) => b.id);
}

function persistState(s: Pick<LibraryState, 'favorites' | 'deletedBuiltinIds' | 'customBlocks' | 'categoryOrder'>) {
  void saveLibraryToStorage({
    format: 'GISO_LIBRARY',
    version: '3.0',
    updatedAt: new Date().toISOString(),
    favorites: s.favorites,
    deletedBuiltinIds: s.deletedBuiltinIds,
    customBlocks: s.customBlocks,
    categoryOrder: s.categoryOrder,
  });
}

const syncSeed = loadLibrarySyncFromLocalStorage();

export const useLibraryStore = create<LibraryState>((set, get) => ({
  loaded: Boolean(syncSeed),
  activeCategory: 'FAVORITES',
  searchQuery: '',
  favorites: syncSeed ? syncSeed.favorites : [...DEFAULT_FAVORITE_BLOCK_IDS],
  deletedBuiltinIds: syncSeed ? syncSeed.deletedBuiltinIds : [],
  customBlocks: syncSeed ? syncSeed.customBlocks : [],
  categoryOrder: syncSeed ? syncSeed.categoryOrder : {},

  hydrate: async () => {
    const data = await loadLibraryFromStorage();
    set({
      loaded: true,
      favorites: data.favorites,
      deletedBuiltinIds: data.deletedBuiltinIds,
      customBlocks: data.customBlocks,
      categoryOrder: data.categoryOrder || {},
    });
  },

  setActiveCategory: (cat) => set({ activeCategory: cat }),
  setSearchQuery: (q) => set({ searchQuery: q }),

  toggleFavorite: (defId) => {
    const s = get();
    const exists = s.favorites.includes(defId);
    const nextFavorites = exists ? s.favorites.filter((id) => id !== defId) : [defId, ...s.favorites];
    const nextFavOrder = exists
      ? (s.categoryOrder.FAVORITES || s.favorites).filter((id) => id !== defId)
      : [defId, ...(s.categoryOrder.FAVORITES || s.favorites).filter((id) => id !== defId)];

    const nextCategoryOrder = {
      ...s.categoryOrder,
      FAVORITES: nextFavOrder,
    };

    set({ favorites: nextFavorites, categoryOrder: nextCategoryOrder });
    persistState({ ...get(), favorites: nextFavorites, categoryOrder: nextCategoryOrder });
  },

  insertCustomBlock: (block, targetCategory, insertIndex) => {
    const state = get();
    const nextCustomBlocks = [block, ...state.customBlocks];
    let nextFavorites = state.favorites;

    if (targetCategory === 'FAVORITES' && !nextFavorites.includes(block.id)) {
      const favCopy = [...nextFavorites];
      const clamped = Math.max(0, Math.min(insertIndex, favCopy.length));
      favCopy.splice(clamped, 0, block.id);
      nextFavorites = favCopy;
    }

    // 使用完整分類順序（不受搜尋過濾干擾）計算插入位置並永久記憶
    const fullBefore = getCategoryOrderedIds(
      targetCategory,
      state.favorites,
      state.deletedBuiltinIds,
      state.customBlocks,
      state.categoryOrder
    );
    const nextCatOrderIds = fullBefore.filter((id) => id !== block.id);
    const clampedIdx = Math.max(0, Math.min(insertIndex, nextCatOrderIds.length));
    nextCatOrderIds.splice(clampedIdx, 0, block.id);

    const nextCategoryOrder: Partial<Record<LibraryCategoryId, string[]>> = {
      ...state.categoryOrder,
      [targetCategory]: nextCatOrderIds,
    };

    // 若在「☆常用」分類拖入新增，同步把它放在所屬分類頂部，切分類也一定找得到
    if (targetCategory === 'FAVORITES' && block.category !== 'FRAME_BLOCK') {
      const subBefore = getCategoryOrderedIds(
        block.category,
        state.favorites,
        state.deletedBuiltinIds,
        state.customBlocks,
        state.categoryOrder
      );
      nextCategoryOrder[block.category] = [block.id, ...subBefore.filter((id) => id !== block.id)];
    }

    set({
      customBlocks: nextCustomBlocks,
      favorites: nextFavorites,
      categoryOrder: nextCategoryOrder,
    });
    persistState({
      ...get(),
      customBlocks: nextCustomBlocks,
      favorites: nextFavorites,
      categoryOrder: nextCategoryOrder,
    });
  },

  reorderBlock: (draggedId, targetCategory, toIndex) => {
    const state = get();
    const fullIds = getCategoryOrderedIds(
      targetCategory,
      state.favorites,
      state.deletedBuiltinIds,
      state.customBlocks,
      state.categoryOrder
    );

    const fromIndex = fullIds.indexOf(draggedId);
    if (fromIndex === -1) return;

    const clampedRaw = Math.max(0, Math.min(toIndex, fullIds.length));
    // 移動到原本相同位置（或緊鄰自身下方）就不需更動
    if (clampedRaw === fromIndex || clampedRaw === fromIndex + 1) return;

    const nextOrder = [...fullIds];
    nextOrder.splice(fromIndex, 1);
    const insertAt = fromIndex < clampedRaw ? clampedRaw - 1 : clampedRaw;
    nextOrder.splice(insertAt, 0, draggedId);

    const nextCategoryOrder: Partial<Record<LibraryCategoryId, string[]>> = {
      ...state.categoryOrder,
      [targetCategory]: nextOrder,
    };
    const nextFavorites = targetCategory === 'FAVORITES' ? nextOrder : state.favorites;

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

    const nextCategoryOrder: Partial<Record<LibraryCategoryId, string[]>> = {};
    for (const [k, ids] of Object.entries(state.categoryOrder)) {
      if (ids) {
        nextCategoryOrder[k as LibraryCategoryId] = ids.filter((id) => id !== defId);
      }
    }

    set({
      customBlocks: nextCustomBlocks,
      deletedBuiltinIds: nextDeletedBuiltins,
      favorites: nextFavorites,
      categoryOrder: nextCategoryOrder,
    });
    persistState({
      ...get(),
      customBlocks: nextCustomBlocks,
      deletedBuiltinIds: nextDeletedBuiltins,
      favorites: nextFavorites,
      categoryOrder: nextCategoryOrder,
    });
  },

  getVisibleBlocks: () => {
    const { activeCategory, searchQuery, favorites, deletedBuiltinIds, customBlocks, categoryOrder } = get();
    const allPublic: BlockDef[] = [
      ...BUILTIN_BLOCK_DEFS.filter((b) => !b.isDrawShape && !deletedBuiltinIds.includes(b.id)),
      ...customBlocks.map(customRecordToBlockDef),
    ];
    const byId = new Map(allPublic.map((b) => [b.id, b]));

    const orderedIds = getCategoryOrderedIds(
      activeCategory,
      favorites,
      deletedBuiltinIds,
      customBlocks,
      categoryOrder
    );

    let list = orderedIds.map((id) => byId.get(id)).filter((b): b is BlockDef => Boolean(b));

    const q = searchQuery.trim().toLowerCase();
    if (q) {
      list = list.filter(
        (b) =>
          b.name.toLowerCase().includes(q) ||
          (b.material || '').toLowerCase().includes(q) ||
          (b.diameter || '').toLowerCase().includes(q)
      );
    }

    return list;
  },

  exportPayload: () => {
    const s = get();
    return {
      format: 'GISO_LIBRARY',
      version: '3.0',
      updatedAt: new Date().toISOString(),
      favorites: s.favorites,
      deletedBuiltinIds: s.deletedBuiltinIds,
      customBlocks: s.customBlocks,
      categoryOrder: s.categoryOrder,
    };
  },

  importPayload: (data, merge = true) => {
    const s = get();
    const existingIds = new Set(s.customBlocks.map((b) => b.id));
    const incomingCustom = Array.isArray(data.customBlocks) ? data.customBlocks : [];
    const nextCustomBlocks = merge
      ? [...incomingCustom.filter((b) => !existingIds.has(b.id)), ...s.customBlocks]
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

    set({
      customBlocks: nextCustomBlocks,
      favorites: nextFavorites,
      deletedBuiltinIds: nextDeletedBuiltins,
      categoryOrder: nextCategoryOrder,
    });
    persistState({
      ...get(),
      customBlocks: nextCustomBlocks,
      favorites: nextFavorites,
      deletedBuiltinIds: nextDeletedBuiltins,
      categoryOrder: nextCategoryOrder,
    });
  },
}));
