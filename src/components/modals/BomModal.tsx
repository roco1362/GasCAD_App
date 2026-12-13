import { Copy, FileSpreadsheet, Info, X } from 'lucide-react';
import { useMemo } from 'react';
import { formatBomAsCsv, formatBomAsText, generateBomSummary } from '../../engine/bom';
import { triggerDownloadBlob } from '../../engine/exporter';
import { filterElementsInOutputMask } from '../../engine/outputComposer';
import { useEditorStore } from '../../store/useEditorStore';
import { useLibraryStore } from '../../store/useLibraryStore';
import { useUiStore } from '../../store/useUiStore';
import { BrandLogo } from '../common/BrandLogo';

export function BomModal() {
  const open = useUiStore((s) => s.bomModalOpen);
  const close = useUiStore((s) => s.closeBomModal);
  const showToast = useUiStore((s) => s.showToast);

  const stampElements = useEditorStore((s) =>
    s.workspaceMode === 'STAMP' ? s.elements : s.stampElements
  );
  const outputConfig = useEditorStore((s) => s.outputConfig);
  const scaleCm = useEditorStore((s) => s.scaleCm);
  const scaleM = useEditorStore((s) => s.scaleM);
  const projectName = useEditorStore((s) => s.projectName);

  const customBlocks = useLibraryStore((s) => s.customBlocks);
  const blockGroups = useLibraryStore((s) => s.blockGroups);
  const blockMetadata = useLibraryStore((s) => s.blockMetadata);
  const customCategories = useLibraryStore((s) => s.customCategories);

  const summary = useMemo(() => {
    const maskedElements = filterElementsInOutputMask(
      stampElements,
      outputConfig,
      { scaleCm, scaleM },
      customBlocks
    );
    return generateBomSummary(maskedElements, customBlocks, {
      blockGroups,
      blockMetadata,
      customCategories,
    });
  }, [
    stampElements,
    outputConfig,
    scaleCm,
    scaleM,
    customBlocks,
    blockGroups,
    blockMetadata,
    customCategories,
  ]);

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
      <div className="bg-white rounded-2xl shadow-xl border border-slate-200 w-full max-w-xl max-h-[82vh] flex flex-col overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between bg-slate-50 gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <BrandLogo size={28} />
            <div className="min-w-0">
              <h3 className="text-sm font-bold text-slate-800">出圖區材料統計表 (BOM)</h3>
              <p className="text-[11px] text-slate-500 truncate max-w-md">
                {projectName} · 僅統計遮罩內「新設（紅）且 6 項屬性完整」有效零件；管線強制依標示文字長度計量
              </p>
            </div>
          </div>
          <button type="button" onClick={close} className="text-slate-400 hover:text-slate-700 shrink-0">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 overflow-y-auto text-xs space-y-4">
          {/* 摘要數字卡（BOM 僅計算新設・紅且 6 項屬性齊全之有效零件） */}
          <div className="grid grid-cols-2 gap-2.5">
            <div className="rounded-xl bg-red-50 border border-red-100 p-2.5">
              <div className="text-[10px] text-red-700 font-semibold">新設管長合計 (M數・依標示文字)</div>
              <div className="text-base font-bold font-mono text-red-700">
                {summary.totalNewPipeM.toFixed(2)} <span className="text-[11px]">M</span>
              </div>
            </div>
            <div className="rounded-xl bg-rose-50/70 border border-rose-200/80 p-2.5">
              <div className="text-[10px] text-rose-700 font-semibold">新設零件合計 (個體)</div>
              <div className="text-base font-bold font-mono text-rose-800">
                {summary.totalFittingCount} <span className="text-[11px]">只</span>
              </div>
            </div>
          </div>

          {summary.unnumberedRedCount > 0 && (
            <div className="flex items-start gap-2 rounded-xl bg-amber-50 border border-amber-200/80 px-3 py-2 text-[11px] text-amber-800">
              <Info className="w-3.5 h-3.5 shrink-0 mt-0.5 text-amber-600" />
              <span>
                遮罩區內另有 <strong className="font-mono">{summary.unnumberedRedCount}</strong> 個新設（紅）有屬性圖塊<strong>屬性未完成</strong>（尚缺規格或物料編號後 6 碼等 6 項欄位），依規則暫不計入領料統計；請於貼圖區點選圖塊補齊後自動統計。
              </span>
            </div>
          )}

          {summary.unlabeledPipeCount > 0 && (
            <div className="flex items-start gap-2 rounded-xl bg-sky-50 border border-sky-200/80 px-3 py-2 text-[11px] text-sky-900">
              <Info className="w-3.5 h-3.5 shrink-0 mt-0.5 text-sky-600" />
              <span>
                另有 <strong className="font-mono">{summary.unlabeledPipeCount}</strong> 段新設（紅）管線<strong>尚未填入標示長度</strong>（已強制排除畫布繪製線長並計為 <span className="font-mono font-semibold">0.00 M</span>）；請於貼圖區圖塊屬性面板輸入標示長度數值（例：<span className="font-mono">3.0</span>）。
              </span>
            </div>
          )}

          {/* 管線明細表（M數） */}
          <div>
            <h4 className="font-bold text-slate-700 mb-1.5">
              一、管線長度明細（M · 同物料編號累計 · 僅計標示文字 <span className="font-mono">-</span> 後方長度）
            </h4>
            {summary.pipes.length === 0 ? (
              <p className="text-slate-400 py-2">遮罩區內尚無 6 項屬性齊全之新設（紅）管線圖塊。</p>
            ) : (
              <table className="w-full border-collapse border border-slate-200 text-[11px]">
                <thead>
                  <tr className="bg-slate-50 text-slate-600">
                    <th className="border border-slate-200 px-2 py-1 text-left">物料編號</th>
                    <th className="border border-slate-200 px-2 py-1 text-left">名稱 / 分類</th>
                    <th className="border border-slate-200 px-2 py-1 text-left">規格</th>
                    <th className="border border-slate-200 px-2 py-1 text-right">段數</th>
                    <th className="border border-slate-200 px-2 py-1 text-right">合計 (M)</th>
                  </tr>
                </thead>
                <tbody>
                  {summary.pipes.map((p) => (
                    <tr key={p.key} className="hover:bg-slate-50">
                      <td className="border border-slate-200 px-2 py-1 font-mono font-semibold text-red-700">
                        {p.partCode}
                      </td>
                      <td className="border border-slate-200 px-2 py-1 text-slate-800">
                        <span className="font-medium">{p.name}</span>
                        {p.category && (
                          <span className="ml-1 text-[10px] text-slate-400">({p.category})</span>
                        )}
                      </td>
                      <td className="border border-slate-200 px-2 py-1 font-mono text-slate-600">
                        {[p.material !== '-' ? p.material : '', p.diameter !== '-' ? p.diameter : '']
                          .filter(Boolean)
                          .join(' ') || '-'}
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

          {/* 管件與閥件明細表（個體） */}
          <div>
            <h4 className="font-bold text-slate-700 mb-1.5">二、零件數量統計（只 · 同物料編號累計）</h4>
            {summary.fittings.length === 0 ? (
              <p className="text-slate-400 py-2">遮罩區內尚無 6 項屬性齊全之新設（紅）零件圖塊。</p>
            ) : (
              <table className="w-full border-collapse border border-slate-200 text-[11px]">
                <thead>
                  <tr className="bg-slate-50 text-slate-600">
                    <th className="border border-slate-200 px-2 py-1 text-left">物料編號</th>
                    <th className="border border-slate-200 px-2 py-1 text-left">名稱 / 分類</th>
                    <th className="border border-slate-200 px-2 py-1 text-left">規格</th>
                    <th className="border border-slate-200 px-2 py-1 text-right">數量 (只)</th>
                  </tr>
                </thead>
                <tbody>
                  {summary.fittings.map((f) => (
                    <tr key={f.key} className="hover:bg-slate-50">
                      <td className="border border-slate-200 px-2 py-1 font-mono font-semibold text-red-700">
                        {f.partCode}
                      </td>
                      <td className="border border-slate-200 px-2 py-1 text-slate-800">
                        <span className="font-medium">{f.name}</span>
                        {f.category && (
                          <span className="ml-1 text-[10px] text-slate-400">({f.category})</span>
                        )}
                      </td>
                      <td className="border border-slate-200 px-2 py-1 font-mono text-slate-600">
                        {[f.material !== '-' ? f.material : '', f.diameter !== '-' ? f.diameter : '']
                          .filter(Boolean)
                          .join(' ') || '-'}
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
