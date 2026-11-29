import type { CanvasElement } from './element';

export type CanvasSizeKey = 'A4' | 'A3' | 'INFINITE';

export type ProjectStatus = 'PENDING' | 'DONE';

export type GalleryFilter = 'ALL' | ProjectStatus;

export type GallerySort = 'updated_desc' | 'name_asc';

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
  updatedAt: string;
  payload: ProjectPayload;
}
