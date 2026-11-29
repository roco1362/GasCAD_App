import { DEFAULT_FAVORITE_BLOCK_IDS } from '../../constants/categories';
import { createInitialDemoProjects } from '../../data/demoProjects';
import type { LibraryStoragePayload } from '../../types/block';
import type { SavedProject } from '../../types/project';
import { idbGet, idbSet } from './idb';

export const LIB_STORAGE_KEY = 'giso_permanent_library_v3';
export const PROJECTS_STORAGE_KEY = 'giso_saved_projects_v3';
export const GALLERY_NOTE_KEY = 'giso_gallery_note_v3';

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
  };
}

export async function loadLibraryFromStorage(): Promise<LibraryStoragePayload> {
  const fromIdb = await idbGet<LibraryStoragePayload>(LIB_STORAGE_KEY);
  if (fromIdb && Array.isArray(fromIdb.customBlocks)) {
    return {
      ...createDefaultLibraryPayload(),
      ...fromIdb,
      categoryOrder: fromIdb.categoryOrder || {},
    };
  }

  try {
    const raw = localStorage.getItem(LIB_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as LibraryStoragePayload;
      if (parsed && Array.isArray(parsed.customBlocks)) {
        const merged = {
          ...createDefaultLibraryPayload(),
          ...parsed,
          categoryOrder: parsed.categoryOrder || {},
        };
        await idbSet(LIB_STORAGE_KEY, merged);
        return merged;
      }
    }
  } catch {
    // ignore corrupt localStorage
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
  await idbSet(LIB_STORAGE_KEY, stamped);
  try {
    localStorage.setItem(LIB_STORAGE_KEY, JSON.stringify(stamped));
  } catch {
    // localStorage quota exceeded — IndexedDB still holds full data
  }
}

export async function loadProjectsFromStorage(): Promise<SavedProject[]> {
  const fromIdb = await idbGet<SavedProject[]>(PROJECTS_STORAGE_KEY);
  if (Array.isArray(fromIdb) && fromIdb.length > 0) {
    return fromIdb;
  }

  try {
    const raw = localStorage.getItem(PROJECTS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as SavedProject[];
      if (Array.isArray(parsed) && parsed.length > 0) {
        await idbSet(PROJECTS_STORAGE_KEY, parsed);
        return parsed;
      }
    }
  } catch {
    // ignore corrupt JSON
  }

  const demos = createInitialDemoProjects();
  await saveProjectsToStorage(demos);
  return demos;
}

export async function saveProjectsToStorage(projects: SavedProject[]): Promise<void> {
  await idbSet(PROJECTS_STORAGE_KEY, projects);
  try {
    localStorage.setItem(PROJECTS_STORAGE_KEY, JSON.stringify(projects));
  } catch {
    // IndexedDB fallback succeeds even for large projects
  }
}

export function loadGalleryNote(): string {
  try {
    return localStorage.getItem(GALLERY_NOTE_KEY) || '';
  } catch {
    return '';
  }
}

export function saveGalleryNote(note: string): void {
  try {
    localStorage.setItem(GALLERY_NOTE_KEY, note);
  } catch {
    // ignore
  }
}
