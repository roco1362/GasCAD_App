import {
  Check,
  ChevronDown,
  ClipboardList,
  Download,
  Eye,
  EyeOff,
  FileText,
  Hand,
  ImagePlus,
  Lock,
  Magnet,
  Map as MapIcon,
  Maximize,
  Maximize2,
  Minimize,
  Move,
  PanelRightClose,
  PanelRightOpen,
  Redo2,
  RotateCcw,
  RotateCw,
  Settings,
  Sparkles,
  Trash2,
  Undo2,
  Unlock,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState, type ComponentType } from 'react';
import { createPortal } from 'react-dom';
import { WORKSPACE_MODE_MAP } from '../../constants/canvas';
import { getMapInsetMaskSizeCm } from '../../engine/outputComposer';
import { useEditorStore } from '../../store/useEditorStore';
import { useLibraryStore } from '../../store/useLibraryStore';
import { useUiStore } from '../../store/useUiStore';
import type { WorkspaceMode } from '../../types/project';
import { BrandLogo } from '../common/BrandLogo';
import { GridPopoverMenu } from './GridPopoverMenu';
import {
  BomWorkspaceIcon,
  DrawWorkspaceIcon,
  OutputWorkspaceIcon,
  PhotosWorkspaceIcon,
  StampWorkspaceIcon,
} from './WorkspaceModeIcons';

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

type WorkspaceSwitcherId = WorkspaceMode | 'BOM';

interface WorkspaceSwitcherItem {
  id: WorkspaceSwitcherId;
  label: string;
  desc: string;
  icon: ComponentType<{ className?: string; active?: boolean }>;
}

