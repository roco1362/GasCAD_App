import type { Point } from './element';

export type DrawTool =
  | 'SELECT'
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

