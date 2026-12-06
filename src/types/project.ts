import type { LibraryCategoryId } from './block';
import type { CanvasElement, FrameData } from './element';

export type CanvasSizeKey = 'A4' | 'A3' | 'INFINITE';

/** v2 三大工作區：繪圖區（繪製圖塊與表格）／貼圖區（圖塊貼上成圖）／出圖區（表格遮罩出圖） */
export type WorkspaceMode = 'DRAW' | 'STAMP' | 'OUTPUT';

export type OutputPaperSize = 'A4' | 'A3_LANDSCAPE';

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

/** 出圖區位置略圖遮罩內單組紅色定位標記與住／支距（OF/DP）標註 */
export interface OutputMapAnnotationPin {
  id: string;
  /** 紅色圓圈水滴定位點（略圖本地座標，相對於遮罩中心 px） */
  x: number;
  y: number;
  /** 紅色引線末端位置（略圖本地座標 px） */
  leaderEndX: number;
  leaderEndY: number;
  /** 藍色基準線端點（略圖本地座標 px） */
  refLineP1: { x: number; y: number };
  refLineP2: { x: number; y: number };
  /** 是否顯示藍色基準線（預設 true） */
  showRefLine?: boolean;
  /** 紅色 OF/DP 支距文字位置（略圖本地座標 px） */
  labelX: number;
  labelY: number;
  /** OF 支距數值文字（例：'1.1'） */
  ofValue: string;
  /** DP 深度數值文字（例：'0.2'） */
  dpValue: string;
}

export interface OutputTableConfig {
  /** 選用的表格遮罩 ID（內建表格 ID 或自訂圖塊 ID） */
  templateId: string;
  /** 出圖紙張規格 */
  paperSize: OutputPaperSize;
  /** 貼圖區作品在表格遮罩內的水平偏移 (px) */
  artworkOffsetX: number;
  /** 貼圖區作品在表格遮罩內的垂直偏移 (px) */
  artworkOffsetY: number;
  /** 貼圖區作品在表格遮罩內的縮放比例（1 = 100%） */
  artworkScale: number;
  /** 貼圖區作品在表格遮罩內的旋轉角度 (deg) */
  artworkAngle: number;
  /** 表格表頭／工程資訊欄位 */
  frameData: FrameData;
  /** 自訂表格遮罩內縮邊距 (px)，用於裁切遮罩貼圖區作品避免壓到標題欄 */
  maskInsetTop?: number;
  maskInsetRight?: number;
  maskInsetBottom?: number;
  maskInsetLeft?: number;
  /** 出圖區編輯時是否半透明顯示遮罩外的貼圖區作品以利對位 */
  showOverflowGhost?: boolean;
  /** 是否顯示左上角地圖相片小遮罩（預設 true，隱藏時仍保留已匯入相片） */
  showMapMask?: boolean;
  /** 左上角地圖相片小遮罩資料（A4：10×10cm、A3：15×15cm） */
  mapPhoto?: OutputMapPhotoConfig | null;
  /** 位置略圖遮罩 360° 連動指北針旋轉角度（度，0 = 正北朝上，順時針為正） */
  mapCompassAngle?: number;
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
