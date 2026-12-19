import { DEFAULT_FAVORITE_BLOCK_IDS } from '../../constants/categories';
import { BUILTIN_BLOCK_DEFS } from '../../data/blocks';
import { createInitialDemoProjects } from '../../data/demoProjects';
import { migrateLibraryConnectionGenders } from '../../engine/connectionPolarity';
import { migrateLibraryConnectionGuides } from '../../engine/connectionGuide';
import { migrateLibraryPartCodes, PART_CODE_MIGRATION_VERSION } from '../../engine/materialCatalog';
import { sanitizeSnapPreferenceCatalog } from '../../engine/snapPreferenceMemory';
import type { LibraryStoragePayload } from '../../types/block';
import type { GallerySort, ProjectFolder, SavedProject } from '../../types/project';
import { idbGet, idbSet } from './idb';

export const LIB_STORAGE_KEY = 'giso_permanent_library_v3';
export const LIB_BACKUP_KEY = 'giso_permanent_library_backup_v3';
export const PROJECTS_STORAGE_KEY = 'giso_saved_projects_v3';
export const FOLDERS_STORAGE_KEY = 'giso_project_folders_v1';
export const FOLDERS_MIGRATED_KEY = 'giso_folders_migrated_v1';
export const GALLERY_NOTE_KEY = 'giso_gallery_note_v3';
export const GALLERY_SORT_KEY = 'giso_gallery_sort_v1';
export const DELETED_TOMBSTONES_KEY = 'giso_deleted_tombstones_v1';

const LIB_CACHE_NAME = 'giso_permanent_library_cache_v1';
const LIB_CACHE_REQ_PATH = '/__giso_library_snapshot_v3__.json';
const MAX_PROJECTS_LOCALSTORAGE_CHARS = 2_000_000;

export interface StorageStatusInfo {
  persistentGranted: boolean;
  idbAvailable: boolean;
  localStorageAvailable: boolean;
  protocol: string;
}

let persistRequestedOnce = false;

export async function requestAndCheckPersistence(): Promise<StorageStatusInfo> {
  let persistentGranted = false;
  if (typeof navigator !== 'undefined' && navigator.storage?.persist) {
    try {
      const already = await navigator.storage.persisted?.();
      persistentGranted = already ? true : await navigator.storage.persist();
      persistRequestedOnce = true;
    } catch {
      persistentGranted = false;
    }
  }

  let localStorageAvailable = false;
  try {
    const testKey = '__giso_test__';
    localStorage.setItem(testKey, '1');
    localStorage.removeItem(testKey);
    localStorageAvailable = true;
  } catch {
    localStorageAvailable = false;
  }

  const idbAvailable = typeof indexedDB !== 'undefined';

  return {
    persistentGranted,
    idbAvailable,
    localStorageAvailable,
    protocol: typeof window !== 'undefined' ? window.location.protocol : '',
  };
}

export function ensurePersistentStorageRequested(): void {
  if (persistRequestedOnce) return;
  if (typeof navigator === 'undefined' || !navigator.storage?.persist) return;
  persistRequestedOnce = true;
  void navigator.storage.persist().catch(() => {
    // ignore unsupported environments
  });
}

export function createDefaultLibraryPayload(): LibraryStoragePayload {
  return {
    format: 'GISO_LIBRARY',
    version: '3.0',
    updatedAt: new Date(0).toISOString(),
    revision: 0,
    partCodeMigrationVersion: PART_CODE_MIGRATION_VERSION,
    favorites: [...DEFAULT_FAVORITE_BLOCK_IDS],
    deletedBuiltinIds: [],
    customBlocks: [],
    categoryOrder: {},
    categoryListOrder: [],
    blockGroups: [],
    customCategories: [],
    deletedBuiltinCategoryIds: [],
    activeCategory: 'FAVORITES',
    blockMetadata: {},
    specSuffixCatalog: {},
    snapPreferenceCatalog: {},
  };
}

