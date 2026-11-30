export type GalleryDragKind = 'project' | 'folder' | 'section';

export interface GalleryDragPayload {
  kind: GalleryDragKind;
  id: string;
  name: string;
  previewSvg?: string;
}

export type GalleryDropTarget =
  | {
      type: 'into-folder';
      folderId: string | null;
      label: string;
      /** 觸發來源（用於區分是否需自動展開折疊群組或高亮特定元件） */
      sourceKey: string;
      collapsedSectionId?: string;
    }
  | {
      type: 'reorder-section';
      index: number;
      anchorId: string;
      edge: 'before' | 'after';
    }
  | {
      type: 'reorder-folder';
      parentId: string | null;
      index: number;
      anchorId: string;
      edge: 'before' | 'after';
    }
  | {
      type: 'reorder-project';
      parentId: string | null;
      index: number;
      anchorId: string;
      edge: 'before' | 'after';
    };
