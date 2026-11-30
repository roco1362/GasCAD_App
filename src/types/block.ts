import type { CanvasElement, Point } from './element';

export type LibraryCategoryId =
  | 'FAVORITES'
  | 'PE'
  | 'GIP'
  | 'CIP'
  | 'REGULATOR'
  | 'GPS'
  | 'FRAME_BLOCK';

export type BlockCategory = LibraryCategoryId | '_DRAW_';

export interface ScaleContext {
  scaleCm: number;
  scaleM: number;
}

export interface BlockDef {
  id: string;
  name: string;
  category: BlockCategory;
  isDrawShape?: boolean;
  isScalablePipe?: boolean;
  isFrame?: boolean;
  isCustom?: boolean;
  material?: string;
  diameter?: string;
  defaultLengthM?: number;
  defaultAngle?: number;
  defaultOmit?: boolean;
  defaultText?: string;
  ports?: Point[];
  /** 自訂永久圖塊所保存的純 SVG 字串（相對於中心 0,0） */
  svgTemplate?: string;
  /** 自訂永久圖塊包圍盒參考寬高 */
  customBounds?: { width: number; height: number };
  /** 自訂永久圖塊原始組成物件（相對於中心 0,0），供日後解除群組還原個別物件 */
  sourceElements?: CanvasElement[];
  /** 內建圖塊的動態 SVG 生成器 */
  renderSvg?: (el: Partial<CanvasElement> | null, isThumb: boolean, scaleCtx: ScaleContext) => string;
}

export interface CustomBlockRecord {
  id: string;
  name: string;
  category: Exclude<LibraryCategoryId, 'FAVORITES'>;
  svgTemplate: string;
  ports?: Point[];
  customBounds?: { width: number; height: number };
  sourceElements?: CanvasElement[];
  createdAt: string;
}

export interface LibraryStoragePayload {
  format: 'GISO_LIBRARY';
  version: string;
  updatedAt: string;
  favorites: string[];
  deletedBuiltinIds: string[];
  customBlocks: CustomBlockRecord[];
  /** 每個分類的自訂排列順序（支援拖入上下讓位插入後永久記憶位置） */
  categoryOrder: Partial<Record<LibraryCategoryId, string[]>>;
}
