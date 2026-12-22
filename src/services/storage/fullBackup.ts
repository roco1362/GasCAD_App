import {
  exportCustomCompasses,
  importCustomCompasses,
} from '../../engine/compassLibrary';
import { useLibraryStore } from '../../store/useLibraryStore';
import { useProjectStore } from '../../store/useProjectStore';
import type { LibraryStoragePayload } from '../../types/block';
import {
  exportCaseInfoQuickPresets,
  importCaseInfoQuickPresets,
  type CaseInfoQuickPresetsBackup,
} from '../../types/caseInfo';
import type {
  CustomCompassItem,
  GallerySort,
  ProjectFolder,
  SavedProject,
} from '../../types/project';
import {
  markFoldersAutoMigrated,
  saveFoldersToStorage,
  saveGalleryNote,
  saveGallerySort,
  saveProjectsToStorage,
} from './persistence';

export const GALLERY_VIEW_MODE_KEY = 'giso_gallery_view_mode_v1';

export interface FullWorkspaceBackupPayload {
  format: 'GISO_FULL_BACKUP';
  version: '1.0';
  exportedAt: string;
  projects: SavedProject[];
  folders: ProjectFolder[];
  galleryNote: string;
  gallerySort: GallerySort;
  galleryViewMode?: 'preview' | 'list';
  caseInfoPresets?: CaseInfoQuickPresetsBackup;
  customCompasses?: CustomCompassItem[];
  library: LibraryStoragePayload;
}

export interface FullBackupRestoreSummary {
  projectCount: number;
  folderCount: number;
  customBlockCount: number;
  customCategoryCount: number;
  blockGroupCount: number;
}

/** 打包目前整站所有資料（資料夾、圖檔、排序、備註、檢視模式、常用下拉選單、自訂指北針、自訂圖塊、自訂類別、圖塊群與順序） */
export function buildFullWorkspaceBackup(): FullWorkspaceBackupPayload {
  const projState = useProjectStore.getState();
  const libPayload = useLibraryStore.getState().exportPayload();

  let galleryViewMode: 'preview' | 'list' | undefined;
  try {
    if (typeof localStorage !== 'undefined') {
      const v = localStorage.getItem(GALLERY_VIEW_MODE_KEY);
      if (v === 'preview' || v === 'list') galleryViewMode = v;
    }
  } catch {
    // ignore
  }

  return {
    format: 'GISO_FULL_BACKUP',
    version: '1.0',
    exportedAt: new Date().toISOString(),
    projects: projState.projects,
    folders: projState.folders,
    galleryNote: projState.galleryNote,
    gallerySort: projState.sort,
    galleryViewMode,
    caseInfoPresets: exportCaseInfoQuickPresets(),
    customCompasses: exportCustomCompasses(),
    library: libPayload,
  };
}

/** 下載整站完整備份檔 (.gisobackup) */
export function downloadFullWorkspaceBackup(): FullWorkspaceBackupPayload {
  const payload = buildFullWorkspaceBackup();
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}_${pad(now.getHours())}${pad(now.getMinutes())}`;
  const filename = `GasCAD_完整備份_${stamp}.gisobackup`;

  const blob = new Blob([JSON.stringify(payload, null, 2)], {
    type: 'application/json;charset=utf-8',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
  return payload;
}

export function isFullWorkspaceBackup(raw: unknown): raw is FullWorkspaceBackupPayload {
  if (!raw || typeof raw !== 'object') return false;
  const obj = raw as Partial<FullWorkspaceBackupPayload>;
  return (
    obj.format === 'GISO_FULL_BACKUP' &&
    Array.isArray(obj.projects) &&
    Array.isArray(obj.folders) &&
    Boolean(obj.library && typeof obj.library === 'object')
  );
}

/** 完整還原整站備份（同時更新即時狀態並寫入 localStorage 與 IndexedDB） */
export async function restoreFullWorkspaceBackup(
  raw: unknown
): Promise<FullBackupRestoreSummary> {
  if (!isFullWorkspaceBackup(raw)) {
    throw new Error('檔案格式不符，請選擇正確的 .gisobackup 整站備份檔');
  }

  const nextProjects = raw.projects;
  const nextFolders = raw.folders;
  const nextNote = typeof raw.galleryNote === 'string' ? raw.galleryNote : '';
  const nextSort: GallerySort =
    raw.gallerySort === 'manual' ||
    raw.gallerySort === 'updated_desc' ||
    raw.gallerySort === 'name_asc'
      ? raw.gallerySort
      : 'updated_desc';

  // 1. 還原圖塊庫（覆蓋模式：完整保留自訂圖塊、自訂類別、圖塊群、隱藏內建與排序）
  useLibraryStore.getState().importPayload(raw.library, false);

  // 2. 還原資料夾、圖檔與圖庫首頁設定
  saveGalleryNote(nextNote);
  saveGallerySort(nextSort);
  markFoldersAutoMigrated();
  if (raw.galleryViewMode === 'preview' || raw.galleryViewMode === 'list') {
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(GALLERY_VIEW_MODE_KEY, raw.galleryViewMode);
      }
    } catch {
      // ignore
    }
  }
  if (raw.caseInfoPresets) {
    importCaseInfoQuickPresets(raw.caseInfoPresets);
  }
  if (Array.isArray(raw.customCompasses)) {
    importCustomCompasses(raw.customCompasses);
  }

  useProjectStore.setState({
    loaded: true,
    projects: nextProjects,
    folders: nextFolders,
    currentProjectId: null,
    currentFolderId: null,
    galleryNote: nextNote,
    sort: nextSort,
    searchQuery: '',
  });

  await Promise.all([
    saveProjectsToStorage(nextProjects),
    saveFoldersToStorage(nextFolders),
  ]);

  const libAfter = useLibraryStore.getState();
  return {
    projectCount: nextProjects.length,
    folderCount: nextFolders.length,
    customBlockCount: libAfter.customBlocks.length,
    customCategoryCount: libAfter.customCategories.length,
    blockGroupCount: libAfter.blockGroups.length,
  };
}
