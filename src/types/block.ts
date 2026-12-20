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

/** 接續點極性（公／母） */
export type ConnectionGender = 'male' | 'female';

/** 接續點導引線方向（嚴格限定 3 軸 6 向，SVG 座標 Y 向下：0=右、45=右上、90=上、180=左、225=左下、270=下） */
export type GuideDirectionAngle = 0 | 45 | 90 | 180 | 225 | 270;

/** 圖塊本地座標系下的自製接續點（吸附點） */
export interface ConnectionPoint {
  id: string;
  x: number;
  y: number;
  gender?: ConnectionGender;
  guideAngle?: GuideDirectionAngle;
}

/** 同一「物料編號-前3碼」下的「規格 ↔ 物料編號-後6碼」雙向記憶項目 */
export interface SpecSuffixEntry {
  spec: string;
  suffix: string;
  updatedAt: string;
}

/** 規格 ↔ 物料編號-後6碼對照記憶庫（key 為正規化大寫前3碼，例：'A01'） */
export type SpecSuffixCatalog = Record<string, SpecSuffixEntry[]>;

/** 貼圖區吸附記憶學習項目（記錄吸附後手動更正的慣用對接點與姿態） */
export interface SnapPreferenceEntry {
  key: string;
  scope: 'exact' | 'direction';
  targetDefId?: string;
  targetCpId?: string;
  targetGuideAngle: GuideDirectionAngle | null;
  sourceDefId: string;
  sourceCpId: string;
  angle: number;
  flipX: boolean;
  flipY: boolean;
  useCount: number;
  updatedAt: string;
}

/** 貼圖區吸附記憶學習庫（跨專案保存並隨 .gisolib 與雲端同步） */
export type SnapPreferenceCatalog = Record<string, SnapPreferenceEntry>;

/** 圖塊群／圖塊的 6 項物料屬性（名稱 / 前3碼 / 後6碼 / 分類 / 單位 / 規格） */
export interface GroupBaseMaterialAttributes {
  name?: string;
  partCodePrefix?: string;
  partCodeSuffix?: string;
  category?: Exclude<LibraryCategoryId, 'FAVORITES'> | '';
  baseCategory?: Exclude<LibraryCategoryId, 'FAVORITES'> | '';
  measureMode?: BlockMeasureMode;
  spec?: string;
  hasMaterialAttrs?: boolean;
  defaultColor?: string;
  defaultStrokeWidth?: number;
  defaultLengthM?: number;
  defaultText?: string;
  defaultShowLabel?: boolean;
  defaultLabelOrientation?: 'parallel' | 'horizontal';
  defaultFontSize?: number;
  defaultFontFamily?: string;
  defaultFontWeight?: number;
  defaultLabelColor?: string;
}

/** 圖塊預設屬性（6 項物料屬性 / 顏色 / 自製接續點 / 可伸縮管段） */
export interface BlockAttributesConfig {
  name?: string;
  /** 完整物料編號（前3碼-後6碼） */
  partCode?: string;
  /** 物料編號-前3碼（例：A01） */
  partCodePrefix?: string;
  /** 物料編號-後6碼（例：000025） */
  partCodeSuffix?: string;
  /** @deprecated 保留舊資料欄位相容；新版已統一以「集齊 6 項屬性」作為新設零件與 BOM 判定依據 */
  hasMaterialAttrs?: boolean;
  spec?: string;
  material?: string;
  defaultColor?: string;
  category?: Exclude<LibraryCategoryId, 'FAVORITES'>;
  /** 物料分類覆寫（空字串代表刻意留白未指定，不影響右側圖塊庫所在頁籤） */
  baseCategory?: Exclude<LibraryCategoryId, 'FAVORITES'> | '';
  measureMode?: BlockMeasureMode;
  /** 自製接續點清單（相對於圖塊本地座標系） */
  connectionPoints?: ConnectionPoint[];
  /** 是否為可變更長度的管子圖塊（預設 false；僅勾選為 true 且具備 2 個接續點時允許變更長度） */
  isResizablePipe?: boolean;
  /** 圖塊預設旋轉角度（度，覆寫 BlockDef.defaultAngle） */
  defaultAngle?: number;
  /** 圖塊預設線粗（px） */
  defaultStrokeWidth?: number;
  /** 圖塊預設管長（M，僅可伸縮管段使用） */
  defaultLengthM?: number;
  /** 圖塊預設標註文字 */
  defaultText?: string;
  /** 圖塊置入時是否預設顯示標註文字 */
  defaultShowLabel?: boolean;
  /** 圖塊預設標註方向（沿線平行 / 水平） */
  defaultLabelOrientation?: 'parallel' | 'horizontal';
  /** 圖塊預設文字大小（px） */
  defaultFontSize?: number;
  /** 圖塊預設字體 ID */
  defaultFontFamily?: string;
  /** 圖塊預設文字粗細 */
  defaultFontWeight?: number;
  /** 圖塊預設標註文字顏色（未設定時跟隨線條顏色） */
  defaultLabelColor?: string;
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
  /** 物料編號-前3碼（例：A01） */
  partCodePrefix?: string;
  /** 物料編號-後6碼（例：000025） */
  partCodeSuffix?: string;
  /** 是否為「有屬性圖塊」 */
  hasMaterialAttrs?: boolean;
  material?: string;
  diameter?: string;
  defaultColor?: string;
  measureMode?: BlockMeasureMode;
  defaultLengthM?: number;
  defaultAngle?: number;
  defaultStrokeWidth?: number;
  defaultOmit?: boolean;
  defaultText?: string;
  defaultShowLabel?: boolean;
  defaultLabelOrientation?: 'parallel' | 'horizontal';
  defaultFontSize?: number;
  defaultFontFamily?: string;
  defaultFontWeight?: number;
  defaultLabelColor?: string;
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
  /** 物料編號-前3碼（例：A01） */
  partCodePrefix?: string;
  /** 物料編號-後6碼（例：000025） */
  partCodeSuffix?: string;
  /** 是否為「有屬性圖塊」 */
  hasMaterialAttrs?: boolean;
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
  /** 出圖區「圖表」專用版型設定（預設紙張、大小遮罩位置尺寸與動態文字輸入框定義，隨圖塊庫跨專案保存與同步） */
  outputLayout?: import('./project').OutputTableLayoutConfig;
  createdAt: string;
}

