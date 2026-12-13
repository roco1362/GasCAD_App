import {
  Camera,
  Check,
  ChevronDown,
  Download,
  Eye,
  EyeOff,
  FileText,
  Hand,
  Home,
  ImagePlus,
  Layers,
  Lock,
  Magnet,
  Map as MapIcon,
  Maximize,
  Maximize2,
  Minimize,
  Move,
  PanelRightClose,
  PanelRightOpen,
  PenTool,
  Pencil,
  Redo2,
  RotateCcw,
  RotateCw,
  Settings,
  Sparkles,
  Table2,
  Trash2,
  Undo2,
  Unlock,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { WORKSPACE_MODE_MAP } from '../../constants/canvas';
import { getMapInsetMaskSizeCm } from '../../engine/outputComposer';
import { useEditorStore } from '../../store/useEditorStore';
import { useLibraryStore } from '../../store/useLibraryStore';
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
  onOutputImportMap: () => void;
  onOutputClearMap: () => void;
  onOutputToggleMapMask: () => void;
  onImportPhotos?: () => void;
  onToggleFullscreen: () => void;
}

const MODE_BUTTONS: Array<{
  id: WorkspaceMode;
  icon: typeof PenTool;
  triggerClass: string;
  itemIconClass: string;
}> = [
  {
    id: 'DRAW',
    icon: PenTool,
    triggerClass: 'border-blue-200 bg-blue-50 text-blue-600 hover:bg-blue-100',
    itemIconClass: 'bg-blue-50 text-blue-600',
  },
  {
    id: 'STAMP',
    icon: Layers,
    triggerClass: 'border-slate-300 bg-slate-100 text-slate-800 hover:bg-slate-200/80',
    itemIconClass: 'bg-slate-100 text-slate-800',
  },
  {
    id: 'OUTPUT',
    icon: Table2,
    triggerClass: 'border-emerald-600 bg-emerald-600 text-white hover:bg-emerald-700',
    itemIconClass: 'bg-emerald-50 text-emerald-700',
  },
  {
    id: 'PHOTOS',
    icon: Camera,
    triggerClass: 'border-amber-500 bg-amber-500 text-white hover:bg-amber-600',
    itemIconClass: 'bg-amber-50 text-amber-700',
  },
];

