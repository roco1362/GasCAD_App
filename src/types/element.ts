import type { ConnectionGender, GuideDirectionAngle } from './block';

export interface Point {
  x: number;
  y: number;
}

export type PipeMaterial = 'PE' | 'BPE' | 'GIP' | 'VI' | 'CIP' | 'PVC' | '';

export type FillPatternType = 'solid' | 'diagonal' | 'crosshatch';

export type TextAlignMode = 'left' | 'center' | 'right';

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
  /** 非「紅・新設」物件之等比例縮放倍率（預設 1，範圍 0.2～5.0，即 20%～500%） */
  scale?: number;
  locked: boolean;
  /** 旋轉鎖定開關：undefined / false 代表「旋轉解鎖（可旋轉）」；true 代表鎖定禁止旋轉 */
  rotationLocked?: boolean;
  /** 拉伸鎖定開關：undefined / false 代表「拉伸鎖定（禁止拉伸，預設）」；true 代表解鎖允許端點拉伸 */
  stretchUnlocked?: boolean;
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
  /** 線型圖塊（管線）於屬性面板輸入之標示長度字串（例：'3.0'），用於組合 `PE Ø25-3.0` 與 BOM 強制計量（與畫布繪製長度 lengthM 解耦） */
  pipeLabelLength?: string;
  /** 線型圖塊標示文字沿線相對比例位置（0=起點、0.5=中點、1=終點，允許自由滑出端點外，預設 0.5） */
  labelPosRatio?: number;
  /** 線型圖塊標示文字所在法線側（-1=視覺上側、1=視覺下側，預設 -1） */
  labelSide?: -1 | 1;
  /** 線型圖塊標示文字額外法線偏移量（px，0 或 undefined 表示貼緊標準間距，允許自由拉離管線至線外） */
  labelNormalOffsetPx?: number;
  /** 非線性圖塊兩段式折線引線「中間折點」相對圖塊中心 (el.x, el.y) 的世界偏移量 */
  labelLeaderElbow?: Point;
  /** 非線性圖塊兩段式折線引線「末端文字控制點」相對圖塊中心 (el.x, el.y) 的世界偏移量 */
  labelLeaderText?: Point;
  /** 獨立標註文字顏色（未設定時預設跟隨線條顏色 strokeColor） */
  labelColor?: string;
  /** 線型圖塊標註文字方向：parallel（沿線平行，預設）或 horizontal（強制水平 0°） */
  labelOrientation?: 'parallel' | 'horizontal';

  // 基礎繪圖幾何與外觀欄位（strokeWidth / fontSize 亦供貼圖區圖塊覆寫線粗與標示字級並隨專案保存）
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
  /** 獨立文字物件（draw_text）段落對齊方式：left（靠左）/ center（置中，預設）/ right（靠右） */
  textAlign?: TextAlignMode;

  // 封閉區域填色面（draw_fill_region）幾何與填充樣式
  /** 封閉區域輪廓頂點列（相對物件中心 el.x, el.y 的局部座標；第 0 筆為外輪廓，其餘為內洞，搭配 evenodd 裁切） */
  fillContours?: Point[][];
  /** 填充樣式：solid（半透明純色，預設） / diagonal（45°斜線） / crosshatch（45°與-45°交叉網格） */
  fillPattern?: FillPatternType;
  /** 排線間距（世界座標 px，預設 10，範圍 4～40，僅 diagonal / crosshatch 使用） */
  fillSpacing?: number;
  /** 填充不透明度（0.05～1，預設 0.4） */
  fillOpacity?: number;

  // 欣中竣工圖框表頭資料
  frameData?: FrameData;

  // 圖塊 6 大工程屬性（名稱 / 物料編號-前4碼 / 物料編號-後5碼 / 分類 / 單位[M或只] / 規格[diameter]）
  blockName?: string;
  /** 舊版或完整合併物料編號（向下相容，如 A010-00025） */
  partCode?: string;
  /** 階段 1 繼承：物料編號-前4碼（例：A010） */
  partCodePrefix?: string;
  /** 階段 2 畫布補齊：物料編號-後5碼（例：00025） */
  partCodeSuffix?: string;
  blockCategory?: string;
  measureMode?: 'METER' | 'UNIT';
  /** 是否為「有屬性圖塊」（紅/藍）；false 代表「無屬性圖塊」（其他顏色，不顯示進階屬性也不統計） */
  hasMaterialAttrs?: boolean;
  /** 施工狀態（NEW=新設紅・計入領料統計 / EXISTING=既設藍・僅供標示查詢） */
  installStatus?: 'NEW' | 'EXISTING';
  /** 手動標記為「不計入 BOM 零件」：true 時即使集齊 6 項物料屬性也不計入材料表，保留規格與後6碼供日後恢復 */
  excludeFromBom?: boolean;

  // 若此物件由自訂圖塊展開置入，記錄來源圖塊 ID 與名稱（供全紅圖塊零件統計）
  sourceBlockId?: string;
  sourceBlockName?: string;

  /** 管段圖塊（isResizablePipe）兩端皆已接或皆自由時，鎖定不動的端點索引（0 = 起點 A，1 = 終點 B） */
  pipeFixedEnd?: 0 | 1;

  /** 是否曾於「標註文字與方向」手動修改成自訂文字（true 時改分類／口徑／長度不覆蓋 customText；清空即重置為 false） */
  isLabelManuallyEdited?: boolean;

  /** 圖塊置入繪圖區或炸開後保留之專屬連接點（相對於物件中心 el.x, el.y 的局部座標） */
  snapPoints?: Array<{ id: string; x: number; y: number; gender?: ConnectionGender; guideAngle?: GuideDirectionAngle }>;
  /** 跨版本雙向相容保留區：無損保存 GasCAD_Studio 單物件專屬欄位（如 textNotes/slideAnchors/blockSnapshot/ellipse/group） */
  studioRaw?: Record<string, unknown>;
}

export interface SnapNode {
  x: number;
  y: number;
  kind: 'endpoint' | 'midpoint' | 'connection';
  elId: string;
  /** 若為圖塊自製接續點，記錄其 connectionPoint ID */
  cpId?: string;
  /** 若為圖塊自製接續點，記錄其公／母極性 */
  gender?: ConnectionGender;
  /** 若為圖塊自製接續點，記錄其世界座標導引方向（非 6 向則為 null） */
  guideAngle?: GuideDirectionAngle | null;
  /** 該圖塊所有接續點導引線是否皆符合 6 向之一 */
  allGuidesValidSixWay?: boolean;
  /** 若為母點滑動吸附至線段上的投影佇點 */
  onLine?: boolean;
}

export interface WorldBounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}
