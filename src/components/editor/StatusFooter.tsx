import { Check, Layers, PenTool, Ruler, Table2 } from 'lucide-react';
import { useMemo } from 'react';
import { PX_PER_CM, WORKSPACE_MODE_MAP } from '../../constants/canvas';
import { getDefById } from '../../data/blocks';
import { getScaleCompactLabel } from '../../engine/scale';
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
  const scaleCm = useEditorStore((s) => s.scaleCm);
  const scaleM = useEditorStore((s) => s.scaleM);
  const customBlocks = useLibraryStore((s) => s.customBlocks);
  const openSettingsModal = useUiStore((s) => s.openSettingsModal);

  const activeElements = workspaceMode === 'OUTPUT' ? stampElements : elements;

  const pipeTotalM = useMemo(() => {
    let total = 0;
    for (const el of activeElements) {
      const def = getDefById(el.defId, customBlocks);
      if (def?.isScalablePipe) {
        total += Number(el.lengthM) || 0;
      }
    }
    return total;
  }, [activeElements, customBlocks]);

  const scaleText = getScaleCompactLabel({ scaleCm, scaleM });
  const modeMeta = WORKSPACE_MODE_MAP[workspaceMode];

  const ModeIcon =
    workspaceMode === 'DRAW' ? PenTool : workspaceMode === 'STAMP' ? Layers : Table2;

  const badgeClass =
    workspaceMode === 'DRAW'
      ? 'text-blue-600'
      : workspaceMode === 'STAMP'
        ? 'text-slate-600'
        : 'text-emerald-600';

  return (
    <footer className="shrink-0 h-7 bg-white/95 backdrop-blur-md border-t border-slate-200/80 px-3 flex items-center justify-between text-[11px] text-slate-500 z-20 gap-2 no-print">
      <div className="flex items-center gap-3 overflow-hidden whitespace-nowrap">
        <span
          data-tooltip={`${modeMeta.label} · ${modeMeta.desc}`}
          data-tooltip-pos="top"
          className={`inline-flex items-center ${badgeClass}`}
        >
          <ModeIcon className="w-3.5 h-3.5" />
        </span>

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

        <span
          data-tooltip="統計總管長 (公尺)"
          data-tooltip-pos="top"
          className="font-mono font-semibold text-red-600"
        >
          {pipeTotalM.toFixed(2)}m
        </span>
      </div>

      <div className="flex items-center gap-3 shrink-0 font-mono text-[11px]">
        {workspaceMode !== 'OUTPUT' && (
          <span
            data-tooltip="游標畫布座標 (cm)"
            data-tooltip-pos="top"
            className="text-slate-400"
          >
            {(cursorWorld.x / PX_PER_CM).toFixed(1)}, {(cursorWorld.y / PX_PER_CM).toFixed(1)} cm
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