export function normalizeLibraryPayload(raw: Partial<LibraryStoragePayload>): LibraryStoragePayload {
  const def = createDefaultLibraryPayload();
  const rev = typeof raw.revision === 'number' && Number.isFinite(raw.revision) && raw.revision >= 0
    ? Math.floor(raw.revision)
    : 0;
  const base: LibraryStoragePayload = {
    ...def,
    ...raw,
    revision: rev,
    partCodeMigrationVersion:
      typeof raw.partCodeMigrationVersion === 'number' ? raw.partCodeMigrationVersion : 0,
    updatedAt: typeof raw.updatedAt === 'string' && raw.updatedAt ? raw.updatedAt : def.updatedAt,
    favorites: Array.isArray(raw.favorites) ? raw.favorites : def.favorites,
    deletedBuiltinIds: Array.isArray(raw.deletedBuiltinIds) ? raw.deletedBuiltinIds : [],
    customBlocks: Array.isArray(raw.customBlocks) ? raw.customBlocks : [],
    categoryOrder: raw.categoryOrder && typeof raw.categoryOrder === 'object' ? raw.categoryOrder : {},
    categoryListOrder: Array.isArray(raw.categoryListOrder)
      ? raw.categoryListOrder.filter((id): id is string => typeof id === 'string' && id !== 'FAVORITES')
      : [],
    blockGroups: Array.isArray(raw.blockGroups) ? raw.blockGroups : [],
    customCategories: Array.isArray(raw.customCategories) ? raw.customCategories : [],
    deletedBuiltinCategoryIds: Array.isArray(raw.deletedBuiltinCategoryIds)
      ? raw.deletedBuiltinCategoryIds
      : [],
    activeCategory:
      typeof raw.activeCategory === 'string' && raw.activeCategory.trim()
        ? raw.activeCategory
        : def.activeCategory,
    blockMetadata:
      raw.blockMetadata && typeof raw.blockMetadata === 'object' ? raw.blockMetadata : {},
    specSuffixCatalog:
      raw.specSuffixCatalog && typeof raw.specSuffixCatalog === 'object'
        ? raw.specSuffixCatalog
        : {},
    snapPreferenceCatalog: sanitizeSnapPreferenceCatalog(raw.snapPreferenceCatalog),
  };
  const partMigrated = migrateLibraryPartCodes(base);
  const genderMigrated = migrateLibraryConnectionGenders(partMigrated, BUILTIN_BLOCK_DEFS).payload;
  return migrateLibraryConnectionGuides(genderMigrated, BUILTIN_BLOCK_DEFS).payload;
}

function parseTimeMs(iso: string | undefined): number {
  if (!iso) return 0;
  const t = Date.parse(iso);
  return Number.isNaN(t) ? 0 : t;
}

/** 判斷圖庫快照是否包含使用者實際建立或修改過的資料（非空白初始預設） */
export function hasUserLibraryData(p: LibraryStoragePayload): boolean {
  if (p.customBlocks.length > 0) return true;
  if ((p.blockGroups?.length || 0) > 0) return true;
  if ((p.customCategories?.length || 0) > 0) return true;
  if (p.deletedBuiltinIds.length > 0) return true;
  if ((p.deletedBuiltinCategoryIds?.length || 0) > 0) return true;
  if (p.blockMetadata && Object.keys(p.blockMetadata).length > 0) return true;
  if (p.specSuffixCatalog && Object.keys(p.specSuffixCatalog).length > 0) return true;
  if (p.snapPreferenceCatalog && Object.keys(p.snapPreferenceCatalog).length > 0) return true;
  if (Object.keys(p.categoryOrder || {}).length > 0) return true;
  return false;
}

function scoreLibraryRichness(p: LibraryStoragePayload): number {
  return (
    p.customBlocks.length * 10 +
    (p.blockGroups?.length || 0) * 5 +
    (p.customCategories?.length || 0) * 3 +
    Object.keys(p.blockMetadata || {}).length * 2 +
    Object.keys(p.specSuffixCatalog || {}).length * 2 +
    Object.keys(p.snapPreferenceCatalog || {}).length
  );
}

