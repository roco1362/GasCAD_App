import type { CanvasElement, Point } from './element';

export type BuiltinLibraryCategoryId =
  | 'FAVORITES'
  | 'PE'
  | 'GIP'
  | 'CIP'
  | 'REGULATOR'
  | 'GPS'
  | 'FRAME_BLOCK';

export type LibraryCategoryId = BuiltinLibraryCategoryId | (string & {});

export interface CustomLibraryCategory {
  id: string;
  name: string;
  createdAt: string;
}

export type BlockCategory = LibraryCategoryId | '_DRAW_';

export interface ScaleContext {
  scaleCm: number;
  scaleM: number;
}

export type BlockMeasureMode = 'METER' | 'UNIT';

/** 圖塊本地座標系下的自製接續點（吸附點） */
export interface ConnectionPoint {
  id: string;
  x: number;
  y: number;
}

/** 圖塊預設屬性（名稱 / 編號 / 規格 / 顏色 / 分類 / M數或個體 / 自製接續點 / 可伸縮管段） */
export interface BlockAttributesConfig {
  name?: string;
  partCode?: string;
  spec?: string;
  material?: string;
  defaultColor?: string;
  category?: Exclude<LibraryCategoryId, 'FAVORITES'>;
  measureMode?: BlockMeasureMode;
  /** 自製接續點清單（相對於圖塊本地座標系） */
  connectionPoints?: ConnectionPoint[];
  /** 是否為可變更長度的管子圖塊（預設 false；僅勾選為 true 且具備 2 個接續點時允許變更長度） */
  isResizablePipe?: boolean;
}

export interface BlockDef {
  id: string;
  name: string;
  category: BlockCategory;
  isDrawShape?: boolean;
  isScalablePipe?: boolean;
  /** 是否為可變更長度的管子圖塊（預設 false） */
  isResizablePipe?: boolean;
  isFrame?: boolean;
  isCustom?: boolean;
  partCode?: string;
  material?: string;
  diameter?: string;
  defaultColor?: string;
  measureMode?: BlockMeasureMode;
  defaultLengthM?: number;
  defaultAngle?: number;
  defaultOmit?: boolean;
  defaultText?: string;
  /** @deprecated 舊版內建端點定義，畫布吸附改採自製 connectionPoints */
  ports?: Point[];
  /** 自製接續點清單（相對於圖塊本地座標系） */
  connectionPoints?: ConnectionPoint[];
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
  partCode?: string;
  spec?: string;
  material?: string;
  defaultColor?: string;
  measureMode?: BlockMeasureMode;
  svgTemplate: string;
  /** @deprecated 舊版自動端點，僅作舊資料相容讀取 */
  ports?: Point[];
  /** 自製接續點清單（相對於圖塊本地座標系） */
  connectionPoints?: ConnectionPoint[];
  /** 是否為可變更長度的管子圖塊（預設 false） */
  isResizablePipe?: boolean;
  customBounds?: { width: number; height: number };
  sourceElements?: CanvasElement[];
  createdAt: string;
}

/** 右側圖塊庫的「圖塊群」（同類型多個圖塊收納於一格，第 0 顆固定為代表封面，長按往左橫向展開列；群內圖塊共享同一個名稱） */
export interface LibraryBlockGroup {
  id: string;
  category: LibraryCategoryId;
  /** 圖塊群共享名稱（群內所有圖塊皆屬於同一個名稱） */
  name?: string;
  /** 群內圖塊 ID 列表（依序排列，第 0 顆固定作為封面） */
  memberIds: string[];
  createdAt: string;
}

export type LibraryDisplayEntry =
  | {
      kind: 'single';
      entryId: string;
      block: BlockDef;
    }
  | {
      kind: 'group';
      entryId: string;
      group: LibraryBlockGroup;
      members: BlockDef[];
    };

export interface LibraryStoragePayload {
  format: 'GISO_LIBRARY';
  version: string;
  updatedAt: string;
  favorites: string[];
  deletedBuiltinIds: string[];
  customBlocks: CustomBlockRecord[];
  /** 每個分類的自訂排列順序（元素可為單一圖塊 ID 或圖塊群 ID） */
  categoryOrder: Partial<Record<LibraryCategoryId, string[]>>;
  /** 圖塊群清單（永久保存並隨 .gisolib 匯出入） */
  blockGroups?: LibraryBlockGroup[];
  /** 使用者自訂圖塊類別（永久保存並隨 .gisolib 匯出入） */
  customCategories?: CustomLibraryCategory[];
  /** 已刪除（隱藏）的內建圖塊類別 ID 清單 */
  deletedBuiltinCategoryIds?: string[];
  /** 上次選用的圖塊類別 ID（跨重開持久化記憶） */
  activeCategory?: LibraryCategoryId;
  /** 各圖塊（內建與自訂）的 6 大預設屬性覆寫設定 */
  blockMetadata?: Record<string, BlockAttributesConfig>;
  /** 單調遞增版本號（每次實質異動 +1，防止舊快取或空白預設覆蓋已存圖塊與圖塊群） */
  revision?: number;
}
