import { create } from 'zustand';
import { createBlankProjectPayload } from '../data/demoProjects';
import { createDefaultOutputConfig } from '../engine/outputComposer';
import {
  hasFoldersAutoMigrated,
  loadDeletedTombstonesFromStorage,
  loadFoldersFromStorage,
  loadFoldersSyncFromLocalStorage,
  loadGalleryNote,
  loadGallerySort,
  loadProjectsFromStorage,
  markFoldersAutoMigrated,
  saveDeletedTombstonesToStorage,
  saveFoldersToStorage,
  saveGalleryNote,
  saveGallerySort,
  saveProjectsToStorage,
} from '../services/storage/persistence';
import type { CloudProjectsPayload } from '../services/storage/cloudSync';
import {
  applyCaseInfoToFrameData,
  caseInfoMatchesQuery,
  createBlankCaseInfo,
  normalizeCaseBasicInfo,
  resolveCaseFileName,
  saveLastContractor,
  type CaseBasicInfo,
} from '../types/caseInfo';
import type {
  GallerySort,
  ProjectFolder,
  ProjectPayload,
  ProjectStatus,
  SavedProject,
} from '../types/project';
import { createUniqueId } from '../utils/id';
import { buildDuplicateProjectName } from '../utils/projectCardHelpers';

export interface FolderTreeItem {
  folder: ProjectFolder;
  depth: number;
  pathLabel: string;
}

interface ProjectState {
  loaded: boolean;
  projects: SavedProject[];
  folders: ProjectFolder[];
  deletedProjectIds: Record<string, string>;
  deletedFolderIds: Record<string, string>;
  currentProjectId: string | null;
  /** 目前開啟中的資料夾 ID；null 代表根目錄 */
  currentFolderId: string | null;
  galleryNote: string;
  sort: GallerySort;
  searchQuery: string;

  hydrate: () => Promise<void>;
  exportCloudProjectsPayload: () => CloudProjectsPayload;
  applyCloudProjectsPayload: (payload: CloudProjectsPayload) => void;
  setGalleryNote: (note: string) => void;
  setSort: (sort: GallerySort) => void;
  setSearchQuery: (q: string) => void;
  setCurrentProjectId: (id: string | null) => void;
  setCurrentFolderId: (folderId: string | null) => void;

  // 多層資料夾操作
  createFolder: (name?: string, parentId?: string | null) => ProjectFolder;
  renameFolder: (folderId: string, newName: string) => void;
  moveFolder: (folderId: string, targetParentId: string | null) => boolean;
  reorderOrMoveFolder: (
    folderId: string,
    targetParentId: string | null,
    targetIndex?: number
  ) => boolean;
  deleteFolder: (folderId: string, deleteContents?: boolean) => void;

  // 專案檔案操作
  createBlankProject: (
    folderId?: string | null,
    initialCaseInfo?: Partial<CaseBasicInfo>
  ) => SavedProject;
  upsertProject: (project: SavedProject) => void;
  renameProject: (id: string, newName: string) => void;
  updateProjectCaseInfo: (id: string, nextInfo: CaseBasicInfo) => SavedProject | null;
  moveProjectToFolder: (projectId: string, targetFolderId: string | null) => void;
  reorderOrMoveProject: (
    projectId: string,
    targetFolderId: string | null,
    targetIndex?: number
  ) => boolean;
  duplicateProject: (id: string) => SavedProject | null;
  deleteProject: (id: string) => void;
  importGisoFiles: (files: File[], targetFolderId?: string | null) => Promise<number>;

  // 查詢工具
  isFolderDescendantOf: (possibleDescendantId: string | null, ancestorId: string) => boolean;
  getBreadcrumbPath: (folderId: string | null) => ProjectFolder[];
  getFolderPathText: (folderId: string | null | undefined) => string;
  getFlattenedFolderTree: () => FolderTreeItem[];
  getChildFolders: (parentId: string | null) => ProjectFolder[];
  getFolderStats: (folderId: string) => { subFolderCount: number; projectCount: number; previewProjects: SavedProject[] };
  getVisibleProjects: () => SavedProject[];
}

