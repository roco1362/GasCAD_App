import {
  applyColorOverrideToSvg,
  applyStrokeWidthOverrideToSvg,
  applyStrokeWidthScaleCompensation,
} from '../../engine/elementColor';
import { metersToPx, MIN_PIPE_LENGTH_M } from '../../engine/scale';
import type { BlockAttributesConfig, BlockDef, CustomBlockRecord, ScaleContext } from '../../types/block';
import type { CanvasElement } from '../../types/element';
import { CIP_BLOCK_DEFS } from './cipBlocks';
import { DRAW_SHAPE_DEFS } from './drawShapes';
import { GIP_BLOCK_DEFS } from './gipBlocks';
import { GPS_BLOCK_DEFS } from './gpsBlocks';
import { PE_BLOCK_DEFS } from './peBlocks';
import { REGULATOR_BLOCK_DEFS } from './regulatorBlocks';
import { FRAME_BLOCK_DEFS } from './sinchungFrames';

export const BUILTIN_BLOCK_DEFS: BlockDef[] = [
  ...DRAW_SHAPE_DEFS,
  ...PE_BLOCK_DEFS,
  ...GIP_BLOCK_DEFS,
  ...CIP_BLOCK_DEFS,
  ...REGULATOR_BLOCK_DEFS,
  ...GPS_BLOCK_DEFS,
  ...FRAME_BLOCK_DEFS,
];

export function customRecordToBlockDef(rec: CustomBlockRecord): BlockDef {
  return {
    id: rec.id,
    name: rec.name,
    category: rec.category,
    isCustom: true,
    isResizablePipe: Boolean(rec.isResizablePipe),
    partCode: rec.partCode,
    partCodePrefix: rec.partCodePrefix,
    hasMaterialAttrs: rec.hasMaterialAttrs,
    material: rec.material,
    diameter: rec.spec,
    defaultColor: rec.defaultColor,
    measureMode: rec.measureMode,
    defaultAngle: 0,
    ports: [],
    connectionPoints: Array.isArray(rec.connectionPoints) ? rec.connectionPoints : [],
    svgTemplate: rec.svgTemplate,
    customBounds: rec.customBounds,
    sourceElements: rec.sourceElements,
  };
}

export function getAllBlockDefs(customBlocks: CustomBlockRecord[] = []): BlockDef[] {
  return [...BUILTIN_BLOCK_DEFS, ...customBlocks.map(customRecordToBlockDef)];
}

export function getDefById(defId: string, customBlocks: CustomBlockRecord[] = []): BlockDef | undefined {
  const found = BUILTIN_BLOCK_DEFS.find((b) => b.id === defId);
  if (found) return found;
  const custom = customBlocks.find((c) => c.id === defId);
  return custom ? customRecordToBlockDef(custom) : undefined;
}

const BASE_BLOCK_SCALE_CTX: ScaleContext = { scaleCm: 1, scaleM: 1 };

function computePipeAxialSvgTransform(
  def: BlockDef,
  el: Partial<CanvasElement>,
  scaleCtx: ScaleContext,
  blockMetadata?: Record<string, BlockAttributesConfig>
): string {
  if (def.isDrawShape || def.isFrame) return '';
  const meta = blockMetadata?.[def.id];
  const isResizable = meta?.isResizablePipe ?? def.isResizablePipe ?? false;
  if (!isResizable) return '';
  const cps = meta?.connectionPoints ?? def.connectionPoints ?? [];
  if (!Array.isArray(cps) || cps.length !== 2) return '';
  const dx = cps[1].x - cps[0].x;
  const dy = cps[1].y - cps[0].y;
  const baseLen = Math.hypot(dx, dy);
  if (baseLen <= 1e-3) return '';
  const lenM = Math.max(MIN_PIPE_LENGTH_M, Number(el.lengthM) || 1);
  const targetLen = Math.max(1, metersToPx(lenM, scaleCtx));
  const scaleFactor = targetLen / baseLen;
  if (Math.abs(scaleFactor - 1) < 1e-5) return '';
  const mx = (cps[0].x + cps[1].x) / 2;
  const my = (cps[0].y + cps[1].y) / 2;
  const axisDeg = (Math.atan2(dy, dx) * 180) / Math.PI;
  return `translate(${mx.toFixed(3)}, ${my.toFixed(3)}) rotate(${axisDeg.toFixed(3)}) scale(${scaleFactor.toFixed(6)}, 1) rotate(${(-axisDeg).toFixed(3)}) translate(${(-mx).toFixed(3)}, ${(-my).toFixed(3)})`;
}

export function getBlockSvgContent(
  def: BlockDef | undefined,
  el: Partial<CanvasElement> | null,
  isThumb: boolean,
  scaleCtx: ScaleContext = { scaleCm: 1, scaleM: 1 },
  blockMetadata?: Record<string, BlockAttributesConfig>
): string {
  if (!def) return '';
  let raw = '';
  if (def.isCustom) {
    raw = def.svgTemplate || '';
  } else if (def.renderSvg) {
    if (def.isScalablePipe && !def.isDrawShape) {
      // 內建管段統一使用固定基準幾何尺寸（伸縮由 isResizablePipe 單軸變換控制，確保自製接續點座標永不漂移）
      const baseEl: Partial<CanvasElement> | null = isThumb
        ? null
        : {
            ...(el || {}),
            lengthM: def.defaultLengthM || 1.0,
            omitDraw: Boolean(def.defaultOmit),
          };
      raw = def.renderSvg(baseEl, isThumb, BASE_BLOCK_SCALE_CTX);
    } else {
      raw = def.renderSvg(el, isThumb, scaleCtx);
    }
  }
  const colorOverride = el?.strokeColor || (isThumb ? def.defaultColor : undefined);
  let finalSvg =
    !def.isFrame && !def.isDrawShape && colorOverride
      ? applyColorOverrideToSvg(raw, colorOverride)
      : raw;

  if (
    !isThumb &&
    !def.isFrame &&
    !def.isDrawShape &&
    typeof el?.strokeWidth === 'number' &&
    Number.isFinite(el.strokeWidth) &&
    el.strokeWidth > 0
  ) {
    finalSvg = applyStrokeWidthOverrideToSvg(finalSvg, el.strokeWidth);
  }

  if (!isThumb && el) {
    const axialTransform = computePipeAxialSvgTransform(def, el, scaleCtx, blockMetadata);
    if (axialTransform) {
      finalSvg = `<g transform="${axialTransform}" class="pipe-axial-stretch">${finalSvg}</g>`;
    }
  }

  if (!isThumb && !def.isFrame && el) {
    const elScale =
      typeof el.scale === 'number' && Number.isFinite(el.scale) && el.scale > 0 ? el.scale : 1;
    if (Math.abs(elScale - 1) >= 1e-6) {
      finalSvg = applyStrokeWidthScaleCompensation(finalSvg, elScale);
    }
  }

  return finalSvg;
}