export function TopToolbar({
  onReturnToGallery,
  onResetView,
  onZoomStep,
  onExportGiso,
  onExportPng,
  onExportSvg,
  onPrintPdf,
  onOutputImportMap,
  onOutputClearMap,
  onOutputToggleMapMask,
  onImportPhotos,
  onToggleFullscreen,
}: TopToolbarProps) {
  const {
    projectName,
    projectStatus,
    workspaceMode,
    outputConfig,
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
    updateOutputConfig,
    autoFitOutputArtwork,
  } = useEditorStore();

  const customBlocks = useLibraryStore((s) => s.customBlocks);

  const {
    openSettingsModal,
    openBomModal,
    openClearModal,
    showToast,
    outputPanelOpen,
    toggleOutputPanel,
    outputDragTarget,
    setOutputDragTarget,
    outputViewZoom,
    isFullscreen,
  } = useUiStore();

  const [modeMenuOpen, setModeMenuOpen] = useState(false);
  const [modeMenuPos, setModeMenuPos] = useState<{ left: number; top: number }>({ left: 8, top: 48 });
  const modeBtnRef = useRef<HTMLButtonElement>(null);
  const modeMenuRef = useRef<HTMLDivElement>(null);

  const [exportOpen, setExportOpen] = useState(false);
  const [exportPos, setExportPos] = useState<{ left: number; top: number }>({ left: 8, top: 48 });
  const exportBtnRef = useRef<HTMLButtonElement>(null);
  const exportMenuRef = useRef<HTMLDivElement>(null);

  // 右側單列功能軌道橫向滑動陰影提示
  const scrollRailRef = useRef<HTMLDivElement>(null);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);

  const updateScrollHints = useCallback(() => {
    const el = scrollRailRef.current;
    if (!el) return;
    const maxScroll = el.scrollWidth - el.clientWidth;
    setCanScrollLeft(el.scrollLeft > 2);
    setCanScrollRight(maxScroll - el.scrollLeft > 2);
  }, []);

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

  useEffect(() => {
    updateScrollHints();
    const timer = setTimeout(updateScrollHints, 60);
    window.addEventListener('resize', updateScrollHints);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('resize', updateScrollHints);
    };
  }, [workspaceMode, outputConfig.mapPhoto, editingName, updateScrollHints]);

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

  const syncExportPosition = () => {
    const rect = exportBtnRef.current?.getBoundingClientRect();
    if (!rect) return;
    const menuWidth = 192;
    const left = Math.max(8, Math.min(rect.right - menuWidth, window.innerWidth - menuWidth - 8));
    setExportPos({ left, top: rect.bottom + 6 });
  };

  useEffect(() => {
    if (!exportOpen) return;
    syncExportPosition();
    const onDocClick = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        exportBtnRef.current &&
        !exportBtnRef.current.contains(target) &&
        (!exportMenuRef.current || !exportMenuRef.current.contains(target))
      ) {
        setExportOpen(false);
      }
    };
    const onResize = () => syncExportPosition();
    document.addEventListener('mousedown', onDocClick);
    window.addEventListener('resize', onResize);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      window.removeEventListener('resize', onResize);
    };
  }, [exportOpen]);

  const syncModeMenuPosition = () => {
    const rect = modeBtnRef.current?.getBoundingClientRect();
    if (!rect) return;
    const menuWidth = 224;
    const left = Math.max(8, Math.min(rect.left, window.innerWidth - menuWidth - 8));
    setModeMenuPos({ left, top: rect.bottom + 6 });
  };

  useEffect(() => {
    if (!modeMenuOpen) return;
    syncModeMenuPosition();
    const onDocClick = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        modeBtnRef.current &&
        !modeBtnRef.current.contains(target) &&
        (!modeMenuRef.current || !modeMenuRef.current.contains(target))
      ) {
        setModeMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setModeMenuOpen(false);
    };
    const onResize = () => syncModeMenuPosition();
    document.addEventListener('mousedown', onDocClick);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('resize', onResize);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('resize', onResize);
    };
  }, [modeMenuOpen]);

  const isOutputMode = workspaceMode === 'OUTPUT';
  const isPhotosMode = workspaceMode === 'PHOTOS';
  const showMapMask = outputConfig.showMapMask !== false;
  const mapPhoto = outputConfig.mapPhoto || null;
  const mapSizeCm = getMapInsetMaskSizeCm(outputConfig.paperSize);
  const currentModeBtn = MODE_BUTTONS.find((b) => b.id === workspaceMode) || MODE_BUTTONS[0];
  const CurrentModeIcon = currentModeBtn.icon;
  const currentModeMeta = WORKSPACE_MODE_MAP[workspaceMode];

  return (
    <header className="shrink-0 h-11 bg-white/95 backdrop-blur-md border-b border-slate-200/90 px-2 flex items-center gap-1.5 z-30 no-print">
      {/* 左側固定區：返回檔案總覽 + 檔名 + 單一圖區下拉切換（固定於檔名右側，永不捲走） */}
      <div className="shrink-0 flex items-center gap-1.5 min-w-0">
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

        <div className="min-w-0 max-w-[106px] sm:max-w-[196px]">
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
              className="w-28 sm:w-48 px-2 py-1 text-xs font-semibold text-slate-900 bg-white border border-blue-500 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-200"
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
              className="group flex items-center gap-1 w-full px-1.5 py-1 rounded-lg hover:bg-slate-100 text-left transition"
            >
              <span className="text-xs font-semibold text-slate-800 group-hover:text-blue-700 truncate">
                {projectName}
              </span>
              <Pencil className="w-3 h-3 shrink-0 text-slate-400 opacity-0 group-hover:opacity-100 transition" />
            </button>
          )}
        </div>

        {/* 四大工作區下拉式切換：僅顯示目前一區圖標，固定於檔名右側 */}
        <button
          ref={modeBtnRef}
          type="button"
          onClick={() => {
            if (!modeMenuOpen) syncModeMenuPosition();
            setModeMenuOpen((o) => !o);
          }}
          data-tooltip={`${currentModeMeta.label}（點擊切換工作區）`}
          data-tooltip-pos="bottom"
          aria-label={`目前工作區：${currentModeMeta.label}，點擊切換`}
          aria-expanded={modeMenuOpen}
          aria-haspopup="menu"
          className={`h-8 px-2 rounded-xl border flex items-center gap-1 shrink-0 transition shadow-2xs ${currentModeBtn.triggerClass}`}
        >
          <CurrentModeIcon className="w-4 h-4" />
          <ChevronDown
            className={`w-3 h-3 opacity-80 transition-transform ${modeMenuOpen ? 'rotate-180' : ''}`}
          />
        </button>
      </div>

      <div className="h-5 w-px bg-slate-200/90 shrink-0" />

      {/* 右側單列功能軌道：寬螢幕靠右對齊，窄螢幕多餘功能隱藏並以手指橫向滑動展出 */}
      <div className="flex-1 min-w-0 relative flex items-center">
        {canScrollLeft && (
          <div className="pointer-events-none absolute left-0 top-0 bottom-0 w-5 bg-gradient-to-r from-white/95 to-transparent z-10" />
        )}
        {canScrollRight && (
          <div className="pointer-events-none absolute right-0 top-0 bottom-0 w-5 bg-gradient-to-l from-white/95 to-transparent z-10" />
        )}

        <div
          ref={scrollRailRef}
          onScroll={() => {
            updateScrollHints();
            if (exportOpen) setExportOpen(false);
          }}
          onWheel={(e) => {
            const el = scrollRailRef.current;
            if (!el || el.scrollWidth <= el.clientWidth) return;
            if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
              el.scrollLeft += e.deltaY;
            }
          }}
          className="w-full overflow-x-auto toolbar-scroll-rail touch-pan-x"
        >
          <div className="flex items-center gap-1 w-max ml-auto py-0.5 pr-0.5">
            {isPhotosMode ? (
              <>
                {/* 相片存留區精簡頂部按鈕 */}
                {onImportPhotos && (
                  <button
                    type="button"
                    onClick={onImportPhotos}
                    data-tooltip="批次匯入現場相片（自動壓縮）"
                    data-tooltip-pos="bottom"
                    aria-label="批次匯入現場相片"
                    className="h-8 px-2.5 rounded-xl border border-amber-500 bg-amber-500 hover:bg-amber-600 text-white flex items-center gap-1.5 text-xs font-semibold transition shrink-0 shadow-xs"
                  >
                    <ImagePlus className="w-4 h-4" />
                    <span className="hidden sm:inline">匯入相片</span>
                  </button>
                )}

                <button
                  ref={exportBtnRef}
                  type="button"
                  onClick={() => {
                    if (!exportOpen) syncExportPosition();
                    setExportOpen((o) => !o);
                  }}
                  data-tooltip="匯出專案 (.giso) 與列印"
                  data-tooltip-pos="bottom"
                  aria-label="匯出與列印"
                  className={`w-8 h-8 rounded-xl flex items-center justify-center transition shrink-0 ${
                    exportOpen
                      ? 'bg-slate-900 text-white shadow-xs'
                      : 'bg-slate-800 text-white hover:bg-slate-700'
                  }`}
                >
                  <Download className="w-4 h-4" />
                </button>

                <button
                  type="button"
                  onClick={onToggleFullscreen}
                  data-tooltip={isFullscreen ? '退出全螢幕模式 (Esc)' : '全螢幕檢視模式 (Esc 退出)'}
                  data-tooltip-pos="bottom"
                  aria-label={isFullscreen ? '退出全螢幕模式' : '切換全螢幕檢視模式'}
                  aria-pressed={isFullscreen}
                  className={`w-8 h-8 rounded-xl border flex items-center justify-center transition shrink-0 ${
                    isFullscreen
                      ? 'border-blue-600 bg-blue-600 text-white shadow-xs'
                      : 'border-transparent text-slate-600 hover:border-blue-200 hover:bg-blue-50 hover:text-blue-700'
                  }`}
                >
                  {isFullscreen ? (
                    <Minimize className="w-4 h-4" />
                  ) : (
                    <Maximize className="w-4 h-4" />
                  )}
                </button>

                <button
                  type="button"
                  onClick={openSettingsModal}
                  data-tooltip="比例與圖庫設定"
                  data-tooltip-pos="bottom"
                  aria-label="設定"
                  className="w-8 h-8 rounded-xl border border-transparent hover:border-slate-200 hover:bg-slate-50 text-slate-600 hover:text-slate-900 flex items-center justify-center transition shrink-0"
                >
                  <Settings className="w-4 h-4" />
                </button>
              </>
            ) : isOutputMode ? (
              <>
                {/* 出圖區核心功能（全部整合至單一功能列） */}
                <button
                  type="button"
                  onClick={toggleOutputPanel}
                  data-tooltip={outputPanelOpen ? '隱藏表格功能區 (Esc)' : '展開表格功能區'}
                  data-tooltip-pos="bottom"
                  aria-label={outputPanelOpen ? '隱藏表格功能區' : '展開表格功能區'}
                  aria-expanded={outputPanelOpen}
                  className={`w-8 h-8 rounded-xl border flex items-center justify-center transition shrink-0 ${
                    outputPanelOpen
                      ? 'border-emerald-600 bg-emerald-600 text-white hover:bg-emerald-700 shadow-xs'
                      : 'border-emerald-300 bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                  }`}
                >
                  {outputPanelOpen ? (
                    <PanelRightClose className="w-4 h-4" />
                  ) : (
                    <PanelRightOpen className="w-4 h-4" />
                  )}
                </button>

                <button
                  ref={exportBtnRef}
                  type="button"
                  onClick={() => {
                    if (!exportOpen) syncExportPosition();
                    setExportOpen((o) => !o);
                  }}
                  data-tooltip="匯出與列印"
                  data-tooltip-pos="bottom"
                  aria-label="匯出與列印"
                  className={`w-8 h-8 rounded-xl flex items-center justify-center transition shrink-0 ${
                    exportOpen
                      ? 'bg-slate-900 text-white shadow-xs'
                      : 'bg-slate-800 text-white hover:bg-slate-700'
                  }`}
                >
                  <Download className="w-4 h-4" />
                </button>

                <button
                  type="button"
                  onClick={onToggleFullscreen}
                  data-tooltip={isFullscreen ? '退出全螢幕模式 (Esc)' : '全螢幕作業模式 (Esc 退出)'}
                  data-tooltip-pos="bottom"
                  aria-label={isFullscreen ? '退出全螢幕模式' : '切換全螢幕作業模式'}
                  aria-pressed={isFullscreen}
                  className={`w-8 h-8 rounded-xl border flex items-center justify-center transition shrink-0 ${
                    isFullscreen
                      ? 'border-blue-600 bg-blue-600 text-white shadow-xs'
                      : 'border-transparent text-slate-600 hover:border-blue-200 hover:bg-blue-50 hover:text-blue-700'
                  }`}
                >
                  {isFullscreen ? (
                    <Minimize className="w-4 h-4" />
                  ) : (
                    <Maximize className="w-4 h-4" />
                  )}
                </button>

                <div className="h-5 w-px bg-slate-200/90 mx-0.5 shrink-0" />

                {/* 顯示／隱藏與匯入左上角地圖相片小遮罩 */}
                <button
                  type="button"
                  onClick={onOutputToggleMapMask}
                  data-tooltip={
                    showMapMask
                      ? `隱藏地圖小遮罩（${mapSizeCm}×${mapSizeCm}cm）`
                      : `顯示地圖小遮罩（${mapSizeCm}×${mapSizeCm}cm）`
                  }
                  data-tooltip-pos="bottom"
                  aria-label={showMapMask ? '隱藏地圖小遮罩' : '顯示地圖小遮罩'}
                  aria-pressed={showMapMask}
                  className={`w-8 h-8 rounded-xl border flex items-center justify-center transition shrink-0 ${
                    showMapMask
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                      : 'border-transparent text-slate-400 hover:border-slate-200 hover:bg-slate-50 hover:text-slate-600'
                  }`}
                >
                  <MapIcon className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={onOutputImportMap}
                  data-tooltip={
                    mapPhoto
                      ? `更換地圖相片（${mapSizeCm}×${mapSizeCm}cm，PNG / JPEG）`
                      : `匯入地圖相片（${mapSizeCm}×${mapSizeCm}cm，PNG / JPEG）`
                  }
                  data-tooltip-pos="bottom"
                  aria-label="匯入地圖相片"
                  className={`w-8 h-8 rounded-xl border flex items-center justify-center transition shrink-0 ${
                    mapPhoto
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                      : 'border-transparent text-slate-600 hover:border-emerald-200 hover:bg-emerald-50 hover:text-emerald-700'
                  }`}
                >
                  <ImagePlus className="w-4 h-4" />
                </button>
                {mapPhoto && (
                  <button
                    type="button"
                    onClick={onOutputClearMap}
                    data-tooltip="移除地圖相片"
                    data-tooltip-pos="bottom"
                    aria-label="移除地圖相片"
                    className="w-7 h-8 rounded-xl border border-transparent hover:border-rose-200 hover:bg-rose-50 text-slate-400 hover:text-rose-600 flex items-center justify-center transition shrink-0"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}

                <div className="h-5 w-px bg-slate-200/90 mx-0.5 shrink-0" />

                {/* 拖曳模式切換：對位作品 vs 平移預覽視角 */}
                <div className="flex items-center bg-slate-100 border border-slate-200/80 rounded-xl p-0.5 gap-0.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => setOutputDragTarget('artwork')}
                    data-tooltip="拖曳移動貼圖作品對位"
                    data-tooltip-pos="bottom"
                    aria-label="拖曳移動貼圖作品對位"
                    aria-pressed={outputDragTarget === 'artwork'}
                    className={`w-7 h-7 rounded-lg flex items-center justify-center transition ${
                      outputDragTarget === 'artwork'
                        ? 'bg-white text-blue-600 shadow-2xs'
                        : 'text-slate-500 hover:text-slate-800'
                    }`}
                  >
                    <Move className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setOutputDragTarget('view')}
                    data-tooltip="拖曳平移預覽視角"
                    data-tooltip-pos="bottom"
                    aria-label="拖曳平移預覽視角"
                    aria-pressed={outputDragTarget === 'view'}
                    className={`w-7 h-7 rounded-lg flex items-center justify-center transition ${
                      outputDragTarget === 'view'
                        ? 'bg-white text-blue-600 shadow-2xs'
                        : 'text-slate-500 hover:text-slate-800'
                    }`}
                  >
                    <Hand className="w-3.5 h-3.5" />
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    autoFitOutputArtwork(customBlocks);
                    showToast('已自動將貼圖作品置中適配表格遮罩視窗');
                  }}
                  data-tooltip="自動置中適配表格視窗"
                  data-tooltip-pos="bottom"
                  aria-label="自動適配"
                  className="w-8 h-8 rounded-xl border border-transparent hover:border-blue-200 hover:bg-blue-50 text-blue-600 flex items-center justify-center transition shrink-0"
                >
                  <Sparkles className="w-4 h-4" />
                </button>

                <button
                  type="button"
                  onClick={() =>
                    updateOutputConfig({ showOverflowGhost: !outputConfig.showOverflowGhost })
                  }
                  data-tooltip={
                    outputConfig.showOverflowGhost
                      ? '裁切外半透明透視：開啟'
                      : '裁切外半透明透視：關閉'
                  }
                  data-tooltip-pos="bottom"
                  aria-label="切換裁切外半透明透視"
                  aria-pressed={Boolean(outputConfig.showOverflowGhost)}
                  className={`w-8 h-8 rounded-xl border flex items-center justify-center transition shrink-0 ${
                    outputConfig.showOverflowGhost
                      ? 'border-blue-200 bg-blue-50 text-blue-600'
                      : 'border-transparent text-slate-500 hover:border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  {outputConfig.showOverflowGhost ? (
                    <Eye className="w-4 h-4" />
                  ) : (
                    <EyeOff className="w-4 h-4" />
                  )}
                </button>

                {/* 預覽紙張縮放控制 */}
                <div className="flex items-center gap-0.5 bg-slate-50 border border-slate-200/80 rounded-xl p-0.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => onZoomStep(0.85)}
                    data-tooltip="縮小預覽"
                    data-tooltip-pos="bottom"
                    aria-label="縮小預覽"
                    className="w-7 h-7 rounded-lg hover:bg-white text-slate-600 flex items-center justify-center transition"
                  >
                    <ZoomOut className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={onResetView}
                    data-tooltip="紙張適配視窗"
                    data-tooltip-pos="bottom"
                    aria-label="紙張適配視窗"
                    className="px-1.5 h-7 rounded-lg hover:bg-white font-mono text-[11px] font-semibold text-slate-700 min-w-[40px] text-center transition"
                  >
                    {Math.round(outputViewZoom * 100)}%
                  </button>
                  <button
                    type="button"
                    onClick={() => onZoomStep(1.18)}
                    data-tooltip="放大預覽"
                    data-tooltip-pos="bottom"
                    aria-label="放大預覽"
                    className="w-7 h-7 rounded-lg hover:bg-white text-slate-600 flex items-center justify-center transition"
                  >
                    <ZoomIn className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={onResetView}
                    data-tooltip="重置紙張檢視"
                    data-tooltip-pos="bottom"
                    aria-label="重置紙張檢視"
                    className="w-7 h-7 rounded-lg hover:bg-white text-slate-600 flex items-center justify-center transition"
                  >
                    <Maximize2 className="w-3.5 h-3.5" />
                  </button>
                </div>

                <div className="h-5 w-px bg-slate-200/90 mx-0.5 shrink-0" />

                <button
                  type="button"
                  onClick={openBomModal}
                  data-tooltip="材料統計表 (BOM)"
                  data-tooltip-pos="bottom"
                  aria-label="材料統計表"
                  className="w-8 h-8 rounded-xl border border-transparent hover:border-indigo-200 hover:bg-indigo-50 text-indigo-600 flex items-center justify-center transition shrink-0"
                >
                  <FileText className="w-4 h-4" />
                </button>

                <button
                  type="button"
                  onClick={openSettingsModal}
                  data-tooltip="比例與圖庫設定"
                  data-tooltip-pos="bottom"
                  aria-label="設定"
                  className="w-8 h-8 rounded-xl border border-transparent hover:border-slate-200 hover:bg-slate-50 text-slate-600 hover:text-slate-900 flex items-center justify-center transition shrink-0"
                >
                  <Settings className="w-4 h-4" />
                </button>
              </>
            ) : (
              <>
                {/* 繪圖區／貼圖區：Undo / Redo / Grid / Snap */}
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

                <button
                  type="button"
                  onClick={onToggleFullscreen}
                  data-tooltip={isFullscreen ? '退出全螢幕模式 (Esc)' : '全螢幕繪圖模式 (Esc 退出)'}
                  data-tooltip-pos="bottom"
                  aria-label={isFullscreen ? '退出全螢幕模式' : '切換全螢幕繪圖模式'}
                  aria-pressed={isFullscreen}
                  className={`w-8 h-8 rounded-xl border flex items-center justify-center transition shrink-0 ${
                    isFullscreen
                      ? 'border-blue-600 bg-blue-600 text-white shadow-xs'
                      : 'border-transparent text-slate-600 hover:border-blue-200 hover:bg-blue-50 hover:text-blue-700'
                  }`}
                >
                  {isFullscreen ? (
                    <Minimize className="w-4 h-4" />
                  ) : (
                    <Maximize className="w-4 h-4" />
                  )}
                </button>

                <div className="h-5 w-px bg-slate-200/90 mx-0.5 shrink-0" />

                {/* 畫布縮放控制 */}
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

                {/* 畫布角度純圖標群組（窄螢幕亦可手指滑出使用） */}
                <div className="flex items-center bg-slate-50 border border-slate-200/80 rounded-xl p-0.5 gap-0.5 shrink-0">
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
                    {angleLocked ? (
                      <Lock className="w-3.5 h-3.5" />
                    ) : (
                      <Unlock className="w-3.5 h-3.5" />
                    )}
                  </button>
                </div>

                <div className="h-5 w-px bg-slate-200/90 mx-0.5 shrink-0" />

                {/* 設定 / 匯出 / 清空（BOM 僅於出圖區統計顯示） */}
                <button
                  type="button"
                  onClick={openSettingsModal}
                  data-tooltip="比例與圖庫設定"
                  data-tooltip-pos="bottom"
                  aria-label="設定"
                  className="w-8 h-8 rounded-xl border border-transparent hover:border-slate-200 hover:bg-slate-50 text-slate-600 hover:text-slate-900 flex items-center justify-center transition shrink-0"
                >
                  <Settings className="w-4 h-4" />
                </button>

                <button
                  ref={exportBtnRef}
                  type="button"
                  onClick={() => {
                    if (!exportOpen) syncExportPosition();
                    setExportOpen((o) => !o);
                  }}
                  data-tooltip="匯出與列印"
                  data-tooltip-pos="bottom"
                  aria-label="匯出與列印"
                  className={`w-8 h-8 rounded-xl flex items-center justify-center transition shrink-0 ${
                    exportOpen
                      ? 'bg-slate-900 text-white shadow-xs'
                      : 'bg-slate-800 text-white hover:bg-slate-700'
                  }`}
                >
                  <Download className="w-4 h-4" />
                </button>

                <button
                  type="button"
                  onClick={openClearModal}
                  data-tooltip={`清空${WORKSPACE_MODE_MAP[workspaceMode].label}`}
                  data-tooltip-pos="bottom"
                  aria-label={`清空${WORKSPACE_MODE_MAP[workspaceMode].label}`}
                  className="w-8 h-8 rounded-xl border border-transparent hover:border-rose-200 hover:bg-rose-50 text-rose-500 hover:text-rose-600 flex items-center justify-center transition shrink-0"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </>
            )}
          </div>
        </div>
      </div>

      {/* 匯出選單（以 Portal 浮動定位，避免被橫向滑動列裁切） */}
      {exportOpen &&
        createPortal(
          <div
            ref={exportMenuRef}
            style={{ left: exportPos.left, top: exportPos.top }}
            className="fixed w-48 bg-white/98 backdrop-blur-md border border-slate-200 rounded-xl shadow-xl py-1 z-50"
          >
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
          </div>,
          document.body
        )}

      {/* 四大工作區下拉切換選單（以 Portal 固定定位） */}
      {modeMenuOpen &&
        createPortal(
          <div
            ref={modeMenuRef}
            role="menu"
            style={{ left: modeMenuPos.left, top: modeMenuPos.top }}
            className="fixed w-56 bg-white/98 backdrop-blur-md border border-slate-200 rounded-2xl shadow-xl p-1.5 z-50 space-y-0.5"
          >
            {MODE_BUTTONS.map(({ id, icon: Icon, itemIconClass }) => {
              const active = workspaceMode === id;
              const meta = WORKSPACE_MODE_MAP[id];
              return (
                <button
                  key={id}
                  type="button"
                  role="menuitemradio"
                  aria-checked={active}
                  onClick={() => {
                    setModeMenuOpen(false);
                    if (workspaceMode !== id) {
                      setWorkspaceMode(id);
                      showToast(`${meta.label} · ${meta.desc}`);
                    }
                  }}
                  className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-left transition ${
                    active ? 'bg-slate-100/90' : 'hover:bg-slate-50'
                  }`}
                >
                  <span
                    className={`w-7 h-7 rounded-lg shrink-0 flex items-center justify-center ${itemIconClass}`}
                  >
                    <Icon className="w-4 h-4" />
                  </span>
                  <span className="flex-1 min-w-0">
                    <span className="block text-xs font-bold text-slate-800 leading-tight">
                      {meta.label}
                    </span>
                    <span className="block text-[10.5px] text-slate-500 truncate mt-0.5">
                      {meta.desc}
                    </span>
                  </span>
                  {active && <Check className="w-3.5 h-3.5 shrink-0 text-emerald-600" />}
                </button>
              );
            })}
          </div>,
          document.body
        )}
    </header>
  );
}
