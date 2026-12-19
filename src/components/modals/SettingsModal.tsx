import { Cloud, HardDrive, RotateCcw, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { ENDPOINT_SIZE_OPTIONS, PX_PER_MM, SCALE_PRESETS } from '../../constants/canvas';
import { SNAP_RADIUS_LIMITS } from '../../constants/deviceProfiles';
import {
  getPxPerMeter,
  getScaleRatio,
  getScaleRatioText,
  scaleCtxToMmPair,
  scaleMmPairToScaleCtx,
} from '../../engine/scale';
import { countSnapPreferenceEntries } from '../../engine/snapPreferenceMemory';
import { useCloudSyncStore } from '../../store/useCloudSyncStore';
import { useDeviceStore } from '../../store/useDeviceStore';
import { useEditorStore } from '../../store/useEditorStore';
import { useLibraryStore } from '../../store/useLibraryStore';
import { useUiStore } from '../../store/useUiStore';
import { BrandLogo } from '../common/BrandLogo';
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
  const deviceProfile = useDeviceStore((s) => s.profile);
  const updateSnapSettings = useDeviceStore((s) => s.updateSnapSettings);
  const resetSnapSettings = useDeviceStore((s) => s.resetSnapSettings);

  const scaleCm = useEditorStore((s) => s.scaleCm);
  const scaleM = useEditorStore((s) => s.scaleM);
  const setScale = useEditorStore((s) => s.setScale);
  const endpointSizeScale = useEditorStore((s) => s.endpointSizeScale);
  const setEndpointSizeScale = useEditorStore((s) => s.setEndpointSizeScale);
  const snapPreferenceCatalog = useLibraryStore((s) => s.snapPreferenceCatalog);
  const clearSnapPreferences = useLibraryStore((s) => s.clearSnapPreferences);
  const snapMemoryStats = countSnapPreferenceEntries(snapPreferenceCatalog);

  const currentMmPair = scaleCtxToMmPair({ scaleCm, scaleM });
  const [canvasMmDraft, setCanvasMmDraft] = useState(String(currentMmPair.canvasMm));
  const [realMmDraft, setRealMmDraft] = useState(String(currentMmPair.realMm));
  const [backupModalOpen, setBackupModalOpen] = useState(false);

  useEffect(() => {
    if (open) {
      const pair = scaleCtxToMmPair({ scaleCm, scaleM });
      setCanvasMmDraft(String(pair.canvasMm));
      setRealMmDraft(String(pair.realMm));
    }
  }, [open, scaleCm, scaleM]);

  if (!open && !backupModalOpen) return null;

  const parsedCanvasMm = parseFloat(canvasMmDraft);
  const parsedRealMm = parseFloat(realMmDraft);
  const previewCanvasMm =
    Number.isFinite(parsedCanvasMm) && parsedCanvasMm > 0
      ? Math.max(0.01, parsedCanvasMm)
      : currentMmPair.canvasMm;
  const previewRealMm =
    Number.isFinite(parsedRealMm) && parsedRealMm > 0
      ? Math.max(0.01, parsedRealMm)
      : currentMmPair.realMm;
  const previewCtx = scaleMmPairToScaleCtx(previewCanvasMm, previewRealMm);
  const previewRatio = getScaleRatio(previewCtx);
  const ratioText = getScaleRatioText(previewCtx);
  const pxPerM = getPxPerMeter(previewCtx);
  const deviceMode = deviceProfile.mode;
  const snapLimits = SNAP_RADIUS_LIMITS[deviceMode];
  const activeSnap = deviceProfile.snap;

  const commitScaleDrafts = (nextCanvasMmRaw?: number, nextRealMmRaw?: number) => {
    const cMm = nextCanvasMmRaw ?? parseFloat(canvasMmDraft);
    const rMm = nextRealMmRaw ?? parseFloat(realMmDraft);
    const validCanvasMm =
      Number.isFinite(cMm) && cMm > 0 ? Math.max(0.01, Number(cMm.toFixed(3))) : currentMmPair.canvasMm;
    const validRealMm =
      Number.isFinite(rMm) && rMm > 0 ? Math.max(0.01, Number(rMm.toFixed(3))) : currentMmPair.realMm;
    setCanvasMmDraft(String(validCanvasMm));
    setRealMmDraft(String(validRealMm));
    const nextCtx = scaleMmPairToScaleCtx(validCanvasMm, validRealMm);
    const curRatio = getScaleRatio({ scaleCm, scaleM });
    const nextRatioNum = getScaleRatio(nextCtx);
    if (Math.abs(nextRatioNum - curRatio) > 1e-4) {
      setScale(nextCtx.scaleCm, nextCtx.scaleM);
      const nextRatio = getScaleRatioText(nextCtx);
      showToast(`已設定比例 ${nextRatio}（畫布 ${validCanvasMm} mm ＝ 實際 ${validRealMm} mm）`);
    }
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
      <div className="bg-white rounded-2xl shadow-xl border border-slate-200 w-full max-w-md max-h-[90dvh] overflow-y-auto p-5">
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2">
            <BrandLogo size={26} />
            <h3 className="text-sm font-bold text-slate-800">畫布與實際比例設定</h3>
          </div>
          <button type="button" onClick={close} className="text-slate-400 hover:text-slate-700">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="grid grid-cols-3 gap-1.5 mb-3">
          {SCALE_PRESETS.map((preset) => {
            const presetRatio = preset.realMm / preset.canvasMm;
            const active = Math.abs(previewRatio - presetRatio) < 0.01;
            return (
              <button
                key={preset.label}
                type="button"
                onClick={() => {
                  commitScaleDrafts(preset.canvasMm, preset.realMm);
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
            step={1}
            min={0.01}
            value={canvasMmDraft}
            onChange={(e) => setCanvasMmDraft(e.target.value)}
            onBlur={() => commitScaleDrafts()}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                commitScaleDrafts();
                e.currentTarget.blur();
              } else if (e.key === 'Escape') {
                e.preventDefault();
                setCanvasMmDraft(String(currentMmPair.canvasMm));
                e.currentTarget.blur();
              }
            }}
            className="w-16 px-2 py-1 rounded-lg border border-slate-300 bg-white font-mono text-center"
          />
          <span className="font-semibold text-slate-600">mm ＝ 實際</span>
          <input
            type="number"
            step={1}
            min={0.01}
            value={realMmDraft}
            onChange={(e) => setRealMmDraft(e.target.value)}
            onBlur={() => commitScaleDrafts()}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                commitScaleDrafts();
                e.currentTarget.blur();
              } else if (e.key === 'Escape') {
                e.preventDefault();
                setRealMmDraft(String(currentMmPair.realMm));
                e.currentTarget.blur();
              }
            }}
            className="w-16 px-2 py-1 rounded-lg border border-slate-300 bg-white font-mono text-center"
          />
          <span className="font-semibold text-slate-600">mm</span>
        </div>

        <div className="text-[11px] text-slate-600 bg-blue-50/70 border border-blue-100 rounded-xl p-2.5 mb-4 leading-relaxed">
          工程圖比例：<strong className="text-blue-700 font-mono">{ratioText}</strong>
          <br />
          {previewRatio <= 10 ? (
            <>
              實際 <strong>1 mm</strong> 於畫布上繪製長度為{' '}
              <strong className="font-mono">{(1 / previewRatio).toFixed(2)} mm</strong>（約{' '}
              <span className="font-mono">{(PX_PER_MM / previewRatio).toFixed(2)} px</span>）
            </>
          ) : (
            <>
              實際 <strong>1.00 m</strong> 管線於畫布上繪製長度為{' '}
              <strong className="font-mono">{(1000 / previewRatio).toFixed(1)} mm</strong>（約{' '}
              <span className="font-mono">{pxPerM.toFixed(1)} px</span>）
            </>
          )}
        </div>

        {/* 雙端獨立磁吸靈敏度微調（僅調整目前自動偵測之裝置參數，與另一端完全獨立） */}
        <div className="border-t border-slate-200 pt-3 mb-4">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-bold text-slate-700">
              🧲 磁吸捕捉靈敏度（{deviceMode === 'mobile' ? '觸控裝置獨立設定' : '電腦滑鼠獨立設定'}）
            </span>
            <button
              type="button"
              onClick={() => {
                resetSnapSettings(deviceMode);
                showToast(
                  deviceMode === 'mobile'
                    ? '已恢復行動觸控磁吸預設值'
                    : '已恢復電腦滑鼠磁吸預設值'
                );
              }}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-slate-200 text-[10px] font-semibold text-slate-600 hover:bg-slate-50 transition"
            >
              <RotateCcw className="w-2.5 h-2.5" />
              <span>恢復預設</span>
            </button>
          </div>
          <div className="space-y-2 bg-slate-50/90 border border-slate-200/80 rounded-xl p-2.5 text-[11px]">
            <label className="flex items-center gap-2">
              <span className="w-24 shrink-0 font-semibold text-slate-600">線段／節點半徑</span>
              <input
                type="range"
                min={snapLimits.min}
                max={snapLimits.max}
                step={1}
                value={activeSnap.nodeSnapRadiusPx}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  updateSnapSettings(deviceMode, {
                    nodeSnapRadiusPx: v,
                    objectPairSnapRadiusPx: Math.min(snapLimits.max + 4, v + (deviceMode === 'mobile' ? 2 : 1)),
                  });
                }}
                className="flex-1 accent-blue-600 h-1.5"
              />
              <span className="w-9 text-right font-mono font-bold text-slate-700">
                {activeSnap.nodeSnapRadiusPx}px
              </span>
            </label>
            <label className="flex items-center gap-2">
              <span className="w-24 shrink-0 font-semibold text-slate-600">背景網點半徑</span>
              <input
                type="range"
                min={snapLimits.min}
                max={snapLimits.max}
                step={1}
                value={activeSnap.gridSnapRadiusPx}
                onChange={(e) =>
                  updateSnapSettings(deviceMode, { gridSnapRadiusPx: Number(e.target.value) })
                }
                className="flex-1 accent-blue-600 h-1.5"
              />
              <span className="w-9 text-right font-mono font-bold text-slate-700">
                {activeSnap.gridSnapRadiusPx}px
              </span>
            </label>
            <label className="flex items-center gap-2">
              <span className="w-24 shrink-0 font-semibold text-slate-600">切割游標半徑</span>
              <input
                type="range"
                min={snapLimits.min}
                max={snapLimits.max}
                step={1}
                value={activeSnap.cutNodeSnapRadiusPx}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  updateSnapSettings(deviceMode, {
                    cutNodeSnapRadiusPx: v,
                    cutIntersectionSnapRadiusPx: v,
                    cutNearestSnapRadiusPx: Math.max(4, Math.round(v * 0.75)),
                  });
                }}
                className="flex-1 accent-emerald-600 h-1.5"
              />
              <span className="w-9 text-right font-mono font-bold text-slate-700">
                {activeSnap.cutNodeSnapRadiusPx}px
              </span>
            </label>
          </div>
          <p className="mt-1.5 text-[10px] text-slate-400 leading-relaxed">
            數值依目前裝置自動分開存放，調整此端靈敏度絕不影響另一端手感（依畫布縮放自動換算）。
          </p>
        </div>

        {/* 端點與吸附標記顯示大小（全域套用並自動記住） */}
        <div className="border-t border-slate-200 pt-3 mb-4">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-bold text-slate-700">🔵 端點顯示大小</span>
            <div className="flex items-center gap-1.5 text-[10px] text-slate-500">
              <span>預覽</span>
              <svg className="w-6 h-6 bg-slate-100 rounded-md border border-slate-200" viewBox="0 0 24 24">
                <line x1="2" y1="12" x2="22" y2="12" stroke="#94a3b8" strokeWidth="1.8" />
                <circle
                  cx="12"
                  cy="12"
                  r={2.5 * endpointSizeScale}
                  fill="#ffffff"
                  stroke="#2563eb"
                  strokeWidth={Math.max(1, 0.95 * endpointSizeScale)}
                />
              </svg>
            </div>
          </div>
          <div className="grid grid-cols-4 gap-1.5">
            {ENDPOINT_SIZE_OPTIONS.map((opt) => {
              const active = Math.abs(endpointSizeScale - opt.scale) < 0.05;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    setEndpointSizeScale(opt.scale);
                    showToast(`已調整端點顯示大小為「${opt.label}」`);
                  }}
                  className={`px-2 py-1.5 rounded-lg border text-[11px] transition ${
                    active
                      ? 'border-blue-500 bg-blue-50 text-blue-700 font-bold ring-1 ring-blue-300'
                      : 'border-slate-200 text-slate-700 font-semibold hover:bg-slate-50'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* 貼圖區吸附記憶學習（跨專案自動記憶手動更正後的對接姿態） */}
        <div className="border-t border-slate-200 pt-3 mb-4">
          <div className="flex items-center justify-between mb-1.5">
            <span className="text-xs font-bold text-slate-700">🧠 貼圖區吸附記憶學習</span>
            <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200">
              已記憶 {snapMemoryStats.exactCount} 組對接
            </span>
          </div>
          <p className="text-[11px] text-slate-500 leading-relaxed mb-2">
            貼圖區吸附後若手動切換出口、旋轉、翻轉或改接，系統會自動記住該慣用姿態（含同方向泛化），下次吸附優先套用。
          </p>
          <button
            type="button"
            disabled={snapMemoryStats.totalCount === 0}
            onClick={() => {
              clearSnapPreferences();
              showToast('已清除所有貼圖區吸附記憶');
            }}
            className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-700 text-[11px] font-semibold hover:bg-rose-50 hover:text-rose-700 hover:border-rose-200 disabled:opacity-40 disabled:hover:bg-white disabled:hover:text-slate-700 disabled:hover:border-slate-200 transition flex items-center justify-center gap-1"
          >
            <RotateCcw className="w-3 h-3" />
            <span>清除吸附記憶紀錄</span>
          </button>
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
      </div>
    </div>
    )}
    <FullBackupModal open={backupModalOpen} onClose={() => setBackupModalOpen(false)} />
    </>
  );
}