/**
 * 從多層儲存體（localStorage 主備份 / IndexedDB 主備份 / CacheStorage）中選出最可靠、最新的圖庫快照：
 * 1. 絕不讓「空白未異動初始預設（revision=0 且無使用者資料）」覆蓋任何已存資料
 * 2. 有單調版本號（revision > 0）者優先比對最高 revision
 * 3. 若皆為舊版未帶 revision 資料，依最新 updatedAt 與資料豐富度（自訂圖塊＋圖塊群數）選出
 */
export function pickBestLibrarySnapshot(
  candidates: Array<LibraryStoragePayload | null | undefined>
): LibraryStoragePayload | null {
  const valid = candidates.filter((c): c is LibraryStoragePayload => Boolean(c));
  if (valid.length === 0) return null;

  return valid.reduce((best, cur) => {
    const bestRev = best.revision || 0;
    const curRev = cur.revision || 0;
    const bestHasData = hasUserLibraryData(best);
    const curHasData = hasUserLibraryData(cur);

    // 1. 具真實版本號（revision > 0）永遠優先於 revision === 0 的空白初始殼
    if (curRev > 0 && bestRev === 0 && !bestHasData) return cur;
    if (bestRev > 0 && curRev === 0 && !curHasData) return best;

    // 2. 兩者皆有使用者異動版本號：版本號較高者勝出
    if (curRev > 0 && bestRev > 0 && curRev !== bestRev) {
      return curRev > bestRev ? cur : best;
    }

    // 3. 若一者有真實使用者資料而另一者是無資料的 revision=0 預設，保留有資料者
    if (curHasData && !bestHasData && bestRev === 0) return cur;
    if (bestHasData && !curHasData && curRev === 0) return best;

    // 4. 若一者帶 revision > 0 而另一者是舊版無 revision 但有資料：比對時間戳與豐富度
    const bestTime = parseTimeMs(best.updatedAt);
    const curTime = parseTimeMs(cur.updatedAt);
    if (curTime !== bestTime) {
      return curTime > bestTime ? cur : best;
    }

    return scoreLibraryRichness(cur) > scoreLibraryRichness(best) ? cur : best;
  });
}

function readLibraryFromLocalStorageKey(key: string): LibraryStoragePayload | null {
  if (typeof localStorage === 'undefined') return null;
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<LibraryStoragePayload>;
    if (parsed && Array.isArray(parsed.customBlocks)) {
      return normalizeLibraryPayload(parsed);
    }
  } catch {
    // ignore corrupt JSON
  }
  return null;
}

/** 啟動瞬間同步讀取 localStorage（同時比對主鍵與備份鍵），避免非同步載入前的空白或舊值閃爍 */
export function loadLibrarySyncFromLocalStorage(): LibraryStoragePayload | null {
  const primary = readLibraryFromLocalStorageKey(LIB_STORAGE_KEY);
  const backup = readLibraryFromLocalStorageKey(LIB_BACKUP_KEY);
  return pickBestLibrarySnapshot([primary, backup]);
}

async function readLibraryFromCacheStorage(): Promise<LibraryStoragePayload | null> {
  if (typeof caches === 'undefined') return null;
  try {
    const cache = await caches.open(LIB_CACHE_NAME);
    const res = await cache.match(LIB_CACHE_REQ_PATH);
    if (!res) return null;
    const parsed = (await res.json()) as Partial<LibraryStoragePayload>;
    if (parsed && Array.isArray(parsed.customBlocks)) {
      return normalizeLibraryPayload(parsed);
    }
  } catch {
    // ignore CacheStorage unavailable (e.g. insecure context / private mode)
  }
  return null;
}

async function writeLibraryToCacheStorage(payload: LibraryStoragePayload): Promise<void> {
  if (typeof caches === 'undefined' || typeof Response === 'undefined') return;
  try {
    const cache = await caches.open(LIB_CACHE_NAME);
    const res = new Response(JSON.stringify(payload), {
      headers: { 'Content-Type': 'application/json;charset=utf-8' },
    });
    await cache.put(LIB_CACHE_REQ_PATH, res);
  } catch {
    // ignore CacheStorage errors
  }
}

