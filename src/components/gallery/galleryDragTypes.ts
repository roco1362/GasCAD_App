export type GalleryDragKind = 'project' | 'folder' | 'section';

export interface FloatingAnchorPoint {
  x: number;
  y: number;
}

/**
 * 計算浮動操作膠囊的「閃避游標」位置：
 * - 優先顯示於游標右上方並留白，避免遮住游標尖端與視線聚焦的檔名／縮圖
 * - 貼近視窗邊緣時自動翻轉至左側或下方，確保完整可視
 */
export function computeCursorDodgePillStyle(
  anchor: FloatingAnchorPoint,
  pillWidth: number,
  pillHeight = 42
): { left: number; top: number } {
  const vw = typeof window !== 'undefined' ? window.innerWidth : 1024;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 768;
  const margin = 12;
  const gapY = 20;
  const gapX = 14;

  let top = anchor.y - pillHeight - gapY;
  if (top < margin) {
    top = Math.min(vh - pillHeight - margin, anchor.y + gapY + 4);
  }

  let left = anchor.x + gapX;
  if (left + pillWidth > vw - margin) {
    left = anchor.x - pillWidth - gapX;
  }
  left = Math.max(margin, Math.min(vw - pillWidth - margin, left));

  return { left: Math.round(left), top: Math.round(top) };
}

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
