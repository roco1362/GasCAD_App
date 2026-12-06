import { WORKSPACE_MODE_MAP } from '../../constants/canvas';
import { useDeviceStore } from '../../store/useDeviceStore';
import { useEditorStore } from '../../store/useEditorStore';
import { useUiStore } from '../../store/useUiStore';

export function ClearCanvasModal() {
  const open = useUiStore((s) => s.clearModalOpen);
  const close = useUiStore((s) => s.closeClearModal);
  const showToast = useUiStore((s) => s.showToast);
  const workspaceMode = useEditorStore((s) => s.workspaceMode);
  const clearAllElements = useEditorStore((s) => s.clearAllElements);
  const showKeyboardHints = useDeviceStore((s) => s.profile.layout.showKeyboardHints);

  if (!open) return null;

  const zoneLabel = WORKSPACE_MODE_MAP[workspaceMode].label;

  return (
    <div
      className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs z-50 flex items-center justify-center p-4 no-print"
      onClick={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <div className="bg-white rounded-2xl shadow-xl border border-slate-200 w-full max-w-sm p-5">
        <div className="flex items-center gap-2.5 mb-2">
          <div className="w-8 h-8 rounded-full bg-rose-100 text-rose-600 flex items-center justify-center font-bold text-sm">
            !
          </div>
          <h3 className="text-base font-bold text-slate-800">確認清空「{zoneLabel}」畫布？</h3>
        </div>
        <p className="text-xs text-slate-600 leading-relaxed mb-4">
          此操作僅會移除目前「<strong>{zoneLabel}</strong>」上的所有物件，不會影響其他分區內容（清空後仍可使用{' '}
          {showKeyboardHints ? (
            <>
              <strong>Ctrl + Z</strong> 或左鍵快點 2 下復原
            </>
          ) : (
            <strong>2 指輕點復原</strong>
          )}
          ）。
        </p>
        <div className="flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={close}
            className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
          >
            取消
          </button>
          <button
            type="button"
            onClick={() => {
              clearAllElements();
              close();
              showToast(
                showKeyboardHints
                  ? `已清空${zoneLabel}畫布（左鍵快點 2 下或 Ctrl+Z 可復原）`
                  : `已清空${zoneLabel}畫布（2 指輕點可復原）`
              );
            }}
            className="px-3.5 py-1.5 text-xs font-semibold rounded-lg bg-rose-600 text-white hover:bg-rose-700"
          >
            確定清空
          </button>
        </div>
      </div>
    </div>
  );
}
