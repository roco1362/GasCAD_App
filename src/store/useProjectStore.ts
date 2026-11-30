import { create } from 'zustand';
import { createBlankProjectPayload } from '../data/demoProjects';
import {
  hasFoldersAutoMigrated,
  loadFoldersFromStorage,
  loadFoldersSyncFromLocalStorage,
  loadGalleryNote,
  loadProjectsFromStorage,
  markFoldersAutoMigrated,
  saveFoldersToStorage,
  saveGalleryNote,
  saveProjectsToStorage,
} from '../services/storage/persistence';
import type {
  GallerySort,
  ProjectFolder,
  ProjectPayload,
  ProjectStatus,
  SavedProject,
} from '../types/project';

export interface FolderTreeItem {
  folder: ProjectFolder;
  depth: number;
  pathLabel: string;
}

interface ProjectState {
  loaded: boolean;
  projects: SavedProject[];
  folders: ProjectFolder[];
  currentProjectId: string | null;
  /** 目前開啟中的資料夾 ID；null 代表根目錄 */
  currentFolderId: string | null;
  galleryNote: string;
  sort: GallerySort;
  searchQuery: string;

  hydrate: () => Promise<void>;
  setGalleryNote: (note: string) => void;
  setSort: (sort: GallerySort) => void;
  setSearchQuery: (q: string) => void;
  setCurrentProjectId: (id: string | null) => void;
  setCurrentFolderId: (folderId: string | null) => void;

  // 多層資料夾操作
  createFolder: (name?: string, parentId?: string | null) => ProjectFolder;
  renameFolder: (folderId: string, newName: string) => void;
  moveFolder: (folderId: string, targetParentId: string | null) => boolean;
  deleteFolder: (folderId: string, deleteContents?: boolean) => void;

  // 專案檔案操作
  createBlankProject: (folderId?: string | null) => SavedProject;
  upsertProject: (project: SavedProject) => void;
  renameProject: (id: string, newName: string) => void;
  moveProjectToFolder: (projectId: string, targetFolderId: string | null) => void;
  duplicateProject: (id: string) => SavedProject | null;
  deleteProject: (id: string) => void;
  importGisoFiles: (files: File[], targetFolderId?: string | null) => Promise<number>;

