import {
  ArrowRight,
  Check,
  ClipboardList,
  Compass,
  Download,
  Eye,
  EyeOff,
  FileText,
  ImagePlus,
  MapPin,
  PanelRightOpen,
  PenTool,
  Plus,
  Printer,
  RotateCcw,
  RotateCw,
  SlidersHorizontal,
  Sparkles,
  Table2,
  Trash2,
  X,
} from 'lucide-react';
import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';
import { OUTPUT_PAPER_SIZES } from '../../constants/canvas';
import {
  computeCompassAngleFromPointer,
  createDefaultMapAnnotationPin,
  formatOfDpLine,
  getMapCompassCenter,
  normalizeCompassAngle,
  paperDeltaToMapLocalDelta,
  paperToMapLocalPoint,
} from '../../engine/mapInsetTransform';
import {
  BUILTIN_OUTPUT_TEMPLATES,
  clientToPaperPoint,
  computeMapPhotoDrawSize,
  computeOutputArtworkPinch,
  computeOutputArtworkWheelZoom,
  computeOutputViewWheelZoom,
  getAvailableOutputTemplates,
  getMapInsetMaskClipRect,
  getMapInsetMaskSizeCm,
  getOutputPaperSpec,
  getTableMaskClipRect,
  isPointInClipRect,
  renderElementsToSvgString,
  renderOutputTableMaskSvg,
  resolveOutputPinchTarget,
} from '../../engine/outputComposer';
import { getScaleCompactLabel } from '../../engine/scale';
import { useEditorStore } from '../../store/useEditorStore';
import { useLibraryStore } from '../../store/useLibraryStore';
import { useUiStore } from '../../store/useUiStore';
import { countFrameManualOverrides, DEFAULT_PROJECT_CATEGORIES } from '../../types/caseInfo';
import type { FrameData } from '../../types/element';
import type {
  OutputMapAnnotationPin,
  OutputMapPhotoConfig,
  OutputPaperSize,
} from '../../types/project';
import { readMapImageFile } from '../../utils/mapImageImport';

export interface OutputWorkspaceHandle {
  fitPaperToPreview: () => void;
  zoomByStep: (factor: number) => void;
  openMapFilePicker: () => void;
  clearMapPhoto: () => void;
  toggleMapMask: () => void;
}

interface OutputWorkspaceProps {
  onExportPng: () => void;
  onExportSvg: () => void;
  onPrintPdf: () => void;
}

type PanelTab = 'templates' | 'fields' | 'align';
type ActiveMaskZone = 'none' | 'main' | 'map';

const PAPER_SIZE_LIST: OutputPaperSize[] = ['A4', 'A3_LANDSCAPE'];