function isDescendantFolder(
  folders: ProjectFolder[],
  possibleDescendantId: string | null,
  ancestorId: string
): boolean {
  let cursor = possibleDescendantId;
  const visited = new Set<string>();
  while (cursor) {
    if (cursor === ancestorId) return true;
    if (visited.has(cursor)) break;
    visited.add(cursor);
    const f = folders.find((item) => item.id === cursor);
    cursor = f ? f.parentId : null;
  }
  return false;
}

export function sortFolders(
  list: ProjectFolder[],
  sort: GallerySort,
  isRootSection = false
): ProjectFolder[] {
  const copy = [...list];
  if (sort === 'manual') {
    copy.sort((a, b) => {
      const aHas = typeof a.sortOrder === 'number';
      const bHas = typeof b.sortOrder === 'number';
      if (aHas && bHas && a.sortOrder !== b.sortOrder) {
        return (a.sortOrder as number) - (b.sortOrder as number);
      }
      if (aHas && !bHas) return -1;
      if (!aHas && bHas) return 1;
      if (isRootSection) {
        return new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
      }
      return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
    });
  } else if (sort === 'name_asc') {
    copy.sort((a, b) => a.name.localeCompare(b.name, 'zh-Hant', { numeric: true }));
  } else if (isRootSection) {
    copy.sort((a, b) => {
      const diff = new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
      if (diff !== 0) return diff;
      return (a.sortOrder ?? 0) - (b.sortOrder ?? 0);
    });
  } else {
    copy.sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
  }
  return copy;
}

export function sortProjects(list: SavedProject[], sort: GallerySort): SavedProject[] {
  const copy = [...list];
  if (sort === 'manual') {
    copy.sort((a, b) => {
      const aHas = typeof a.sortOrder === 'number';
      const bHas = typeof b.sortOrder === 'number';
      if (aHas && bHas && a.sortOrder !== b.sortOrder) {
        return (a.sortOrder as number) - (b.sortOrder as number);
      }
      if (aHas && !bHas) return -1;
      if (!aHas && bHas) return 1;
      return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
    });
  } else if (sort === 'name_asc') {
    copy.sort((a, b) => a.name.localeCompare(b.name, 'zh-Hant', { numeric: true }));
  } else {
    copy.sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
  }
  return copy;
}

const syncFolders = loadFoldersSyncFromLocalStorage();

