import type { LibraryCategoryId } from './block';
import type { CaseBasicInfo, FrameManualOverrides } from './caseInfo';
import type { CanvasElement, FrameData, TextAlignMode } from './element';

export type CanvasSizeKey = 'A4' | 'A3' | 'INFINITE';

/** 四大工作區：繪圖區（繪製圖塊與表格）／貼圖區（圖塊貼上成圖）／出圖區（表格遮罩出圖）／相片存留區（現場相片留存） */
export type WorkspaceMode = 'DRAW' | 'STAMP' | 'OUTPUT' | 'PHOTOS';

/** 相片存留區單張現場相片資料（壓縮後隨專案存於 IndexedDB 與 .giso） */
export interface ProjectPhotoItem {
  id: string;
  /** 壓縮後的相片 Data URL（image/jpeg，最長邊約 1200px，約 360KB 以內） */
  dataUrl: string;
  /** 壓縮後寬度 (px) */
  width: number;
  /** 壓縮後高度 (px) */
  height: number;
  /** 估算檔案大小 (bytes) */
  sizeBytes: number;
  /** 原始檔案名稱 */
  fileName: string;
  /** 拍攝日期時間（ISO 字串；優先取 EXIF DateTimeOriginal，無則取檔案時間或匯入時間） */
  takenAt: string;
  /** 匯入時間（ISO 字串） */
  addedAt: string;
  /** 綁定的專案編號／案號（匯入或拍攝當下自動寫入） */
  jobNo?: string;
  /** 綁定的工程地點（匯入或拍攝當下自動寫入，手機拍照可附帶定位座標） */
  location?: string;
  /** 現場備註說明（選填） */
  note?: string;
}

export type OutputPaperSize = 'A4' | 'A4_LANDSCAPE' | 'A3' | 'A3_LANDSCAPE';

/** 出圖紙張座標系（中心為 0,0）下的可調矩形遮罩範圍 (px) */
export interface OutputMaskRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** 動態文字框選填自動帶入來源（未綁定時為自由填寫欄位） */
export type OutputDynamicFieldBinding =
  | 'none'
  | 'projectTitle'
  | 'jobNo'
  | 'address'
  | 'date'
  | 'zone'
  | 'permitNo'
  | 'dispatchNo'
  | 'contractor'
  | 'scale'
  | 'note';

/** 表格專屬動態文字輸入框定義（放置於表格任意安排好的位置，點擊即可即時改字） */
export interface OutputDynamicFieldDef {
  id: string;
  /** 欄位名稱（例：工程名稱、日期、案號） */
  label: string;
  /** 紙張座標系（中心為 0,0）左上角 X / Y 與寬高 (px) */
  x: number;
  y: number;
  width: number;
  height: number;
  fontSize: number;
  fontFamily?: string;
  fontWeight?: number;
  color?: string;
  textAlign?: TextAlignMode;
  defaultValue?: string;
  /** 選填：自動帶入案件基本資料或比例尺（使用者仍可於畫布點選覆寫本案文字） */
  binding?: OutputDynamicFieldBinding;
}

/** 儲存於「圖表」圖塊範本上的可重用出圖版型配置（每張表格皆有各自的大小遮罩與動態輸入框） */
export interface OutputTableLayoutConfig {
  paperSize?: OutputPaperSize;
  /** 表格在紙張上的相對縮放倍率（1 = 自動等比鋪滿安全邊距） */
  tableScale?: number;
  tableOffsetX?: number;
  tableOffsetY?: number;
  /** 大遮罩（貼圖區作品視窗） */
  mainMask?: OutputMaskRect;
  /** 小遮罩（位置略圖相片視窗） */
  showMapMask?: boolean;
  mapMask?: OutputMaskRect;
  /** 此表格專屬的動態文字輸入框定義清單 */
  dynamicFields?: OutputDynamicFieldDef[];
}