/**
 * 同步落盤至 localStorage（優先保障永久圖塊庫不因大型專案圖片配額滿載而寫入失敗）：
 * - 若寫入主鍵遭遇 QuotaExceededError，先釋放 localStorage 內可由 IndexedDB 完整還原的專案快取，再立刻重試
 */
export function writeLibrarySyncToLocalStorage(payload: LibraryStoragePayload): boolean {
  if (typeof localStorage === 'undefined') return false;
  const serialized = JSON.stringify(payload);
  let primaryOk = false;

  try {
    localStorage.setItem(LIB_STORAGE_KEY, serialized);
    primaryOk = true;
  } catch {
    // 專案檔若含大型地圖照片可能佔滿 iOS 5MB localStorage；IndexedDB 仍完整保存專案，優先釋放空間保住永久圖塊庫
    try {
      localStorage.removeItem(PROJECTS_STORAGE_KEY);
      localStorage.setItem(LIB_STORAGE_KEY, serialized);
      primaryOk = true;
    } catch {
      primaryOk = false;
    }
  }

  // 同步寫一份滾動備份（若空間不足不影響主鍵）
  if (primaryOk) {
    try {
      localStorage.setItem(LIB_BACKUP_KEY, serialized);
    } catch {
      // ignore backup quota
    }
  }

  return primaryOk;
}

// 嚴格 FIFO 序列寫入佇列：避免連續操作（例如「新增圖塊 + 立即併入圖塊群」）在 IndexedDB 發生競態覆蓋
let libraryWriteQueue: Promise<void> = Promise.resolve();

export function flushLibraryWriteQueue(): Promise<void> {
  return libraryWriteQueue;
}

export async function loadLibraryFromStorage(): Promise<LibraryStoragePayload> {
  // 等候任何進行中的寫入落盤，避免讀到半舊狀態
  await libraryWriteQueue;

  const lsPrimary = readLibraryFromLocalStorageKey(LIB_STORAGE_KEY);
  const lsBackup = readLibraryFromLocalStorageKey(LIB_BACKUP_KEY);

  const [rawIdbPrimary, rawIdbBackup, fromCache] = await Promise.all([
    idbGet<Partial<LibraryStoragePayload>>(LIB_STORAGE_KEY),
    idbGet<Partial<LibraryStoragePayload>>(LIB_BACKUP_KEY),
    readLibraryFromCacheStorage(),
  ]);

  const idbPrimary =
    rawIdbPrimary && Array.isArray(rawIdbPrimary.customBlocks)
      ? normalizeLibraryPayload(rawIdbPrimary)
      : null;
  const idbBackup =
    rawIdbBackup && Array.isArray(rawIdbBackup.customBlocks)
      ? normalizeLibraryPayload(rawIdbBackup)
      : null;

  const winner = pickBestLibrarySnapshot([
    lsPrimary,
    lsBackup,
    idbPrimary,
    idbBackup,
    fromCache,
  ]);

  if (winner) {
    // 修復同步所有儲存層（保持原始 revision 與 updatedAt 不偽造新時間）
    writeLibrarySyncToLocalStorage(winner);
    libraryWriteQueue = libraryWriteQueue
      .then(async () => {
        await idbSet(LIB_STORAGE_KEY, winner);
        await idbSet(LIB_BACKUP_KEY, winner);
        await writeLibraryToCacheStorage(winner);
      })
      .catch(() => {
        // never break the queue
      });
    await libraryWriteQueue;
    return winner;
  }

  const initial = createDefaultLibraryPayload();
  return initial;
}

export function saveLibraryToStorage(payload: LibraryStoragePayload): Promise<void> {
  const stamped: LibraryStoragePayload = normalizeLibraryPayload({
    ...payload,
    updatedAt: new Date().toISOString(),
  });

  // 1. 先同步落盤 localStorage（就算使用者操作完下一毫秒就關閉 App／重整也不會遺失）
  writeLibrarySyncToLocalStorage(stamped);

  // 2. 排入嚴格 FIFO 佇列依序寫入 IndexedDB 主鍵、備份鍵與 CacheStorage
  libraryWriteQueue = libraryWriteQueue
    .then(async () => {
      await idbSet(LIB_STORAGE_KEY, stamped);
      await idbSet(LIB_BACKUP_KEY, stamped);
      await writeLibraryToCacheStorage(stamped);
    })
    .catch(() => {
      // keep queue alive
    });

  return libraryWriteQueue;
}

