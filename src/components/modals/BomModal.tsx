import { Copy, FileSpreadsheet, X } from 'lucide-react';
import { useMemo } from 'react';
import { formatBomAsCsv, formatBomAsText, generateBomSummary } from '../../engine/bom';
import { triggerDownloadBlob } from '../../engine/exporter';
import { useEditorStore } from '../../store/useEditorStore';
import { useLibraryStore } from '../../store/useLibraryStore';
import { useUiStore } from '../../store/useUiStore';

export function BomModal() {
  const open = useUiStore((s) => s.bomModalOpen);
  const close = useUiStore((s) => s.closeBomModal);
  const showToast = useUiStore((s) => s.showToast);

  const elements = useEditorStore((s) =>
    s.workspaceMode === 'STAMP' ? s.elements : s.stampElements
  );
  const projectName = useEditorStore((s) => s.projectName);
  const customBlocks = useLibraryStore((s) => s.customBlocks);

  const summary = useMemo(() => generateBomSummary(elements, customBlocks), [elements, customBlocks]);

  if (!open) return null;

  const handleCopyText = async () => {
    const txt = formatBomAsText(projectName, summary);
    try {
      await navigator.clipboard.writeText(txt);
      showToast('已複製材料統計文字清單至剪貼簿');
    } catch {
      showToast('剪貼簿複製失敗，請改用匯出 CSV');
    }
  };

  const handleExportCsv = () => {
    const csv = formatBomAsCsv(summary);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    triggerDownloadBlob(blob, `${projectName.replace(/[\\/:*?"<>|]+/g, '_')}_BOM.csv`);
    showToast('已匯出材料統計 CSV 檔案');
  };

  return (
    <div
      className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs z-50 flex items-center justify-center p-4 no-print"
      onClick={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <div className="bg-white rounded-2xl shadow-xl border border-slate-200 w-full max-w-lg max-h-[82vh] flex flex-col overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between bg-slate-50">
          <div>
            <h3 className="text-sm font-bold text-slate-800">竣工圖材料統計表 (BOM)</h3>
            <p className="text-[11px] text-slate-500 truncate max-w-xs">{projectName}</p>
          </div>
          <button type="button" onClick={close} className="text-slate-400 hover:text-slate-700">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 overflow-y-auto text-xs space-y-4">
          {/* 摘要數字卡 */}
          <div className="grid grid-cols-3 gap-2">
            <div className="rounded-xl bg-red-50 border border-red-100 p-2.5">
              <div className="text-[10px] text-red-700 font-semibold">新設管總長</div>
              <div className="text-base font-bold font-mono text-red-700">
                {summary.totalNewPipeM.toFixed(2)} <span className="text-[11px]">M</span>
              </div>
            </div>
            <div className="rounded-xl bg-blue-50 border border-blue-100 p-2.5">
              <div className="text-[10px] text-blue-700 font-semibold">既設管標示</div>
              <div className="text-base font-bold font-mono text-blue-700">
                {summary.totalExistingPipeM.toFixed(2)} <span className="text-[11px]">M</span>
              </div>
            </div>
            <div className="rounded-xl bg-slate-50 border border-slate-200 p-2.5">
              <div className="text-[10px] text-slate-600 font-semibold">管件/設備合計</div>
              <div className="text-base font-bold font-mono text-slate-800">
                {summary.totalFittingCount} <span className="text-[11px]">只</span>
              </div>
            </div>
          </div>

          {/* 管線明細表 */}
          <div>
            <h4 className="font-bold text-slate-700 mb-1.5">一、管線長度明細</h4>
            {summary.pipes.length === 0 ? (
              <p className="text-slate-400 py-2">畫布上尚無管線物件。</p>
            ) : (
              <table className="w-full border-collapse border border-slate-200 text-[11px]">
                <thead>
                  <tr className="bg-slate-50 text-slate-600">
                    <th className="border border-slate-200 px-2 py-1 text-left">類型</th>
                    <th className="border border-slate-200 px-2 py-1 text-left">材質 / 管徑</th>
                    <th className="border border-slate-200 px-2 py-1 text-right">段數</th>
                    <th className="border border-slate-200 px-2 py-1 text-right">合計長度 (M)</th>
                  </tr>
                </thead>
                <tbody>
                  {summary.pipes.map((p) => (
                    <tr key={p.key} className="hover:bg-slate-50">
                      <td className="border border-slate-200 px-2 py-1">
                        <span
                          className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                            p.isExisting ? 'bg-blue-50 text-blue-700' : 'bg-red-50 text-red-700'
                          }`}
                        >
                          {p.isExisting ? '既設' : '新設'}
                        </span>
                      </td>
                      <td className="border border-slate-200 px-2 py-1 font-mono font-semibold text-slate-800">
                        {p.material} {p.diameter}
                      </td>
                      <td className="border border-slate-200 px-2 py-1 text-right font-mono text-slate-600">
                        {p.segmentCount}
                      </td>
                      <td className="border border-slate-200 px-2 py-1 text-right font-mono font-bold text-slate-900">
                        {p.totalLengthM.toFixed(2)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>

          {/* 管件與閥件明細表 */}
          <div>
            <h4 className="font-bold text-slate-700 mb-1.5">二、管件 / 閥件數量統計</h4>
            {summary.fittings.length === 0 ? (
              <p className="text-slate-400 py-2">畫布上尚無管件物件。</p>
            ) : (
              <table className="w-full border-collapse border border-slate-200 text-[11px]">
                <thead>
                  <tr className="bg-slate-50 text-slate-600">
                    <th className="border border-slate-200 px-2 py-1 text-left">管件名稱</th>
                    <th className="border border-slate-200 px-2 py-1 text-left">材質 / 規格</th>
                    <th className="border border-slate-200 px-2 py-1 text-right">數量 (只)</th>
                  </tr>
                </thead>
                <tbody>
                  {summary.fittings.map((f) => (
                    <tr key={f.key} className="hover:bg-slate-50">
                      <td className="border border-slate-200 px-2 py-1 font-medium text-slate-800">{f.name}</td>
                      <td className="border border-slate-200 px-2 py-1 font-mono text-slate-600">
                        {f.material} {f.diameter}
                      </td>
                      <td className="border border-slate-200 px-2 py-1 text-right font-mono font-bold text-slate-900">
                        {f.count}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>

        <div className="px-4 py-2.5 border-t border-slate-200 bg-slate-50 flex justify-end gap-2">
          <button
            type="button"
            onClick={handleExportCsv}
            className="px-3 py-1.5 rounded-lg border border-emerald-300 bg-emerald-50 text-emerald-700 text-xs font-semibold hover:bg-emerald-100 flex items-center gap-1"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            <span>匯出 CSV</span>
          </button>
          <button
            type="button"
            onClick={() => void handleCopyText()}
            className="px-3 py-1.5 rounded-lg bg-blue-600 text-white text-xs font-semibold hover:bg-blue-700 flex items-center gap-1"
          >
            <Copy className="w-3.5 h-3.5" />
            <span>複製文字清單</span>
          </button>
          <button
            type="button"
            onClick={close}
            className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-700 text-xs font-medium hover:bg-slate-50"
          >
            關閉
          </button>
        </div>
      </div>
    </div>
  );
}
