import { Download, Upload, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import {
  downloadFullWorkspaceBackup,
  restoreFullWorkspaceBackup,
} from '../../services/storage/fullBackup';
import { useLibraryStore } from '../../store/useLibraryStore';
import { useProjectStore } from '../../store/useProjectStore';
import { useUiStore } from '../../store/useUiStore';
import { BrandLogo } from '../common/BrandLogo';

interface FullBackupModalProps {
  open: boolean;
  onClose: () => void;
  onRestored?: () => void;
}

export function FullBackupModal({ open, onClose, onRestored }: FullBackupModalProps) {
  const projects = useProjectStore((s) => s.projects);
  const folders = useProjectStore((s) => s.folders);
  const customBlocks = useLibraryStore((s) => s.customBlocks);
  const customCategories = useLibraryStore((s) => s.customCategories);
  const blockGroups = useLibraryStore((s) => s.blockGroups);
  const showToast = useUiStore((s) => s.showToast);

  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setErrorMsg('');
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const handleExport = () => {
    const payload = downloadFullWorkspaceBackup();
    showToast(
      `✓ 已匯出整站備份（${payload.folders.length} 個資料夾、${payload.projects.length} 份圖檔、${payload.library.customBlocks.length} 個自訂圖塊）`
    );
  };

  const handleImportFile = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setBusy(true);
    setErrorMsg('');
    try {
      const text = await files[0].text();
      const parsed: unknown = JSON.parse(text);
      const summary = await restoreFullWorkspaceBackup(parsed);
      onRestored?.();
      showToast(
        `✓ 已完整還原：${summary.folderCount} 個資料夾、${summary.projectCount} 份圖檔、${summary.customBlockCount} 個自訂圖塊、${summary.customCategoryCount} 個自訂類別、${summary.blockGroupCount} 個圖塊群`
      );
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '匯入失敗，請確認檔案格式為 .gisobackup');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[70] bg-slate-900/45 backdrop-blur-xs flex items-center justify-center p-4 no-print"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-md rounded-2xl bg-white border border-slate-200 shadow-2xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between bg-slate-50/80">
          <div className="flex items-center gap-2">
            <BrandLogo size={26} />
            <h3 className="text-sm font-bold text-slate-800">整站資料備份與搬家</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            title="關閉"
            className="w-7 h-7 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/70 flex items-center justify-center transition"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 flex flex-col gap-4">
          <div className="rounded-xl bg-slate-50 border border-slate-200/80 p-3">
            <div className="text-[11px] font-semibold text-slate-500 mb-1.5">目前此瀏覽器已保存</div>
            <div className="grid grid-cols-5 gap-1.5 text-center">
              <div className="rounded-lg bg-white border border-slate-200/70 py-1.5">
                <div className="text-sm font-bold text-slate-800 font-mono">{folders.length}</div>
                <div className="text-[10px] text-slate-500">資料夾</div>
              </div>
              <div className="rounded-lg bg-white border border-slate-200/70 py-1.5">
                <div className="text-sm font-bold text-slate-800 font-mono">{projects.length}</div>
                <div className="text-[10px] text-slate-500">圖檔</div>
              </div>
              <div className="rounded-lg bg-white border border-slate-200/70 py-1.5">
                <div className="text-sm font-bold text-slate-800 font-mono">{customBlocks.length}</div>
                <div className="text-[10px] text-slate-500">自訂圖塊</div>
              </div>
              <div className="rounded-lg bg-white border border-slate-200/70 py-1.5">
                <div className="text-sm font-bold text-slate-800 font-mono">{customCategories.length}</div>
                <div className="text-[10px] text-slate-500">自訂類別</div>
              </div>
              <div className="rounded-lg bg-white border border-slate-200/70 py-1.5">
                <div className="text-sm font-bold text-slate-800 font-mono">{blockGroups.length}</div>
                <div className="text-[10px] text-slate-500">圖塊群</div>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={handleExport}
              className="px-3.5 py-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-left flex items-center gap-2.5 shadow-sm transition"
            >
              <span className="w-8 h-8 rounded-lg bg-white/15 flex items-center justify-center shrink-0">
                <Download className="w-4 h-4" />
              </span>
              <div className="min-w-0">
                <div className="text-xs font-bold">匯出整站資料</div>
                <div className="text-[10px] text-blue-100">下載 .gisobackup</div>
              </div>
            </button>

            <button
              type="button"
              disabled={busy}
              onClick={() => fileInputRef.current?.click()}
              className="px-3.5 py-3 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-left flex items-center gap-2.5 shadow-xs transition disabled:opacity-50"
            >
              <span className="w-8 h-8 rounded-lg bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0">
                <Upload className="w-4 h-4" />
              </span>
              <div className="min-w-0">
                <div className="text-xs font-bold">{busy ? '還原中...' : '匯入還原全部'}</div>
                <div className="text-[10px] text-slate-500">選取 .gisobackup</div>
              </div>
            </button>
          </div>

          {errorMsg && (
            <div className="rounded-lg bg-rose-50 border border-rose-200 px-3 py-2 text-[11px] text-rose-700 font-medium">
              {errorMsg}
            </div>
          )}

          <div className="rounded-xl bg-blue-50/70 border border-blue-100 p-3 text-[11px] text-slate-600 leading-relaxed">
            <strong className="text-blue-800">搬移至 GitHub 線上版或其他電腦：</strong>
            <br />
            1. 在原網址按「<strong>匯出整站資料</strong>」下載 <code className="font-mono">.gisobackup</code>。
            <br />
            2. 到新網址按「<strong>匯入還原全部</strong>」（或直接將檔案拖進首頁畫面），即可 100% 帶入全部資料夾、圖檔、自訂圖塊、類別、圖塊群與排序。
          </div>
        </div>

        <input
          ref={fileInputRef}
          type="file"
          accept=".gisobackup,application/json"
          className="hidden"
          onChange={(e) => {
            void handleImportFile(e.target.files);
            e.target.value = '';
          }}
        />
      </div>
    </div>
  );
}
