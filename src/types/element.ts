export interface Point {
  x: number;
  y: number;
}

export type PipeMaterial = 'PE' | 'BPE' | 'GIP' | 'VI' | 'CIP' | 'PVC' | '';

export interface FrameData {
  zone: string;
  date: string;
  permitNo: string;
  dispatchNo: string;
  jobNo: string;
  address: string;
  contractor: string;
  note?: string;
  projectTitle?: string;
}

export interface CanvasElement {
  id: string;
  defId: string;
  x: number;
  y: number;
  angle: number;
  flipX: boolean;
  flipY: boolean;
  locked: boolean;
  groupId: string | null;

  // 管線 / 管件規格
  material: PipeMaterial | string;
  diameter: string;
  lengthM: number;
  omitDraw: boolean;

  // 標註文字設定
  customText: string;
  showLabel: boolean;
  labelAngle: number;

  // 基礎繪圖幾何欄位
  x1?: number;
  y1?: number;
  x2?: number;
  y2?: number;
  cx?: number;
  cy?: number;
  w?: number;
  h?: number;
  r?: number;
  sides?: number;
  points?: Point[];
  strokeColor?: string;
  strokeWidth?: number;
  strokeDash?: boolean;
  strokeDashArray?: string;
  fontSize?: number;
  fontFamily?: string;
  fontWeight?: number;

  // 欣中竣工圖框表頭資料
  frameData?: FrameData;

  // 圖塊 6 大工程屬性（名稱 / 編號 / 規格[material+diameter] / 顏色[strokeColor] / 分類 / M數或個體）
  blockName?: string;
  partCode?: string;
  blockCategory?: string;
  measureMode?: 'METER' | 'UNIT';

  // 若此物件由自訂圖塊展開置入，記錄來源圖塊 ID 與名稱（供全紅圖塊零件統計）
  sourceBlockId?: string;
  sourceBlockName?: string;

  /** 管段圖塊（isResizablePipe）兩端皆已接或皆自由時，鎖定不動的端點索引（0 = 起點 A，1 = 終點 B） */
  pipeFixedEnd?: 0 | 1;
}

export interface SnapNode {
  x: number;
  y: number;
  kind: 'endpoint' | 'midpoint' | 'connection';
  elId: string;
  /** 若為圖塊自製接續點，記錄其 connectionPoint ID */
  cpId?: string;
}

export interface WorldBounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}