const WORKSPACE_SWITCHER_ITEMS: WorkspaceSwitcherItem[] = [
  {
    id: 'DRAW',
    label: WORKSPACE_MODE_MAP.DRAW.label,
    desc: WORKSPACE_MODE_MAP.DRAW.desc,
    icon: DrawWorkspaceIcon,
  },
  {
    id: 'STAMP',
    label: WORKSPACE_MODE_MAP.STAMP.label,
    desc: WORKSPACE_MODE_MAP.STAMP.desc,
    icon: StampWorkspaceIcon,
  },
  {
    id: 'OUTPUT',
    label: WORKSPACE_MODE_MAP.OUTPUT.label,
    desc: WORKSPACE_MODE_MAP.OUTPUT.desc,
    icon: OutputWorkspaceIcon,
  },
  {
    id: 'BOM',
    label: '材料表',
    desc: '新設 6 屬性彙總與 Excel 匯出',
    icon: BomWorkspaceIcon,
  },
  {
    id: 'PHOTOS',
    label: WORKSPACE_MODE_MAP.PHOTOS.label,
    desc: WORKSPACE_MODE_MAP.PHOTOS.desc,
    icon: PhotosWorkspaceIcon,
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
    workspaceMode,
    outputConfig,
    zoom,
    canvasAngle,
    angleLocked,
    snapEnabled,
    past,
    future,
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
    openCaseInfoModal,
    bomModalOpen,
    openBomModal,
    closeBomModal,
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
  const [modeMenuPos, setModeMenuPos] = useState<{ left: number; top: number; width: number }>({
    left: 12,
    top: 52,
    width: 304,
  });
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

  useEffect(() => {
    updateScrollHints();
    const timer = setTimeout(updateScrollHints, 60);
    window.addEventListener('resize', updateScrollHints);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('resize', updateScrollHints);
    };
  }, [workspaceMode, outputConfig.mapPhoto, projectName, updateScrollHints]);

  const syncExportPosition = () => {
    const rect = exportBtnRef.current?.getBoundingClientRect();
    if (!rect) return;
    const menuWidth = 208;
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
    const margin = 12;
    const menuWidth = Math.min(340, window.innerWidth - margin * 2);
    const centeredLeft = rect.left + rect.width / 2 - menuWidth / 2;
    const left = Math.max(margin, Math.min(centeredLeft, window.innerWidth - menuWidth - margin));
    setModeMenuPos({ left: Math.round(left), top: Math.round(rect.bottom + 8), width: menuWidth });
  };

  useEffect(() => {
    if (!modeMenuOpen) return;
    syncModeMenuPosition();
    const onOutsidePointer = (e: PointerEvent) => {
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
    document.addEventListener('pointerdown', onOutsidePointer);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('resize', onResize);
    return () => {
      document.removeEventListener('pointerdown', onOutsidePointer);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('resize', onResize);
    };
  }, [modeMenuOpen]);

  const isOutputMode = workspaceMode === 'OUTPUT';
  const isPhotosMode = workspaceMode === 'PHOTOS';
  const showMapMask = outputConfig.showMapMask !== false;
  const mapPhoto = outputConfig.mapPhoto || null;
  const mapSizeCm = getMapInsetMaskSizeCm(outputConfig.paperSize);
  const activeSwitcherId: WorkspaceSwitcherId = bomModalOpen ? 'BOM' : workspaceMode;
  const currentSwitcherItem =
    WORKSPACE_SWITCHER_ITEMS.find((item) => item.id === activeSwitcherId) ||
    WORKSPACE_SWITCHER_ITEMS[0];
  const CurrentModeIcon = currentSwitcherItem.icon;

  // 桌機／平板 1.5 倍放大、手機窄螢幕自適應之共用工具鈕尺寸樣式
  const btnStdSize = 'w-9 h-9 md:w-12 md:h-12 rounded-xl';
  const iconStdSize = 'w-[18px] h-[18px] md:w-6 md:h-6';
  const btnGrpSize = 'w-8 h-8 md:w-10 md:h-10 rounded-lg';
  const iconGrpSize = 'w-4 h-4 md:w-5 md:h-5';
  const dividerCls = 'h-6 md:h-7 w-px bg-slate-200/90 mx-0.5 md:mx-1 shrink-0';

  return (
    <header className="shrink-0 h-14 md:h-[72px] bg-white/95 backdrop-blur-md border-b border-slate-200/90 px-2.5 sm:px-3.5 md:px-4 flex md:grid md:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2 md:gap-3 z-30 no-print">
      {/* 左側固定區：返回專案總覽 LOGO + 檔名（桌機 1.5 倍寬度與字級） */}
      <div className="flex items-center gap-1.5 md:gap-2.5 min-w-0 shrink md:shrink-0">
        <button
          type="button"
          onClick={onReturnToGallery}
          data-tooltip="返回專案總覽"
          data-tooltip-pos="bottom"
          aria-label="返回專案總覽"
          className="w-9 h-9 md:w-12 md:h-12 shrink-0 rounded-full hover:scale-105 active:scale-95 flex items-center justify-center transition"
        >
          <BrandLogo size={null} className="w-9 h-9 md:w-12 md:h-12" alt="專案總覽" />
        </button>

        <div className="min-w-0 max-w-[118px] sm:max-w-[228px] md:max-w-[330px] lg:max-w-[360px]">
          <button
            type="button"
            onClick={openCaseInfoModal}
            data-tooltip="點擊編輯案件基本資料與檔名"
            data-tooltip-pos="bottom"
            aria-label={`案件基本資料：${projectName}`}
            className="group flex items-center gap-1.5 md:gap-2 w-full px-1.5 sm:px-2 md:px-2.5 py-1.5 rounded-xl hover:bg-blue-50/80 border border-transparent hover:border-blue-200 text-left transition"
          >
            <ClipboardList className="w-4 h-4 md:w-5 md:h-5 shrink-0 text-blue-600/80 group-hover:text-blue-700 transition hidden sm:block" />
            <span className="text-[13.5px] sm:text-[15px] md:text-[18px] font-semibold text-slate-800 group-hover:text-blue-700 truncate">
              {projectName}
            </span>
          </button>
        </div>
      </div>

      {/* 中央固定區：置中工作區下拉切換膠囊按鈕（桌機 1.5 倍放大） */}
      <div className="shrink-0 flex items-center justify-center">
        <button
          ref={modeBtnRef}
          type="button"
          onClick={() => {
            if (!modeMenuOpen) syncModeMenuPosition();
            setModeMenuOpen((o) => !o);
          }}
          data-tooltip={`${currentSwitcherItem.label}（點擊切換工作區）`}
          data-tooltip-pos="bottom"
          aria-label={`目前工作區：${currentSwitcherItem.label}，點擊切換`}
          aria-expanded={modeMenuOpen}
          aria-haspopup="menu"
          className={`h-10 md:h-[52px] px-3 sm:px-4 md:px-5 rounded-2xl bg-white border flex items-center gap-2 md:gap-2.5 shrink-0 transition shadow-2xs ${
            modeMenuOpen
              ? 'border-[#15345a] ring-2 ring-[#15345a]/15 bg-sky-50/35'
              : 'border-[#1d3b66]/80 hover:border-[#15345a] hover:bg-sky-50/30'
          }`}
        >
          <CurrentModeIcon className="w-5 h-5 md:w-7 md:h-7 shrink-0" active />
          <span className="text-[14px] sm:text-[16px] md:text-[20px] font-bold tracking-wide text-[#15345a] whitespace-nowrap">
            {currentSwitcherItem.label}
          </span>
          <ChevronDown
            className={`w-4 h-4 md:w-5 md:h-5 text-[#15345a]/80 shrink-0 transition-transform duration-150 ${
              modeMenuOpen ? 'rotate-180' : ''
            }`}
          />
        </button>
      </div>

      {/* 右側單列功能軌道：寬螢幕靠右對齊，窄螢幕多餘功能隱藏並以手指橫向滑動展出 */}
      <div className="flex-1 md:flex-none min-w-0 relative flex items-center justify-end">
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
          <div className="flex items-center gap-1 md:gap-1.5 w-max ml-auto py-0.5 pr-0.5">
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
                    className="h-9 md:h-12 px-3 md:px-4 rounded-xl border border-amber-500 bg-amber-500 hover:bg-amber-600 text-white flex items-center gap-1.5 md:gap-2 text-[13px] md:text-[16px] font-semibold transition shrink-0 shadow-xs"
                  >
                    <ImagePlus className={iconStdSize} />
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
                  className={`${btnStdSize} flex items-center justify-center transition shrink-0 ${
                    exportOpen
                      ? 'bg-slate-900 text-white shadow-xs'
                      : 'bg-slate-800 text-white hover:bg-slate-700'
                  }`}
                >
                  <Download className={iconStdSize} />
                </button>

                <button
                  type="button"
                  onClick={onToggleFullscreen}
                  data-tooltip={isFullscreen ? '退出全螢幕模式 (Esc)' : '全螢幕檢視模式 (Esc 退出)'}
                  data-tooltip-pos="bottom"
                  aria-label={isFullscreen ? '退出全螢幕模式' : '切換全螢幕檢視模式'}
                  aria-pressed={isFullscreen}
                  className={`${btnStdSize} border flex items-center justify-center transition shrink-0 ${
                    isFullscreen
                      ? 'border-blue-600 bg-blue-600 text-white shadow-xs'
                      : 'border-transparent text-slate-600 hover:border-blue-200 hover:bg-blue-50 hover:text-blue-700'
                  }`}
                >
                  {isFullscreen ? (
                    <Minimize className={iconStdSize} />
                  ) : (
                    <Maximize className={iconStdSize} />
                  )}
                </button>

                <button
                  type="button"
                  onClick={openSettingsModal}
                  data-tooltip="比例與圖庫設定"
                  data-tooltip-pos="bottom"
                  aria-label="設定"
                  className={`${btnStdSize} border border-transparent hover:border-slate-200 hover:bg-slate-50 text-slate-600 hover:text-slate-900 flex items-center justify-center transition shrink-0`}
                >
                  <Settings className={iconStdSize} />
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
                  className={`${btnStdSize} border flex items-center justify-center transition shrink-0 ${
                    outputPanelOpen
                      ? 'border-emerald-600 bg-emerald-600 text-white hover:bg-emerald-700 shadow-xs'
                      : 'border-emerald-300 bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                  }`}
                >
                  {outputPanelOpen ? (
                    <PanelRightClose className={iconStdSize} />
                  ) : (
                    <PanelRightOpen className={iconStdSize} />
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
                  className={`${btnStdSize} flex items-center justify-center transition shrink-0 ${
                    exportOpen
                      ? 'bg-slate-900 text-white shadow-xs'
                      : 'bg-slate-800 text-white hover:bg-slate-700'
                  }`}
                >
                  <Download className={iconStdSize} />
                </button>

                <button
                  type="button"
                  onClick={onToggleFullscreen}
                  data-tooltip={isFullscreen ? '退出全螢幕模式 (Esc)' : '全螢幕作業模式 (Esc 退出)'}
                  data-tooltip-pos="bottom"
                  aria-label={isFullscreen ? '退出全螢幕模式' : '切換全螢幕作業模式'}
                  aria-pressed={isFullscreen}
                  className={`${btnStdSize} border flex items-center justify-center transition shrink-0 ${
                    isFullscreen
                      ? 'border-blue-600 bg-blue-600 text-white shadow-xs'
                      : 'border-transparent text-slate-600 hover:border-blue-200 hover:bg-blue-50 hover:text-blue-700'
                  }`}
                >
                  {isFullscreen ? (
                    <Minimize className={iconStdSize} />
                  ) : (
                    <Maximize className={iconStdSize} />
                  )}
                </button>

                <div className={dividerCls} />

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
                  className={`${btnStdSize} border flex items-center justify-center transition shrink-0 ${
                    showMapMask
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                      : 'border-transparent text-slate-400 hover:border-slate-200 hover:bg-slate-50 hover:text-slate-600'
                  }`}
                >
                  <MapIcon className={iconStdSize} />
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
                  className={`${btnStdSize} border flex items-center justify-center transition shrink-0 ${
                    mapPhoto
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                      : 'border-transparent text-slate-600 hover:border-emerald-200 hover:bg-emerald-50 hover:text-emerald-700'
                  }`}
                >
                  <ImagePlus className={iconStdSize} />
                </button>
                {mapPhoto && (
                  <button
                    type="button"
                    onClick={onOutputClearMap}
                    data-tooltip="移除地圖相片"
                    data-tooltip-pos="bottom"
                    aria-label="移除地圖相片"
                    className="w-8 h-9 md:w-10 md:h-12 rounded-xl border border-transparent hover:border-rose-200 hover:bg-rose-50 text-slate-400 hover:text-rose-600 flex items-center justify-center transition shrink-0"
                  >
                    <Trash2 className={iconGrpSize} />
                  </button>
                )}

                <div className={dividerCls} />

                {/* 拖曳模式切換：對位作品 vs 平移預覽視角 */}
                <div className="flex items-center bg-slate-100 border border-slate-200/80 rounded-xl p-0.5 md:p-1 gap-0.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => setOutputDragTarget('artwork')}
                    data-tooltip="拖曳移動貼圖作品對位"
                    data-tooltip-pos="bottom"
                    aria-label="拖曳移動貼圖作品對位"
                    aria-pressed={outputDragTarget === 'artwork'}
                    className={`${btnGrpSize} flex items-center justify-center transition ${
                      outputDragTarget === 'artwork'
                        ? 'bg-white text-blue-600 shadow-2xs'
                        : 'text-slate-500 hover:text-slate-800'
                    }`}
                  >
                    <Move className={iconGrpSize} />
                  </button>
                  <button
                    type="button"
                    onClick={() => setOutputDragTarget('view')}
                    data-tooltip="拖曳平移預覽視角"
                    data-tooltip-pos="bottom"
                    aria-label="拖曳平移預覽視角"
                    aria-pressed={outputDragTarget === 'view'}
                    className={`${btnGrpSize} flex items-center justify-center transition ${
                      outputDragTarget === 'view'
                        ? 'bg-white text-blue-600 shadow-2xs'
                        : 'text-slate-500 hover:text-slate-800'
                    }`}
                  >
                    <Hand className={iconGrpSize} />
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    const nextLocked = !Boolean(outputConfig.maskLocked);
                    updateOutputConfig({ maskLocked: nextLocked });
                    showToast(
                      nextLocked
                        ? '已鎖住遮罩，雙指縮放與拖曳將操作整張紙張'
                        : '已解鎖遮罩，可點擊調整遮罩內物件'
                    );
                  }}
                  data-tooltip={
                    outputConfig.maskLocked
                      ? '遮罩已鎖定：點擊解鎖遮罩內容'
                      : '鎖住遮罩，避免雙指縮放誤觸遮罩內物件'
                  }
                  data-tooltip-pos="bottom"
                  aria-label={outputConfig.maskLocked ? '解鎖遮罩' : '鎖住遮罩'}
                  aria-pressed={Boolean(outputConfig.maskLocked)}
                  className={`${btnStdSize} border flex items-center justify-center transition shrink-0 ${
                    outputConfig.maskLocked
                      ? 'border-amber-500 bg-amber-500 text-white hover:bg-amber-600'
                      : 'border-transparent text-slate-600 hover:border-amber-200 hover:bg-amber-50 hover:text-amber-700'
                  }`}
                >
                  {outputConfig.maskLocked ? (
                    <Lock className={iconStdSize} />
                  ) : (
                    <Unlock className={iconStdSize} />
                  )}
                </button>

                <button
                  type="button"
                  disabled={Boolean(outputConfig.maskLocked)}
                  onClick={() => {
                    if (outputConfig.maskLocked) {
                      showToast('遮罩已鎖定，請先解鎖');
                      return;
                    }
                    autoFitOutputArtwork(customBlocks);
                    showToast('已自動將貼圖作品置中適配表格遮罩視窗');
                  }}
                  data-tooltip={
                    outputConfig.maskLocked
                      ? '遮罩已鎖定，請先解鎖再自動適配'
                      : '自動置中適配表格視窗'
                  }
                  data-tooltip-pos="bottom"
                  aria-label="自動適配"
                  className={`${btnStdSize} border border-transparent hover:border-blue-200 hover:bg-blue-50 disabled:opacity-40 disabled:pointer-events-none text-blue-600 flex items-center justify-center transition shrink-0`}
                >
                  <Sparkles className={iconStdSize} />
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
                  className={`${btnStdSize} border flex items-center justify-center transition shrink-0 ${
                    outputConfig.showOverflowGhost
                      ? 'border-blue-200 bg-blue-50 text-blue-600'
                      : 'border-transparent text-slate-500 hover:border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  {outputConfig.showOverflowGhost ? (
                    <Eye className={iconStdSize} />
                  ) : (
                    <EyeOff className={iconStdSize} />
                  )}
                </button>

                {/* 預覽紙張縮放控制 */}
                <div className="flex items-center gap-0.5 bg-slate-50 border border-slate-200/80 rounded-xl p-0.5 md:p-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => onZoomStep(0.85)}
                    data-tooltip="縮小預覽"
                    data-tooltip-pos="bottom"
                    aria-label="縮小預覽"
                    className={`${btnGrpSize} hover:bg-white text-slate-600 flex items-center justify-center transition`}
                  >
                    <ZoomOut className={iconGrpSize} />
                  </button>
                  <button
                    type="button"
                    onClick={onResetView}
                    data-tooltip="紙張適配視窗"
                    data-tooltip-pos="bottom"
                    aria-label="紙張適配視窗"
                    className="px-1.5 md:px-2 h-8 md:h-10 rounded-lg hover:bg-white font-mono text-[12px] md:text-[16px] font-semibold text-slate-700 min-w-[44px] md:min-w-[56px] text-center transition"
                  >
                    {Math.round(outputViewZoom * 100)}%
                  </button>
                  <button
                    type="button"
                    onClick={() => onZoomStep(1.18)}
                    data-tooltip="放大預覽"
                    data-tooltip-pos="bottom"
                    aria-label="放大預覽"
                    className={`${btnGrpSize} hover:bg-white text-slate-600 flex items-center justify-center transition`}
                  >
                    <ZoomIn className={iconGrpSize} />
                  </button>
                  <button
                    type="button"
                    onClick={onResetView}
                    data-tooltip="重置紙張檢視"
                    data-tooltip-pos="bottom"
                    aria-label="重置紙張檢視"
                    className={`${btnGrpSize} hover:bg-white text-slate-600 flex items-center justify-center transition`}
                  >
                    <Maximize2 className={iconGrpSize} />
                  </button>
                </div>

                <div className={dividerCls} />

                <button
                  type="button"
                  onClick={openBomModal}
                  data-tooltip="材料統計表 (BOM)"
                  data-tooltip-pos="bottom"
                  aria-label="材料統計表"
                  className={`${btnStdSize} border border-transparent hover:border-indigo-200 hover:bg-indigo-50 text-indigo-600 flex items-center justify-center transition shrink-0`}
                >
                  <FileText className={iconStdSize} />
                </button>

                <button
                  type="button"
                  onClick={openSettingsModal}
                  data-tooltip="比例與圖庫設定"
                  data-tooltip-pos="bottom"
                  aria-label="設定"
                  className={`${btnStdSize} border border-transparent hover:border-slate-200 hover:bg-slate-50 text-slate-600 hover:text-slate-900 flex items-center justify-center transition shrink-0`}
                >
                  <Settings className={iconStdSize} />
                </button>
              </>
            ) : (
              <>
                {/* 繪圖區／貼圖區：Undo / Redo / Grid / Snap */}
                <div className="flex items-center gap-0.5 md:gap-1 shrink-0">
                  <button
                    type="button"
                    disabled={past.length === 0}
                    onClick={() => {
                      if (undo()) showToast('已回上一步');
                    }}
                    data-tooltip="回上一步 (Ctrl+Z)"
                    data-tooltip-pos="bottom"
                    aria-label="回上一步"
                    className={`${btnStdSize} border border-transparent hover:border-slate-200 hover:bg-slate-50 text-slate-700 disabled:opacity-30 flex items-center justify-center transition`}
                  >
                    <Undo2 className={iconStdSize} />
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
                    className={`${btnStdSize} border border-transparent hover:border-slate-200 hover:bg-slate-50 text-slate-700 disabled:opacity-30 flex items-center justify-center transition`}
                  >
                    <Redo2 className={iconStdSize} />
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
                  className={`${btnStdSize} border flex items-center justify-center transition shrink-0 ${
                    snapEnabled
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                      : 'border-transparent text-slate-500 hover:border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  <Magnet className={iconStdSize} />
                </button>

                <button
                  type="button"
                  onClick={onToggleFullscreen}
                  data-tooltip={isFullscreen ? '退出全螢幕模式 (Esc)' : '全螢幕繪圖模式 (Esc 退出)'}
                  data-tooltip-pos="bottom"
                  aria-label={isFullscreen ? '退出全螢幕模式' : '切換全螢幕繪圖模式'}
                  aria-pressed={isFullscreen}
                  className={`${btnStdSize} border flex items-center justify-center transition shrink-0 ${
                    isFullscreen
                      ? 'border-blue-600 bg-blue-600 text-white shadow-xs'
                      : 'border-transparent text-slate-600 hover:border-blue-200 hover:bg-blue-50 hover:text-blue-700'
                  }`}
                >
                  {isFullscreen ? (
                    <Minimize className={iconStdSize} />
                  ) : (
                    <Maximize className={iconStdSize} />
                  )}
                </button>

                <div className={dividerCls} />

                {/* 畫布縮放控制 */}
                <div className="flex items-center bg-slate-50 border border-slate-200/80 rounded-xl p-0.5 md:p-1 gap-0.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => onZoomStep(0.8)}
                    data-tooltip="縮小畫布"
                    data-tooltip-pos="bottom"
                    aria-label="縮小畫布"
                    className={`${btnGrpSize} hover:bg-white text-slate-600 hover:text-slate-900 flex items-center justify-center transition`}
                  >
                    <ZoomOut className={iconGrpSize} />
                  </button>
                  <button
                    type="button"
                    onClick={onResetView}
                    data-tooltip="恢復最適視角 (0)"
                    data-tooltip-pos="bottom"
                    aria-label="恢復最適視角"
                    className="px-1.5 md:px-2 h-8 md:h-10 rounded-lg hover:bg-white text-[12px] md:text-[16px] font-mono font-semibold text-slate-700 min-w-[46px] md:min-w-[58px] text-center transition"
                  >
                    {Math.round(zoom * 100)}%
                  </button>
                  <button
                    type="button"
                    onClick={() => onZoomStep(1.25)}
                    data-tooltip="放大畫布"
                    data-tooltip-pos="bottom"
                    aria-label="放大畫布"
                    className={`${btnGrpSize} hover:bg-white text-slate-600 hover:text-slate-900 flex items-center justify-center transition`}
                  >
                    <ZoomIn className={iconGrpSize} />
                  </button>
                  <button
                    type="button"
                    onClick={onResetView}
                    data-tooltip="置中適配視角"
                    data-tooltip-pos="bottom"
                    aria-label="置中適配視角"
                    className={`${btnGrpSize} hover:bg-white text-blue-600 flex items-center justify-center transition`}
                  >
                    <Maximize2 className={iconGrpSize} />
                  </button>
                </div>

                {/* 畫布角度純圖標群組（窄螢幕亦可手指滑出使用） */}
                <div className="flex items-center bg-slate-50 border border-slate-200/80 rounded-xl p-0.5 md:p-1 gap-0.5 shrink-0">
                  <button
                    type="button"
                    disabled={angleLocked}
                    onClick={() => adjustCanvasAngle(-15)}
                    data-tooltip="逆時針旋轉 15°"
                    data-tooltip-pos="bottom"
                    aria-label="逆時針旋轉 15 度"
                    className={`${btnGrpSize} hover:bg-white text-slate-600 disabled:opacity-35 flex items-center justify-center transition`}
                  >
                    <RotateCcw className={iconGrpSize} />
                  </button>
                  <button
                    type="button"
                    disabled={angleLocked}
                    onClick={() => setCanvasAngle(0)}
                    data-tooltip="畫布角度歸零"
                    data-tooltip-pos="bottom"
                    aria-label="畫布角度歸零"
                    className="px-1.5 md:px-2 h-8 md:h-10 rounded-lg hover:bg-white text-[12px] md:text-[16px] font-mono font-semibold text-slate-600 disabled:opacity-40 min-w-[38px] md:min-w-[48px] text-center transition"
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
                    className={`${btnGrpSize} hover:bg-white text-slate-600 disabled:opacity-35 flex items-center justify-center transition`}
                  >
                    <RotateCw className={iconGrpSize} />
                  </button>
                  <button
                    type="button"
                    onClick={toggleAngleLock}
                    data-tooltip={angleLocked ? '已鎖定畫布角度（點擊解鎖）' : '鎖定畫布角度'}
                    data-tooltip-pos="bottom"
                    aria-label={angleLocked ? '解鎖畫布角度' : '鎖定畫布角度'}
                    aria-pressed={angleLocked}
                    className={`${btnGrpSize} flex items-center justify-center transition ${
                      angleLocked
                        ? 'bg-slate-900 text-white'
                        : 'text-slate-500 hover:bg-white hover:text-slate-800'
                    }`}
                  >
                    {angleLocked ? (
                      <Lock className={iconGrpSize} />
                    ) : (
                      <Unlock className={iconGrpSize} />
                    )}
                  </button>
                </div>

                <div className={dividerCls} />

                {/* 設定 / 匯出 / 清空（BOM 僅於出圖區統計顯示） */}
                <button
                  type="button"
                  onClick={openSettingsModal}
                  data-tooltip="比例與圖庫設定"
                  data-tooltip-pos="bottom"
                  aria-label="設定"
                  className={`${btnStdSize} border border-transparent hover:border-slate-200 hover:bg-slate-50 text-slate-600 hover:text-slate-900 flex items-center justify-center transition shrink-0`}
                >
                  <Settings className={iconStdSize} />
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
                  className={`${btnStdSize} flex items-center justify-center transition shrink-0 ${
                    exportOpen
                      ? 'bg-slate-900 text-white shadow-xs'
                      : 'bg-slate-800 text-white hover:bg-slate-700'
                  }`}
                >
                  <Download className={iconStdSize} />
                </button>

                <button
                  type="button"
                  onClick={openClearModal}
                  data-tooltip={`清空${WORKSPACE_MODE_MAP[workspaceMode].label}`}
                  data-tooltip-pos="bottom"
                  aria-label={`清空${WORKSPACE_MODE_MAP[workspaceMode].label}`}
                  className={`${btnStdSize} border border-transparent hover:border-rose-200 hover:bg-rose-50 text-rose-500 hover:text-rose-600 flex items-center justify-center transition shrink-0`}
                >
                  <Trash2 className={iconStdSize} />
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
            className="fixed w-52 bg-white/98 backdrop-blur-md border border-slate-200 rounded-xl shadow-xl py-1.5 z-50"
          >
            <button
              type="button"
              onClick={() => {
                setExportOpen(false);
                onExportGiso();
              }}
              className="w-full text-left px-3.5 py-2 text-[13px] hover:bg-slate-50 text-slate-700"
            >
              下載 .giso 專案檔
            </button>
            <button
              type="button"
              onClick={() => {
                setExportOpen(false);
                onExportPng();
              }}
              className="w-full text-left px-3.5 py-2 text-[13px] hover:bg-slate-50 text-slate-700"
            >
              匯出出圖區 PNG 圖檔
            </button>
            <button
              type="button"
              onClick={() => {
                setExportOpen(false);
                onExportSvg();
              }}
              className="w-full text-left px-3.5 py-2 text-[13px] hover:bg-slate-50 text-slate-700"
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
              className="w-full text-left px-3.5 py-2 text-[13px] hover:bg-blue-50 text-blue-700 font-semibold"
            >
              直接列印 / 另存 PDF
            </button>
          </div>,
          document.body
        )}

      {/* 工作區與材料表下拉切換選單（以 Portal 固定定位並置中對齊，自動防溢出） */}
      {modeMenuOpen &&
        createPortal(
          <div
            ref={modeMenuRef}
            role="menu"
            style={{
              left: modeMenuPos.left,
              top: modeMenuPos.top,
              width: modeMenuPos.width,
            }}
            className="fixed bg-white/98 backdrop-blur-md border border-slate-200/90 rounded-2xl shadow-[0_14px_38px_-10px_rgba(15,23,42,0.22)] py-2 z-50 overflow-hidden no-print"
          >
            {WORKSPACE_SWITCHER_ITEMS.map(({ id, label, desc, icon: Icon }) => {
              const active = activeSwitcherId === id;
              return (
                <button
                  key={id}
                  type="button"
                  role="menuitemradio"
                  aria-checked={active}
                  onClick={() => {
                    setModeMenuOpen(false);
                    if (id === 'BOM') {
                      openBomModal();
                      return;
                    }
                    if (bomModalOpen) closeBomModal();
                    if (workspaceMode !== id) {
                      setWorkspaceMode(id);
                      showToast(`${label} · ${desc}`);
                    }
                  }}
                  className={`w-full flex items-center gap-3.5 px-4 py-3 text-left transition ${
                    active ? 'bg-sky-50/90' : 'hover:bg-slate-50/90'
                  }`}
                >
                  <span className="w-7 h-7 shrink-0 flex items-center justify-center">
                    <Icon className="w-6 h-6" active={active} />
                  </span>
                  <span className="flex-1 min-w-0">
                    <span
                      className={`block text-[15.5px] font-bold leading-snug ${
                        active ? 'text-[#0f3460]' : 'text-slate-900'
                      }`}
                    >
                      {label}
                    </span>
                    <span className="block text-[12px] text-slate-500 truncate mt-0.5 leading-tight">
                      {desc}
                    </span>
                  </span>
                  {active && (
                    <Check className="w-5 h-5 shrink-0 text-[#15345a] stroke-[2.2]" />
                  )}
                </button>
              );
            })}
          </div>,
          document.body
        )}
    </header>
  );
}