export interface OutputMapPhotoConfig {
  /** 已匯入的地圖相片 Data URL（僅限 PNG / JPEG） */
  dataUrl: string;
  /** 圖片寬度 (px) */
  naturalWidth: number;
  /** 圖片高度 (px) */
  naturalHeight: number;
  /** 原始檔名 */
  fileName?: string;
  /** 相片在小遮罩內的水平偏移 (px，相對於小遮罩中心) */
  offsetX: number;
  /** 相片在小遮罩內的垂直偏移 (px，相對於小遮罩中心) */
  offsetY: number;
  /** 相片縮放比例（1 = 鋪滿小遮罩基準尺寸） */
  scale: number;
}

/** 出圖區位置略圖遮罩內單組一體化定位標記（紅色空心圓 + 可拉伸紅線 + 藍色基準線 + OF/DP 文字） */
export interface OutputMapAnnotationPin {
  id: string;
  /** 紅色空心圓中心（略圖本地座標，相對於遮罩中心 px） */
  x: number;
  y: number;
  /** 舊版相容欄位（新版一體化樣式改由 stemLength + angle 決定） */
  leaderEndX: number;
  leaderEndY: number;
  refLineP1: { x: number; y: number };
  refLineP2: { x: number; y: number };
  /** 是否顯示藍色基準線（預設 true） */
  showRefLine?: boolean;
  /** 舊版相容欄位（新版預設自動跟隨藍線外側，可用 labelOffsetX/Y 微調） */
  labelX: number;
  labelY: number;
  /** OF 支距數值文字（例：'3.1'） */
  ofValue: string;
  /** DP 深度數值文字（例：'1.55'） */
  dpValue: string;
  /** 紅圓下方紅色直線長度 (px，預設 18，拉伸時上下圖形不變形) */
  stemLength?: number;
  /** 整組定位標記旋轉角度 (deg，0 = 紅線朝下、藍線水平，順時針為正) */
  angle?: number;
  /** 上下圖形與字體的整體縮放倍率（預設 1，範圍 0.5～2.0） */
  scale?: number;
  /** 下方藍色基準線寬度 (px，未乘 scale 前預設 28) */
  barWidth?: number;
  /** 文字相對預設位置的手動微調偏移（略圖本地座標 dx, dy） */
  labelOffsetX?: number;
  labelOffsetY?: number;
}

/** 內建工程指北針樣式 ID */
export type BuiltinCompassStyleId =
  | 'classic'
  | 'cad_black'
  | 'compass_rose'
  | 'minimal_arrow'
  | 'double_ring';

/** 指北針樣式 ID（內建 5 款或使用者自行匯入 ID） */
export type OutputCompassStyleId = BuiltinCompassStyleId | string;

/** 使用者自行匯入的自訂指北針（支援 PNG / JPG / WebP / SVG） */
export interface CustomCompassItem {
  id: string;
  name: string;
  /** 圖片或向量 SVG Data URL */
  dataUrl: string;
  createdAt: string;
}