export const OutputWorkspace = forwardRef<OutputWorkspaceHandle, OutputWorkspaceProps>(
  function OutputWorkspace({ onExportPng, onExportSvg, onPrintPdf }, ref) {
  const previewContainerRef = useRef<HTMLDivElement>(null);
  const paperRef = useRef<HTMLDivElement>(null);
  const mapFileInputRef = useRef<HTMLInputElement>(null);

  const stampElements = useEditorStore((s) =>
    s.workspaceMode === 'STAMP' ? s.elements : s.stampElements
  );
  const outputConfig = useEditorStore((s) => s.outputConfig);
  const scaleCm = useEditorStore((s) => s.scaleCm);
  const scaleM = useEditorStore((s) => s.scaleM);
  const setWorkspaceMode = useEditorStore((s) => s.setWorkspaceMode);
  const updateOutputConfig = useEditorStore((s) => s.updateOutputConfig);
  const selectOutputTemplate = useEditorStore((s) => s.selectOutputTemplate);
  const updateOutputFrameField = useEditorStore((s) => s.updateOutputFrameField);
  const syncOutputFrameFromCaseInfo = useEditorStore((s) => s.syncOutputFrameFromCaseInfo);
  const resetOutputArtworkTransform = useEditorStore((s) => s.resetOutputArtworkTransform);
  const autoFitOutputArtwork = useEditorStore((s) => s.autoFitOutputArtwork);

  const customBlocks = useLibraryStore((s) => s.customBlocks);
  const blockGroups = useLibraryStore((s) => s.blockGroups);
  const blockMetadata = useLibraryStore((s) => s.blockMetadata);
  const customCategories = useLibraryStore((s) => s.customCategories);
  const setActiveCategory = useLibraryStore((s) => s.setActiveCategory);
  const openBomModal = useUiStore((s) => s.openBomModal);
  const openSettingsModal = useUiStore((s) => s.openSettingsModal);
  const openCaseInfoModal = useUiStore((s) => s.openCaseInfoModal);
  const showToast = useUiStore((s) => s.showToast);

  // 表格功能區與檢視控制改由頂部單一功能列統一操作
  const panelOpen = useUiStore((s) => s.outputPanelOpen);
  const setPanelOpen = useUiStore((s) => s.setOutputPanelOpen);
  const dragTarget = useUiStore((s) => s.outputDragTarget);
  const setOutputViewZoom = useUiStore((s) => s.setOutputViewZoom);

  const [panelTab, setPanelTab] = useState<PanelTab>('templates');
  const [showAllCustomBlocks, setShowAllCustomBlocks] = useState(false);
  const [activeMaskZone, setActiveMaskZone] = useState<ActiveMaskZone>('none');
  const [selectedMapPinId, setSelectedMapPinId] = useState<string | null>(null);
  const [isDraggingArtwork, setIsDraggingArtwork] = useState(false);
  const [isPinchingArtwork, setIsPinchingArtwork] = useState(false);

  // 切換至手掌平移檢視時自動取消遮罩啟用虛線
  useEffect(() => {
    if (dragTarget === 'view') {
      setActiveMaskZone('none');
      setSelectedMapPinId(null);
    }
  }, [dragTarget]);

  // 按 Esc 快速收合表格功能區或結束遮罩區啟用狀態
  useEffect(() => {
    if (!panelOpen && activeMaskZone === 'none' && !selectedMapPinId) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (selectedMapPinId) setSelectedMapPinId(null);
        else if (panelOpen) setPanelOpen(false);
        else if (activeMaskZone !== 'none') setActiveMaskZone('none');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [panelOpen, setPanelOpen, activeMaskZone, selectedMapPinId]);

  // 預覽視窗縮放與平移狀態（獨立於貼圖作品與地圖相片偏移）
  const [viewZoom, setViewZoom] = useState(0.62);
  const [viewPan, setViewPan] = useState({ x: 0, y: 0 });
  const viewZoomRef = useRef(viewZoom);
  viewZoomRef.current = viewZoom;
  const viewPanRef = useRef(viewPan);
  viewPanRef.current = viewPan;

  useEffect(() => {
    setOutputViewZoom(viewZoom);
  }, [viewZoom, setOutputViewZoom]);

  const dragRef = useRef<{
    mode:
      | 'artwork'
      | 'map'
      | 'view'
      | 'compass'
      | 'map_pin'
      | 'map_leader_end'
      | 'map_ref_p1'
      | 'map_ref_p2'
      | 'map_label'
      | null;
    startClientX: number;
    startClientY: number;
    origOffsetX: number;
    origOffsetY: number;
    origPanX: number;
    origPanY: number;
    pinId?: string;
    origPin?: OutputMapAnnotationPin;
  }>({
    mode: null,
    startClientX: 0,
    startClientY: 0,
    origOffsetX: 0,
    origOffsetY: 0,
    origPanX: 0,
    origPanY: 0,
  });

  const paper = useMemo(
    () => getOutputPaperSpec(outputConfig.paperSize),
    [outputConfig.paperSize]
  );

  const clipRect = useMemo(
    () => getTableMaskClipRect(outputConfig, customBlocks),
    [outputConfig, customBlocks]
  );

  const mapClipRect = useMemo(
    () => getMapInsetMaskClipRect(outputConfig, customBlocks),
    [outputConfig, customBlocks]
  );

  const mapSizeCm = getMapInsetMaskSizeCm(outputConfig.paperSize);
  const showMapMask = outputConfig.showMapMask !== false;
  const mapPhoto = outputConfig.mapPhoto || null;
  const mapCompassAngle = normalizeCompassAngle(outputConfig.mapCompassAngle || 0);
  const mapAnnotations = outputConfig.mapAnnotations || [];
  const selectedMapPin = useMemo(
    () => mapAnnotations.find((p) => p.id === selectedMapPinId) || null,
    [mapAnnotations, selectedMapPinId]
  );
  const mapCenter = useMemo(
    () => ({
      x: mapClipRect.x + mapClipRect.width / 2,
      y: mapClipRect.y + mapClipRect.height / 2,
    }),
    [mapClipRect]
  );
  const mapCompassCenter = useMemo(() => getMapCompassCenter(mapClipRect), [mapClipRect]);

  const mapPhotoDraw = useMemo(
    () => (mapPhoto ? computeMapPhotoDrawSize(mapPhoto, mapClipRect) : null),
    [mapPhoto, mapClipRect]
  );

  const updateMapPhoto = useCallback(
    (patch: Partial<OutputMapPhotoConfig>) => {
      const cur = useEditorStore.getState().outputConfig.mapPhoto;
      if (!cur) return;
      updateOutputConfig({
        mapPhoto: {
          ...cur,
          ...patch,
        },
      });
    },
    [updateOutputConfig]
  );

  const setMapCompassAngle = useCallback(
    (deg: number) => {
      updateOutputConfig({ mapCompassAngle: normalizeCompassAngle(deg) });
    },
    [updateOutputConfig]
  );

  const addMapAnnotationPin = useCallback(() => {
    const curList = useEditorStore.getState().outputConfig.mapAnnotations || [];
    const created = createDefaultMapAnnotationPin(curList.length);
    updateOutputConfig({
      showMapMask: true,
      mapAnnotations: [...curList, created],
    });
    setActiveMaskZone('map');
    setSelectedMapPinId(created.id);
    showToast(`已新增位置略圖標記 #${curList.length + 1}（可拖曳水滴、藍線與 OF/DP 文字）`);
  }, [updateOutputConfig, showToast]);

  const updateMapAnnotationPin = useCallback(
    (pinId: string, patch: Partial<OutputMapAnnotationPin>) => {
      const curList = useEditorStore.getState().outputConfig.mapAnnotations || [];
      updateOutputConfig({
        mapAnnotations: curList.map((p) => (p.id === pinId ? { ...p, ...patch } : p)),
      });
    },
    [updateOutputConfig]
  );

  const deleteMapAnnotationPin = useCallback(
    (pinId: string) => {
      const curList = useEditorStore.getState().outputConfig.mapAnnotations || [];
      updateOutputConfig({
        mapAnnotations: curList.filter((p) => p.id !== pinId),
      });
      setSelectedMapPinId((prev) => (prev === pinId ? null : prev));
      showToast('已刪除位置略圖標記');
    },
    [updateOutputConfig, showToast]
  );

  const handleImportMapFiles = useCallback(
    async (files: FileList | null) => {
      if (!files || files.length === 0) return;
      const file = files[0];
      try {
        const imported = await readMapImageFile(file);
        updateOutputConfig({ mapPhoto: imported, showMapMask: true });
        setActiveMaskZone('map');
        showToast(`已匯入地圖相片：${file.name}（${mapSizeCm}×${mapSizeCm}cm）`);
      } catch (err) {
        const msg = err instanceof Error ? err.message : '地圖相片匯入失敗';
        showToast(msg);
      }
    },
    [updateOutputConfig, showToast, mapSizeCm]
  );

  const handleToggleMapMask = useCallback(() => {
    const nextShow = !(useEditorStore.getState().outputConfig.showMapMask !== false);
    updateOutputConfig({ showMapMask: nextShow });
    if (!nextShow) {
      setActiveMaskZone((prev) => (prev === 'map' ? 'none' : prev));
    }
  }, [updateOutputConfig]);

  const handleClearMapPhoto = useCallback(() => {
    updateOutputConfig({ mapPhoto: null });
    setActiveMaskZone((prev) => (prev === 'map' ? 'none' : prev));
    showToast('已移除地圖相片');
  }, [updateOutputConfig, showToast]);

  const templates = useMemo(
    () => getAvailableOutputTemplates(customBlocks, showAllCustomBlocks),
    [customBlocks, showAllCustomBlocks]
  );

  const customTableTemplates = useMemo(
    () => templates.filter((t) => !t.isBuiltin),
    [templates]
  );

  const activeTemplate = useMemo(
    () =>
      templates.find((t) => t.id === outputConfig.templateId) ||
      BUILTIN_OUTPUT_TEMPLATES[0],
    [templates, outputConfig.templateId]
  );

  const isCustomTemplate = !activeTemplate.isBuiltin;
  const scaleCtx = useMemo(() => ({ scaleCm, scaleM }), [scaleCm, scaleM]);

  const elementsSvgMarkup = useMemo(
    () => renderElementsToSvgString(stampElements, scaleCtx, customBlocks),
    [stampElements, scaleCtx, customBlocks]
  );

  const tableMaskSvgMarkup = useMemo(
    () =>
      renderOutputTableMaskSvg(outputConfig, stampElements, scaleCtx, customBlocks, {
        blockGroups,
        blockMetadata,
        customCategories,
      }),
    [
      outputConfig,
      stampElements,
      scaleCtx,
      customBlocks,
      blockGroups,
      blockMetadata,
      customCategories,
    ]
  );

  const fitPaperToPreview = useCallback(() => {
    const el = previewContainerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const zx = (rect.width - 72) / paper.width;
    const zy = (rect.height - 96) / paper.height;
    const nextZoom = Number(Math.min(1.25, Math.max(0.22, Math.min(zx, zy))).toFixed(3));
    viewZoomRef.current = nextZoom;
    viewPanRef.current = { x: 0, y: 0 };
    setViewZoom(nextZoom);
    setViewPan({ x: 0, y: 0 });
  }, [paper.width, paper.height]);

  useEffect(() => {
    fitPaperToPreview();
    window.addEventListener('resize', fitPaperToPreview);
    return () => window.removeEventListener('resize', fitPaperToPreview);
  }, [fitPaperToPreview]);

  useImperativeHandle(
    ref,
    () => ({
      fitPaperToPreview,
      zoomByStep: (factor: number) => {
        const nextView = computeOutputViewWheelZoom(
          viewZoomRef.current,
          viewPanRef.current.x,
          viewPanRef.current.y,
          0,
          0,
          factor
        );
        viewZoomRef.current = nextView.viewZoom;
        viewPanRef.current = { x: nextView.viewPanX, y: nextView.viewPanY };
        setViewZoom(nextView.viewZoom);
        setViewPan({ x: nextView.viewPanX, y: nextView.viewPanY });
      },
      openMapFilePicker: () => {
        mapFileInputRef.current?.click();
      },
      clearMapPhoto: handleClearMapPhoto,
      toggleMapMask: handleToggleMapMask,
    }),
    [fitPaperToPreview, handleClearMapPhoto, handleToggleMapMask]
  );

  const outputTouchesRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const outputPinchRef = useRef<
    | {
        mode: 'artwork';
        startDist: number;
        startScale: number;
        startOffsetX: number;
        startOffsetY: number;
        startPaperX: number;
        startPaperY: number;
      }
    | {
        mode: 'map';
        startDist: number;
        startScale: number;
        startOffsetX: number;
        startOffsetY: number;
        startRelX: number;
        startRelY: number;
        mapCenterX: number;
        mapCenterY: number;
      }
    | {
        mode: 'view';
        startDist: number;
        startZoom: number;
        startMidX: number;
        startMidY: number;
        startPanX: number;
        startPanY: number;
      }
    | null
  >(null);

  const activeMaskZoneRef = useRef<ActiveMaskZone>(activeMaskZone);
  activeMaskZoneRef.current = activeMaskZone;
  const touchSessionZoneRef = useRef<ActiveMaskZone>('none');
  const paperSizeRef = useRef(paper);
  paperSizeRef.current = paper;
  const clipRectRef = useRef(clipRect);
  clipRectRef.current = clipRect;
  const mapClipRectRef = useRef(mapClipRect);
  mapClipRectRef.current = mapClipRect;

  // 滑鼠滾輪與 iOS 系統手勢阻擋（地圖小遮罩／主遮罩啟用時縮放對應畫布，否則以滑鼠游標為中心縮放預覽紙張）
  useEffect(() => {
    const container = previewContainerRef.current;
    if (!container) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const factor = e.deltaY < 0 ? 1.1 : 0.9;
      const zone = activeMaskZoneRef.current;
      const cfg = useEditorStore.getState().outputConfig;
      const curPaper = paperSizeRef.current;
      const paperRect = paperRef.current?.getBoundingClientRect();

      if (zone === 'map' && cfg.showMapMask !== false && cfg.mapPhoto) {
        const curMapClip = mapClipRectRef.current;
        const mcx = curMapClip.x + curMapClip.width / 2;
        const mcy = curMapClip.y + curMapClip.height / 2;
        let relPivotX = 0;
        let relPivotY = 0;
        if (paperRect) {
          const pt = clientToPaperPoint(
            e.clientX,
            e.clientY,
            paperRect,
            curPaper.width,
            curPaper.height
          );
          if (isPointInClipRect(pt, curMapClip)) {
            const localPivot = paperToMapLocalPoint(
              pt,
              { x: mcx, y: mcy },
              cfg.mapCompassAngle || 0
            );
            relPivotX = localPivot.x;
            relPivotY = localPivot.y;
          }
        }
        const next = computeOutputArtworkWheelZoom(
          cfg.mapPhoto.scale || 1,
          cfg.mapPhoto.offsetX || 0,
          cfg.mapPhoto.offsetY || 0,
          relPivotX,
          relPivotY,
          factor,
          0.3,
          6
        );
        useEditorStore.getState().updateOutputConfig({
          mapPhoto: {
            ...cfg.mapPhoto,
            scale: next.artworkScale,
            offsetX: next.artworkOffsetX,
            offsetY: next.artworkOffsetY,
          },
        });
        return;
      }

      if (zone === 'main' || e.shiftKey) {
        const curScale = cfg.artworkScale || 1;
        const curOffsetX = cfg.artworkOffsetX || 0;
        const curOffsetY = cfg.artworkOffsetY || 0;
        const curClip = clipRectRef.current;
        let pivotX = curClip.x + curClip.width / 2;
        let pivotY = curClip.y + curClip.height / 2;
        if (paperRect) {
          const pt = clientToPaperPoint(
            e.clientX,
            e.clientY,
            paperRect,
            curPaper.width,
            curPaper.height
          );
          if (isPointInClipRect(pt, curClip)) {
            pivotX = pt.x;
            pivotY = pt.y;
          }
        }
        const next = computeOutputArtworkWheelZoom(
          curScale,
          curOffsetX,
          curOffsetY,
          pivotX,
          pivotY,
          factor
        );
        useEditorStore.getState().updateOutputConfig(next);
      } else {
        const containerRect = container.getBoundingClientRect();
        const pivotRelX = e.clientX - (containerRect.left + containerRect.width / 2);
        const pivotRelY = e.clientY - (containerRect.top + containerRect.height / 2);
        const nextView = computeOutputViewWheelZoom(
          viewZoomRef.current,
          viewPanRef.current.x,
          viewPanRef.current.y,
          pivotRelX,
          pivotRelY,
          factor
        );
        viewZoomRef.current = nextView.viewZoom;
        viewPanRef.current = { x: nextView.viewPanX, y: nextView.viewPanY };
        setViewZoom(nextView.viewZoom);
        setViewPan({ x: nextView.viewPanX, y: nextView.viewPanY });
      }
    };
    const preventNativeGesture = (e: Event) => e.preventDefault();
    container.addEventListener('wheel', onWheel, { passive: false });
    container.addEventListener('gesturestart', preventNativeGesture, { passive: false });
    container.addEventListener('gesturechange', preventNativeGesture, { passive: false });
    container.addEventListener('gestureend', preventNativeGesture, { passive: false });
    return () => {
      container.removeEventListener('wheel', onWheel);
      container.removeEventListener('gesturestart', preventNativeGesture);
      container.removeEventListener('gesturechange', preventNativeGesture);
      container.removeEventListener('gestureend', preventNativeGesture);
    };
  }, []);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore
    }

    if (e.pointerType === 'touch') {
      // 記錄此輪觸控開始前的遮罩啟用狀態（確保雙指落下時比照滑鼠模式，不因第 1 指先落而誤改狀態）
      if (outputTouchesRef.current.size === 0) {
        touchSessionZoneRef.current = activeMaskZoneRef.current;
      }
      outputTouchesRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (outputTouchesRef.current.size >= 2) {
        const pts = Array.from(outputTouchesRef.current.values());
        const dist = Math.max(8, Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y));
        const midX = (pts[0].x + pts[1].x) / 2;
        const midY = (pts[0].y + pts[1].y) / 2;
        const hadArtworkDrag = dragRef.current.mode === 'artwork';
        const hadMapDrag = dragRef.current.mode === 'map';
        const hadViewDrag = dragRef.current.mode === 'view';
        const baseOffsetX = hadArtworkDrag
          ? dragRef.current.origOffsetX
          : outputConfig.artworkOffsetX || 0;
        const baseOffsetY = hadArtworkDrag
          ? dragRef.current.origOffsetY
          : outputConfig.artworkOffsetY || 0;
        const baseMapOffX = hadMapDrag
          ? dragRef.current.origOffsetX
          : mapPhoto?.offsetX || 0;
        const baseMapOffY = hadMapDrag
          ? dragRef.current.origOffsetY
          : mapPhoto?.offsetY || 0;
        const basePanX = hadViewDrag ? dragRef.current.origPanX : viewPan.x;
        const basePanY = hadViewDrag ? dragRef.current.origPanY : viewPan.y;

        // 還原第 1 指落下瞬間的微小拖動偏移
        if (hadArtworkDrag) {
          updateOutputConfig({
            artworkOffsetX: baseOffsetX,
            artworkOffsetY: baseOffsetY,
          });
        }
        if (hadMapDrag && mapPhoto) {
          updateMapPhoto({ offsetX: baseMapOffX, offsetY: baseMapOffY });
        }
        if (hadViewDrag) {
          setViewPan({ x: basePanX, y: basePanY });
        }
        dragRef.current.mode = null;

        const paperRect = paperRef.current?.getBoundingClientRect();
        const midPaper = paperRect
          ? clientToPaperPoint(midX, midY, paperRect, paper.width, paper.height)
          : null;

        // 1. 若已啟用地圖小遮罩：雙指縮放與平移地圖相片（含指北針旋轉反變換）
        if (
          showMapMask &&
          touchSessionZoneRef.current === 'map' &&
          dragTarget !== 'view' &&
          mapPhoto &&
          midPaper
        ) {
          const mcx = mapClipRect.x + mapClipRect.width / 2;
          const mcy = mapClipRect.y + mapClipRect.height / 2;
          const localMid = paperToMapLocalPoint(midPaper, { x: mcx, y: mcy }, mapCompassAngle);
          setActiveMaskZone('map');
          setIsDraggingArtwork(false);
          setIsPinchingArtwork(true);
          outputPinchRef.current = {
            mode: 'map',
            startDist: dist,
            startScale: mapPhoto.scale || 1,
            startOffsetX: baseMapOffX,
            startOffsetY: baseMapOffY,
            startRelX: localMid.x,
            startRelY: localMid.y,
            mapCenterX: mcx,
            mapCenterY: mcy,
          };
          return;
        }

        // 2. 若已啟用主遮罩區：雙指縮放與平移主畫布作品
        const pinchTarget = resolveOutputPinchTarget(
          touchSessionZoneRef.current === 'main',
          dragTarget
        );

        if (pinchTarget === 'artwork' && midPaper) {
          setActiveMaskZone('main');
          setIsDraggingArtwork(true);
          setIsPinchingArtwork(true);
          outputPinchRef.current = {
            mode: 'artwork',
            startDist: dist,
            startScale: outputConfig.artworkScale || 1,
            startOffsetX: baseOffsetX,
            startOffsetY: baseOffsetY,
            startPaperX: midPaper.x,
            startPaperY: midPaper.y,
          };
        } else {
          setActiveMaskZone('none');
          setIsDraggingArtwork(false);
          setIsPinchingArtwork(false);
          outputPinchRef.current = {
            mode: 'view',
            startDist: dist,
            startZoom: viewZoom,
            startMidX: midX,
            startMidY: midY,
            startPanX: basePanX,
            startPanY: basePanY,
          };
        }
        return;
      }
      if (outputPinchRef.current) return;
    }

    const paperRect = paperRef.current?.getBoundingClientRect();
    const downPaper = paperRect
      ? clientToPaperPoint(e.clientX, e.clientY, paperRect, paper.width, paper.height)
      : null;
    const targetEl = e.target as Element | null;

    // 優先級 1：拖曳位置略圖左下角「360° 連動指北針」
    if (showMapMask && e.button !== 1 && downPaper && targetEl?.closest?.('[data-map-compass="true"]')) {
      setActiveMaskZone('map');
      const nextAngle = computeCompassAngleFromPointer(mapCompassCenter, downPaper);
      setMapCompassAngle(nextAngle);
      dragRef.current = {
        mode: 'compass',
        startClientX: e.clientX,
        startClientY: e.clientY,
        origOffsetX: 0,
        origOffsetY: 0,
        origPanX: viewPan.x,
        origPanY: viewPan.y,
      };
      setIsDraggingArtwork(false);
      return;
    }

    // 優先級 2：拖曳位置略圖內之「紅色定位標記 / 紅色引線 / 藍色基準線 / OF-DP 支距文字」
    const pinHandleEl = targetEl?.closest?.('[data-map-pin-id]');
    if (showMapMask && e.button !== 1 && pinHandleEl) {
      const pinId = pinHandleEl.getAttribute('data-map-pin-id') || '';
      const pinPart = pinHandleEl.getAttribute('data-map-pin-part') || 'pin';
      const origPin = mapAnnotations.find((p) => p.id === pinId);
      if (origPin) {
        setSelectedMapPinId(pinId);
        setActiveMaskZone('map');
        const modeMap: Record<string, typeof dragRef.current.mode> = {
          pin: 'map_pin',
          leader: 'map_leader_end',
          ref1: 'map_ref_p1',
          ref2: 'map_ref_p2',
          label: 'map_label',
        };
        dragRef.current = {
          mode: modeMap[pinPart] || 'map_pin',
          startClientX: e.clientX,
          startClientY: e.clientY,
          origOffsetX: 0,
          origOffsetY: 0,
          origPanX: viewPan.x,
          origPanY: viewPan.y,
          pinId,
          origPin: {
            ...origPin,
            refLineP1: { ...origPin.refLineP1 },
            refLineP2: { ...origPin.refLineP2 },
          },
        };
        setIsDraggingArtwork(false);
        return;
      }
    }

    // 優先級 3：點擊「位置略圖遮罩」→ 其次「主遮罩區」→ 其餘視為遮罩區外恢復正常
    const canEditMask = e.button !== 1 && dragTarget !== 'view' && downPaper !== null;
    const clickedMapMask = Boolean(
      canEditMask && showMapMask && downPaper && isPointInClipRect(downPaper, mapClipRect)
    );
    const clickedMainMask = Boolean(
      canEditMask && !clickedMapMask && downPaper && isPointInClipRect(downPaper, clipRect)
    );

    if (clickedMapMask) {
      setActiveMaskZone('map');
      setSelectedMapPinId(null);
      if (mapPhoto) {
        dragRef.current = {
          mode: 'map',
          startClientX: e.clientX,
          startClientY: e.clientY,
          origOffsetX: mapPhoto.offsetX || 0,
          origOffsetY: mapPhoto.offsetY || 0,
          origPanX: viewPan.x,
          origPanY: viewPan.y,
        };
      } else {
        dragRef.current.mode = null;
      }
      setIsDraggingArtwork(false);
      return;
    }

    setSelectedMapPinId(null);

    if (clickedMainMask) {
      setActiveMaskZone('main');
      dragRef.current = {
        mode: 'artwork',
        startClientX: e.clientX,
        startClientY: e.clientY,
        origOffsetX: outputConfig.artworkOffsetX || 0,
        origOffsetY: outputConfig.artworkOffsetY || 0,
        origPanX: viewPan.x,
        origPanY: viewPan.y,
      };
      setIsDraggingArtwork(true);
      return;
    }

    setActiveMaskZone('none');
    dragRef.current = {
      mode: 'view',
      startClientX: e.clientX,
      startClientY: e.clientY,
      origOffsetX: outputConfig.artworkOffsetX || 0,
      origOffsetY: outputConfig.artworkOffsetY || 0,
      origPanX: viewPan.x,
      origPanY: viewPan.y,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'touch' && outputTouchesRef.current.has(e.pointerId)) {
      outputTouchesRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    }

    // 雙指捏合／外撥手勢：地圖小遮罩／主遮罩縮放對應畫布，其餘縮放預覽紙張
    if (outputPinchRef.current && outputTouchesRef.current.size >= 2) {
      const pts = Array.from(outputTouchesRef.current.values());
      const curDist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      const midX = (pts[0].x + pts[1].x) / 2;
      const midY = (pts[0].y + pts[1].y) / 2;
      const p = outputPinchRef.current;

      if (p.mode === 'map') {
        const paperRect = paperRef.current?.getBoundingClientRect();
        if (paperRect) {
          const curPaper = clientToPaperPoint(midX, midY, paperRect, paper.width, paper.height);
          const localCur = paperToMapLocalPoint(
            curPaper,
            { x: p.mapCenterX, y: p.mapCenterY },
            mapCompassAngle
          );
          const next = computeOutputArtworkPinch(
            p.startScale,
            p.startOffsetX,
            p.startOffsetY,
            p.startRelX,
            p.startRelY,
            p.startDist,
            curDist,
            localCur.x,
            localCur.y,
            0.3,
            6
          );
          updateMapPhoto({
            scale: next.artworkScale,
            offsetX: next.artworkOffsetX,
            offsetY: next.artworkOffsetY,
          });
        }
        return;
      }

      if (p.mode === 'artwork') {
        const paperRect = paperRef.current?.getBoundingClientRect();
        if (paperRect) {
          const curPaper = clientToPaperPoint(midX, midY, paperRect, paper.width, paper.height);
          const next = computeOutputArtworkPinch(
            p.startScale,
            p.startOffsetX,
            p.startOffsetY,
            p.startPaperX,
            p.startPaperY,
            p.startDist,
            curDist,
            curPaper.x,
            curPaper.y
          );
          updateOutputConfig(next);
        }
        return;
      }

      const nextZoom = Number(
        Math.min(2.6, Math.max(0.18, p.startZoom * (curDist / p.startDist))).toFixed(3)
      );
      const containerRect = previewContainerRef.current?.getBoundingClientRect();
      if (containerRect) {
        const cx = containerRect.left + containerRect.width / 2;
        const cy = containerRect.top + containerRect.height / 2;
        const ratio = nextZoom / Math.max(0.05, p.startZoom);
        const startRelX = p.startMidX - cx;
        const startRelY = p.startMidY - cy;
        const curRelX = midX - cx;
        const curRelY = midY - cy;
        setViewZoom(nextZoom);
        setViewPan({
          x: curRelX - ratio * (startRelX - p.startPanX),
          y: curRelY - ratio * (startRelY - p.startPanY),
        });
      } else {
        setViewZoom(nextZoom);
        setViewPan({
          x: p.startPanX + (midX - p.startMidX),
          y: p.startPanY + (midY - p.startMidY),
        });
      }
      return;
    }

    const d = dragRef.current;
    if (!d.mode) return;
    const dx = e.clientX - d.startClientX;
    const dy = e.clientY - d.startClientY;

    if (d.mode === 'compass') {
      const paperRect = paperRef.current?.getBoundingClientRect();
      if (paperRect) {
        const curPaper = clientToPaperPoint(e.clientX, e.clientY, paperRect, paper.width, paper.height);
        setMapCompassAngle(computeCompassAngleFromPointer(mapCompassCenter, curPaper));
      }
      return;
    }

    if (d.mode === 'view') {
      setViewPan({ x: d.origPanX + dx, y: d.origPanY + dy });
      return;
    }

    const worldDx = dx / Math.max(0.1, viewZoom);
    const worldDy = dy / Math.max(0.1, viewZoom);

    if (d.mode === 'map') {
      const localDelta = paperDeltaToMapLocalDelta({ x: worldDx, y: worldDy }, mapCompassAngle);
      updateMapPhoto({
        offsetX: Number((d.origOffsetX + localDelta.x).toFixed(1)),
        offsetY: Number((d.origOffsetY + localDelta.y).toFixed(1)),
      });
      return;
    }

    if (
      (d.mode === 'map_pin' ||
        d.mode === 'map_leader_end' ||
        d.mode === 'map_ref_p1' ||
        d.mode === 'map_ref_p2' ||
        d.mode === 'map_label') &&
      d.pinId &&
      d.origPin
    ) {
      const localDelta = paperDeltaToMapLocalDelta({ x: worldDx, y: worldDy }, mapCompassAngle);
      const r1 = (v: number) => Number(v.toFixed(1));
      if (d.mode === 'map_pin') {
        updateMapAnnotationPin(d.pinId, {
          x: r1(d.origPin.x + localDelta.x),
          y: r1(d.origPin.y + localDelta.y),
        });
      } else if (d.mode === 'map_leader_end') {
        updateMapAnnotationPin(d.pinId, {
          leaderEndX: r1(d.origPin.leaderEndX + localDelta.x),
          leaderEndY: r1(d.origPin.leaderEndY + localDelta.y),
        });
      } else if (d.mode === 'map_ref_p1') {
        updateMapAnnotationPin(d.pinId, {
          refLineP1: {
            x: r1(d.origPin.refLineP1.x + localDelta.x),
            y: r1(d.origPin.refLineP1.y + localDelta.y),
          },
        });
      } else if (d.mode === 'map_ref_p2') {
        updateMapAnnotationPin(d.pinId, {
          refLineP2: {
            x: r1(d.origPin.refLineP2.x + localDelta.x),
            y: r1(d.origPin.refLineP2.y + localDelta.y),
          },
        });
      } else if (d.mode === 'map_label') {
        updateMapAnnotationPin(d.pinId, {
          labelX: r1(d.origPin.labelX + localDelta.x),
          labelY: r1(d.origPin.labelY + localDelta.y),
          leaderEndX: r1(d.origPin.leaderEndX + localDelta.x),
          leaderEndY: r1(d.origPin.leaderEndY + localDelta.y),
        });
      }
      return;
    }

    updateOutputConfig({
      artworkOffsetX: Number((d.origOffsetX + worldDx).toFixed(1)),
      artworkOffsetY: Number((d.origOffsetY + worldDy).toFixed(1)),
    });
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'touch') {
      outputTouchesRef.current.delete(e.pointerId);
      if (outputPinchRef.current) {
        if (outputTouchesRef.current.size < 2) {
          outputPinchRef.current = null;
          setIsDraggingArtwork(false);
          setIsPinchingArtwork(false);
        }
        try {
          e.currentTarget.releasePointerCapture(e.pointerId);
        } catch {
          // ignore
        }
        return;
      }
    }

    if (!dragRef.current.mode) return;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    dragRef.current.mode = null;
    setIsDraggingArtwork(false);
  };

  const handleFieldChange = (field: keyof FrameData, value: string) => {
    updateOutputFrameField(field, value);
  };

  const artTransform = `translate(${(outputConfig.artworkOffsetX || 0).toFixed(2)}, ${(
    outputConfig.artworkOffsetY || 0
  ).toFixed(2)}) rotate(${(outputConfig.artworkAngle || 0).toFixed(2)}) scale(${Math.max(
    0.05,
    outputConfig.artworkScale || 1
  ).toFixed(4)})`;

  const scaleLabel = getScaleCompactLabel(scaleCtx);
  const frameData = outputConfig.frameData;

  return (
    <div id="output-workspace" className="flex-1 flex relative min-h-0 overflow-hidden bg-slate-200/80">
      {/* 左／中區：出圖表格遮罩即時預覽畫布（預設全寬顯示） */}
      <section className="flex-1 relative flex flex-col min-w-0 overflow-hidden">
        {/* 互動紙張預覽區域 */}
        <div
          ref={previewContainerRef}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          className={`flex-1 relative overflow-hidden flex items-center justify-center select-none touch-none ${
            dragTarget === 'view' ? 'cursor-grab active:cursor-grabbing' : 'cursor-move'
          }`}
        >
          <div
            ref={paperRef}
            style={{
              transform: `translate(${viewPan.x}px, ${viewPan.y}px) scale(${viewZoom})`,
              transformOrigin: 'center center',
              width: paper.width,
              height: paper.height,
            }}
            className="shrink-0 bg-white shadow-2xl ring-1 ring-slate-300 relative"
          >
            <svg
              width={paper.width}
              height={paper.height}
              viewBox={`${-paper.width / 2} ${-paper.height / 2} ${paper.width} ${paper.height}`}
              xmlns="http://www.w3.org/2000/svg"
              className="w-full h-full block"
            >
              <defs>
                <clipPath id="output-live-mask-clip">
                  <rect
                    x={clipRect.x}
                    y={clipRect.y}
                    width={clipRect.width}
                    height={clipRect.height}
                  />
                </clipPath>
                <clipPath id="output-live-map-clip">
                  <rect
                    x={mapClipRect.x}
                    y={mapClipRect.y}
                    width={mapClipRect.width}
                    height={mapClipRect.height}
                  />
                </clipPath>
              </defs>

              {/* 白色紙張基底 */}
              <rect
                x={-paper.width / 2}
                y={-paper.height / 2}
                width={paper.width}
                height={paper.height}
                fill="#ffffff"
              />

              {/* 編輯預覽輔助：半透明顯示超出遮罩區外的貼圖作品（方便拖曳對位） */}
              {outputConfig.showOverflowGhost && elementsSvgMarkup && (
                <g opacity={0.18} pointerEvents="none">
                  <g
                    transform={artTransform}
                    dangerouslySetInnerHTML={{ __html: elementsSvgMarkup }}
                  />
                </g>
              )}

              {/* 表格視窗遮罩裁切後之貼圖區作品（100% 清晰呈現） */}
              {elementsSvgMarkup && (
                <g clipPath="url(#output-live-mask-clip)">
                  <g
                    transform={artTransform}
                    dangerouslySetInnerHTML={{ __html: elementsSvgMarkup }}
                  />
                </g>
              )}

              {/* 左上角位置略圖固定邊界遮罩（A4：10×10cm、A3：15×15cm，與指北針同步旋轉） */}
              {showMapMask &&
                (mapPhoto || mapAnnotations.length > 0 ? (
                  <g id="output-live-map-inset">
                    <g clipPath="url(#output-live-map-clip)">
                      <rect
                        x={mapClipRect.x}
                        y={mapClipRect.y}
                        width={mapClipRect.width}
                        height={mapClipRect.height}
                        fill="#ffffff"
                      />
                      <g
                        transform={`translate(${mapCenter.x.toFixed(2)}, ${mapCenter.y.toFixed(
                          2
                        )}) rotate(${mapCompassAngle.toFixed(1)})`}
                      >
                        {mapPhoto && mapPhotoDraw && (
                          <g
                            transform={`translate(${(mapPhoto.offsetX || 0).toFixed(2)}, ${(
                              mapPhoto.offsetY || 0
                            ).toFixed(2)}) scale(${Math.max(0.15, mapPhoto.scale || 1).toFixed(4)})`}
                          >
                            <image
                              href={mapPhoto.dataUrl}
                              x={-mapPhotoDraw.drawW / 2}
                              y={-mapPhotoDraw.drawH / 2}
                              width={mapPhotoDraw.drawW}
                              height={mapPhotoDraw.drawH}
                              preserveAspectRatio="none"
                            />
                          </g>
                        )}

                        {/* 多組紅色定位標記（水滴點 + 紅色引線 + 藍色基準線 + 反向補償正向 OF/DP 支距文字） */}
                        {mapAnnotations.map((pin) => {
                          const isSel = pin.id === selectedMapPinId;
                          const ofText = formatOfDpLine('OF', pin.ofValue);
                          const dpText = formatOfDpLine('DP', pin.dpValue);
                          const counterDeg = -mapCompassAngle;
                          return (
                            <g key={pin.id} className="map-annotation-pin">
                              {pin.showRefLine !== false && (
                                <g>
                                  <line
                                    x1={pin.refLineP1.x}
                                    y1={pin.refLineP1.y}
                                    x2={pin.refLineP2.x}
                                    y2={pin.refLineP2.y}
                                    stroke="#2563eb"
                                    strokeWidth={2.2}
                                    strokeLinecap="round"
                                    className="pointer-events-none"
                                  />
                                  <circle
                                    cx={pin.refLineP1.x}
                                    cy={pin.refLineP1.y}
                                    r={11}
                                    fill="transparent"
                                    data-map-pin-id={pin.id}
                                    data-map-pin-part="ref1"
                                    className="cursor-move"
                                  />
                                  <circle
                                    cx={pin.refLineP1.x}
                                    cy={pin.refLineP1.y}
                                    r={isSel ? 4 : 2.6}
                                    fill={isSel ? '#ffffff' : '#2563eb'}
                                    stroke="#2563eb"
                                    strokeWidth={1.6}
                                    className="pointer-events-none"
                                  />
                                  <circle
                                    cx={pin.refLineP2.x}
                                    cy={pin.refLineP2.y}
                                    r={11}
                                    fill="transparent"
                                    data-map-pin-id={pin.id}
                                    data-map-pin-part="ref2"
                                    className="cursor-move"
                                  />
                                  <circle
                                    cx={pin.refLineP2.x}
                                    cy={pin.refLineP2.y}
                                    r={isSel ? 4 : 2.6}
                                    fill={isSel ? '#ffffff' : '#2563eb'}
                                    stroke="#2563eb"
                                    strokeWidth={1.6}
                                    className="pointer-events-none"
                                  />
                                </g>
                              )}

                              {/* 紅色引線 */}
                              <line
                                x1={pin.x}
                                y1={pin.y}
                                x2={pin.leaderEndX}
                                y2={pin.leaderEndY}
                                stroke="#dc2626"
                                strokeWidth={1.6}
                                strokeLinecap="round"
                                className="pointer-events-none"
                              />
                              {isSel && (
                                <>
                                  <circle
                                    cx={pin.leaderEndX}
                                    cy={pin.leaderEndY}
                                    r={11}
                                    fill="transparent"
                                    data-map-pin-id={pin.id}
                                    data-map-pin-part="leader"
                                    className="cursor-move"
                                  />
                                  <circle
                                    cx={pin.leaderEndX}
                                    cy={pin.leaderEndY}
                                    r={3.6}
                                    fill="#ffffff"
                                    stroke="#dc2626"
                                    strokeWidth={1.5}
                                    className="pointer-events-none"
                                  />
                                </>
                              )}

                              {/* 紅色水滴定位點（尖端精準對準 pin.x, pin.y） */}
                              <g
                                transform={`translate(${pin.x.toFixed(1)}, ${pin.y.toFixed(
                                  1
                                )}) rotate(${counterDeg.toFixed(1)})`}
                              >
                                <circle
                                  cx={0}
                                  cy={-10}
                                  r={15}
                                  fill="transparent"
                                  data-map-pin-id={pin.id}
                                  data-map-pin-part="pin"
                                  className="cursor-move"
                                />
                                {isSel && (
                                  <circle
                                    cx={0}
                                    cy={-14.5}
                                    r={11}
                                    fill="#dc2626"
                                    fillOpacity={0.2}
                                    className="pointer-events-none"
                                  />
                                )}
                                <path
                                  d="M 0 0 C -5 -6 -8 -10.5 -8 -14.5 A 8 8 0 1 1 8 -14.5 C 8 -10.5 5 -6 0 0 Z"
                                  fill="#dc2626"
                                  stroke="#ffffff"
                                  strokeWidth={1.3}
                                  className="pointer-events-none"
                                />
                                <circle
                                  cx={0}
                                  cy={-14.5}
                                  r={3}
                                  fill="#ffffff"
                                  className="pointer-events-none"
                                />
                              </g>

                              {/* 紅色 OF / DP 支距文字（反向補償旋轉保持水平正向可讀，可自由拖曳與點擊編輯） */}
                              <g
                                transform={`translate(${pin.labelX.toFixed(1)}, ${pin.labelY.toFixed(
                                  1
                                )}) rotate(${counterDeg.toFixed(1)})`}
                              >
                                <rect
                                  x={-6}
                                  y={-16}
                                  width={64}
                                  height={34}
                                  rx={4}
                                  fill={isSel ? 'rgba(220, 38, 38, 0.1)' : 'transparent'}
                                  stroke={isSel ? '#dc2626' : 'none'}
                                  strokeWidth={1}
                                  strokeDasharray="3 2"
                                  data-map-pin-id={pin.id}
                                  data-map-pin-part="label"
                                  className="cursor-move"
                                />
                                <text
                                  x={0}
                                  y={-2}
                                  fontSize={11.5}
                                  fontWeight={700}
                                  fill="#dc2626"
                                  stroke="#ffffff"
                                  strokeWidth={3}
                                  paintOrder="stroke"
                                  data-map-pin-id={pin.id}
                                  data-map-pin-part="label"
                                  className="cursor-move select-none"
                                >
                                  {ofText}
                                </text>
                                <text
                                  x={0}
                                  y={11}
                                  fontSize={11.5}
                                  fontWeight={700}
                                  fill="#dc2626"
                                  stroke="#ffffff"
                                  strokeWidth={3}
                                  paintOrder="stroke"
                                  data-map-pin-id={pin.id}
                                  data-map-pin-part="label"
                                  className="cursor-move select-none"
                                >
                                  {dpText}
                                </text>
                              </g>
                            </g>
                          );
                        })}
                      </g>
                    </g>
                  </g>
                ) : (
                  <rect
                    x={mapClipRect.x}
                    y={mapClipRect.y}
                    width={mapClipRect.width}
                    height={mapClipRect.height}
                    fill="rgba(248, 250, 252, 0.4)"
                    stroke="none"
                  />
                ))}

              {/* 表格遮罩圖層（內建欣中表格或繪圖區自訂表格） */}
              <g dangerouslySetInnerHTML={{ __html: tableMaskSvgMarkup }} />

              {/* 位置略圖外框「左下方」360° 可拖曳連動指北針（同步旋轉底圖與所有定位／支距標註） */}
              {showMapMask && (
                <g
                  id="output-live-map-compass"
                  transform={`translate(${mapCompassCenter.x.toFixed(1)}, ${mapCompassCenter.y.toFixed(1)})`}
                  data-map-compass="true"
                  onDoubleClick={(e) => {
                    e.stopPropagation();
                    setMapCompassAngle(0);
                    showToast('指北針已歸零至正北 0°');
                  }}
                  className="cursor-grab active:cursor-grabbing"
                >
                  <circle cx={0} cy={0} r={28} fill="transparent" data-map-compass="true" />
                  <circle
                    cx={0}
                    cy={0}
                    r={22}
                    fill="#ffffff"
                    fillOpacity={0.96}
                    stroke={activeMaskZone === 'map' ? '#dc2626' : '#334155'}
                    strokeWidth={1.6}
                    className="pointer-events-none"
                  />
                  <circle
                    cx={0}
                    cy={0}
                    r={18.5}
                    fill="none"
                    stroke="#cbd5e1"
                    strokeWidth={0.9}
                    strokeDasharray="2 2"
                    className="pointer-events-none"
                  />
                  <g transform={`rotate(${mapCompassAngle.toFixed(1)})`} className="pointer-events-none">
                    <polygon points="0,-16 -5.2,1 0,-2.5 5.2,1" fill="#dc2626" />
                    <polygon points="0,16 -5.2,-1 0,2.5 5.2,-1" fill="#94a3b8" />
                    <circle cx={0} cy={0} r={2.2} fill="#0f172a" />
                    <text
                      x={0}
                      y={-17.5}
                      textAnchor="middle"
                      fontSize={8.5}
                      fontWeight={800}
                      fill="#dc2626"
                      stroke="#ffffff"
                      strokeWidth={2}
                      paintOrder="stroke"
                    >
                      N
                    </text>
                  </g>
                  <text
                    x={0}
                    y={32}
                    textAnchor="middle"
                    fontSize={9.5}
                    fontWeight={700}
                    fill="#334155"
                    fontFamily="monospace"
                    className="pointer-events-none"
                  >
                    {`${Math.round(mapCompassAngle)}°`}
                  </text>
                </g>
              )}

              {/* 點擊主遮罩區啟用／拖曳對位／雙指縮放時，於最上層清晰顯示主遮罩虛線框 */}
              {(activeMaskZone === 'main' || isDraggingArtwork) && (
                <rect
                  x={clipRect.x}
                  y={clipRect.y}
                  width={clipRect.width}
                  height={clipRect.height}
                  fill="none"
                  stroke="#2563eb"
                  strokeWidth={2.5}
                  strokeDasharray="10 6"
                  pointerEvents="none"
                />
              )}

              {/* 點擊左上角地圖小遮罩啟用時，於最上層清晰顯示地圖遮罩虛線框 */}
              {showMapMask && activeMaskZone === 'map' && (
                <rect
                  x={mapClipRect.x}
                  y={mapClipRect.y}
                  width={mapClipRect.width}
                  height={mapClipRect.height}
                  fill="none"
                  stroke="#059669"
                  strokeWidth={2.5}
                  strokeDasharray="10 6"
                  pointerEvents="none"
                />
              )}
            </svg>

            {/* 尚未匯入地圖相片且尚無定位標記時，於小遮罩中央顯示精簡純圖標匯入入口（僅預覽顯示，不列入出圖） */}
            {showMapMask && !mapPhoto && mapAnnotations.length === 0 && (
              <div
                style={{
                  left: mapClipRect.x + paper.width / 2,
                  top: mapClipRect.y + paper.height / 2,
                  width: mapClipRect.width,
                  height: mapClipRect.height,
                }}
                className="pointer-events-none absolute flex items-center justify-center"
              >
                <div className="pointer-events-auto flex flex-col items-center gap-1.5">
                  <button
                    type="button"
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={() => mapFileInputRef.current?.click()}
                    data-tooltip={`匯入地圖相片（${mapSizeCm}×${mapSizeCm}cm，僅限 PNG / JPEG）`}
                    data-tooltip-pos="bottom"
                    aria-label={`匯入 ${mapSizeCm}×${mapSizeCm}cm 地圖相片`}
                    className="px-3.5 py-2 rounded-2xl bg-white/90 hover:bg-emerald-50 border border-slate-300/90 hover:border-emerald-400 text-slate-600 hover:text-emerald-700 shadow-sm flex flex-col items-center gap-1 transition"
                  >
                    <ImagePlus className="w-6 h-6" />
                    <span className="font-mono text-xs font-bold tracking-tight">
                      {mapSizeCm}×{mapSizeCm}cm
                    </span>
                  </button>
                  <button
                    type="button"
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={addMapAnnotationPin}
                    className="px-2.5 py-1 rounded-full bg-rose-600/90 hover:bg-rose-700 text-white text-[11px] font-bold shadow-sm flex items-center gap-1 transition"
                  >
                    <MapPin className="w-3 h-3" />
                    <span>新增 OF/DP 標記</span>
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* 遮罩區或地圖小遮罩啟用／雙指縮放時浮動顯示目前比例與快速新增／編輯標記列 */}
          {(activeMaskZone === 'main' || (isPinchingArtwork && activeMaskZone !== 'map')) && (
            <div className="pointer-events-none absolute top-3 left-1/2 -translate-x-1/2 px-3 py-1 rounded-full bg-blue-600/85 backdrop-blur-md text-white font-mono text-xs font-semibold shadow-lg z-20 flex items-center gap-1.5">
              <span className="w-1.5 h-1.5 rounded-full bg-white animate-pulse" />
              <span>{Math.round((outputConfig.artworkScale || 1) * 100)}%</span>
            </div>
          )}
          {showMapMask && (activeMaskZone === 'map' || selectedMapPin) && (
            <div
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => e.stopPropagation()}
              className="absolute top-3 left-1/2 -translate-x-1/2 z-20 flex flex-wrap items-center justify-center gap-1.5 max-w-[94vw] px-2.5 py-1.5 rounded-2xl bg-white/95 backdrop-blur-md border border-emerald-300 shadow-lg text-xs"
            >
              <span className="px-2 py-0.5 rounded-full bg-emerald-600 text-white font-mono text-[11px] font-bold">
                {mapSizeCm}×{mapSizeCm}cm
                {mapPhoto ? ` · ${Math.round((mapPhoto.scale || 1) * 100)}%` : ''}
                {` · ${Math.round(mapCompassAngle)}°`}
              </span>
              <button
                type="button"
                onClick={addMapAnnotationPin}
                className="px-2 py-0.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-bold flex items-center gap-1 transition"
              >
                <Plus className="w-3 h-3" />
                <span>新增 OF/DP</span>
              </button>
              {mapCompassAngle !== 0 && (
                <button
                  type="button"
                  onClick={() => setMapCompassAngle(0)}
                  className="px-1.5 py-0.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-600 text-[11px] font-semibold"
                >
                  指北 0°
                </button>
              )}
              {selectedMapPin && (
                <>
                  <div className="h-4 w-px bg-slate-200 mx-0.5" />
                  <label className="flex items-center gap-1 bg-rose-50/70 border border-rose-200 rounded-lg px-1.5 py-0.5">
                    <span className="text-[10.5px] font-bold text-rose-600">OF</span>
                    <input
                      type="text"
                      value={selectedMapPin.ofValue}
                      onChange={(e) =>
                        updateMapAnnotationPin(selectedMapPin.id, { ofValue: e.target.value })
                      }
                      className="w-12 bg-transparent font-mono text-[11px] font-bold text-slate-800 focus:outline-none"
                    />
                  </label>
                  <label className="flex items-center gap-1 bg-rose-50/70 border border-rose-200 rounded-lg px-1.5 py-0.5">
                    <span className="text-[10.5px] font-bold text-rose-600">DP</span>
                    <input
                      type="text"
                      value={selectedMapPin.dpValue}
                      onChange={(e) =>
                        updateMapAnnotationPin(selectedMapPin.id, { dpValue: e.target.value })
                      }
                      className="w-12 bg-transparent font-mono text-[11px] font-bold text-slate-800 focus:outline-none"
                    />
                  </label>
                  <button
                    type="button"
                    onClick={() =>
                      updateMapAnnotationPin(selectedMapPin.id, {
                        showRefLine: selectedMapPin.showRefLine === false,
                      })
                    }
                    className={`px-1.5 py-0.5 rounded-lg text-[10.5px] font-semibold border ${
                      selectedMapPin.showRefLine !== false
                        ? 'border-blue-300 bg-blue-50 text-blue-700'
                        : 'border-slate-200 bg-slate-100 text-slate-500'
                    }`}
                  >
                    藍線
                  </button>
                  <button
                    type="button"
                    onClick={() => deleteMapAnnotationPin(selectedMapPin.id)}
                    aria-label="刪除此定位標記"
                    className="p-1 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-600 transition"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedMapPinId(null)}
                    aria-label="結束編輯標記"
                    className="p-1 rounded-lg hover:bg-slate-100 text-slate-400 hover:text-slate-700"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </>
              )}
            </div>
          )}

          {/* 隱藏狀態下，於右側邊緣顯示極簡純圖標拉把，需要時一點即開 */}
          {!panelOpen && (
            <button
              type="button"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={() => setPanelOpen(true)}
              data-tooltip="展開表格功能區"
              data-tooltip-pos="left"
              aria-label="展開表格功能區"
              className="absolute right-0 top-1/2 -translate-y-1/2 z-20 w-9 h-12 rounded-l-2xl bg-white/95 hover:bg-emerald-50 border border-r-0 border-slate-300/90 hover:border-emerald-400 shadow-lg text-emerald-700 flex items-center justify-center transition"
            >
              <PanelRightOpen className="w-4 h-4" />
            </button>
          )}

          {/* 若貼圖區尚無物件，於底部浮動精簡提示並提供快捷前往按鈕 */}
          {stampElements.length === 0 && (
            <div
              onPointerDown={(e) => e.stopPropagation()}
              className="absolute bottom-4 left-1/2 -translate-x-1/2 px-3.5 py-1.5 rounded-full bg-slate-900/80 backdrop-blur-md text-white text-xs shadow-xl flex items-center gap-2.5 z-20"
            >
              <span>貼圖區尚無作品</span>
              <button
                type="button"
                onClick={() => setWorkspaceMode('STAMP')}
                data-tooltip="前往貼圖區貼上圖塊"
                data-tooltip-pos="top"
                aria-label="前往貼圖區"
                className="w-7 h-7 rounded-full bg-blue-500 hover:bg-blue-400 text-white flex items-center justify-center transition"
              >
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </div>
      </section>

      {/* 右側：隱藏式表格功能區抽屜（點擊才展開，不擠壓預覽紙張） */}
      {panelOpen && (
        <aside
          id="output-table-panel"
          className="absolute top-0 right-0 bottom-0 w-80 lg:w-96 max-w-[92vw] bg-white/98 backdrop-blur-md border-l border-slate-200 shadow-2xl flex flex-col min-h-0 z-30 no-print"
        >
          {/* 面板標題與分頁切換 */}
          <div className="shrink-0 px-3 pt-3 pb-2 border-b border-slate-200 bg-slate-50/90">
            <div className="flex items-center justify-between gap-2 mb-2">
              <div className="min-w-0">
                <h2 className="text-xs font-extrabold text-slate-800 flex items-center gap-1.5">
                  <Table2 className="w-4 h-4 text-emerald-600" />
                  <span>表格功能區</span>
                </h2>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    autoFitOutputArtwork(customBlocks);
                    showToast('已自動將貼圖作品置中適配表格遮罩視窗');
                  }}
                  data-tooltip="自動適配貼圖作品至表格視窗"
                  data-tooltip-pos="bottom"
                  aria-label="自動適配"
                  className="w-7 h-7 rounded-lg bg-blue-50 border border-blue-200 text-blue-700 hover:bg-blue-100 flex items-center justify-center transition"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setPanelOpen(false)}
                  data-tooltip="隱藏表格功能區 (Esc)"
                  data-tooltip-pos="bottom"
                  aria-label="隱藏表格功能區"
                  className="w-7 h-7 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-500 hover:text-slate-800 flex items-center justify-center transition"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

          <div className="grid grid-cols-3 gap-1 bg-slate-200/70 p-0.5 rounded-lg text-[11px]">
            <button
              type="button"
              onClick={() => setPanelTab('templates')}
              className={`py-1.5 rounded-md font-bold transition ${
                panelTab === 'templates'
                  ? 'bg-white text-slate-900 shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              表格遮罩
            </button>
            <button
              type="button"
              onClick={() => setPanelTab('fields')}
              className={`py-1.5 rounded-md font-bold transition ${
                panelTab === 'fields'
                  ? 'bg-white text-slate-900 shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              表頭欄位
            </button>
            <button
              type="button"
              onClick={() => setPanelTab('align')}
              className={`py-1.5 rounded-md font-bold flex items-center justify-center gap-1 transition ${
                panelTab === 'align'
                  ? 'bg-white text-slate-900 shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <SlidersHorizontal className="w-3 h-3" />
              <span>遮罩對位</span>
            </button>
          </div>
        </div>

        {/* 面板主內容捲動區 */}
        <div className="flex-1 overflow-y-auto p-3 space-y-4 text-xs">
          {/* ============ TAB 1：表格遮罩與紙張規格 ============ */}
          {panelTab === 'templates' && (
            <>
              <div>
                <div className="text-[11px] font-bold text-slate-600 mb-1.5">一、出圖紙張規格</div>
                <div className="grid grid-cols-2 gap-1.5">
                  {PAPER_SIZE_LIST.map((sizeKey) => {
                    const spec = OUTPUT_PAPER_SIZES[sizeKey];
                    const active = outputConfig.paperSize === sizeKey;
                    return (
                      <button
                        key={sizeKey}
                        type="button"
                        onClick={() => updateOutputConfig({ paperSize: sizeKey })}
                        className={`px-2.5 py-1.5 rounded-lg border text-left transition ${
                          active
                            ? 'border-blue-500 bg-blue-50 text-blue-800 font-bold'
                            : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 font-medium'
                        }`}
                      >
                        <div className="text-[11.5px]">{spec.shortLabel}</div>
                        <div className="text-[10px] opacity-70 font-mono">
                          {spec.mmWidth}×{spec.mmHeight}mm
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <div className="text-[11px] font-bold text-slate-600 mb-1.5">
                  二、內建表格遮罩樣式
                </div>
                <div className="space-y-1.5">
                  {BUILTIN_OUTPUT_TEMPLATES.map((tpl) => {
                    const active = outputConfig.templateId === tpl.id;
                    return (
                      <button
                        key={tpl.id}
                        type="button"
                        onClick={() => {
                          selectOutputTemplate(tpl.id, customBlocks);
                          showToast(`已切換出圖表格：${tpl.name}`);
                        }}
                        className={`w-full text-left px-3 py-2 rounded-xl border transition flex items-start justify-between gap-2 ${
                          active
                            ? 'border-emerald-500 bg-emerald-50/70 ring-1 ring-emerald-200'
                            : 'border-slate-200 bg-white hover:bg-slate-50'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-bold text-slate-800 truncate">
                            {tpl.name}
                          </div>
                          <div className="text-[10.5px] text-slate-500 leading-snug mt-0.5">
                            {tpl.description}
                          </div>
                        </div>
                        {active && (
                          <span className="shrink-0 w-5 h-5 rounded-full bg-emerald-600 text-white flex items-center justify-center mt-0.5">
                            <Check className="w-3 h-3" />
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* 由繪圖區建立的自訂表格 */}
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <span className="text-[11px] font-bold text-slate-600">
                    三、自訂表格（由繪圖區建立）
                  </span>
                  {customBlocks.length > customTableTemplates.length && (
                    <button
                      type="button"
                      onClick={() => setShowAllCustomBlocks((v) => !v)}
                      className="text-[10.5px] font-semibold text-blue-600 hover:underline"
                    >
                      {showAllCustomBlocks ? '僅顯示圖表分類' : '顯示全部自訂圖塊'}
                    </button>
                  )}
                </div>

                {customTableTemplates.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-3 text-center space-y-2">
                    <p className="text-[11px] text-slate-500 leading-relaxed">
                      尚無自訂表格。可於「繪圖區」繪製專屬表格後，框選拖曳至右側圖庫「6. 圖表」分類，即可在此套用為出圖遮罩。
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        setActiveCategory('FRAME_BLOCK');
                        setWorkspaceMode('DRAW');
                        showToast('已切換至繪圖區並開啟「6. 圖表」分類，畫完框選拖至右側即可建立表格');
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white border border-slate-300 hover:border-blue-400 text-slate-700 hover:text-blue-700 text-[11px] font-semibold transition"
                    >
                      <PenTool className="w-3 h-3" />
                      <span>前往繪圖區自繪表格</span>
                    </button>
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    {customTableTemplates.map((tpl) => {
                      const active = outputConfig.templateId === tpl.id;
                      const cb = tpl.customBlock;
                      const bw = Math.max(40, cb?.customBounds?.width ?? 120);
                      const bh = Math.max(40, cb?.customBounds?.height ?? 120);
                      const pad = Math.max(bw, bh) * 0.1;
                      return (
                        <button
                          key={tpl.id}
                          type="button"
                          onClick={() => {
                            selectOutputTemplate(tpl.id, customBlocks);
                            showToast(`已套用自訂表格遮罩：${tpl.name}`);
                          }}
                          className={`w-full text-left px-2.5 py-2 rounded-xl border transition flex items-center gap-2.5 ${
                            active
                              ? 'border-emerald-500 bg-emerald-50/70 ring-1 ring-emerald-200'
                              : 'border-slate-200 bg-white hover:bg-slate-50'
                          }`}
                        >
                          <div className="w-10 h-12 shrink-0 rounded-md bg-white border border-slate-200 overflow-hidden flex items-center justify-center">
                            {cb && (
                              <svg
                                viewBox={`${-bw / 2 - pad} ${-bh / 2 - pad} ${bw + pad * 2} ${bh + pad * 2}`}
                                className="w-full h-full"
                                dangerouslySetInnerHTML={{ __html: cb.svgTemplate }}
                              />
                            )}
                          </div>
                          <div className="flex-1 min-w-0">
                            <div className="text-xs font-bold text-slate-800 truncate">
                              {tpl.name}
                            </div>
                            <div className="text-[10px] text-slate-500">自訂表格遮罩</div>
                          </div>
                          {active && (
                            <span className="shrink-0 w-5 h-5 rounded-full bg-emerald-600 text-white flex items-center justify-center">
                              <Check className="w-3 h-3" />
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </>
          )}

          {/* ============ TAB 2：表格表頭與工程資料欄位 ============ */}
          {panelTab === 'fields' && (
            <>
              {!activeTemplate.hasHeaderFields ? (
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-[11px] text-slate-600 space-y-2 leading-relaxed">
                  <div className="font-bold text-slate-800">
                    目前所選「{activeTemplate.name}」不含內建工程表頭欄位
                  </div>
                  <p>
                    若要編輯工程類別、施工日期、許可證號、派工編號、工程位置與承裝商，請於「表格遮罩」分頁選擇內建標準表格；若使用自訂表格，文字可直接於繪圖區繪製。
                  </p>
                  <button
                    type="button"
                    onClick={() => setPanelTab('templates')}
                    className="px-2.5 py-1 rounded-lg bg-white border border-slate-300 hover:bg-slate-100 text-slate-700 font-semibold"
                  >
                    返回選擇表格遮罩
                  </button>
                </div>
              ) : (
                <div className="space-y-3">
                  {/* 案件基本資料連動提示與一鍵還原列 */}
                  {(() => {
                    const overrides = outputConfig.frameManualOverrides || {};
                    const overrideCount = countFrameManualOverrides(overrides);
                    const renderOverrideBadge = (field: keyof FrameData) =>
                      overrides[field] ? (
                        <span className="ml-1 px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 text-[9.5px] font-semibold">
                          手動
                        </span>
                      ) : null;

                    return (
                      <>
                        <div className="rounded-xl bg-blue-50/70 border border-blue-200/80 p-2.5 space-y-2">
                          <div className="flex items-start justify-between gap-2">
                            <p className="text-[10.5px] text-blue-900 leading-relaxed">
                              出圖表手動改字僅套用於本次出圖，<strong>不會回寫案件基本資料</strong>。
                            </p>
                            {overrideCount > 0 && (
                              <span className="shrink-0 px-1.5 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[10px] font-bold">
                                已改 {overrideCount} 欄
                              </span>
                            )}
                          </div>
                          <div className="grid grid-cols-2 gap-1.5">
                            <button
                              type="button"
                              onClick={openCaseInfoModal}
                              className="inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded-lg bg-white border border-blue-200 hover:bg-blue-100/70 text-[11px] font-semibold text-blue-700 transition"
                            >
                              <ClipboardList className="w-3.5 h-3.5" />
                              <span>編輯案件資料</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                syncOutputFrameFromCaseInfo();
                                showToast('已將出圖表欄位帶回案件基本資料');
                              }}
                              className={`inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded-lg border text-[11px] font-semibold transition ${
                                overrideCount > 0
                                  ? 'bg-amber-500 border-amber-500 text-white hover:bg-amber-600 shadow-2xs'
                                  : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-100'
                              }`}
                            >
                              <RotateCcw className="w-3 h-3" />
                              <span>帶回案件資料</span>
                            </button>
                          </div>
                        </div>

                        <div>
                          <label className="block text-[11px] font-bold text-slate-600 mb-1">
                            工程類別標題{renderOverrideBadge('projectTitle')}
                          </label>
                          <input
                            type="text"
                            value={frameData.projectTitle ?? DEFAULT_PROJECT_CATEGORIES[0]}
                            onChange={(e) => handleFieldChange('projectTitle', e.target.value)}
                            className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg focus:outline-none focus:border-blue-500"
                          />
                          <div className="flex flex-wrap gap-1 mt-1.5">
                            {DEFAULT_PROJECT_CATEGORIES.map((category) => {
                              const active = (frameData.projectTitle || '').trim() === category;
                              return (
                                <button
                                  key={category}
                                  type="button"
                                  onClick={() => handleFieldChange('projectTitle', category)}
                                  className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border transition ${
                                    active
                                      ? 'bg-blue-600 border-blue-600 text-white'
                                      : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-blue-50 hover:text-blue-700'
                                  }`}
                                >
                                  {category}
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        <div className="grid grid-cols-2 gap-2">
                          <div>
                            <label className="block text-[11px] font-bold text-slate-600 mb-1">
                              圖區{renderOverrideBadge('zone')}
                            </label>
                            <input
                              type="text"
                              value={frameData.zone}
                              onChange={(e) => handleFieldChange('zone', e.target.value)}
                              placeholder="例：A3-01、711區"
                              className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg focus:outline-none focus:border-blue-500"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] font-bold text-slate-600 mb-1">
                              施工／竣工日期{renderOverrideBadge('date')}
                            </label>
                            <input
                              type="text"
                              value={frameData.date}
                              onChange={(e) => handleFieldChange('date', e.target.value)}
                              placeholder="例：115.02.08~115.02.10"
                              className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg focus:outline-none focus:border-blue-500"
                            />
                          </div>
                        </div>

                        <div className="grid grid-cols-2 gap-2">
                          <div>
                            <label className="block text-[11px] font-bold text-slate-600 mb-1">
                              挖路許可證號{renderOverrideBadge('permitNo')}
                            </label>
                            <input
                              type="text"
                              value={frameData.permitNo}
                              onChange={(e) => handleFieldChange('permitNo', e.target.value)}
                              className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg focus:outline-none focus:border-blue-500"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] font-bold text-slate-600 mb-1">
                              派工編號{renderOverrideBadge('dispatchNo')}
                            </label>
                            <input
                              type="text"
                              value={frameData.dispatchNo}
                              onChange={(e) => handleFieldChange('dispatchNo', e.target.value)}
                              className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg focus:outline-none focus:border-blue-500"
                            />
                          </div>
                        </div>

                        <div className="grid grid-cols-2 gap-2">
                          <div>
                            <label className="block text-[11px] font-bold text-slate-600 mb-1">
                              工程編號{renderOverrideBadge('jobNo')}
                            </label>
                            <input
                              type="text"
                              value={frameData.jobNo}
                              onChange={(e) => handleFieldChange('jobNo', e.target.value)}
                              className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg focus:outline-none focus:border-blue-500"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] font-bold text-slate-600 mb-1">
                              承裝商{renderOverrideBadge('contractor')}
                            </label>
                            <input
                              type="text"
                              value={frameData.contractor}
                              onChange={(e) => handleFieldChange('contractor', e.target.value)}
                              className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg focus:outline-none focus:border-blue-500"
                            />
                          </div>
                        </div>

                        <div>
                          <label className="block text-[11px] font-bold text-slate-600 mb-1">
                            工程位置{renderOverrideBadge('address')}
                          </label>
                          <input
                            type="text"
                            value={frameData.address}
                            onChange={(e) => handleFieldChange('address', e.target.value)}
                            className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg focus:outline-none focus:border-blue-500"
                          />
                        </div>

                        <div>
                          <label className="block text-[11px] font-bold text-slate-600 mb-1">
                            備註{activeTemplate.hasNoteField ? '' : '（切換延伸表／A3 表時顯示）'}
                            {renderOverrideBadge('note')}
                          </label>
                          <textarea
                            rows={2}
                            value={frameData.note || ''}
                            onChange={(e) => handleFieldChange('note', e.target.value)}
                            className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg focus:outline-none focus:border-blue-500 resize-none"
                          />
                        </div>
                      </>
                    );
                  })()}

                  <div className="rounded-xl bg-slate-50 border border-slate-200 px-3 py-2 flex items-center justify-between">
                    <div>
                      <div className="text-[10.5px] text-slate-500">表格比例欄（同步專案比例）</div>
                      <div className="text-xs font-bold text-slate-800">{scaleLabel}</div>
                    </div>
                    <button
                      type="button"
                      onClick={openSettingsModal}
                      className="px-2 py-1 rounded-lg bg-white border border-slate-300 hover:bg-slate-100 text-[11px] font-semibold text-slate-700"
                    >
                      調整比例
                    </button>
                  </div>
                </div>
              )}
            </>
          )}

          {/* ============ TAB 3：貼圖作品遮罩對位與裁切微調 ============ */}
          {panelTab === 'align' && (
            <div className="space-y-4">
              <div>
                <div className="text-[11px] font-bold text-slate-600 mb-1.5">快速對位</div>
                <div className="grid grid-cols-3 gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      autoFitOutputArtwork(customBlocks);
                      showToast('已自動適配貼圖作品至表格遮罩視窗');
                    }}
                    className="px-2 py-1.5 rounded-lg bg-blue-600 text-white hover:bg-blue-700 font-bold text-[11px] transition"
                  >
                    自動適配
                  </button>
                  <button
                    type="button"
                    onClick={() => updateOutputConfig({ artworkScale: 1 })}
                    className="px-2 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-semibold text-[11px]"
                  >
                    1:1 原比例
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      resetOutputArtworkTransform();
                      showToast('已重設貼圖作品位置與比例');
                    }}
                    className="px-2 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-semibold text-[11px]"
                  >
                    歸零置中
                  </button>
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <span className="text-[11px] font-bold text-slate-600">作品縮放比例</span>
                  <span className="font-mono font-bold text-blue-700">
                    {Math.round((outputConfig.artworkScale || 1) * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={15}
                  max={400}
                  step={1}
                  value={Math.round((outputConfig.artworkScale || 1) * 100)}
                  onChange={(e) =>
                    updateOutputConfig({
                      artworkScale: Number((Number(e.target.value) / 100).toFixed(3)),
                    })
                  }
                  className="w-full accent-blue-600 cursor-pointer"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <span className="text-[11px] font-bold text-slate-600">作品旋轉角度</span>
                  <span className="font-mono font-semibold text-slate-700">
                    {outputConfig.artworkAngle || 0}°
                  </span>
                </div>
                <div className="grid grid-cols-4 gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      updateOutputConfig({
                        artworkAngle: ((outputConfig.artworkAngle || 0) - 90) % 360,
                      })
                    }
                    className="py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 flex items-center justify-center gap-0.5 text-[11px] font-semibold"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>-90°</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => updateOutputConfig({ artworkAngle: 0 })}
                    className="py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-[11px] font-semibold"
                  >
                    0°
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      updateOutputConfig({
                        artworkAngle: ((outputConfig.artworkAngle || 0) + 90) % 360,
                      })
                    }
                    className="py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 flex items-center justify-center gap-0.5 text-[11px] font-semibold"
                  >
                    <RotateCw className="w-3 h-3" />
                    <span>+90°</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => updateOutputConfig({ artworkAngle: 180 })}
                    className="py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-[11px] font-semibold"
                  >
                    180°
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">
                    水平偏移 X (px)
                  </label>
                  <input
                    type="number"
                    step={5}
                    value={Math.round(outputConfig.artworkOffsetX || 0)}
                    onChange={(e) =>
                      updateOutputConfig({ artworkOffsetX: Number(e.target.value) || 0 })
                    }
                    className="w-full px-2 py-1 text-xs font-mono border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">
                    垂直偏移 Y (px)
                  </label>
                  <input
                    type="number"
                    step={5}
                    value={Math.round(outputConfig.artworkOffsetY || 0)}
                    onChange={(e) =>
                      updateOutputConfig({ artworkOffsetY: Number(e.target.value) || 0 })
                    }
                    className="w-full px-2 py-1 text-xs font-mono border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              {/* 左上角地圖相片小遮罩（A4：10×10cm、A3：15×15cm） */}
              <div className="pt-2 border-t border-slate-200 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-bold text-slate-700">
                    地圖相片小遮罩（{mapSizeCm}×{mapSizeCm}cm）
                  </span>
                  <button
                    type="button"
                    onClick={handleToggleMapMask}
                    className={`px-2 py-0.5 rounded-full text-[10.5px] font-bold border flex items-center gap-1 transition ${
                      showMapMask
                        ? 'border-emerald-300 bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                        : 'border-slate-300 bg-slate-100 text-slate-500 hover:bg-slate-200'
                    }`}
                  >
                    {showMapMask ? (
                      <Eye className="w-3 h-3" />
                    ) : (
                      <EyeOff className="w-3 h-3" />
                    )}
                    <span>{showMapMask ? '顯示中' : '已隱藏'}</span>
                  </button>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => mapFileInputRef.current?.click()}
                    className="flex-1 py-1.5 px-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold flex items-center justify-center gap-1.5 transition"
                  >
                    <ImagePlus className="w-3.5 h-3.5" />
                    <span>{mapPhoto ? '更換地圖相片' : '匯入地圖相片'}</span>
                  </button>
                  {mapPhoto && (
                    <>
                      <button
                        type="button"
                        onClick={() => updateMapPhoto({ offsetX: 0, offsetY: 0, scale: 1 })}
                        className="px-2 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-[11px] font-semibold"
                      >
                        重設
                      </button>
                      <button
                        type="button"
                        onClick={handleClearMapPhoto}
                        data-tooltip="移除地圖相片"
                        data-tooltip-pos="top"
                        aria-label="移除地圖相片"
                        className="p-1.5 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-600 transition"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </>
                  )}
                </div>
                {mapPhoto && (
                  <div className="space-y-1.5 pt-1">
                    {mapPhoto.fileName && (
                      <div className="text-[10.5px] text-slate-500 truncate">
                        {mapPhoto.fileName}
                      </div>
                    )}
                    <div className="flex items-center justify-between">
                      <span className="text-[10.5px] font-semibold text-slate-600">
                        地圖相片縮放
                      </span>
                      <span className="font-mono text-[11px] font-bold text-emerald-700">
                        {Math.round((mapPhoto.scale || 1) * 100)}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={30}
                      max={600}
                      step={1}
                      value={Math.round((mapPhoto.scale || 1) * 100)}
                      onChange={(e) =>
                        updateMapPhoto({
                          scale: Number((Number(e.target.value) / 100).toFixed(3)),
                        })
                      }
                      className="w-full accent-emerald-600 cursor-pointer"
                    />
                  </div>
                )}

                {/* 360° 連動指北針旋轉控制（同步旋轉略圖底圖與所有標註） */}
                <div className="pt-2 border-t border-slate-100 space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[10.5px] font-bold text-slate-600 flex items-center gap-1">
                      <Compass className="w-3.5 h-3.5 text-rose-600" />
                      <span>360° 連動指北針</span>
                    </span>
                    <span className="font-mono text-[11px] font-bold text-rose-600">
                      {Math.round(mapCompassAngle)}°
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={359}
                    step={1}
                    value={Math.round(mapCompassAngle)}
                    onChange={(e) => setMapCompassAngle(Number(e.target.value))}
                    className="w-full accent-rose-600 cursor-pointer"
                  />
                  <div className="grid grid-cols-4 gap-1">
                    {[0, 90, 180, 270].map((deg) => (
                      <button
                        key={deg}
                        type="button"
                        onClick={() => setMapCompassAngle(deg)}
                        className={`py-1 rounded-md text-[10.5px] font-mono font-semibold border transition ${
                          Math.round(mapCompassAngle) === deg
                            ? 'border-rose-500 bg-rose-50 text-rose-700'
                            : 'border-slate-200 bg-white hover:bg-slate-50 text-slate-600'
                        }`}
                      >
                        {deg}°
                      </button>
                    ))}
                  </div>
                </div>

                {/* 多組紅色定位標記與 OF / DP 支距標註管理 */}
                <div className="pt-2 border-t border-slate-100 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10.5px] font-bold text-slate-600 flex items-center gap-1">
                      <MapPin className="w-3.5 h-3.5 text-rose-600" />
                      <span>定位與支距標記 ({mapAnnotations.length})</span>
                    </span>
                    <button
                      type="button"
                      onClick={addMapAnnotationPin}
                      className="px-2 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[10.5px] font-bold flex items-center gap-1 transition"
                    >
                      <Plus className="w-3 h-3" />
                      <span>新增標記</span>
                    </button>
                  </div>

                  {mapAnnotations.length > 0 && (
                    <div className="space-y-1.5 max-h-48 overflow-y-auto pr-0.5">
                      {mapAnnotations.map((pin, idx) => {
                        const isSel = pin.id === selectedMapPinId;
                        return (
                          <div
                            key={pin.id}
                            onClick={() => {
                              setSelectedMapPinId(pin.id);
                              setActiveMaskZone('map');
                            }}
                            className={`p-2 rounded-xl border space-y-1.5 transition cursor-pointer ${
                              isSel
                                ? 'border-rose-400 bg-rose-50/50 ring-1 ring-rose-200'
                                : 'border-slate-200 bg-white hover:bg-slate-50'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-1">
                              <span className="text-[10.5px] font-bold text-rose-700">
                                標記 #{idx + 1}
                              </span>
                              <div className="flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    updateMapAnnotationPin(pin.id, {
                                      showRefLine: pin.showRefLine === false,
                                    });
                                  }}
                                  className={`px-1.5 py-0.5 rounded text-[10px] font-semibold border ${
                                    pin.showRefLine !== false
                                      ? 'border-blue-200 bg-blue-50 text-blue-700'
                                      : 'border-slate-200 bg-slate-100 text-slate-500'
                                  }`}
                                >
                                  藍基準線
                                </button>
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    deleteMapAnnotationPin(pin.id);
                                  }}
                                  aria-label={`刪除標記 #${idx + 1}`}
                                  className="p-1 rounded hover:bg-rose-100 text-slate-400 hover:text-rose-600 transition"
                                >
                                  <Trash2 className="w-3 h-3" />
                                </button>
                              </div>
                            </div>
                            <div className="grid grid-cols-2 gap-1.5">
                              <label className="flex items-center gap-1 bg-white border border-slate-200 rounded-lg px-1.5 py-0.5">
                                <span className="text-[10px] font-bold text-rose-600 shrink-0">OF</span>
                                <input
                                  type="text"
                                  value={pin.ofValue}
                                  onClick={(e) => e.stopPropagation()}
                                  onChange={(e) =>
                                    updateMapAnnotationPin(pin.id, { ofValue: e.target.value })
                                  }
                                  placeholder="1.1"
                                  className="w-full min-w-0 text-[11px] font-mono text-slate-800 focus:outline-none"
                                />
                              </label>
                              <label className="flex items-center gap-1 bg-white border border-slate-200 rounded-lg px-1.5 py-0.5">
                                <span className="text-[10px] font-bold text-rose-600 shrink-0">DP</span>
                                <input
                                  type="text"
                                  value={pin.dpValue}
                                  onClick={(e) => e.stopPropagation()}
                                  onChange={(e) =>
                                    updateMapAnnotationPin(pin.id, { dpValue: e.target.value })
                                  }
                                  placeholder="0.2"
                                  className="w-full min-w-0 text-[11px] font-mono text-slate-800 focus:outline-none"
                                />
                              </label>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>

              {/* 自訂表格遮罩邊距裁切設定 */}
              {isCustomTemplate && (
                <div className="pt-2 border-t border-slate-200 space-y-2">
                  <div className="text-[11px] font-bold text-slate-700">
                    自訂表格遮罩裁切邊距 (px)
                  </div>
                  <p className="text-[10.5px] text-slate-500">
                    調整四邊內縮遮罩，可避免貼圖區作品重疊到自訂表格的標題欄或邊框。
                  </p>
                  <div className="grid grid-cols-2 gap-2">
                    {(
                      [
                        ['maskInsetTop', '上方遮罩'],
                        ['maskInsetBottom', '下方遮罩'],
                        ['maskInsetLeft', '左側遮罩'],
                        ['maskInsetRight', '右側遮罩'],
                      ] as const
                    ).map(([key, label]) => (
                      <div key={key}>
                        <label className="block text-[10.5px] font-semibold text-slate-600 mb-0.5">
                          {label}
                        </label>
                        <input
                          type="number"
                          min={0}
                          max={600}
                          step={8}
                          value={outputConfig[key] ?? 24}
                          onChange={(e) =>
                            updateOutputConfig({
                              [key]: Math.max(0, Number(e.target.value) || 0),
                            })
                          }
                          className="w-full px-2 py-1 text-xs font-mono border border-slate-300 rounded-lg"
                        />
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* 底部固定快速出圖區 */}
        <div className="shrink-0 p-3 border-t border-slate-200 bg-slate-50 space-y-2">
          <button
            type="button"
            onClick={onPrintPdf}
            className="w-full py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold flex items-center justify-center gap-1.5 shadow-xs transition"
          >
            <Printer className="w-4 h-4" />
            <span>直接列印 / 另存 PDF（{paper.shortLabel}）</span>
          </button>
          <div className="grid grid-cols-3 gap-1.5">
            <button
              type="button"
              onClick={onExportPng}
              className="py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 text-[11px] font-semibold flex items-center justify-center gap-1 transition"
            >
              <Download className="w-3.5 h-3.5" />
              <span>PNG</span>
            </button>
            <button
              type="button"
              onClick={onExportSvg}
              className="py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 text-[11px] font-semibold flex items-center justify-center gap-1 transition"
            >
              <Download className="w-3.5 h-3.5" />
              <span>SVG</span>
            </button>
            <button
              type="button"
              onClick={openBomModal}
              className="py-1.5 rounded-lg border border-indigo-200 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-[11px] font-semibold flex items-center justify-center gap-1 transition"
            >
              <FileText className="w-3.5 h-3.5" />
              <span>BOM</span>
            </button>
          </div>
        </div>
      </aside>
      )}

      {/* 隱藏地圖相片匯入器（僅允許 PNG / JPEG 格式） */}
      <input
        ref={mapFileInputRef}
        type="file"
        accept=".png,.jpg,.jpeg,image/png,image/jpeg"
        className="hidden"
        onChange={(e) => {
          void handleImportMapFiles(e.target.files);
          e.target.value = '';
        }}
      />
    </div>
  );
});
