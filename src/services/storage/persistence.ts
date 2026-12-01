import { DEFAULT_FAVORITE_BLOCK_IDS } from '../../constants/categories';
import { createInitialDemoProjects } from '../../data/demoProjects';
import type { LibraryStoragePayload } from '../../types/block';
import type { GallerySort, ProjectFolder, SavedProject } from '../../types/project';
import { idbGet, idbSet } from './idb';

export const LIB_STORAGE_KEY = 'giso_permanent_library_v3';
export const PROJECTS_STORAGE_KEY = 'giso_saved_projects_v3';
export const FOLDERS_STORAGE_KEY = 'giso_project_folders_v1';
export const FOLDERS_MIGRATED_KEY = 'giso_folders_migrated_v1';
export const GALLERY_NOTE_KEY = 'giso_gallery_note_v3';
export const GALLERY_SORT_KEY = 'giso_gallery_sort_v1';

export interface StorageStatusInfo {
  persistentGranted: boolean;
  idbAvailable: boolean;
  localStorageAvailable: boolean;
  protocol: string;
}

export async function requestAndCheckPersistence(): Promise<StorageStatusInfo> {
  let persistentGranted = false;
  if (typeof navigator !== 'undefined' && navigator.storage?.persist) {
    try {
      const already = await navigator.storage.persisted?.();
      persistentGranted = already ? true : await navigator.storage.persist();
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

export function createDefaultLibraryPayload(): LibraryStoragePayload {
  return {
    format: 'GISO_LIBRARY',
    version: '3.0',
    updatedAt: new Date().toISOString(),
    favorites: [...DEFAULT_FAVORITE_BLOCK_IDS],
    deletedBuiltinIds: [],
    customBlocks: [],
    categoryOrder: {},
    blockGroups: [],
    customCategories: [],
    deletedBuiltinCategoryIds: [],
    activeCategory: 'FAVORITES',
  };
}

function normalizeLibraryPayload(raw: Partial<LibraryStoragePayload>): LibraryStoragePayload {
  const def = createDefaultLibraryPayload();
  return {
    ...def,
    ...raw,
    favorites: Array.isArray(raw.favorites) ? raw.favorites : def.favorites,
    deletedBuiltinIds: Array.isArray(raw.deletedBuiltinIds) ? raw.deletedBuiltinIds : [],
    customBlocks: Array.isArray(raw.customBlocks) ? raw.customBlocks : [],
    categoryOrder: raw.categoryOrder && typeof raw.categoryOrder === 'object' ? raw.categoryOrder : {},
    blockGroups: Array.isArray(raw.blockGroups) ? raw.blockGroups : [],
    customCategories: Array.isArray(raw.customCategories) ? raw.customCategories : [],
    deletedBuiltinCategoryIds: Array.isArray(raw.deletedBuiltinCategoryIds)
      ? raw.deletedBuiltinCategoryIds
      : [],
    activeCategory:
      typeof raw.activeCategory === 'string' && raw.activeCategory.trim()
        ? raw.activeCategory
        : def.activeCategory,
  };
}

function parseTimeMs(iso: string | undefined): number {
  if (!iso) return 0;
  const t = Date.parse(iso);
  return Number.isNaN(t) ? 0 : t;
}

/** 啟動瞬間同步讀取 localStorage，避免非同步載入前的空白或舊值閃爍 */
export function loadLibrarySyncFromLocalStorage(): LibraryStoragePayload | null {
  if (typeof localStorage === 'undefined') return null;
  try {
    const raw = localStorage.getItem(LIB_STORAGE_KEY);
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

export async function loadLibraryFromStorage(): Promise<LibraryStoragePayload> {
  const fromLs = loadLibrarySyncFromLocalStorage();
  const rawIdb = await idbGet<Partial<LibraryStoragePayload>>(LIB_STORAGE_KEY);
  const fromIdb = rawIdb && Array.isArray(rawIdb.customBlocks) ? normalizeLibraryPayload(rawIdb) : null;

  if (fromIdb && fromLs) {
    // 雙層比對最新時間戳，若時間相同優先取包含較多自訂圖塊者，並回寫同步兩端
    const idbTime = parseTimeMs(fromIdb.updatedAt);
    const lsTime = parseTimeMs(fromLs.updatedAt);
    const winner =
      lsTime > idbTime
        ? fromLs
        : idbTime > lsTime
          ? fromIdb
          : fromLs.customBlocks.length >= fromIdb.customBlocks.length
            ? fromLs
            : fromIdb;
    await saveLibraryToStorage(winner);
    return winner;
  }

  if (fromLs) {
    await idbSet(LIB_STORAGE_KEY, fromLs);
    return fromLs;
  }

  if (fromIdb) {
    try {
      localStorage.setItem(LIB_STORAGE_KEY, JSON.stringify(fromIdb));
    } catch {
      // ignore quota
    }
    return fromIdb;
  }

  const initial = createDefaultLibraryPayload();
  await saveLibraryToStorage(initial);
  return initial;
}

export async function saveLibraryToStorage(payload: LibraryStoragePayload): Promise<void> {
  const stamped: LibraryStoragePayload = {
    ...payload,
    updatedAt: new Date().toISOString(),
  };
  // 先同步落盤 localStorage（避免使用者剛新增/排序即重整或關閉分頁導致資料來不及寫入）
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(LIB_STORAGE_KEY, JSON.stringify(stamped));
    }
  } catch {
    // localStorage quota exceeded — IndexedDB still holds full data
  }
  await idbSet(LIB_STORAGE_KEY, stamped);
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
      localStorage.setItem(PROJECTS_STORAGE_KEY, JSON.stringify(fromIdb));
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
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(PROJECTS_STORAGE_KEY, JSON.stringify(projects));
    }
  } catch {
    // IndexedDB fallback succeeds even for large projects
  }
  await idbSet(PROJECTS_STORAGE_KEY, projects);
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
