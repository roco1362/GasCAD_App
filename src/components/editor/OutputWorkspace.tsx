import {
  ArrowRight,
  Check,
  Download,
  Eye,
  EyeOff,
  FileText,
  Hand,
  ImagePlus,
  Map as MapIcon,
  Maximize2,
  Move,
  PanelRightClose,
  PanelRightOpen,
  PenTool,
  Printer,
  RotateCcw,
  RotateCw,
  SlidersHorizontal,
  Sparkles,
  Table2,
  Trash2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { OUTPUT_PAPER_SIZES } from '../../constants/canvas';
import {
  BUILTIN_OUTPUT_TEMPLATES,
  clientToPaperPoint,
  computeMapPhotoDrawSize,
  computeOutputArtworkPinch,
  computeOutputArtworkWheelZoom,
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
import type { FrameData } from '../../types/element';
import type { OutputMapPhotoConfig, OutputPaperSize } from '../../types/project';
import { readMapImageFile } from '../../utils/mapImageImport';

interface OutputWorkspaceProps {
  onExportPng: () => void;
  onExportSvg: () => void;
  onPrintPdf: () => void;
}

type PanelTab = 'templates' | 'fields' | 'align';
type ActiveMaskZone = 'none' | 'main' | 'map';

const PAPER_SIZE_LIST: OutputPaperSize[] = ['A4', 'A3_LANDSCAPE'];

export function OutputWorkspace({
  onExportPng,
  onExportSvg,
  onPrintPdf,
}: OutputWorkspaceProps) {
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
  const resetOutputArtworkTransform = useEditorStore((s) => s.resetOutputArtworkTransform);
  const autoFitOutputArtwork = useEditorStore((s) => s.autoFitOutputArtwork);

  const customBlocks = useLibraryStore((s) => s.customBlocks);
  const setActiveCategory = useLibraryStore((s) => s.setActiveCategory);
  const openBomModal = useUiStore((s) => s.openBomModal);
  const openSettingsModal = useUiStore((s) => s.openSettingsModal);
  const showToast = useUiStore((s) => s.showToast);

  // 表格功能區預設隱藏，點擊需要時再展開
  const [panelOpen, setPanelOpen] = useState(false);
  const [panelTab, setPanelTab] = useState<PanelTab>('templates');
  const [showAllCustomBlocks, setShowAllCustomBlocks] = useState(false);
  const [dragTarget, setDragTarget] = useState<'artwork' | 'view'>('artwork');
  const [activeMaskZone, setActiveMaskZone] = useState<ActiveMaskZone>('none');
  const [isDraggingArtwork, setIsDraggingArtwork] = useState(false);
  const [isPinchingArtwork, setIsPinchingArtwork] = useState(false);

  // 按 Esc 快速收合表格功能區或結束遮罩區啟用狀態
  useEffect(() => {
    if (!panelOpen && activeMaskZone === 'none') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (panelOpen) setPanelOpen(false);
        else if (activeMaskZone !== 'none') setActiveMaskZone('none');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [panelOpen, activeMaskZone]);

  // 預覽視窗縮放與平移狀態（獨立於貼圖作品與地圖相片偏移）
  const [viewZoom, setViewZoom] = useState(0.62);
  const [viewPan, setViewPan] = useState({ x: 0, y: 0 });

  const dragRef = useRef<{
    mode: 'artwork' | 'map' | 'view' | null;
    startClientX: number;
    startClientY: number;
    origOffsetX: number;
    origOffsetY: number;
    origPanX: number;
    origPanY: number;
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
    () => renderOutputTableMaskSvg(outputConfig, stampElements, scaleCtx, customBlocks),
    [outputConfig, stampElements, scaleCtx, customBlocks]
  );

  const fitPaperToPreview = useCallback(() => {
    const el = previewContainerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const zx = (rect.width - 72) / paper.width;
    const zy = (rect.height - 96) / paper.height;
    const nextZoom = Math.min(1.25, Math.max(0.22, Math.min(zx, zy)));
    setViewZoom(Number(nextZoom.toFixed(3)));
    setViewPan({ x: 0, y: 0 });
  }, [paper.width, paper.height]);

  useEffect(() => {
    fitPaperToPreview();
    window.addEventListener('resize', fitPaperToPreview);
    return () => window.removeEventListener('resize', fitPaperToPreview);
  }, [fitPaperToPreview]);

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

  // 滑鼠滾輪與 iOS 系統手勢阻擋（地圖小遮罩／主遮罩啟用時縮放對應畫布，否則縮放預覽紙張）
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
            relPivotX = pt.x - mcx;
            relPivotY = pt.y - mcy;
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
        setViewZoom((z) => Number(Math.min(2.4, Math.max(0.18, z * factor)).toFixed(3)));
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

        // 1. 若已啟用地圖小遮罩：雙指縮放與平移地圖相片
        if (
          showMapMask &&
          touchSessionZoneRef.current === 'map' &&
          dragTarget !== 'view' &&
          mapPhoto &&
          midPaper
        ) {
          const mcx = mapClipRect.x + mapClipRect.width / 2;
          const mcy = mapClipRect.y + mapClipRect.height / 2;
          setActiveMaskZone('map');
          setIsDraggingArtwork(false);
          setIsPinchingArtwork(true);
          outputPinchRef.current = {
            mode: 'map',
            startDist: dist,
            startScale: mapPhoto.scale || 1,
            startOffsetX: baseMapOffX,
            startOffsetY: baseMapOffY,
            startRelX: midPaper.x - mcx,
            startRelY: midPaper.y - mcy,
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

    // 優先判定是否點擊「地圖小遮罩」→ 其次「主遮罩區」→ 其餘視為遮罩區外恢復正常
    const paperRect = paperRef.current?.getBoundingClientRect();
    const downPaper = paperRect
      ? clientToPaperPoint(e.clientX, e.clientY, paperRect, paper.width, paper.height)
      : null;

    const canEditMask = e.button !== 1 && dragTarget !== 'view' && downPaper !== null;
    const clickedMapMask = Boolean(
      canEditMask && showMapMask && mapPhoto && downPaper && isPointInClipRect(downPaper, mapClipRect)
    );
    const clickedMainMask = Boolean(
      canEditMask && !clickedMapMask && downPaper && isPointInClipRect(downPaper, clipRect)
    );

    if (clickedMapMask && mapPhoto) {
      setActiveMaskZone('map');
      dragRef.current = {
        mode: 'map',
        startClientX: e.clientX,
        startClientY: e.clientY,
        origOffsetX: mapPhoto.offsetX || 0,
        origOffsetY: mapPhoto.offsetY || 0,
        origPanX: viewPan.x,
        origPanY: viewPan.y,
      };
      setIsDraggingArtwork(false);
      return;
    }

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
          const next = computeOutputArtworkPinch(
            p.startScale,
            p.startOffsetX,
            p.startOffsetY,
            p.startRelX,
            p.startRelY,
            p.startDist,
            curDist,
            curPaper.x - p.mapCenterX,
            curPaper.y - p.mapCenterY,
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
      setViewZoom(nextZoom);
      setViewPan({
        x: p.startPanX + (midX - p.startMidX),
        y: p.startPanY + (midY - p.startMidY),
      });
      return;
    }

    const d = dragRef.current;
    if (!d.mode) return;
    const dx = e.clientX - d.startClientX;
    const dy = e.clientY - d.startClientY;

    if (d.mode === 'view') {
      setViewPan({ x: d.origPanX + dx, y: d.origPanY + dy });
      return;
    }

    const worldDx = dx / Math.max(0.1, viewZoom);
    const worldDy = dy / Math.max(0.1, viewZoom);

    if (d.mode === 'map') {
      updateMapPhoto({
        offsetX: Number((d.origOffsetX + worldDx).toFixed(1)),
        offsetY: Number((d.origOffsetY + worldDy).toFixed(1)),
      });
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
        {/* 預覽頂部極簡純圖標列 */}
        <div className="shrink-0 h-10 px-3 bg-white/90 backdrop-blur-md border-b border-slate-200/80 flex items-center justify-between gap-2 z-10">
          <div className="flex items-center gap-2 min-w-0">
            <span
              data-tooltip={`目前套用表格：${activeTemplate.name}（${paper.label}）`}
              data-tooltip-pos="bottom"
              className="text-xs font-semibold text-slate-700 truncate"
            >
              {activeTemplate.name}
            </span>
            <span className="hidden sm:inline text-[11px] font-mono text-slate-400">
              {paper.shortLabel}
            </span>
          </div>

          <div className="flex items-center gap-1">
            {/* 拖曳模式純圖標切換：對位作品 vs 平移檢視 */}
            <div className="flex items-center bg-slate-100 border border-slate-200/80 rounded-xl p-0.5 gap-0.5">
              <button
                type="button"
                onClick={() => setDragTarget('artwork')}
                data-tooltip="拖曳移動貼圖作品對位"
                data-tooltip-pos="bottom"
                aria-label="拖曳移動貼圖作品對位"
                aria-pressed={dragTarget === 'artwork'}
                className={`w-7 h-7 rounded-lg flex items-center justify-center transition ${
                  dragTarget === 'artwork'
                    ? 'bg-white text-blue-600 shadow-2xs'
                    : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                <Move className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => {
                  setDragTarget('view');
                  setActiveMaskZone('none');
                }}
                data-tooltip="拖曳平移預覽視角"
                data-tooltip-pos="bottom"
                aria-label="拖曳平移預覽視角"
                aria-pressed={dragTarget === 'view'}
                className={`w-7 h-7 rounded-lg flex items-center justify-center transition ${
                  dragTarget === 'view'
                    ? 'bg-white text-blue-600 shadow-2xs'
                    : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                <Hand className="w-3.5 h-3.5" />
              </button>
            </div>

            {/* 顯示／隱藏與匯入左上角地圖相片小遮罩（PNG / JPEG） */}
            <div className="flex items-center gap-0.5">
              <button
                type="button"
                onClick={handleToggleMapMask}
                data-tooltip={
                  showMapMask
                    ? `隱藏地圖小遮罩（${mapSizeCm}×${mapSizeCm}cm）`
                    : `顯示地圖小遮罩（${mapSizeCm}×${mapSizeCm}cm）`
                }
                data-tooltip-pos="bottom"
                aria-label={showMapMask ? '隱藏地圖小遮罩' : '顯示地圖小遮罩'}
                aria-pressed={showMapMask}
                className={`w-8 h-8 rounded-xl border flex items-center justify-center transition ${
                  showMapMask
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                    : 'border-transparent text-slate-400 hover:border-slate-200 hover:bg-slate-50 hover:text-slate-600'
                }`}
              >
                <MapIcon className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => mapFileInputRef.current?.click()}
                data-tooltip={
                  mapPhoto
                    ? `更換地圖相片（${mapSizeCm}×${mapSizeCm}cm，PNG / JPEG）`
                    : `匯入地圖相片（${mapSizeCm}×${mapSizeCm}cm，PNG / JPEG）`
                }
                data-tooltip-pos="bottom"
                aria-label="匯入地圖相片"
                className={`w-8 h-8 rounded-xl border flex items-center justify-center transition ${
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
                  onClick={handleClearMapPhoto}
                  data-tooltip="移除地圖相片"
                  data-tooltip-pos="bottom"
                  aria-label="移除地圖相片"
                  className="w-7 h-8 rounded-xl border border-transparent hover:border-rose-200 hover:bg-rose-50 text-slate-400 hover:text-rose-600 flex items-center justify-center transition"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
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
              className="w-8 h-8 rounded-xl border border-transparent hover:border-blue-200 hover:bg-blue-50 text-blue-600 flex items-center justify-center transition"
            >
              <Sparkles className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={() =>
                updateOutputConfig({ showOverflowGhost: !outputConfig.showOverflowGhost })
              }
              data-tooltip={
                outputConfig.showOverflowGhost ? '裁切外半透明透視：開啟' : '裁切外半透明透視：關閉'
              }
              data-tooltip-pos="bottom"
              aria-label="切換裁切外半透明透視"
              aria-pressed={Boolean(outputConfig.showOverflowGhost)}
              className={`w-8 h-8 rounded-xl border flex items-center justify-center transition ${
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

            <div className="flex items-center gap-0.5 bg-slate-50 border border-slate-200/80 rounded-xl p-0.5">
              <button
                type="button"
                onClick={() => setViewZoom((z) => Math.max(0.2, Number((z * 0.85).toFixed(3))))}
                data-tooltip="縮小預覽"
                data-tooltip-pos="bottom"
                aria-label="縮小預覽"
                className="w-7 h-7 rounded-lg hover:bg-white text-slate-600 flex items-center justify-center transition"
              >
                <ZoomOut className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={fitPaperToPreview}
                data-tooltip="紙張適配視窗"
                data-tooltip-pos="bottom"
                aria-label="紙張適配視窗"
                className="px-1.5 h-7 rounded-lg hover:bg-white font-mono text-[11px] font-semibold text-slate-700 min-w-[40px] text-center transition"
              >
                {Math.round(viewZoom * 100)}%
              </button>
              <button
                type="button"
                onClick={() => setViewZoom((z) => Math.min(2.4, Number((z * 1.18).toFixed(3))))}
                data-tooltip="放大預覽"
                data-tooltip-pos="bottom"
                aria-label="放大預覽"
                className="w-7 h-7 rounded-lg hover:bg-white text-slate-600 flex items-center justify-center transition"
              >
                <ZoomIn className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={fitPaperToPreview}
                data-tooltip="重置紙張檢視"
                data-tooltip-pos="bottom"
                aria-label="重置紙張檢視"
                className="w-7 h-7 rounded-lg hover:bg-white text-slate-600 flex items-center justify-center transition"
              >
                <Maximize2 className="w-3.5 h-3.5" />
              </button>
            </div>

            <button
              type="button"
              onClick={() => setPanelOpen((v) => !v)}
              data-tooltip={panelOpen ? '隱藏表格功能區 (Esc)' : '展開表格功能區'}
              data-tooltip-pos="bottom"
              aria-label={panelOpen ? '隱藏表格功能區' : '展開表格功能區'}
              aria-expanded={panelOpen}
              className={`w-8 h-8 rounded-xl border flex items-center justify-center transition ${
                panelOpen
                  ? 'border-emerald-600 bg-emerald-600 text-white hover:bg-emerald-700 shadow-xs'
                  : 'border-emerald-300 bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
              }`}
            >
              {panelOpen ? (
                <PanelRightClose className="w-4 h-4" />
              ) : (
                <PanelRightOpen className="w-4 h-4" />
              )}
            </button>
          </div>
        </div>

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

              {/* 左上角地圖相片小遮罩（A4：10×10cm、A3：15×15cm，可自由顯示／隱藏） */}
              {showMapMask &&
                (mapPhoto && mapPhotoDraw ? (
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
                        transform={`translate(${(mapPhotoDraw.centerX + (mapPhoto.offsetX || 0)).toFixed(
                          2
                        )}, ${(mapPhotoDraw.centerY + (mapPhoto.offsetY || 0)).toFixed(2)}) scale(${Math.max(
                          0.15,
                          mapPhoto.scale || 1
                        ).toFixed(4)})`}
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
                    </g>
                    <rect
                      x={mapClipRect.x}
                      y={mapClipRect.y}
                      width={mapClipRect.width}
                      height={mapClipRect.height}
                      fill="none"
                      stroke="#0f172a"
                      strokeWidth={1.5}
                    />
                  </g>
                ) : (
                  <rect
                    x={mapClipRect.x}
                    y={mapClipRect.y}
                    width={mapClipRect.width}
                    height={mapClipRect.height}
                    fill="rgba(248, 250, 252, 0.55)"
                    stroke="#94a3b8"
                    strokeWidth={1.5}
                    strokeDasharray="6 4"
                  />
                ))}

              {/* 表格遮罩圖層（內建欣中表格或繪圖區自訂表格） */}
              <g dangerouslySetInnerHTML={{ __html: tableMaskSvgMarkup }} />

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
              {showMapMask && activeMaskZone === 'map' && mapPhoto && (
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

            {/* 尚未匯入地圖相片且小遮罩顯示中時，於小遮罩中央顯示精簡純圖標匯入入口（僅預覽顯示，不列入出圖） */}
            {showMapMask && !mapPhoto && (
              <div
                style={{
                  left: mapClipRect.x + paper.width / 2,
                  top: mapClipRect.y + paper.height / 2,
                  width: mapClipRect.width,
                  height: mapClipRect.height,
                }}
                className="pointer-events-none absolute flex items-center justify-center"
              >
                <button
                  type="button"
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={() => mapFileInputRef.current?.click()}
                  data-tooltip={`匯入地圖相片（${mapSizeCm}×${mapSizeCm}cm，僅限 PNG / JPEG）`}
                  data-tooltip-pos="bottom"
                  aria-label={`匯入 ${mapSizeCm}×${mapSizeCm}cm 地圖相片`}
                  className="pointer-events-auto px-3.5 py-2 rounded-2xl bg-white/90 hover:bg-emerald-50 border border-slate-300/90 hover:border-emerald-400 text-slate-600 hover:text-emerald-700 shadow-sm flex flex-col items-center gap-1 transition"
                >
                  <ImagePlus className="w-6 h-6" />
                  <span className="font-mono text-xs font-bold tracking-tight">
                    {mapSizeCm}×{mapSizeCm}cm
                  </span>
                </button>
              </div>
            )}
          </div>

          {/* 遮罩區或地圖小遮罩啟用／雙指縮放時浮動顯示目前比例 */}
          {(activeMaskZone === 'main' || (isPinchingArtwork && activeMaskZone !== 'map')) && (
            <div className="pointer-events-none absolute top-3 left-1/2 -translate-x-1/2 px-3 py-1 rounded-full bg-blue-600/85 backdrop-blur-md text-white font-mono text-xs font-semibold shadow-lg z-20 flex items-center gap-1.5">
              <span className="w-1.5 h-1.5 rounded-full bg-white animate-pulse" />
              <span>{Math.round((outputConfig.artworkScale || 1) * 100)}%</span>
            </div>
          )}
          {showMapMask && activeMaskZone === 'map' && mapPhoto && (
            <div className="pointer-events-none absolute top-3 left-1/2 -translate-x-1/2 px-3 py-1 rounded-full bg-emerald-600/85 backdrop-blur-md text-white font-mono text-xs font-semibold shadow-lg z-20 flex items-center gap-1.5">
              <span className="w-1.5 h-1.5 rounded-full bg-white animate-pulse" />
              <span>
                {mapSizeCm}×{mapSizeCm}cm · {Math.round((mapPhoto.scale || 1) * 100)}%
              </span>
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
                    若要編輯欣中工程類別、施工日期、許可證號、派工編號、工程位置與承裝商，請於「表格遮罩」分頁選擇欣中內建表格；若使用自訂表格，文字可直接於繪圖區繪製。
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
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">
                      工程類別標題
                    </label>
                    <input
                      type="text"
                      value={frameData.projectTitle ?? '欣中天然氣公司管線竣工圖'}
                      onChange={(e) => handleFieldChange('projectTitle', e.target.value)}
                      className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg focus:outline-none focus:border-blue-500"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-[11px] font-bold text-slate-600 mb-1">
                        區域
                      </label>
                      <input
                        type="text"
                        value={frameData.zone}
                        onChange={(e) => handleFieldChange('zone', e.target.value)}
                        placeholder="例：711區"
                        className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg focus:outline-none focus:border-blue-500"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-slate-600 mb-1">
                        施工／竣工日期
                      </label>
                      <input
                        type="text"
                        value={frameData.date}
                        onChange={(e) => handleFieldChange('date', e.target.value)}
                        placeholder="例：115.11.29"
                        className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg focus:outline-none focus:border-blue-500"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-[11px] font-bold text-slate-600 mb-1">
                        挖路許可證號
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
                        派工編號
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
                        工程編號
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
                        承裝商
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
                      工程位置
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
                    </label>
                    <textarea
                      rows={2}
                      value={frameData.note || ''}
                      onChange={(e) => handleFieldChange('note', e.target.value)}
                      className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg focus:outline-none focus:border-blue-500 resize-none"
                    />
                  </div>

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
}