export interface OutputTableConfig {
  /** 選用的表格圖塊 ID（圖塊庫「圖表」分類之自訂圖塊 ID；舊專案相容保留舊值） */
  templateId: string;
  /** 出圖紙張規格（A4 直／A4 橫／A3 直／A3 橫） */
  paperSize: OutputPaperSize;
  /** 貼圖區作品在表格遮罩內的水平偏移 (px) */
  artworkOffsetX: number;
  /** 貼圖區作品在表格遮罩內的垂直偏移 (px) */
  artworkOffsetY: number;
  /** 貼圖區作品在表格遮罩內的縮放比例（1 = 100%） */
  artworkScale: number;
  /** 貼圖區作品在表格遮罩內的旋轉角度 (deg) */
  artworkAngle: number;
  /** 表格本體在紙張上的相對縮放倍率（預設 1 = 自動適配紙張）與微調偏移 (px) */
  tableScale?: number;
  tableOffsetX?: number;
  tableOffsetY?: number;
  /** 可自由拖拉調整大小與位置的大遮罩矩形（貼圖區作品視窗） */
  mainMaskRect?: OutputMaskRect | null;
  /** 可自由拖拉調整大小與位置的小遮罩矩形（位置略圖相片視窗） */
  mapMaskRect?: OutputMaskRect | null;
  /** 目前表格使用中的動態文字輸入框定義（載入自表格範本並可於版型模式增修與回存） */
  dynamicFields?: OutputDynamicFieldDef[];
  /** 本專案各表格已填寫之動態文字值：dynamicValuesByTemplate[templateId][fieldId] = 文字 */
  dynamicValuesByTemplate?: Record<string, Record<string, string>>;
  /** 表格表頭／工程資訊欄位（同步自案件基本資料，亦供動態文字框自動帶入） */
  frameData: FrameData;
  /** 出圖表各欄位是否曾手動覆寫（true 時修改案件基本資料將保留此欄手動字樣） */
  frameManualOverrides?: FrameManualOverrides;
  /** 自訂表格遮罩內縮邊距 (px)，保留供舊專案相容降級 */
  maskInsetTop?: number;
  maskInsetRight?: number;
  maskInsetBottom?: number;
  maskInsetLeft?: number;
  /** 出圖區編輯時是否半透明顯示遮罩外的貼圖區作品以利對位 */
  showOverflowGhost?: boolean;
  /** 鎖住大／小遮罩內容，避免雙指縮放或拖曳畫布時誤觸遮罩內物件（隨專案保存） */
  maskLocked?: boolean;
  /** 是否顯示位置略圖小遮罩（預設 true，隱藏時仍保留已匯入相片） */
  showMapMask?: boolean;
  /** 位置略圖小遮罩資料 */
  mapPhoto?: OutputMapPhotoConfig | null;
  /** 位置略圖遮罩 360° 連動指北針旋轉角度（度，0 = 正北朝上，順時針為正） */
  mapCompassAngle?: number;
  /** 指北針樣式 ID（預設 classic；可選內建 5 款或自訂匯入 ID） */
  mapCompassStyleId?: OutputCompassStyleId;
  /** 若選用自訂匯入指北針，將 Data URL 隨專案內嵌，跨裝置開啟與匯出不遺失 */
  mapCompassCustomDataUrl?: string | null;
  /** 指北針實體直徑（公分，預設 4.0 cm，範圍 2.0～6.0 cm） */
  mapCompassDiameterCm?: number;
  /** 出圖匯出（PNG／SVG／PDF）時是否一併印出指北針下方角度文字（預設 false） */
  mapCompassShowAngleLabel?: boolean;
  /** 版型配置模式自訂指北針紙張中心座標（null／未設時自動位於小遮罩左下方） */
  mapCompassOffsetX?: number | null;
  mapCompassOffsetY?: number | null;
  /** 位置略圖遮罩內之多組紅色定位標記與 OF/DP 支距標註 */
  mapAnnotations?: OutputMapAnnotationPin[];
}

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

/** 畫布上兩個圖塊自製接續點的對接拓撲關聯 */
export interface BlockConnectionEdge {
  id: string;
  fromElId: string;
  fromCpId: string;
  toElId: string;
  toCpId: string;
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
  /** v2：上次開啟的工作區模式 */
  workspaceMode?: WorkspaceMode;
  /** v2：此檔案上次作業時選用的右側圖塊類別 ID */
  lastLibraryCategory?: LibraryCategoryId;
  /** v2：繪圖區（白底）物件，供繪製圖塊與表格使用 */
  drawElements?: CanvasElement[];
  /** v2：貼圖區（淺灰底）物件，供圖塊貼上成圖使用 */
  stampElements?: CanvasElement[];
  /** v2：出圖區表格遮罩設定 */
  outputConfig?: OutputTableConfig;
  /** v5：圖塊接續拓撲關聯圖（預設對應貼圖區） */
  connections?: BlockConnectionEdge[];
  /** v5：繪圖區接續拓撲關聯圖 */
  drawConnections?: BlockConnectionEdge[];
  /** v5：貼圖區接續拓撲關聯圖 */
  stampConnections?: BlockConnectionEdge[];
  /** v6：相片存留區現場相片（舊 .giso 檔無此欄位時預設為空陣列） */
  photos?: ProjectPhotoItem[];
  /** v7：案件基本資料屬性（單一資料源 Single Source of Truth） */
  caseInfo?: CaseBasicInfo;
  /** 跨版本雙向相容保留區：無損保存 GasCAD_Studio 專屬欄位與未知欄位（向下相容，舊版自動忽略） */
  studioInterop?: Record<string, unknown>;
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
