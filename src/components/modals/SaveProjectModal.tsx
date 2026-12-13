import { useEffect, useState } from 'react';
import { useEditorStore } from '../../store/useEditorStore';
import { useUiStore } from '../../store/useUiStore';
import type { ProjectStatus } from '../../types/project';
import { BrandLogo } from '../common/BrandLogo';

interface SaveProjectModalProps {
  onConfirmSave: (name: string, status: ProjectStatus, isSaveAs: boolean, alsoDownload: boolean) => void;
}

export function SaveProjectModal({ onConfirmSave }: SaveProjectModalProps) {
  const open = useUiStore((s) => s.saveModalOpen);
  const isSaveAs = useUiStore((s) => s.saveModalIsSaveAs);
  const close = useUiStore((s) => s.closeSaveModal);

  const projectName = useEditorStore((s) => s.projectName);
  const projectStatus = useEditorStore((s) => s.projectStatus);

  const [name, setName] = useState(projectName);
  const [status, setStatus] = useState<ProjectStatus>(projectStatus);
  const [alsoDownload, setAlsoDownload] = useState(false);

  useEffect(() => {
    if (open) {
      setName(isSaveAs ? `${projectName} (另存)` : projectName);
      setStatus(projectStatus);
      setAlsoDownload(isSaveAs);
    }
  }, [open, isSaveAs, projectName, projectStatus]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs z-50 flex items-center justify-center p-4 no-print"
      onClick={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <div className="bg-white rounded-2xl shadow-xl border border-slate-200 w-full max-w-sm p-5">
        <div className="flex items-center gap-2 mb-3">
          <BrandLogo size={24} />
          <h3 className="text-sm font-bold text-slate-800">
            {isSaveAs ? '另存新專案檔' : '儲存專案資訊'}
          </h3>
        </div>
        <div className="space-y-2.5 mb-4">
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 mb-1">案件名稱 / 檔名</label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs focus:outline-none focus:border-blue-500"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 mb-1">案件分類</label>
            <select
              value={status}
              onChange={(e) => setStatus(e.target.value as ProjectStatus)}
              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs bg-white"
            >
              <option value="PENDING">未施作案件</option>
              <option value="DONE">已竣工案件</option>
            </select>
          </div>
          <label className="flex items-center gap-1.5 text-xs text-slate-600 cursor-pointer pt-1">
            <input
              type="checkbox"
              checked={alsoDownload}
              onChange={(e) => setAlsoDownload(e.target.checked)}
              className="accent-emerald-600"
            />
            同時下載 .giso 專案檔案至電腦
          </label>
        </div>
        <div className="flex justify-end gap-2">
          <button type="button" onClick={close} className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs">
            取消
          </button>
          <button
            type="button"
            onClick={() => {
              onConfirmSave(name.trim() || '未命名竣工圖', status, isSaveAs, alsoDownload);
              close();
            }}
            className="px-3.5 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-700"
          >
            確定儲存
          </button>
        </div>
      </div>
    </div>
  );
}
