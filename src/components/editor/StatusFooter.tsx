import { useMemo } from 'react';
import { PX_PER_CM } from '../../constants/canvas';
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
  const elements = useEditorStore((s) => s.elements);
  const scaleCm = useEditorStore((s) => s.scaleCm);
  const scaleM = useEditorStore((s) => s.scaleM);
  const customBlocks = useLibraryStore((s) => s.customBlocks);
  const openSettingsModal = useUiStore((s) => s.openSettingsModal);

  const pipeTotalM = useMemo(() => {
    let total = 0;
    for (const el of elements) {
      const def = getDefById(el.defId, customBlocks);
      if (def?.isScalablePipe) {
        total += Number(el.lengthM) || 0;
      }
    }
    return total;
  }, [elements, customBlocks]);

  const scaleText = getScaleCompactLabel({ scaleCm, scaleM });

  return (
    <footer className="shrink-0 h-8 bg-white border-t border-slate-200 px-3 flex items-center justify-between text-[11px] text-slate-600 z-20 gap-2 no-print">
      <div className="flex items-center gap-2.5 overflow-hidden whitespace-nowrap">
        <span className="font-bold text-slate-800">圖面概況</span>
        <button
          type="button"
          onClick={openSettingsModal}
          className="text-blue-700 font-semibold hover:underline"
        >
          比例 {scaleText}
        </button>
        <span>
          物件：<strong className="text-blue-700">{elements.length}</strong>
        </span>
        <span>
          總管長：<strong className="text-red-600">{pipeTotalM.toFixed(2)}</strong> M
        </span>
        <span className="hidden xl:inline text-slate-400">
          | 左鍵快點2下回上一步 · 3下復原 · 框選拖至右側永久加圖塊 · 右鍵長按刪圖塊
        </span>
      </div>
      <div className="flex items-center gap-2.5 shrink-0 font-mono text-[11px]">
        <span
          className={`font-sans text-[10.5px] font-semibold ${
            autoSaveState === 'saving' ? 'text-amber-600' : 'text-emerald-600'
          }`}
        >
          {autoSaveState === 'saving' ? '● 自動儲存中...' : '✓ 已自動儲存'}
        </span>
        <span className="text-slate-300">|</span>
        <span className="text-slate-500">
          X: {(cursorWorld.x / PX_PER_CM).toFixed(1)} cm, Y: {(cursorWorld.y / PX_PER_CM).toFixed(1)} cm
        </span>
      </div>
    </footer>
  );
}