  // 查詢工具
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

const syncFolders = loadFoldersSyncFromLocalStorage();

export const useProjectStore = create<ProjectState>((set, get) => ({
  loaded: false,
  projects: [],
  folders: syncFolders || [],
  currentProjectId: null,
  currentFolderId: null,
  galleryNote: '',
  sort: 'updated_desc',
  searchQuery: '',

  hydrate: async () => {
    let [projects, folders] = await Promise.all([
      loadProjectsFromStorage(),
      loadFoldersFromStorage(),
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
    set({ loaded: true, projects, folders, currentFolderId: validCurFid, galleryNote });
  },

  setGalleryNote: (note) => {
    set({ galleryNote: note });
    saveGalleryNote(note);
  },

  setSort: (sort) => set({ sort }),
  setSearchQuery: (q) => set({ searchQuery: q }),
  setCurrentProjectId: (id) => set({ currentProjectId: id }),
  setCurrentFolderId: (folderId) => set({ currentFolderId: folderId }),

  createFolder: (name, parentId) => {
    const resolvedParent = parentId !== undefined ? parentId : get().currentFolderId;
    let finalName = (name || '').trim();
    if (!finalName) {
      const siblingNames = new Set(
        get()
          .folders.filter((f) => f.parentId === resolvedParent)
          .map((f) => f.name)
      );
      if (!siblingNames.has('未命名資料夾')) {
        finalName = '未命名資料夾';
      } else {
        let n = 2;
        while (siblingNames.has(`未命名資料夾 ${n}`)) n += 1;
        finalName = `未命名資料夾 ${n}`;
      }
    }
    const now = new Date().toISOString();
    const folder: ProjectFolder = {
      id: `folder_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
      name: finalName,
      parentId: resolvedParent,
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
    const { folders } = get();
    if (folderId === targetParentId) return false;
    // 禁止將資料夾移進自己的子孫資料夾內（防止循環）
    if (isDescendantFolder(folders, targetParentId, folderId)) return false;
    const target = folders.find((f) => f.id === folderId);
    if (!target || target.parentId === targetParentId) return false;

    const now = new Date().toISOString();
    const nextFolders = folders.map((f) =>
      f.id === folderId ? { ...f, parentId: targetParentId, updatedAt: now } : f
    );
    set({ folders: nextFolders });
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

    set({
      folders: nextFolders,
      projects: nextProjects,
      currentFolderId: nextCurrentFolderId,
      currentProjectId: nextCurrentProjectId,
    });
    void saveFoldersToStorage(nextFolders);
    void saveProjectsToStorage(nextProjects);
  },

  createBlankProject: (folderId) => {
    const id = `proj_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
    const now = new Date();
    const stamp = `${now.getMonth() + 1}/${now.getDate()} ${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    const resolvedFolderId = folderId !== undefined ? folderId : get().currentFolderId;
    const newProj: SavedProject = {
      id,
      name: `未命名竣工圖 ${stamp}`,
      status: 'PENDING',
      folderId: resolvedFolderId,
      updatedAt: now.toISOString(),
      payload: createBlankProjectPayload(),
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
      const merged: SavedProject = {
        ...project,
        folderId: project.folderId !== undefined ? project.folderId : existingFolderId,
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
    const nextProjects = get().projects.map((p) =>
      p.id === id ? { ...p, name: trimmed, updatedAt: new Date().toISOString() } : p
    );
    set({ projects: nextProjects });
    void saveProjectsToStorage(nextProjects);
  },

  moveProjectToFolder: (projectId, targetFolderId) => {
    const nextProjects = get().projects.map((p) =>
      p.id === projectId
        ? { ...p, folderId: targetFolderId, updatedAt: new Date().toISOString() }
        : p
    );
    set({ projects: nextProjects });
    void saveProjectsToStorage(nextProjects);
  },

  duplicateProject: (id) => {
    const src = get().projects.find((p) => p.id === id);
    if (!src) return null;
    const copy: SavedProject = {
      id: `proj_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
      name: `${src.name} (副本)`,
      status: src.status,
      folderId: src.folderId ?? null,
      updatedAt: new Date().toISOString(),
      payload: JSON.parse(JSON.stringify(src.payload)) as ProjectPayload,
    };
    const nextProjects = [copy, ...get().projects];
    set({ projects: nextProjects });
    void saveProjectsToStorage(nextProjects);
    return copy;
  },

  deleteProject: (id) => {
    const nextProjects = get().projects.filter((p) => p.id !== id);
    const nextCurrent = get().currentProjectId === id ? null : get().currentProjectId;
    set({ projects: nextProjects, currentProjectId: nextCurrent });
    void saveProjectsToStorage(nextProjects);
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
          id: `proj_${Date.now()}_${Math.floor(Math.random() * 10000)}`,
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

    let list = q
      ? folders.filter((f) => f.name.toLowerCase().includes(q))
      : folders.filter((f) => f.parentId === parentId);

    list = [...list];
    if (sort === 'name_asc') {
      list.sort((a, b) => a.name.localeCompare(b.name, 'zh-Hant'));
    } else {
      list.sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
    }
    return list;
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
      // 有搜尋關鍵字時跨所有資料夾全域搜尋
      list = projects.filter((p) => {
        if (p.name.toLowerCase().includes(q)) return true;
        return (p.payload.elements || []).some((el) => {
          const fd = el.frameData;
          if (!fd) return false;
          return [fd.zone, fd.jobNo, fd.address, fd.permitNo, fd.dispatchNo]
            .filter(Boolean)
            .some((s) => s.toLowerCase().includes(q));
        });
      });
    } else {
      list = projects.filter((p) => (p.folderId ?? null) === currentFolderId);
    }

    list = [...list];
    if (sort === 'name_asc') {
      list.sort((a, b) => a.name.localeCompare(b.name, 'zh-Hant'));
    } else {
      list.sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
    }

    return list;
  },
}));