function getLatestProjectTimestamp(list: SavedProject[]): number {
  let latest = 0;
  for (const p of list) {
    const t = parseTimeMs(p.updatedAt);
    if (t > latest) latest = t;
  }
  return latest;
}

export async function loadProjectsFromStorage(): Promise<SavedProject[]> {
  let fromLs: SavedProject[] | null = null;
  try {
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(PROJECTS_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as SavedProject[];
        if (Array.isArray(parsed) && parsed.length > 0) fromLs = parsed;
      }
    }
  } catch {
    // ignore
  }

  const rawIdb = await idbGet<SavedProject[]>(PROJECTS_STORAGE_KEY);
  const fromIdb = Array.isArray(rawIdb) && rawIdb.length > 0 ? rawIdb : null;

  if (fromIdb && fromLs) {
    const winner =
      getLatestProjectTimestamp(fromLs) >= getLatestProjectTimestamp(fromIdb) ? fromLs : fromIdb;
    await saveProjectsToStorage(winner);
    return winner;
  }

  if (fromLs) {
    await idbSet(PROJECTS_STORAGE_KEY, fromLs);
    return fromLs;
  }

  if (fromIdb) {
    try {
      const serialized = JSON.stringify(fromIdb);
      if (serialized.length <= MAX_PROJECTS_LOCALSTORAGE_CHARS) {
        localStorage.setItem(PROJECTS_STORAGE_KEY, serialized);
      }
    } catch {
      // ignore
    }
    return fromIdb;
  }

  const demos = createInitialDemoProjects();
  await saveProjectsToStorage(demos);
  return demos;
}

export async function saveProjectsToStorage(projects: SavedProject[]): Promise<void> {
  // 大型專案（含地圖／現場照片）避免塞爆 5MB localStorage，保留配額給永久圖塊庫；IndexedDB 完整保存全部專案
  let exceededLocalStorageLimit = false;
  try {
    if (typeof localStorage !== 'undefined') {
      const serialized = JSON.stringify(projects);
      if (serialized.length <= MAX_PROJECTS_LOCALSTORAGE_CHARS) {
        localStorage.setItem(PROJECTS_STORAGE_KEY, serialized);
      } else {
        exceededLocalStorageLimit = true;
      }
    }
  } catch {
    exceededLocalStorageLimit = true;
  }
  const idbOk = await idbSet(PROJECTS_STORAGE_KEY, projects);
  if (exceededLocalStorageLimit && idbOk) {
    try {
      localStorage?.removeItem(PROJECTS_STORAGE_KEY);
    } catch {
      // ignore
    }
  }
}

export function loadFoldersSyncFromLocalStorage(): ProjectFolder[] | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(FOLDERS_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as ProjectFolder[];
    return Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export async function loadFoldersFromStorage(): Promise<ProjectFolder[]> {
  const fromLs = loadFoldersSyncFromLocalStorage();
  const rawIdb = await idbGet<ProjectFolder[]>(FOLDERS_STORAGE_KEY);
  const fromIdb = Array.isArray(rawIdb) ? rawIdb : null;

  if (fromIdb && fromLs) {
    const lsLatest = fromLs.reduce((m, f) => Math.max(m, parseTimeMs(f.updatedAt)), 0);
    const idbLatest = fromIdb.reduce((m, f) => Math.max(m, parseTimeMs(f.updatedAt)), 0);
    const winner = lsLatest >= idbLatest ? fromLs : fromIdb;
    await saveFoldersToStorage(winner);
    return winner;
  }

  if (fromLs) {
    await idbSet(FOLDERS_STORAGE_KEY, fromLs);
    return fromLs;
  }

  if (fromIdb) {
    try {
      localStorage.setItem(FOLDERS_STORAGE_KEY, JSON.stringify(fromIdb));
    } catch {
      // ignore
    }
    return fromIdb;
  }

  return [];
}

export async function saveFoldersToStorage(folders: ProjectFolder[]): Promise<void> {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(FOLDERS_STORAGE_KEY, JSON.stringify(folders));
    }
  } catch {
    // ignore
  }
  await idbSet(FOLDERS_STORAGE_KEY, folders);
}

