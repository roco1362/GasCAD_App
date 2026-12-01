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
  w?: number;
  h?: number;
  r?: number;
  points?: Point[];
  strokeColor?: string;
  strokeWidth?: number;
  strokeDash?: boolean;
  fontSize?: number;

  // 欣中竣工圖框表頭資料
  frameData?: FrameData;
}

export interface SnapNode {
  x: number;
  y: number;
  kind: 'endpoint' | 'midpoint';
  elId: string;
}

export interface WorldBounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}