/** 右側圖塊庫的「圖塊群」（同類型多個圖塊收納於一格，第 0 顆固定為代表封面，長按往左橫向展開列；群內圖塊自動繼承 6 項物料屬性） */
export interface LibraryBlockGroup {
  id: string;
  category: LibraryCategoryId;
  /** 圖塊群共享名稱（屬性 1） */
  name?: string;
  /** 圖塊群共享物料編號-前3碼（屬性 2） */
  partCodePrefix?: string;
  /** 圖塊群共享物料編號-後6碼（屬性 3） */
  partCodeSuffix?: string;
  /** 圖塊群共享物料分類（屬性 4；空字串代表未指定） */
  baseCategory?: Exclude<LibraryCategoryId, 'FAVORITES'> | '';
  /** 圖塊群共享單位（屬性 5：METER=M / UNIT=只） */
  measureMode?: BlockMeasureMode;
  /** 圖塊群共享規格（屬性 6） */
  spec?: string;
  /** 圖塊群是否為有屬性圖塊 */
  hasMaterialAttrs?: boolean;
  /** 圖塊群預設顯示顏色 */
  defaultColor?: string;
  /** 圖塊群預設線粗（px） */
  defaultStrokeWidth?: number;
  /** 圖塊群預設管長（M） */
  defaultLengthM?: number;
  /** 圖塊群預設標註文字 */
  defaultText?: string;
  /** 圖塊群置入時是否預設顯示標註文字 */
  defaultShowLabel?: boolean;
  /** 圖塊群預設標註方向（沿線平行 / 水平） */
  defaultLabelOrientation?: 'parallel' | 'horizontal';
  /** 圖塊群預設文字大小（px） */
  defaultFontSize?: number;
  /** 圖塊群預設字體 ID */
  defaultFontFamily?: string;
  /** 圖塊群預設文字粗細 */
  defaultFontWeight?: number;
  /** 圖塊群預設標註文字顏色 */
  defaultLabelColor?: string;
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
  /** 各圖塊（內建與自訂）的預設屬性覆寫設定 */
  blockMetadata?: Record<string, BlockAttributesConfig>;
  /** 右側圖塊庫類別的顯示順序（不含 FAVORITES） */
  categoryListOrder?: string[];
  /** 跨專案持久化「物料編號-前3碼」下「規格 ↔ 物料編號-後6碼」雙向記憶庫 */
  specSuffixCatalog?: SpecSuffixCatalog;
  /** 跨專案持久化「貼圖區吸附記憶學習庫」（手動更正後的慣用對接點與姿態） */
  snapPreferenceCatalog?: SnapPreferenceCatalog;
  /** 物料編號格式遷移版本（1 = 已遷移至前 3 碼 + 後 6 碼） */
  partCodeMigrationVersion?: number;
  /** 單調遞增版本號（每次實質異動 +1，防止舊快取或空白預設覆蓋已存圖塊與圖塊群） */
  revision?: number;
}
