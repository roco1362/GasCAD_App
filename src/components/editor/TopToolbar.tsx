import {
  Download,
  FileText,
  Home,
  Layers,
  Lock,
  Magnet,
  Maximize2,
  PenTool,
  Pencil,
  Redo2,
  RotateCcw,
  RotateCw,
  Settings,
  Table2,
  Trash2,
  Undo2,
  Unlock,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { WORKSPACE_MODE_MAP } from '../../constants/canvas';
import { useEditorStore } from '../../store/useEditorStore';
import { useUiStore } from '../../store/useUiStore';
import type { WorkspaceMode } from '../../types/project';
import { GridPopoverMenu } from './GridPopoverMenu';

interface TopToolbarProps {
  onReturnToGallery: () => void;
  onResetView: () => void;
  onZoomStep: (factor: number) => void;
  onExportGiso: () => void;
  onExportPng: () => void;
  onExportSvg: () => void;
  onPrintPdf: () => void;
}

const MODE_BUTTONS: Array<{
  id: WorkspaceMode;
  icon: typeof PenTool;
  activeClass: string;
}> = [
  { id: 'DRAW', icon: PenTool, activeClass: 'bg-white text-blue-600 shadow-xs' },
  { id: 'STAMP', icon: Layers, activeClass: 'bg-white text-slate-900 shadow-xs' },
  { id: 'OUTPUT', icon: Table2, activeClass: 'bg-emerald-600 text-white shadow-xs' },
];

export function TopToolbar({
  onReturnToGallery,
  onResetView,
  onZoomStep,
  onExportGiso,
  onExportPng,
  onExportSvg,
  onPrintPdf,
}: TopToolbarProps) {
  const {
    projectName,
    projectStatus,
    workspaceMode,
    zoom,
    canvasAngle,
    angleLocked,
    snapEnabled,
    past,
    future,
    setProjectMeta,
    setWorkspaceMode,
    setCanvasAngle,
    adjustCanvasAngle,
    toggleAngleLock,
    undo,
    redo,
    toggleSnap,
  } = useEditorStore();

  const { openSettingsModal, openBomModal, openClearModal, showToast } = useUiStore();

  const [exportOpen, setExportOpen] = useState(false);
  const exportRef = useRef<HTMLDivElement>(null);

  // 原地改檔名狀態
  const [editingName, setEditingName] = useState(false);
  const [draftName, setDraftName] = useState(projectName);
  const nameInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setDraftName(projectName);
  }, [projectName]);

  useEffect(() => {
    if (editingName) {
      nameInputRef.current?.focus();
      nameInputRef.current?.select();
    }
  }, [editingName]);

  const commitRename = () => {
    const trimmed = draftName.trim();
    if (trimmed && trimmed !== projectName) {
      setProjectMeta(trimmed, projectStatus);
      showToast(`已更名為：${trimmed}`);
    } else {
      setDraftName(projectName);
    }
    setEditingName(false);
  };

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (exportRef.current && !exportRef.current.contains(e.target as Node)) {
        setExportOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  const isOutputMode = workspaceMode === 'OUTPUT';

  return (
    <header className="shrink-0 h-11 bg-white/95 backdrop-blur-md border-b border-slate-200/90 px-2.5 flex items-center gap-1.5 z-30 no-print">
      {/* 返回檔案總覽 */}
      <button
        type="button"
        onClick={onReturnToGallery}
        data-tooltip="檔案總覽"
        data-tooltip-pos="bottom"
        aria-label="檔案總覽"
        className="w-8 h-8 shrink-0 rounded-xl bg-slate-900 text-white hover:bg-slate-700 flex items-center justify-center transition"
      >
        <Home className="w-4 h-4" />
      </button>

      {/* 極簡常駐檔名（點擊原地改名） */}
      <div className="min-w-0 max-w-[140px] sm:max-w-[220px]">
        {editingName ? (
          <input
            ref={nameInputRef}
            type="text"
            value={draftName}
            onChange={(e) => setDraftName(e.target.value)}
            onBlur={commitRename}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                commitRename();
              } else if (e.key === 'Escape') {
                e.preventDefault();
                setDraftName(projectName);
                setEditingName(false);
              }
            }}
            aria-label="修改檔名"
            className="w-36 sm:w-52 px-2 py-1 text-xs font-semibold text-slate-900 bg-white border border-blue-500 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-200"
          />
        ) : (
          <button
            type="button"
            onClick={() => {
              setDraftName(projectName);
              setEditingName(true);
            }}
            data-tooltip="點擊修改檔名"
            data-tooltip-pos="bottom"
            className="group flex items-center gap-1 w-full px-2 py-1 rounded-lg hover:bg-slate-100 text-left transition"
          >
            <span className="text-xs font-semibold text-slate-800 group-hover:text-blue-700 truncate">
              {projectName}
            </span>
            <Pencil className="w-3 h-3 shrink-0 text-slate-400 opacity-0 group-hover:opacity-100 transition" />
          </button>
        )}
      </div>

      <div className="h-5 w-px bg-slate-200/90 mx-0.5 shrink-0" />

      {/* 三大工作區純圖標切換：繪圖區（白底）／貼圖區（淺灰底）／出圖區（表格遮罩） */}
      <div
        role="group"
        aria-label="切換工作區"
        className="flex items-center bg-slate-100 border border-slate-200/80 rounded-xl p-0.5 gap-0.5 shrink-0"
      >
        {MODE_BUTTONS.map(({ id, icon: Icon, activeClass }) => {
          const active = workspaceMode === id;
          const meta = WORKSPACE_MODE_MAP[id];
          return (
            <button
              key={id}
              type="button"
              onClick={() => {
                setWorkspaceMode(id);
                showToast(`${meta.label} · ${meta.desc}`);
              }}
              data-tooltip={`${meta.label}（${meta.desc}）`}
              data-tooltip-pos="bottom"
              aria-label={meta.label}
              aria-pressed={active}
              className={`w-8 h-7 rounded-lg flex items-center justify-center transition ${
                active ? activeClass : 'text-slate-500 hover:text-slate-800 hover:bg-white/60'
              }`}
            >
              <Icon className="w-4 h-4" />
            </button>
          );
        })}
      </div>

      {/* 縮放、恢復視角與角度控制（僅繪圖區與貼圖區顯示） */}
      {!isOutputMode && (
        <>
          <div className="h-5 w-px bg-slate-200/90 mx-0.5 shrink-0" />

          <div className="flex items-center bg-slate-50 border border-slate-200/80 rounded-xl p-0.5 gap-0.5 shrink-0">
            <button
              type="button"
              onClick={() => onZoomStep(0.8)}
              data-tooltip="縮小畫布"
              data-tooltip-pos="bottom"
              aria-label="縮小畫布"
              className="w-7 h-7 rounded-lg hover:bg-white text-slate-600 hover:text-slate-900 flex items-center justify-center transition"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={onResetView}
              data-tooltip="恢復最適視角 (0)"
              data-tooltip-pos="bottom"
              aria-label="恢復最適視角"
              className="px-1.5 h-7 rounded-lg hover:bg-white text-[11px] font-mono font-semibold text-slate-700 min-w-[42px] text-center transition"
            >
              {Math.round(zoom * 100)}%
            </button>
            <button
              type="button"
              onClick={() => onZoomStep(1.25)}
              data-tooltip="放大畫布"
              data-tooltip-pos="bottom"
              aria-label="放大畫布"
              className="w-7 h-7 rounded-lg hover:bg-white text-slate-600 hover:text-slate-900 flex items-center justify-center transition"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={onResetView}
              data-tooltip="置中適配視角"
              data-tooltip-pos="bottom"
              aria-label="置中適配視角"
              className="w-7 h-7 rounded-lg hover:bg-white text-blue-600 flex items-center justify-center transition"
            >
              <Maximize2 className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* 精簡畫布角度純圖標群組 */}
          <div className="hidden lg:flex items-center bg-slate-50 border border-slate-200/80 rounded-xl p-0.5 gap-0.5 shrink-0">
            <button
              type="button"
              disabled={angleLocked}
              onClick={() => adjustCanvasAngle(-15)}
              data-tooltip="逆時針旋轉 15°"
              data-tooltip-pos="bottom"
              aria-label="逆時針旋轉 15 度"
              className="w-7 h-7 rounded-lg hover:bg-white text-slate-600 disabled:opacity-35 flex items-center justify-center transition"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              disabled={angleLocked}
              onClick={() => setCanvasAngle(0)}
              data-tooltip="畫布角度歸零"
              data-tooltip-pos="bottom"
              aria-label="畫布角度歸零"
              className="px-1.5 h-7 rounded-lg hover:bg-white text-[11px] font-mono font-semibold text-slate-600 disabled:opacity-40 min-w-[34px] text-center transition"
            >
              {canvasAngle}°
            </button>
            <button
              type="button"
              disabled={angleLocked}
              onClick={() => adjustCanvasAngle(15)}
              data-tooltip="順時針旋轉 15°"
              data-tooltip-pos="bottom"
              aria-label="順時針旋轉 15 度"
              className="w-7 h-7 rounded-lg hover:bg-white text-slate-600 disabled:opacity-35 flex items-center justify-center transition"
            >
              <RotateCw className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={toggleAngleLock}
              data-tooltip={angleLocked ? '已鎖定畫布角度（點擊解鎖）' : '鎖定畫布角度'}
              data-tooltip-pos="bottom"
              aria-label={angleLocked ? '解鎖畫布角度' : '鎖定畫布角度'}
              aria-pressed={angleLocked}
              className={`w-7 h-7 rounded-lg flex items-center justify-center transition ${
                angleLocked
                  ? 'bg-slate-900 text-white'
                  : 'text-slate-500 hover:bg-white hover:text-slate-800'
              }`}
            >
              {angleLocked ? <Lock className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5" />}
            </button>
          </div>
        </>
      )}

      <div className="h-5 w-px bg-slate-200/90 mx-0.5 shrink-0" />

      {/* Undo / Redo / Grid / Snap（純圖標） */}
      {!isOutputMode && (
        <>
          <div className="flex items-center gap-0.5 shrink-0">
            <button
              type="button"
              disabled={past.length === 0}
              onClick={() => {
                if (undo()) showToast('已回上一步');
              }}
              data-tooltip="回上一步 (Ctrl+Z)"
              data-tooltip-pos="bottom"
              aria-label="回上一步"
              className="w-8 h-8 rounded-xl border border-transparent hover:border-slate-200 hover:bg-slate-50 text-slate-700 disabled:opacity-30 flex items-center justify-center transition"
            >
              <Undo2 className="w-4 h-4" />
            </button>
            <button
              type="button"
              disabled={future.length === 0}
              onClick={() => {
                if (redo()) showToast('已復原');
              }}
              data-tooltip="復原 (Ctrl+Y)"
              data-tooltip-pos="bottom"
              aria-label="復原"
              className="w-8 h-8 rounded-xl border border-transparent hover:border-slate-200 hover:bg-slate-50 text-slate-700 disabled:opacity-30 flex items-center justify-center transition"
            >
              <Redo2 className="w-4 h-4" />
            </button>
          </div>

          <GridPopoverMenu />

          <button
            type="button"
            onClick={toggleSnap}
            data-tooltip={snapEnabled ? '節點磁性吸附：開啟' : '節點磁性吸附：關閉'}
            data-tooltip-pos="bottom"
            aria-label="節點磁性吸附"
            aria-pressed={snapEnabled}
            className={`w-8 h-8 rounded-xl border flex items-center justify-center transition shrink-0 ${
              snapEnabled
                ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                : 'border-transparent text-slate-500 hover:border-slate-200 hover:bg-slate-50'
            }`}
          >
            <Magnet className="w-4 h-4" />
          </button>
        </>
      )}

      {/* 右側工具組：材料統計 / 設定 / 匯出 / 清空 */}
      <div className="ml-auto flex items-center gap-1 shrink-0">
        <button
          type="button"
          onClick={openBomModal}
          data-tooltip="材料統計表 (BOM)"
          data-tooltip-pos="bottom"
          aria-label="材料統計表"
          className="w-8 h-8 rounded-xl border border-transparent hover:border-indigo-200 hover:bg-indigo-50 text-indigo-600 flex items-center justify-center transition"
        >
          <FileText className="w-4 h-4" />
        </button>

        <button
          type="button"
          onClick={openSettingsModal}
          data-tooltip="比例與圖庫設定"
          data-tooltip-pos="bottom"
          aria-label="設定"
          className="w-8 h-8 rounded-xl border border-transparent hover:border-slate-200 hover:bg-slate-50 text-slate-600 hover:text-slate-900 flex items-center justify-center transition"
        >
          <Settings className="w-4 h-4" />
        </button>

        {/* 匯出選單（純圖標觸發） */}
        <div className="relative" ref={exportRef}>
          <button
            type="button"
            onClick={() => setExportOpen((o) => !o)}
            data-tooltip="匯出與列印"
            data-tooltip-pos="bottom"
            aria-label="匯出與列印"
            className={`w-8 h-8 rounded-xl flex items-center justify-center transition ${
              exportOpen
                ? 'bg-slate-900 text-white shadow-xs'
                : 'bg-slate-800 text-white hover:bg-slate-700'
            }`}
          >
            <Download className="w-4 h-4" />
          </button>
          {exportOpen && (
            <div className="absolute right-0 mt-1.5 w-48 bg-white/98 backdrop-blur-md border border-slate-200 rounded-xl shadow-xl py-1 z-50">
              <button
                type="button"
                onClick={() => {
                  setExportOpen(false);
                  onExportGiso();
                }}
                className="w-full text-left px-3 py-1.5 text-xs hover:bg-slate-50 text-slate-700"
              >
                下載 .giso 專案檔
              </button>
              <button
                type="button"
                onClick={() => {
                  setExportOpen(false);
                  onExportPng();
                }}
                className="w-full text-left px-3 py-1.5 text-xs hover:bg-slate-50 text-slate-700"
              >
                匯出出圖區 PNG 圖檔
              </button>
              <button
                type="button"
                onClick={() => {
                  setExportOpen(false);
                  onExportSvg();
                }}
                className="w-full text-left px-3 py-1.5 text-xs hover:bg-slate-50 text-slate-700"
              >
                匯出出圖區 SVG 向量檔
              </button>
              <div className="my-1 border-t border-slate-100" />
              <button
                type="button"
                onClick={() => {
                  setExportOpen(false);
                  onPrintPdf();
                }}
                className="w-full text-left px-3 py-1.5 text-xs hover:bg-blue-50 text-blue-700 font-semibold"
              >
                直接列印 / 另存 PDF
              </button>
            </div>
          )}
        </div>

        {!isOutputMode && (
          <button
            type="button"
            onClick={openClearModal}
            data-tooltip={`清空${WORKSPACE_MODE_MAP[workspaceMode].label}`}
            data-tooltip-pos="bottom"
            aria-label={`清空${WORKSPACE_MODE_MAP[workspaceMode].label}`}
            className="w-8 h-8 rounded-xl border border-transparent hover:border-rose-200 hover:bg-rose-50 text-rose-500 hover:text-rose-600 flex items-center justify-center transition"
          >
            <Trash2 className="w-4 h-4" />
          </button>
        )}
      </div>
    </header>
  );
}
