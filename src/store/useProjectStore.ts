import { create } from 'zustand';
import { createBlankProjectPayload } from '../data/demoProjects';
import {
  loadGalleryNote,
  loadProjectsFromStorage,
  saveGalleryNote,
  saveProjectsToStorage,
} from '../services/storage/persistence';
import type { GalleryFilter, GallerySort, ProjectPayload, ProjectStatus, SavedProject } from '../types/project';

interface ProjectState {
  loaded: boolean;
  projects: SavedProject[];
  currentProjectId: string | null;
  galleryNote: string;
  filter: GalleryFilter;
  sort: GallerySort;
  searchQuery: string;

  hydrate: () => Promise<void>;
  setGalleryNote: (note: string) => void;
  setFilter: (filter: GalleryFilter) => void;
  setSort: (sort: GallerySort) => void;
  setSearchQuery: (q: string) => void;
  setCurrentProjectId: (id: string | null) => void;
  createBlankProject: () => SavedProject;
  upsertProject: (project: SavedProject) => void;
  toggleProjectStatus: (id: string) => void;
  duplicateProject: (id: string) => SavedProject | null;
  deleteProject: (id: string) => void;
  importGisoFiles: (files: File[]) => Promise<number>;
  getFilteredProjects: () => SavedProject[];
}

export const useProjectStore = create<ProjectState>((set, get) => ({
  loaded: false,
  projects: [],
  currentProjectId: null,
  galleryNote: '',
  filter: 'ALL',
  sort: 'updated_desc',
  searchQuery: '',

  hydrate: async () => {
    const projects = await loadProjectsFromStorage();
    const galleryNote = loadGalleryNote();
    set({ loaded: true, projects, galleryNote });
  },

  setGalleryNote: (note) => {
    set({ galleryNote: note });
    saveGalleryNote(note);
  },

  setFilter: (filter) => set({ filter }),
  setSort: (sort) => set({ sort }),
  setSearchQuery: (q) => set({ searchQuery: q }),
  setCurrentProjectId: (id) => set({ currentProjectId: id }),

  createBlankProject: () => {
    const id = `proj_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
    const now = new Date();
    const stamp = `${now.getMonth() + 1}/${now.getDate()} ${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    const newProj: SavedProject = {
      id,
      name: `未命名竣工圖 ${stamp}`,
      status: 'PENDING',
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
      nextProjects = [...projects];
      nextProjects[idx] = project;
    } else {
      nextProjects = [project, ...projects];
    }
    set({ projects: nextProjects, currentProjectId: project.id });
    void saveProjectsToStorage(nextProjects);
  },

  toggleProjectStatus: (id) => {
    const nextProjects = get().projects.map((p) =>
      p.id === id
        ? {
            ...p,
            status: (p.status === 'DONE' ? 'PENDING' : 'DONE') as ProjectStatus,
            updatedAt: new Date().toISOString(),
          }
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

  importGisoFiles: async (files) => {
    const imported: SavedProject[] = [];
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

  getFilteredProjects: () => {
    const { projects, filter, sort, searchQuery } = get();
    let list = [...projects];

    if (filter !== 'ALL') {
      list = list.filter((p) => p.status === filter);
    }

    const q = searchQuery.trim().toLowerCase();
    if (q) {
      list = list.filter((p) => {
        if (p.name.toLowerCase().includes(q)) return true;
        return (p.payload.elements || []).some((el) => {
          const fd = el.frameData;
          if (!fd) return false;
          return [fd.zone, fd.jobNo, fd.address, fd.permitNo, fd.dispatchNo]
            .filter(Boolean)
            .some((s) => s.toLowerCase().includes(q));
        });
      });
    }

    if (sort === 'name_asc') {
      list.sort((a, b) => a.name.localeCompare(b.name, 'zh-Hant'));
    } else {
      list.sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
    }

    return list;
  },
}));