export const useProjectStore = create<ProjectState>((set, get) => ({
  loaded: false,
  projects: [],
  folders: syncFolders || [],
  deletedProjectIds: {},
  deletedFolderIds: {},
  currentProjectId: null,
  currentFolderId: null,
  galleryNote: '',
  sort: loadGallerySort(),
  searchQuery: '',

  hydrate: async () => {
    let [projects, folders, tombstones] = await Promise.all([
      loadProjectsFromStorage(),
      loadFoldersFromStorage(),
      loadDeletedTombstonesFromStorage(),
    ]);
    const galleryNote = loadGalleryNote();

    // 首次啟用多層資料夾時：若尚無任何資料夾且已有既有檔案，自動建立專用資料夾並將先前所有檔案歸檔進去
    if (folders.length === 0 && projects.length > 0 && !hasFoldersAutoMigrated()) {
      const now = new Date().toISOString();
      const archiveFolder: ProjectFolder = {
        id: 'folder_archive_existing',
        name: '既有竣工圖檔案',
        parentId: null,
        createdAt: now,
        updatedAt: now,
      };
      folders = [archiveFolder];
      projects = projects.map((p) =>
        p.folderId ? p : { ...p, folderId: archiveFolder.id }
      );
      markFoldersAutoMigrated();
      await Promise.all([
        saveFoldersToStorage(folders),
        saveProjectsToStorage(projects),
      ]);
    }

    // 確保 currentFolderId 仍存在（避免已被刪除的資料夾殘留）
    const curFid = get().currentFolderId;
    const validCurFid = curFid && folders.some((f) => f.id === curFid) ? curFid : null;
    set({
      loaded: true,
      projects,
      folders,
      deletedProjectIds: tombstones.projects,
      deletedFolderIds: tombstones.folders,
      currentFolderId: validCurFid,
      galleryNote,
      sort: loadGallerySort(),
    });
  },

  exportCloudProjectsPayload: () => {
    const s = get();
    const latestMs = [
      ...s.projects.map((p) => Date.parse(p.updatedAt) || 0),
      ...s.folders.map((f) => Date.parse(f.updatedAt) || 0),
      ...Object.values(s.deletedProjectIds).map((t) => Date.parse(t) || 0),
      ...Object.values(s.deletedFolderIds).map((t) => Date.parse(t) || 0),
    ].reduce((m, t) => Math.max(m, t), 0);
    return {
      format: 'GISO_CLOUD_PROJECTS',
      version: '3.0',
      updatedAt: latestMs > 0 ? new Date(latestMs).toISOString() : new Date(0).toISOString(),
      projects: s.projects,
      folders: s.folders,
      galleryNote: s.galleryNote,
      deletedProjectIds: s.deletedProjectIds,
      deletedFolderIds: s.deletedFolderIds,
    };
  },

  applyCloudProjectsPayload: (payload) => {
    const nextProjects = Array.isArray(payload.projects) ? payload.projects : [];
    const nextFolders = Array.isArray(payload.folders) ? payload.folders : [];
    const nextNote = typeof payload.galleryNote === 'string' ? payload.galleryNote : '';
    const nextDeletedProjects = payload.deletedProjectIds || {};
    const nextDeletedFolders = payload.deletedFolderIds || {};
    const curFid = get().currentFolderId;
    const validCurFid = curFid && nextFolders.some((f) => f.id === curFid) ? curFid : null;
    const curPid = get().currentProjectId;
    const validCurPid = curPid && nextProjects.some((p) => p.id === curPid) ? curPid : null;

    set({
      loaded: true,
      projects: nextProjects,
      folders: nextFolders,
      deletedProjectIds: nextDeletedProjects,
      deletedFolderIds: nextDeletedFolders,
      currentFolderId: validCurFid,
      currentProjectId: validCurPid,
      galleryNote: nextNote,
    });
    void saveFoldersToStorage(nextFolders);
    void saveProjectsToStorage(nextProjects);
    void saveDeletedTombstonesToStorage({
      projects: nextDeletedProjects,
      folders: nextDeletedFolders,
    });
    saveGalleryNote(nextNote);
  },

  setGalleryNote: (note) => {
    set({ galleryNote: note });
    saveGalleryNote(note);
  },

  setSort: (sort) => {
    set({ sort });
    saveGallerySort(sort);
  },
  setSearchQuery: (q) => set({ searchQuery: q }),
  setCurrentProjectId: (id) => set({ currentProjectId: id }),
  setCurrentFolderId: (folderId) => set({ currentFolderId: folderId }),

  createFolder: (name, parentId) => {
    const resolvedParent = parentId !== undefined ? parentId : get().currentFolderId;
    const siblings = get().folders.filter((f) => f.parentId === resolvedParent);
    let finalName = (name || '').trim();
    if (!finalName) {
      const siblingNames = new Set(siblings.map((f) => f.name));
      if (!siblingNames.has('未命名資料夾')) {
        finalName = '未命名資料夾';
      } else {
        let n = 2;
        while (siblingNames.has(`未命名資料夾 ${n}`)) n += 1;
        finalName = `未命名資料夾 ${n}`;
      }
    }
    const existingOrders = siblings
      .map((f) => f.sortOrder)
      .filter((v): v is number => typeof v === 'number');
    // 頂層大群組接在尾端；一般子資料夾排在最前面
    const sortOrder =
      resolvedParent === null
        ? existingOrders.length > 0
          ? Math.max(...existingOrders) + 1
          : siblings.length
        : existingOrders.length > 0
          ? Math.min(...existingOrders) - 1
          : 0;
    const now = new Date().toISOString();
    const folder: ProjectFolder = {
      id: createUniqueId('folder'),
      name: finalName,
      parentId: resolvedParent,
      sortOrder,
      createdAt: now,
      updatedAt: now,
    };
    const nextFolders = [folder, ...get().folders];
    set({ folders: nextFolders });
    void saveFoldersToStorage(nextFolders);
    return folder;
  },

  renameFolder: (folderId, newName) => {
    const trimmed = newName.trim();
    if (!trimmed) return;
    const now = new Date().toISOString();
    const nextFolders = get().folders.map((f) =>
      f.id === folderId ? { ...f, name: trimmed, updatedAt: now } : f
    );
    set({ folders: nextFolders });
    void saveFoldersToStorage(nextFolders);
  },

  moveFolder: (folderId, targetParentId) => {
    return get().reorderOrMoveFolder(folderId, targetParentId);
  },

  reorderOrMoveFolder: (folderId, targetParentId, targetIndex) => {
    const { folders, sort } = get();
    if (folderId === targetParentId) return false;
    // 禁止將資料夾移進自己的子孫資料夾內（防止循環）
    if (isDescendantFolder(folders, targetParentId, folderId)) return false;
    const target = folders.find((f) => f.id === folderId);
    if (!target) return false;

    const isSameParent = target.parentId === targetParentId;
    if (isSameParent && targetIndex === undefined) return false;

    const isRootTarget = targetParentId === null;
    const currentSiblings = sortFolders(
      folders.filter((f) => f.parentId === targetParentId),
      sort,
      isRootTarget
    );
    const oldIndex = currentSiblings.findIndex((f) => f.id === folderId);
    const siblingsWithoutMoved = currentSiblings.filter((f) => f.id !== folderId);

    let insertAt: number;
    if (targetIndex === undefined) {
      insertAt = isRootTarget ? siblingsWithoutMoved.length : 0;
    } else {
      const adjusted = isSameParent && oldIndex >= 0 && oldIndex < targetIndex ? targetIndex - 1 : targetIndex;
      insertAt = Math.max(0, Math.min(siblingsWithoutMoved.length, adjusted));
    }

    if (isSameParent && oldIndex === insertAt && sort === 'manual') {
      return false;
    }

    const now = new Date().toISOString();
    const movedFolder: ProjectFolder = {
      ...target,
      parentId: targetParentId,
      updatedAt: now,
    };
    const reorderedSiblings = [...siblingsWithoutMoved];
    reorderedSiblings.splice(insertAt, 0, movedFolder);

    const orderMap = new Map<string, number>();
    reorderedSiblings.forEach((f, idx) => orderMap.set(f.id, idx));

    const nextFolders = folders.map((f) => {
      if (f.id === folderId) {
        return {
          ...movedFolder,
          sortOrder: orderMap.get(f.id),
        };
      }
      if (orderMap.has(f.id)) {
        return {
          ...f,
          sortOrder: orderMap.get(f.id),
        };
      }
      return f;
    });

    const nextSort: GallerySort = targetIndex !== undefined ? 'manual' : sort;
    if (nextSort !== sort) {
      saveGallerySort(nextSort);
    }
    set({ folders: nextFolders, sort: nextSort });
    void saveFoldersToStorage(nextFolders);
    return true;
  },

  deleteFolder: (folderId, deleteContents = false) => {
    const { folders, projects, currentFolderId, currentProjectId } = get();
    const target = folders.find((f) => f.id === folderId);
    if (!target) return;
    const fallbackParentId = target.parentId;
    const now = new Date().toISOString();

    let nextFolders: ProjectFolder[];
    let nextProjects: SavedProject[];
    let nextCurrentFolderId = currentFolderId;
    let nextCurrentProjectId = currentProjectId;

    if (deleteContents) {
      // 遞迴找出該資料夾及底下所有子孫資料夾 ID 一併刪除
      const toRemoveIds = new Set<string>([folderId]);
      let changed = true;
      while (changed) {
        changed = false;
        for (const f of folders) {
          if (f.parentId && toRemoveIds.has(f.parentId) && !toRemoveIds.has(f.id)) {
            toRemoveIds.add(f.id);
            changed = true;
          }
        }
      }
      nextFolders = folders.filter((f) => !toRemoveIds.has(f.id));
      nextProjects = projects.filter((p) => !p.folderId || !toRemoveIds.has(p.folderId));
      if (currentFolderId && toRemoveIds.has(currentFolderId)) {
        nextCurrentFolderId = fallbackParentId;
      }
      if (currentProjectId && !nextProjects.some((p) => p.id === currentProjectId)) {
        nextCurrentProjectId = null;
      }
    } else {
      // 安全刪除：子資料夾與內部檔案全部往上移一層，避免誤刪重要工程圖
      nextFolders = folders
        .filter((f) => f.id !== folderId)
        .map((f) =>
          f.parentId === folderId ? { ...f, parentId: fallbackParentId, updatedAt: now } : f
        );
      nextProjects = projects.map((p) =>
        (p.folderId ?? null) === folderId ? { ...p, folderId: fallbackParentId, updatedAt: now } : p
      );
      if (currentFolderId === folderId) {
        nextCurrentFolderId = fallbackParentId;
      }
    }

    const nextDeletedFolders = { ...get().deletedFolderIds, [folderId]: now };
    const nextDeletedProjects = { ...get().deletedProjectIds };
    if (deleteContents) {
      for (const f of folders) {
        if (!nextFolders.some((nf) => nf.id === f.id)) nextDeletedFolders[f.id] = now;
      }
      for (const p of projects) {
        if (!nextProjects.some((np) => np.id === p.id)) nextDeletedProjects[p.id] = now;
      }
    }

    set({
      folders: nextFolders,
      projects: nextProjects,
      deletedFolderIds: nextDeletedFolders,
      deletedProjectIds: nextDeletedProjects,
      currentFolderId: nextCurrentFolderId,
      currentProjectId: nextCurrentProjectId,
    });
    void saveFoldersToStorage(nextFolders);
    void saveProjectsToStorage(nextProjects);
    void saveDeletedTombstonesToStorage({
      projects: nextDeletedProjects,
      folders: nextDeletedFolders,
    });
  },

  createBlankProject: (folderId, initialCaseInfo) => {
    const id = createUniqueId('proj');
    const now = new Date();
    const stamp = `${now.getMonth() + 1}/${now.getDate()} ${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    const resolvedFolderId = folderId !== undefined ? folderId : get().currentFolderId;
    const existingOrders = get()
      .projects.filter((p) => (p.folderId ?? null) === (resolvedFolderId ?? null))
      .map((p) => p.sortOrder)
      .filter((v): v is number => typeof v === 'number');
    const sortOrder = existingOrders.length > 0 ? Math.min(...existingOrders) - 1 : 0;

    const baseCaseInfo = createBlankCaseInfo(initialCaseInfo);
    if (initialCaseInfo && baseCaseInfo.contractor.trim()) {
      saveLastContractor(baseCaseInfo.contractor);
    }
    const fallbackName = `未命名竣工圖 ${stamp}`;
    const finalName = resolveCaseFileName(baseCaseInfo, fallbackName);
    const finalCaseInfo: CaseBasicInfo = {
      ...baseCaseInfo,
      fileName: finalName,
    };

    const newProj: SavedProject = {
      id,
      name: finalName,
      status: 'PENDING',
      folderId: resolvedFolderId,
      sortOrder,
      updatedAt: now.toISOString(),
      payload: createBlankProjectPayload(finalCaseInfo),
    };
    const nextProjects = [newProj, ...get().projects];
    set({ projects: nextProjects, currentProjectId: id });
    void saveProjectsToStorage(nextProjects);
    return newProj;
  },

  upsertProject: (project) => {
    const projects = get().projects;
    const idx = projects.findIndex((p) => p.id === project.id);
    let nextProjects: SavedProject[];
    if (idx >= 0) {
      const existingFolderId = projects[idx].folderId ?? null;
      const existingSortOrder = projects[idx].sortOrder;
      const merged: SavedProject = {
        ...project,
        folderId: project.folderId !== undefined ? project.folderId : existingFolderId,
        sortOrder: project.sortOrder !== undefined ? project.sortOrder : existingSortOrder,
      };
      nextProjects = [...projects];
      nextProjects[idx] = merged;
    } else {
      nextProjects = [
        {
          ...project,
          folderId: project.folderId !== undefined ? project.folderId : get().currentFolderId,
        },
        ...projects,
      ];
    }
    set({ projects: nextProjects, currentProjectId: project.id });
    void saveProjectsToStorage(nextProjects);
  },

  renameProject: (id, newName) => {
    const trimmed = newName.trim();
    if (!trimmed) return;
    const nextProjects = get().projects.map((p) => {
      if (p.id !== id) return p;
      return {
        ...p,
        name: trimmed,
        updatedAt: new Date().toISOString(),
        payload: p.payload.caseInfo
          ? {
              ...p.payload,
              caseInfo: {
                ...p.payload.caseInfo,
                fileName: trimmed,
              },
            }
          : p.payload,
      };
    });
    set({ projects: nextProjects });
    void saveProjectsToStorage(nextProjects);
  },

  updateProjectCaseInfo: (id, nextInfo) => {
    const projects = get().projects;
    const target = projects.find((p) => p.id === id);
    if (!target) return null;

    const normalized = normalizeCaseBasicInfo(nextInfo, target.name);
    const finalName = resolveCaseFileName(normalized, target.name || '未命名竣工圖');
    const finalCaseInfo: CaseBasicInfo = {
      ...normalized,
      fileName: finalName,
    };
    if (finalCaseInfo.contractor.trim()) {
      saveLastContractor(finalCaseInfo.contractor);
    }

    const baseOutputConfig = createDefaultOutputConfig(target.payload.outputConfig);
    const nextFrameData = applyCaseInfoToFrameData(
      baseOutputConfig.frameData,
      finalCaseInfo,
      baseOutputConfig.frameManualOverrides
    );

    const updatedProject: SavedProject = {
      ...target,
      name: finalName,
      updatedAt: new Date().toISOString(),
      payload: {
        ...target.payload,
        caseInfo: finalCaseInfo,
        outputConfig: {
          ...baseOutputConfig,
          frameData: nextFrameData,
        },
      },
    };

    const nextProjects = projects.map((p) => (p.id === id ? updatedProject : p));
    set({ projects: nextProjects });
    void saveProjectsToStorage(nextProjects);
    return updatedProject;
  },

  moveProjectToFolder: (projectId, targetFolderId) => {
    get().reorderOrMoveProject(projectId, targetFolderId);
  },

  reorderOrMoveProject: (projectId, targetFolderId, targetIndex) => {
    const { projects, sort } = get();
    const target = projects.find((p) => p.id === projectId);
    if (!target) return false;

    const currentParent = target.folderId ?? null;
    const normalizedTarget = targetFolderId ?? null;
    const isSameParent = currentParent === normalizedTarget;
    if (isSameParent && targetIndex === undefined) return false;

    const currentSiblings = sortProjects(
      projects.filter((p) => (p.folderId ?? null) === normalizedTarget),
      sort
    );
    const oldIndex = currentSiblings.findIndex((p) => p.id === projectId);
    const siblingsWithoutMoved = currentSiblings.filter((p) => p.id !== projectId);

    let insertAt: number;
    if (targetIndex === undefined) {
      insertAt = 0;
    } else {
      const adjusted =
        isSameParent && oldIndex >= 0 && oldIndex < targetIndex ? targetIndex - 1 : targetIndex;
      insertAt = Math.max(0, Math.min(siblingsWithoutMoved.length, adjusted));
    }

    if (isSameParent && oldIndex === insertAt && sort === 'manual') {
      return false;
    }

    const now = new Date().toISOString();
    const movedProject: SavedProject = {
      ...target,
      folderId: normalizedTarget,
      updatedAt: now,
    };
    const reorderedSiblings = [...siblingsWithoutMoved];
    reorderedSiblings.splice(insertAt, 0, movedProject);

    const orderMap = new Map<string, number>();
    reorderedSiblings.forEach((p, idx) => orderMap.set(p.id, idx));

    const nextProjects = projects.map((p) => {
      if (p.id === projectId) {
        return {
          ...movedProject,
          sortOrder: orderMap.get(p.id),
        };
      }
      if (orderMap.has(p.id)) {
        return {
          ...p,
          sortOrder: orderMap.get(p.id),
        };
      }
      return p;
    });

    const nextSort: GallerySort = targetIndex !== undefined ? 'manual' : sort;
    if (nextSort !== sort) {
      saveGallerySort(nextSort);
    }
    set({ projects: nextProjects, sort: nextSort });
    void saveProjectsToStorage(nextProjects);
    return true;
  },

  duplicateProject: (id) => {
    const src = get().projects.find((p) => p.id === id);
    if (!src) return null;
    const copyName = buildDuplicateProjectName(
      src.name,
      get().projects.map((p) => p.name)
    );
    const clonedPayload = JSON.parse(JSON.stringify(src.payload)) as ProjectPayload;
    if (clonedPayload.caseInfo) {
      clonedPayload.caseInfo = {
        ...clonedPayload.caseInfo,
        fileName: copyName,
      };
    }
    const copy: SavedProject = {
      id: createUniqueId('proj'),
      name: copyName,
      status: src.status,
      folderId: src.folderId ?? null,
      updatedAt: new Date().toISOString(),
      payload: clonedPayload,
    };
    const nextProjects = [copy, ...get().projects];
    set({ projects: nextProjects });
    void saveProjectsToStorage(nextProjects);
    return copy;
  },

  deleteProject: (id) => {
    const now = new Date().toISOString();
    const nextProjects = get().projects.filter((p) => p.id !== id);
    const nextCurrent = get().currentProjectId === id ? null : get().currentProjectId;
    const nextDeletedProjects = { ...get().deletedProjectIds, [id]: now };
    set({
      projects: nextProjects,
      currentProjectId: nextCurrent,
      deletedProjectIds: nextDeletedProjects,
    });
    void saveProjectsToStorage(nextProjects);
    void saveDeletedTombstonesToStorage({
      projects: nextDeletedProjects,
      folders: get().deletedFolderIds,
    });
  },

  importGisoFiles: async (files, targetFolderId) => {
    const imported: SavedProject[] = [];
    const resolvedFolderId = targetFolderId !== undefined ? targetFolderId : get().currentFolderId;

    for (const file of files) {
      if (!file.name.toLowerCase().endsWith('.giso') && !file.name.toLowerCase().endsWith('.json')) {
        continue;
      }
      try {
        const text = await file.text();
        const parsed = JSON.parse(text) as Partial<ProjectPayload> & {
          name?: string;
          status?: ProjectStatus;
          payload?: ProjectPayload;
        };
        const payload: ProjectPayload | null =
          parsed.format === 'GISO_PROJECT' && Array.isArray(parsed.elements)
            ? (parsed as ProjectPayload)
            : parsed.payload && Array.isArray(parsed.payload.elements)
              ? parsed.payload
              : null;

        if (!payload) continue;

        imported.push({
          id: createUniqueId('proj'),
          name: parsed.name || file.name.replace(/\.(giso|json)$/i, ''),
          status: parsed.status === 'DONE' ? 'DONE' : 'PENDING',
          folderId: resolvedFolderId,
          updatedAt: new Date(file.lastModified || Date.now()).toISOString(),
          payload,
        });
      } catch {
        // skip invalid json
      }
    }

    if (imported.length > 0) {
      const nextProjects = [...imported, ...get().projects];
      set({ projects: nextProjects });
      void saveProjectsToStorage(nextProjects);
    }
    return imported.length;
  },

  isFolderDescendantOf: (possibleDescendantId, ancestorId) => {
    return isDescendantFolder(get().folders, possibleDescendantId, ancestorId);
  },

  getBreadcrumbPath: (folderId) => {
    const { folders } = get();
    const chain: ProjectFolder[] = [];
    let cursor = folderId;
    const visited = new Set<string>();
    while (cursor) {
      if (visited.has(cursor)) break;
      visited.add(cursor);
      const found = folders.find((f) => f.id === cursor);
      if (!found) break;
      chain.unshift(found);
      cursor = found.parentId;
    }
    return chain;
  },

  getFolderPathText: (folderId) => {
    if (!folderId) return '根目錄';
    const chain = get().getBreadcrumbPath(folderId);
    if (chain.length === 0) return '根目錄';
    return chain.map((f) => f.name).join(' / ');
  },

  getFlattenedFolderTree: () => {
    const { folders } = get();
    const result: FolderTreeItem[] = [];

    const walk = (parentId: string | null, depth: number, prefix: string) => {
      const children = folders
        .filter((f) => f.parentId === parentId)
        .sort((a, b) => a.name.localeCompare(b.name, 'zh-Hant'));
      for (const f of children) {
        const pathLabel = prefix ? `${prefix} / ${f.name}` : f.name;
        result.push({ folder: f, depth, pathLabel });
        walk(f.id, depth + 1, pathLabel);
      }
    };

    walk(null, 0, '');
    return result;
  },

  getChildFolders: (parentId) => {
    const { folders, sort, searchQuery } = get();
    const q = searchQuery.trim().toLowerCase();

    const list = q
      ? folders.filter((f) => f.name.toLowerCase().includes(q))
      : folders.filter((f) => f.parentId === parentId);

    return sortFolders(list, sort, !q && parentId === null);
  },

  getFolderStats: (folderId) => {
    const { folders, projects } = get();
    // 遞迴蒐集該資料夾及所有下層子資料夾 ID
    const descendantIds = new Set<string>([folderId]);
    let changed = true;
    while (changed) {
      changed = false;
      for (const f of folders) {
        if (f.parentId && descendantIds.has(f.parentId) && !descendantIds.has(f.id)) {
          descendantIds.add(f.id);
          changed = true;
        }
      }
    }

    const subFolderCount = folders.filter((f) => f.parentId === folderId).length;
    const insideProjects = projects
      .filter((p) => p.folderId && descendantIds.has(p.folderId))
      .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());

    return {
      subFolderCount,
      projectCount: insideProjects.length,
      previewProjects: insideProjects.slice(0, 4),
    };
  },

  getVisibleProjects: () => {
    const { projects, currentFolderId, sort, searchQuery } = get();
    const q = searchQuery.trim().toLowerCase();

    let list: SavedProject[];
    if (q) {
      // 有搜尋關鍵字時跨所有資料夾全域搜尋（涵蓋檔名、案件基本資料主檔、出圖表與舊版圖框）
      list = projects.filter((p) => {
        if (p.name.toLowerCase().includes(q)) return true;
        if (caseInfoMatchesQuery(p.payload.caseInfo, q)) return true;
        const outFd = p.payload.outputConfig?.frameData;
        if (
          outFd &&
          [
            outFd.zone,
            outFd.jobNo,
            outFd.address,
            outFd.permitNo,
            outFd.dispatchNo,
            outFd.contractor,
            outFd.date,
            outFd.projectTitle,
            outFd.note,
          ]
            .filter((v): v is string => typeof v === 'string' && v.length > 0)
            .some((s) => s.toLowerCase().includes(q))
        ) {
          return true;
        }
        return (p.payload.elements || []).some((el) => {
          const fd = el.frameData;
          if (!fd) return false;
          return [fd.zone, fd.jobNo, fd.address, fd.permitNo, fd.dispatchNo, fd.contractor]
            .filter(Boolean)
            .some((s) => s.toLowerCase().includes(q));
        });
      });
    } else {
      list = projects.filter((p) => (p.folderId ?? null) === currentFolderId);
    }

    return sortProjects(list, sort);
  },
}));
