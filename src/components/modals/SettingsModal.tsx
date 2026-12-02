import { Cloud, HardDrive, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { SCALE_PRESETS } from '../../constants/canvas';
import { getPxPerMeter, getScaleRatioText } from '../../engine/scale';
import { useCloudSyncStore } from '../../store/useCloudSyncStore';
import { useEditorStore } from '../../store/useEditorStore';
import { useUiStore } from '../../store/useUiStore';
import { FullBackupModal } from './FullBackupModal';

interface SettingsModalProps {
  onExportLibrary: () => void;
  onImportLibrary: () => void;
}

export function SettingsModal({ onExportLibrary, onImportLibrary }: SettingsModalProps) {
  const open = useUiStore((s) => s.settingsModalOpen);
  const close = useUiStore((s) => s.closeSettingsModal);
  const openCloudSyncModal = useUiStore((s) => s.openCloudSyncModal);
  const storageStatus = useUiStore((s) => s.storageStatus);
  const showToast = useUiStore((s) => s.showToast);
  const cloudConfig = useCloudSyncStore((s) => s.config);

  const scaleCm = useEditorStore((s) => s.scaleCm);
  const scaleM = useEditorStore((s) => s.scaleM);
  const setScale = useEditorStore((s) => s.setScale);

  const [cmInput, setCmInput] = useState(scaleCm);
  const [mInput, setMInput] = useState(scaleM);
  const [backupModalOpen, setBackupModalOpen] = useState(false);

  useEffect(() => {
    if (open) {
      setCmInput(scaleCm);
      setMInput(scaleM);
    }
  }, [open, scaleCm, scaleM]);

  if (!open && !backupModalOpen) return null;

  const previewCtx = { scaleCm: Math.max(0.05, cmInput || 1), scaleM: Math.max(0.05, mInput || 1) };
  const ratioText = getScaleRatioText(previewCtx);
  const pxPerM = getPxPerMeter(previewCtx);

  const handleApply = () => {
    setScale(previewCtx.scaleCm, previewCtx.scaleM);
    close();
    showToast(`已套用比例 ${ratioText}（畫布 ${previewCtx.scaleCm} cm ＝ 實際 ${previewCtx.scaleM} m）`);
  };

  return (
    <>
    {open && (
    <div
      className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs z-50 flex items-center justify-center p-4 no-print"
      onClick={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <div className="bg-white rounded-2xl shadow-xl border border-slate-200 w-full max-w-md p-5">
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-sm font-bold text-slate-800">⚙️ 畫布與實際比例設定</h3>
          <button type="button" onClick={close} className="text-slate-400 hover:text-slate-700">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="grid grid-cols-3 gap-1.5 mb-3">
          {SCALE_PRESETS.map((preset) => {
            const active = Math.abs(cmInput - preset.cm) < 0.001 && Math.abs(mInput - preset.m) < 0.001;
            return (
              <button
                key={preset.label}
                type="button"
                onClick={() => {
                  setCmInput(preset.cm);
                  setMInput(preset.m);
                }}
                className={`px-2 py-1.5 rounded-lg border text-xs transition ${
                  active
                    ? 'border-blue-400 bg-blue-50 text-blue-700 font-bold'
                    : 'border-slate-200 text-slate-700 font-semibold hover:bg-blue-50'
                }`}
              >
                {preset.label}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2 mb-3 bg-slate-50 p-2.5 rounded-xl border border-slate-200 text-xs">
          <span className="font-semibold text-slate-600">畫布</span>
          <input
            type="number"
            step={0.1}
            min={0.05}
            value={cmInput}
            onChange={(e) => setCmInput(parseFloat(e.target.value) || 0.05)}
            className="w-16 px-2 py-1 rounded-lg border border-slate-300 bg-white font-mono text-center"
          />
          <span className="font-semibold text-slate-600">cm ＝ 實際</span>
          <input
            type="number"
            step={0.1}
            min={0.05}
            value={mInput}
            onChange={(e) => setMInput(parseFloat(e.target.value) || 0.05)}
            className="w-16 px-2 py-1 rounded-lg border border-slate-300 bg-white font-mono text-center"
          />
          <span className="font-semibold text-slate-600">m</span>
        </div>

        <div className="text-[11px] text-slate-600 bg-blue-50/70 border border-blue-100 rounded-xl p-2.5 mb-4 leading-relaxed">
          工程圖比例：<strong className="text-blue-700 font-mono">{ratioText}</strong>
          <br />
          實際 <strong>1.00 m</strong> 管線於畫布上繪製長度為{' '}
          <strong className="font-mono">{(previewCtx.scaleCm / previewCtx.scaleM).toFixed(2)} cm</strong>（約{' '}
          <span className="font-mono">{pxPerM.toFixed(1)} px</span>）
        </div>

        {/* 永久範本圖庫保存與備份 */}
        <div className="border-t border-slate-200 pt-3 mb-4">
          <div className="flex items-center justify-between mb-1.5">
            <span className="text-xs font-bold text-slate-700">📚 本機永久保存狀態</span>
            <span
              className={`text-[10px] font-semibold px-2 py-0.5 rounded-full ${
                storageStatus?.idbAvailable
                  ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                  : 'bg-amber-50 text-amber-700 border border-amber-200'
              }`}
            >
              {storageStatus?.persistentGranted
                ? '✓ 已鎖定永久保存'
                : storageStatus?.idbAvailable
                  ? '✓ IndexedDB 本機保存中'
                  : '僅暫存'}
            </span>
          </div>
          <p className="text-[11px] text-slate-500 leading-relaxed mb-2">
            所有工程專案與右側自訂管件圖塊皆雙重保存於本機 IndexedDB 與 localStorage，重開軟體不消失；您也可隨時匯出{' '}
            <code className="font-mono">.gisolib</code> 移轉至其他電腦。
          </p>
          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={onExportLibrary}
              className="px-2 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-700 text-[11px] font-semibold hover:bg-slate-50"
            >
              💾 匯出圖庫 (.gisolib)
            </button>
            <button
              type="button"
              onClick={onImportLibrary}
              className="px-2 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-700 text-[11px] font-semibold hover:bg-slate-50"
            >
              📥 匯入圖庫 (.gisolib)
            </button>
          </div>
          <button
            type="button"
            onClick={() => {
              close();
              openCloudSyncModal();
            }}
            className={`mt-2 w-full px-2.5 py-2 rounded-lg border text-[11px] font-bold flex items-center justify-center gap-1.5 transition ${
              cloudConfig
                ? 'border-emerald-200 bg-emerald-50/80 hover:bg-emerald-100 text-emerald-700'
                : 'border-indigo-200 bg-indigo-50/70 hover:bg-indigo-100 text-indigo-700'
            }`}
          >
            <Cloud className="w-3.5 h-3.5" />
            <span>
              {cloudConfig
                ? `跨裝置雲端同步中 (${cloudConfig.ownerLogin || 'GitHub'})`
                : '設定跨裝置雲端自動同步（Windows ↔ iPhone）'}
            </span>
          </button>
          <button
            type="button"
            onClick={() => {
              close();
              setBackupModalOpen(true);
            }}
            className="mt-1.5 w-full px-2.5 py-2 rounded-lg border border-blue-200 bg-blue-50/70 hover:bg-blue-100/80 text-blue-700 text-[11px] font-bold flex items-center justify-center gap-1.5 transition"
          >
            <HardDrive className="w-3.5 h-3.5" />
            <span>整站資料搬家／完整備份還原 (.gisobackup)</span>
          </button>
        </div>

        <div className="flex justify-end gap-2">
          <button type="button" onClick={close} className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs">
            取消
          </button>
          <button
            type="button"
            onClick={handleApply}
            className="px-3.5 py-1.5 rounded-lg bg-blue-600 text-white text-xs font-semibold hover:bg-blue-700"
          >
            套用比例
          </button>
        </div>
      </div>
    </div>
    )}
    <FullBackupModal open={backupModalOpen} onClose={() => setBackupModalOpen(false)} />
    </>
  );
}
