import {
  Download,
  FileText,
  Home,
  Lock,
  Magnet,
  Maximize2,
  Pencil,
  Redo2,
  RotateCcw,
  RotateCw,
  Settings,
  Trash2,
  Undo2,
  Unlock,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { WORKSPACE_MODE_MAP } from '../../constants/canvas';
import { getScaleCompactLabel } from '../../engine/scale';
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
    scaleCm,
    scaleM,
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

  const scaleSubtitle = getScaleCompactLabel({ scaleCm, scaleM });
  const isOutputMode = workspaceMode === 'OUTPUT';
  const modeSelectStyle =
    workspaceMode === 'DRAW'
      ? 'border-blue-400 bg-white text-slate-800 focus:border-blue-500'
      : workspaceMode === 'STAMP'
        ? 'border-slate-400 bg-slate-100 text-slate-800 focus:border-blue-500'
        : 'border-emerald-500 bg-emerald-50 text-emerald-800 focus:border-emerald-600';

  return (
    <header className="shrink-0 bg-white border-b border-slate-200 px-2 py-1.5 flex flex-wrap items-center gap-1.5 z-30 shadow-xs no-print">
      {/* 返回專案牆 */}
      <button
        type="button"
        onClick={onReturnToGallery}
        title="返回已儲存檔案預覽牆（自動保存目前進度）"
        className="px-2 py-1 text-xs font-bold rounded-lg bg-slate-800 text-white hover:bg-slate-700 flex items-center gap-1 transition"
      >
        <Home className="w-3.5 h-3.5" />
        <span className="hidden sm:inline">檔案總覽</span>
      </button>

      {/* 品牌與常駐檔名（點擊可直接原地改名並自動儲存） */}
      <div className="flex items-center gap-1.5 mr-0.5 min-w-0">
        <div className="w-6 h-6 shrink-0 rounded-md bg-red-600 text-white font-bold text-[11px] flex items-center justify-center">
          瓦
        </div>
        <div className="leading-tight min-w-0">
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
              className="w-40 sm:w-56 px-1.5 py-0.5 text-xs font-bold text-slate-900 bg-white border border-blue-500 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-200"
            />
          ) : (
            <button
              type="button"
              onClick={() => {
                setDraftName(projectName);
                setEditingName(true);
              }}
              title="點擊直接修改檔名（自動儲存）"
              className="group flex items-center gap-1 max-w-[160px] sm:max-w-[230px] px-1.5 py-0.5 -ml-1 rounded-md hover:bg-slate-100 text-left transition"
            >
              <span className="text-xs font-bold text-slate-800 group-hover:text-blue-700 truncate">
                {projectName}
              </span>
              <Pencil className="w-3 h-3 shrink-0 text-slate-400 opacity-60 group-hover:opacity-100 group-hover:text-blue-600" />
            </button>
          )}
          <div className="text-[10px] text-slate-400 hidden md:block pl-0.5">
            {scaleSubtitle} · {WORKSPACE_MODE_MAP[workspaceMode].label}
          </div>
        </div>
      </div>

      <div className="h-5 w-px bg-slate-200" />

      {/* 三大工作區切換：繪圖區（白底）／貼圖區（淺灰底）／出圖區（表格遮罩功能區） */}
      <select
        value={workspaceMode}
        onChange={(e) => {
          const next = e.target.value as WorkspaceMode;
          setWorkspaceMode(next);
          showToast(`已切換至「${WORKSPACE_MODE_MAP[next].label}」— ${WORKSPACE_MODE_MAP[next].desc}`);
        }}
        title={WORKSPACE_MODE_MAP[workspaceMode].desc}
        aria-label="切換工作區"
        className={`px-2 py-1 text-xs font-bold rounded-lg border focus:outline-none transition ${modeSelectStyle}`}
      >
        <option value="DRAW">繪圖區</option>
        <option value="STAMP">貼圖區</option>
        <option value="OUTPUT">出圖區</option>
      </select>

      {/* 無限縮放與一鍵恢復視角（繪圖區／貼圖區） */}
      {!isOutputMode && (
        <>
          <div className="flex items-center gap-0.5 bg-slate-50 border border-slate-200 rounded-lg p-0.5">
            <button
              type="button"
              onClick={() => onZoomStep(0.8)}
              title="縮小"
              className="w-6 h-6 text-xs font-bold rounded hover:bg-white text-slate-700"
            >
              −
            </button>
            <span className="px-1 text-[11px] font-mono font-semibold text-slate-700 min-w-[44px] text-center">
              {Math.round(zoom * 100)}%
            </span>
            <button
              type="button"
              onClick={() => onZoomStep(1.25)}
              title="放大"
              className="w-6 h-6 text-xs font-bold rounded hover:bg-white text-slate-700"
            >
              ＋
            </button>
          </div>

          <button
            type="button"
            onClick={onResetView}
            title="一鍵恢復最適視角 (0 / Home)"
            className="px-2 py-1 text-xs font-semibold rounded-lg border border-blue-200 bg-blue-50 text-blue-700 hover:bg-blue-100 flex items-center gap-1 transition"
          >
            <Maximize2 className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">恢復視角</span>
          </button>

          {/* 畫布角度調整與鎖定 */}
          <div className="hidden lg:flex items-center gap-1 bg-slate-50 border border-slate-200 rounded-lg px-1.5 py-0.5">
            <button
              type="button"
              disabled={angleLocked}
              onClick={() => adjustCanvasAngle(-15)}
              title="逆時針 15°"
              className="w-5 h-5 flex items-center justify-center rounded hover:bg-white text-slate-700 disabled:opacity-40"
            >
              <RotateCcw className="w-3 h-3" />
            </button>
            <input
              type="range"
              min={-180}
              max={180}
              step={1}
              value={canvasAngle}
              disabled={angleLocked}
              onChange={(e) => setCanvasAngle(Number(e.target.value))}
              className="w-14 accent-blue-600 cursor-pointer disabled:opacity-40"
            />
            <input
              type="number"
              min={-180}
              max={180}
              step={1}
              value={canvasAngle}
              disabled={angleLocked}
              onChange={(e) => setCanvasAngle(Number(e.target.value) || 0)}
              className="w-11 px-1 py-0.5 text-[11px] font-mono text-center border border-slate-200 rounded bg-white disabled:bg-slate-100"
            />
            <button
              type="button"
              disabled={angleLocked}
              onClick={() => adjustCanvasAngle(15)}
              title="順時針 15°"
              className="w-5 h-5 flex items-center justify-center rounded hover:bg-white text-slate-700 disabled:opacity-40"
            >
              <RotateCw className="w-3 h-3" />
            </button>
            <button
              type="button"
              disabled={angleLocked}
              onClick={() => setCanvasAngle(0)}
              title="角度歸零"
              className="px-1 py-0.5 text-[10px] font-semibold rounded hover:bg-white text-slate-600 disabled:opacity-40"
            >
              0°
            </button>
            <button
              type="button"
              onClick={toggleAngleLock}
              title="鎖定 / 解鎖畫布角度"
              className={`px-1.5 py-0.5 text-[11px] font-semibold rounded border flex items-center gap-0.5 transition ${
                angleLocked
                  ? 'border-slate-900 bg-slate-900 text-white'
                  : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-100'
              }`}
            >
              {angleLocked ? <Lock className="w-3 h-3" /> : <Unlock className="w-3 h-3" />}
              <span>{angleLocked ? '已鎖' : '未鎖'}</span>
            </button>
          </div>
        </>
      )}

      <div className="h-5 w-px bg-slate-200" />

      {/* Undo / Redo / Grid / Snap（僅繪圖區與貼圖區顯示） */}
      {!isOutputMode && (
        <>
          <div className="flex items-center gap-0.5">
            <button
              type="button"
              disabled={past.length === 0}
              onClick={() => {
                if (undo()) showToast('已回上一步 (Undo)');
              }}
              title="回上一步 (Ctrl+Z / 畫布左鍵快點2下)"
              className="px-2 py-1 text-xs font-medium rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-40 flex items-center gap-1"
            >
              <Undo2 className="w-3.5 h-3.5" />
              <span className="hidden xl:inline">回上一步</span>
            </button>
            <button
              type="button"
              disabled={future.length === 0}
              onClick={() => {
                if (redo()) showToast('已復原 (Redo)');
              }}
              title="復原 (Ctrl+Y / 畫布左鍵快點3下)"
              className="px-2 py-1 text-xs font-medium rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-40 flex items-center gap-1"
            >
              <Redo2 className="w-3.5 h-3.5" />
              <span className="hidden xl:inline">復原</span>
            </button>
          </div>

          <GridPopoverMenu />

          <button
            type="button"
            onClick={toggleSnap}
            title="開啟 / 關閉節點磁性吸附"
            className={`px-2 py-1 text-xs font-medium rounded-lg border flex items-center gap-1 transition ${
              snapEnabled
                ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                : 'border-slate-200 bg-white text-slate-500 hover:bg-slate-50'
            }`}
          >
            <Magnet className="w-3.5 h-3.5" />
            <span className="hidden xl:inline">吸附</span>
          </button>
        </>
      )}

      <button
        type="button"
        onClick={openBomModal}
        title="檢視材料統計表 (BOM)"
        className="px-2 py-1 text-xs font-medium rounded-lg border border-indigo-200 bg-indigo-50 text-indigo-700 hover:bg-indigo-100 flex items-center gap-1 transition"
      >
        <FileText className="w-3.5 h-3.5" />
        <span>材料統計</span>
      </button>

      {/* 設定（已採用全自動即時儲存，無需手動儲存/另存鍵） */}
      <button
        type="button"
        onClick={openSettingsModal}
        title="設定畫布比例與永久圖庫"
        className="px-2 py-1 text-xs font-medium rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 flex items-center gap-1"
      >
        <Settings className="w-3.5 h-3.5" />
        <span className="hidden md:inline">設定</span>
      </button>

      {/* 匯出選單（以出圖區表格遮罩成果為主） */}
      <div className="relative" ref={exportRef}>
        <button
          type="button"
          onClick={() => setExportOpen((o) => !o)}
          className="px-2.5 py-1 text-xs font-semibold rounded-lg bg-slate-800 text-white hover:bg-slate-700 flex items-center gap-1 transition"
        >
          <Download className="w-3.5 h-3.5" />
          <span>匯出 ▾</span>
        </button>
        {exportOpen && (
          <div className="absolute right-0 mt-1 w-48 bg-white border border-slate-200 rounded-xl shadow-xl py-1 z-50">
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
          title={`清空${WORKSPACE_MODE_MAP[workspaceMode].label}畫布`}
          className="px-2 py-1 text-xs font-medium rounded-lg border border-rose-200 bg-rose-50 text-rose-600 hover:bg-rose-100 ml-auto flex items-center gap-1 transition"
        >
          <Trash2 className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">清空</span>
        </button>
      )}
    </header>
  );
}
