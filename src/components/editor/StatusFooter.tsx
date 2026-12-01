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

  const badgeClass =
    workspaceMode === 'DRAW'
      ? 'bg-blue-50 text-blue-700 border-blue-200'
      : workspaceMode === 'STAMP'
        ? 'bg-slate-100 text-slate-700 border-slate-300'
        : 'bg-emerald-50 text-emerald-700 border-emerald-200';

  const hintText =
    workspaceMode === 'DRAW'
      ? '繪製圖塊與表格用 · 框選物件拖至右側永久加入圖塊／表格庫'
      : workspaceMode === 'STAMP'
        ? '僅開放右側圖塊貼上成圖 · 左鍵快點2下回上一步 · 3下復原'
        : '配合表格遮罩貼圖區作品 · 檔案總覽縮圖即以此區預覽為主';

  return (
    <footer className="shrink-0 h-8 bg-white border-t border-slate-200 px-3 flex items-center justify-between text-[11px] text-slate-600 z-20 gap-2 no-print">
      <div className="flex items-center gap-2.5 overflow-hidden whitespace-nowrap">
        <span className={`px-1.5 py-0.5 rounded border text-[10px] font-bold ${badgeClass}`}>
          {modeMeta.label}
        </span>
        <button
          type="button"
          onClick={openSettingsModal}
          className="text-blue-700 font-semibold hover:underline"
        >
          比例 {scaleText}
        </button>
        <span>
          {workspaceMode === 'DRAW' ? '草稿物件：' : '貼圖物件：'}
          <strong className="text-blue-700">{activeElements.length}</strong>
        </span>
        <span>
          總管長：<strong className="text-red-600">{pipeTotalM.toFixed(2)}</strong> M
        </span>
        <span className="hidden xl:inline text-slate-400">| {hintText}</span>
      </div>
      <div className="flex items-center gap-2.5 shrink-0 font-mono text-[11px]">
        <span
          className={`font-sans text-[10.5px] font-semibold ${
            autoSaveState === 'saving' ? 'text-amber-600' : 'text-emerald-600'
          }`}
        >
          {autoSaveState === 'saving' ? '● 自動儲存中...' : '✓ 已自動儲存'}
        </span>
        {workspaceMode !== 'OUTPUT' && (
          <>
            <span className="text-slate-300">|</span>
            <span className="text-slate-500">
              X: {(cursorWorld.x / PX_PER_CM).toFixed(1)} cm, Y: {(cursorWorld.y / PX_PER_CM).toFixed(1)} cm
            </span>
          </>
        )}
      </div>
    </footer>
  );
}
