import { Camera, Check, Layers, PenTool, Ruler, Table2 } from 'lucide-react';
import { useMemo } from 'react';
import { WORKSPACE_MODE_MAP } from '../../constants/canvas';
import { generateBomSummary } from '../../engine/bom';
import { filterElementsInOutputMask } from '../../engine/outputComposer';
import { formatPxInUnit, getDimensionUnitLabel, getScaleCompactLabel } from '../../engine/scale';
import { useDeviceStore } from '../../store/useDeviceStore';
import { useEditorStore } from '../../store/useEditorStore';
import { useLibraryStore } from '../../store/useLibraryStore';
import { useUiStore } from '../../store/useUiStore';
import type { Point } from '../../types/element';

interface StatusFooterProps {
  cursorWorld: Point;
  autoSaveState?: 'saved' | 'saving';
}

export function StatusFooter({ cursorWorld, autoSaveState = 'saved' }: StatusFooterProps) {
  const workspaceMode = useEditorStore((s) => s.workspaceMode);
  const elements = useEditorStore((s) => s.elements);
  const stampElements = useEditorStore((s) => s.stampElements);
  const outputConfig = useEditorStore((s) => s.outputConfig);
  const photos = useEditorStore((s) => s.photos);
  const scaleCm = useEditorStore((s) => s.scaleCm);
  const scaleM = useEditorStore((s) => s.scaleM);
  const defaultDimUnit = useEditorStore((s) => s.defaultDimUnit);
  const customBlocks = useLibraryStore((s) => s.customBlocks);
  const blockGroups = useLibraryStore((s) => s.blockGroups);
  const blockMetadata = useLibraryStore((s) => s.blockMetadata);
  const customCategories = useLibraryStore((s) => s.customCategories);
  const openSettingsModal = useUiStore((s) => s.openSettingsModal);
  const openBomModal = useUiStore((s) => s.openBomModal);
  const useSafeAreaBottom = useDeviceStore((s) => s.profile.layout.useSafeAreaBottom);

  const activeElements = workspaceMode === 'OUTPUT' ? stampElements : elements;

  // 僅「出圖區」統計落在遮罩區內且具編號之全紅圖塊（繪圖區與貼圖區不統計 BOM）
  const outputBomSummary = useMemo(() => {
    if (workspaceMode !== 'OUTPUT') return null;
    const masked = filterElementsInOutputMask(
      stampElements,
      outputConfig,
      { scaleCm, scaleM },
      customBlocks
    );
    return generateBomSummary(masked, customBlocks, {
      blockGroups,
      blockMetadata,
      customCategories,
    });
  }, [
    workspaceMode,
    stampElements,
    outputConfig,
    scaleCm,
    scaleM,
    customBlocks,
    blockGroups,
    blockMetadata,
    customCategories,
  ]);

  const scaleText = getScaleCompactLabel({ scaleCm, scaleM });
  const modeMeta = WORKSPACE_MODE_MAP[workspaceMode];

  const ModeIcon =
    workspaceMode === 'DRAW'
      ? PenTool
      : workspaceMode === 'STAMP'
        ? Layers
        : workspaceMode === 'OUTPUT'
          ? Table2
          : Camera;

  const badgeClass =
    workspaceMode === 'DRAW'
      ? 'text-blue-600'
      : workspaceMode === 'STAMP'
        ? 'text-slate-600'
        : workspaceMode === 'OUTPUT'
          ? 'text-emerald-600'
          : 'text-amber-600';

  return (
    <footer
      className={`shrink-0 min-h-7 bg-white/95 backdrop-blur-md border-t border-slate-200/80 px-3 flex items-center justify-between text-[11px] text-slate-500 z-20 gap-2 no-print ${
        useSafeAreaBottom ? 'safe-area-bottom' : 'h-7'
      }`}
    >
      <div className="flex items-center gap-3 overflow-hidden whitespace-nowrap">
        <span
          data-tooltip={`${modeMeta.label} · ${modeMeta.desc}`}
          data-tooltip-pos="top"
          className={`inline-flex items-center ${badgeClass}`}
        >
          <ModeIcon className="w-3.5 h-3.5" />
        </span>

        {workspaceMode === 'PHOTOS' ? (
          <span
            data-tooltip="此專案已留存的現場相片張數"
            data-tooltip-pos="top"
            className="font-mono text-amber-700 font-semibold"
          >
            {photos.length} 張相片
          </span>
        ) : (
          <>
            <button
              type="button"
              onClick={openSettingsModal}
              data-tooltip="點擊調整圖面比例尺"
              data-tooltip-pos="top"
              className="inline-flex items-center gap-1 text-slate-700 hover:text-blue-600 font-mono text-[11px] font-medium transition"
            >
              <Ruler className="w-3 h-3 text-slate-400" />
              <span>{scaleText}</span>
            </button>

            <span
              data-tooltip={workspaceMode === 'DRAW' ? '繪圖區草稿物件數' : '貼圖區物件數'}
              data-tooltip-pos="top"
              className="font-mono text-slate-600"
            >
              #{activeElements.length}
            </span>
          </>
        )}

        {outputBomSummary && (
          <button
            type="button"
            onClick={openBomModal}
            data-tooltip="出圖遮罩區內 BOM（僅計集齊全部 6 項屬性之新設零件，點擊檢視明細）"
            data-tooltip-pos="top"
            className="font-mono font-semibold text-red-600 hover:text-red-700 transition"
          >
            {outputBomSummary.totalNewPipeM.toFixed(2)}m · {outputBomSummary.totalFittingCount}只
          </button>
        )}
      </div>

      <div className="flex items-center gap-3 shrink-0 font-mono text-[11px]">
        {workspaceMode !== 'OUTPUT' && workspaceMode !== 'PHOTOS' && (
          <span
            data-tooltip={`游標畫布座標 (${getDimensionUnitLabel(defaultDimUnit)})`}
            data-tooltip-pos="top"
            className="text-slate-400"
          >
            {formatPxInUnit(cursorWorld.x, defaultDimUnit, { scaleCm, scaleM })},{' '}
            {formatPxInUnit(cursorWorld.y, defaultDimUnit, { scaleCm, scaleM })}{' '}
            {getDimensionUnitLabel(defaultDimUnit)}
          </span>
        )}
        <span
          data-tooltip={autoSaveState === 'saving' ? '自動儲存中...' : '已自動儲存'}
          data-tooltip-pos="top"
          className={`inline-flex items-center justify-center ${
            autoSaveState === 'saving' ? 'text-amber-500 animate-pulse' : 'text-emerald-600'
          }`}
        >
          <Check className="w-3.5 h-3.5" />
        </span>
      </div>
    </footer>
  );
}