export function hasFoldersAutoMigrated(): boolean {
  try {
    return typeof localStorage !== 'undefined' && localStorage.getItem(FOLDERS_MIGRATED_KEY) === '1';
  } catch {
    return false;
  }
}

export function markFoldersAutoMigrated(): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(FOLDERS_MIGRATED_KEY, '1');
    }
  } catch {
    // ignore
  }
}

export function loadGalleryNote(): string {
  try {
    return typeof localStorage !== 'undefined' ? localStorage.getItem(GALLERY_NOTE_KEY) || '' : '';
  } catch {
    return '';
  }
}

export function saveGalleryNote(note: string): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(GALLERY_NOTE_KEY, note);
    }
  } catch {
    // ignore
  }
}

export function loadGallerySort(): GallerySort {
  try {
    if (typeof localStorage === 'undefined') return 'updated_desc';
    const raw = localStorage.getItem(GALLERY_SORT_KEY);
    if (raw === 'manual' || raw === 'updated_desc' || raw === 'name_asc') return raw;
    return 'updated_desc';
  } catch {
    return 'updated_desc';
  }
}

export function saveGallerySort(sort: GallerySort): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(GALLERY_SORT_KEY, sort);
    }
  } catch {
    // ignore
  }
}

export interface DeletedTombstones {
  projects: Record<string, string>;
  folders: Record<string, string>;
}

function normalizeTombstoneRecord(raw: unknown): Record<string, string> {
  if (!raw || typeof raw !== 'object') return {};
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof v === 'string' && v) out[k] = v;
  }
  return out;
}

function mergeTombstoneMaps(
  a: Record<string, string>,
  b: Record<string, string>
): Record<string, string> {
  const merged: Record<string, string> = { ...a };
  for (const [k, v] of Object.entries(b)) {
    if (!merged[k] || parseTimeMs(v) > parseTimeMs(merged[k])) {
      merged[k] = v;
    }
  }
  return merged;
}

export async function loadDeletedTombstonesFromStorage(): Promise<DeletedTombstones> {
  let fromLs: DeletedTombstones = { projects: {}, folders: {} };
  try {
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(DELETED_TOMBSTONES_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<DeletedTombstones>;
        fromLs = {
          projects: normalizeTombstoneRecord(parsed.projects),
          folders: normalizeTombstoneRecord(parsed.folders),
        };
      }
    }
  } catch {
    // ignore corrupt JSON
  }

  const rawIdb = await idbGet<Partial<DeletedTombstones>>(DELETED_TOMBSTONES_KEY);
  const fromIdb: DeletedTombstones = rawIdb
    ? {
        projects: normalizeTombstoneRecord(rawIdb.projects),
        folders: normalizeTombstoneRecord(rawIdb.folders),
      }
    : { projects: {}, folders: {} };

  return {
    projects: mergeTombstoneMaps(fromLs.projects, fromIdb.projects),
    folders: mergeTombstoneMaps(fromLs.folders, fromIdb.folders),
  };
}

export async function saveDeletedTombstonesToStorage(tombstones: DeletedTombstones): Promise<void> {
  const payload: DeletedTombstones = {
    projects: normalizeTombstoneRecord(tombstones.projects),
    folders: normalizeTombstoneRecord(tombstones.folders),
  };
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(DELETED_TOMBSTONES_KEY, JSON.stringify(payload));
    }
  } catch {
    // ignore quota errors; IndexedDB retains full tombstones
  }
  await idbSet(DELETED_TOMBSTONES_KEY, payload);
}

