import type { CanvasElement } from './element';

export type CanvasSizeKey = 'A4' | 'A3' | 'INFINITE';

export type ProjectStatus = 'PENDING' | 'DONE';

export type GallerySort = 'manual' | 'updated_desc' | 'name_asc';

export interface ProjectFolder {
  id: string;
  name: string;
  /** null 表示位於最頂層（根目錄），可無限多層巢狀 */
  parentId: string | null;
  /** 自訂排序位置（數值越小越前面） */
  sortOrder?: number;
  createdAt: string;
  updatedAt: string;
}

export interface ProjectPayload {
  format: 'GISO_PROJECT';
  version: string;
  canvasSize: CanvasSizeKey;
  scaleCm: number;
  scaleM: number;
  nextId: number;
  nextGroupId: number;
  elements: CanvasElement[];
}

export interface SavedProject {
  id: string;
  name: string;
  status: ProjectStatus;
  /** 所屬資料夾 ID；null 或 undefined 表示位於根目錄 */
  folderId?: string | null;
  /** 自訂排序位置（數值越小越前面） */
  sortOrder?: number;
  updatedAt: string;
  payload: ProjectPayload;
}
