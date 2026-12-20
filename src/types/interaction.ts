import type { Point } from './element';

export type DrawTool =
  | 'SELECT'
  | 'MARQUEE'
  | 'PAN'
  | 'LINE'
  | 'CURVE'
  | 'FREEHAND'
  | 'POLYGON'
  | 'RECT'
  | 'CIRCLE'
  | 'FILL'
  | 'TEXT'
  | 'ERASER'
  | 'CUT';

export type MarqueeMode = 'WINDOW' | 'CROSSING';

/** 選取工具於空白處拖曳時的選取模式：RECT=雙向矩形框選，LASSO=不規則套索 */
export type SelectDragMode = 'RECT' | 'LASSO';

export type DraftShape =
  | { type: 'LINE'; x1: number; y1: number; x2: number; y2: number }
  | {
      type: 'CURVE';
      x1: number;
      y1: number;
      x2: number;
      y2: number;
      cx: number;
      cy: number;
      stage: 'END' | 'CTRL';
    }
  | { type: 'FREEHAND'; points: Point[] }
  | {
      type: 'POLYGON';
      cx: number;
      cy: number;
      r: number;
      sides: number;
      rx?: number;
      ry?: number;
      w?: number;
      h?: number;
      shiftRect?: boolean;
    }
  | { type: 'RECT'; x1: number; y1: number; x2: number; y2: number }
  | { type: 'CIRCLE'; x1: number; y1: number; x2: number; y2: number };

export type GridStyle =
  | 'TRI_AXIS'
  | 'SQUARE'
  | 'VERTICAL'
  | 'HORIZONTAL'
  | 'DIAGONAL_45'
  | 'ISO_30'
  | 'DOTS';

export interface GridOptionMeta {
  id: GridStyle;
  label: string;
  desc: string;
}

