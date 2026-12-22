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
  LayoutGrid,
  Lock,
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
  Type,
  Unlock,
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
import {
  OUTPUT_PAPER_SIZES,
  PX_PER_CM,
  resolveTextFontFamily,
  TEXT_COLOR_SWATCHES,
  TEXT_DEFAULT_COLOR,
  TEXT_FONT_OPTIONS,
  TEXT_FONT_WEIGHT_OPTIONS,
} from '../../constants/canvas';
import {
  addCustomCompass,
  BUILTIN_COMPASS_STYLES,
  buildCompassStyleThumbSvg,
  DEFAULT_COMPASS_DIAMETER_CM,
  DEFAULT_COMPASS_STYLE_ID,
  getCompassRadiusPx,
  loadCustomCompasses,
  MAX_COMPASS_DIAMETER_CM,
  MIN_COMPASS_DIAMETER_CM,
  normalizeCompassDiameterCm,
  readCompassImageFile,
  removeCustomCompass,
  renderCompassGraphicSvg,
} from '../../engine/compassLibrary';
import {
  computeCompassAngleFromPointer,
  computePinAngleFromMapPoint,
  computePinStretchAnchoredAtBar,
  createDefaultMapAnnotationPin,
  DEFAULT_PIN_BAR_WIDTH,
  DEFAULT_PIN_SCALE,
  DEFAULT_PIN_STEM_LENGTH,
  formatOfDpLine,
  getMapCompassCenter,
  MAX_PIN_BAR_WIDTH_CM,
  MAX_PIN_SCALE,
  MAX_PIN_STEM_LENGTH,
  MIN_PIN_BAR_WIDTH_CM,
  MIN_PIN_SCALE,
  MIN_PIN_STEM_LENGTH,
  normalizeCompassAngle,
  normalizePinBarWidth,
  normalizePinScale,
  normalizePinStemLength,
  paperDeltaToMapLocalDelta,
  paperToMapLocalPoint,
  resolveMapPinGeometry,
} from '../../engine/mapInsetTransform';
import {
  buildTableLayoutSnapshotFromConfig,
  clientToPaperPoint,
  computeMapPhotoDrawSize,
  computeOutputArtworkPinch,
  computeOutputArtworkWheelZoom,
  computeOutputViewWheelZoom,
  computeResizedMaskRect,
  createDefaultDynamicField,
  getAvailableOutputTemplates,
  getMapInsetMaskClipRect,
  getMapInsetMaskSizeCm,
  getOutputPaperSpec,
  getTableMaskClipRect,
  isPointInClipRect,
  OUTPUT_DYNAMIC_FIELD_BINDINGS,
  OUTPUT_MIN_SCALE,
  renderElementsToSvgString,
  renderOutputDynamicFieldsSvg,
  renderOutputTableMaskSvg,
  resolveDynamicFieldDisplayValue,
  resolveOutputDynamicFields,
  resolveOutputPinchTarget,
  type LayoutDragHandle,
} from '../../engine/outputComposer';
import { getScaleCompactLabel } from '../../engine/scale';
import { normalizeTextAlign } from '../../engine/textMetrics';
import { useEditorStore } from '../../store/useEditorStore';
import { useLibraryStore } from '../../store/useLibraryStore';
import { useUiStore } from '../../store/useUiStore';
import { isCaseInfoFrameBinding } from '../../types/caseInfo';
import type { TextAlignMode } from '../../types/element';
import type {
  CustomCompassItem,
  OutputCompassStyleId,
  OutputDynamicFieldBinding,
  OutputDynamicFieldDef,
  OutputMapAnnotationPin,
  OutputMapPhotoConfig,
  OutputMaskRect,
  OutputPaperSize,
} from '../../types/project';
import { formatHexDisplay, normalizeHexColor } from '../../utils/favoriteColors';
import { isImeComposingEvent } from '../../utils/inputGuards';
import { readMapImageFile } from '../../utils/mapImageImport';
import {
  FavoriteColorQueue,
  HexColorInput,
  useCommittedColorPicker,
} from '../common/FavoriteColorQueue';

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
type OutputEditMode = 'fill' | 'layout';

const PAPER_SIZE_LIST: OutputPaperSize[] = ['A4', 'A4_LANDSCAPE', 'A3', 'A3_LANDSCAPE'];

const RESIZE_HANDLES: Array<{
  handle: Exclude<LayoutDragHandle, 'move'>;
  posClass: string;
  cursorClass: string;
}> = [
  { handle: 'nw', posClass: '-top-1.5 -left-1.5', cursorClass: 'cursor-nwse-resize' },
  { handle: 'n', posClass: '-top-1.5 left-1/2 -translate-x-1/2', cursorClass: 'cursor-ns-resize' },
  { handle: 'ne', posClass: '-top-1.5 -right-1.5', cursorClass: 'cursor-nesw-resize' },
  { handle: 'e', posClass: 'top-1/2 -right-1.5 -translate-y-1/2', cursorClass: 'cursor-ew-resize' },
  { handle: 'se', posClass: '-bottom-1.5 -right-1.5', cursorClass: 'cursor-nwse-resize' },
  { handle: 's', posClass: '-bottom-1.5 left-1/2 -translate-x-1/2', cursorClass: 'cursor-ns-resize' },
  { handle: 'sw', posClass: '-bottom-1.5 -left-1.5', cursorClass: 'cursor-nesw-resize' },
  { handle: 'w', posClass: 'top-1/2 -left-1.5 -translate-y-1/2', cursorClass: 'cursor-ew-resize' },
];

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
  const setOutputDynamicFieldValue = useEditorStore((s) => s.setOutputDynamicFieldValue);
  const clearOutputDynamicFieldValue = useEditorStore((s) => s.clearOutputDynamicFieldValue);
  const upsertOutputDynamicField = useEditorStore((s) => s.upsertOutputDynamicField);
  const deleteOutputDynamicField = useEditorStore((s) => s.deleteOutputDynamicField);
  const resetOutputArtworkTransform = useEditorStore((s) => s.resetOutputArtworkTransform);
  const autoFitOutputArtwork = useEditorStore((s) => s.autoFitOutputArtwork);

  const customBlocks = useLibraryStore((s) => s.customBlocks);
  const blockGroups = useLibraryStore((s) => s.blockGroups);
  const blockMetadata = useLibraryStore((s) => s.blockMetadata);
  const customCategories = useLibraryStore((s) => s.customCategories);
  const setActiveCategory = useLibraryStore((s) => s.setActiveCategory);
  const updateCustomBlockOutputLayout = useLibraryStore((s) => s.updateCustomBlockOutputLayout);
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
  const [editMode, setEditMode] = useState<OutputEditMode>('fill');
  const [selectedFieldId, setSelectedFieldId] = useState<string | null>(null);
  const [editingFieldId, setEditingFieldId] = useState<string | null>(null);
  const [showAllCustomBlocks, setShowAllCustomBlocks] = useState(false);
  const [activeMaskZone, setActiveMaskZone] = useState<ActiveMaskZone>('none');
  const [selectedMapPinId, setSelectedMapPinId] = useState<string | null>(null);
  const [isDraggingArtwork, setIsDraggingArtwork] = useState(false);
  const [isPinchingArtwork, setIsPinchingArtwork] = useState(false);

  // 切換至版型配置模式時取消填寫輸入框與遮罩啟用虛線
  useEffect(() => {
    if (editMode === 'layout') {
      setEditingFieldId(null);
      setActiveMaskZone('none');
      setSelectedMapPinId(null);
    }
  }, [editMode]);

  // 切換至手掌平移檢視時自動取消遮罩啟用虛線
  useEffect(() => {
    if (dragTarget === 'view') {
      setActiveMaskZone('none');
      setSelectedMapPinId(null);
    }
  }, [dragTarget]);

  // 按 Esc 快速退出原地輸入、結束選取或收合表格功能區
  useEffect(() => {
    if (!panelOpen && activeMaskZone === 'none' && !selectedMapPinId && !editingFieldId && !selectedFieldId) {
      return;
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (editingFieldId) setEditingFieldId(null);
        else if (selectedMapPinId) setSelectedMapPinId(null);
        else if (selectedFieldId) setSelectedFieldId(null);
        else if (panelOpen) setPanelOpen(false);
        else if (activeMaskZone !== 'none') setActiveMaskZone('none');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [panelOpen, setPanelOpen, activeMaskZone, selectedMapPinId, editingFieldId, selectedFieldId]);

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
      | 'map_pin_stem'
      | 'map_pin_rotate'
      | 'map_leader_end'
      | 'map_ref_p1'
      | 'map_ref_p2'
      | 'map_label'
      | 'layout_main_mask'
      | 'layout_map_mask'
      | 'layout_map_compass'
      | 'layout_dyn_field'
      | null;
    startClientX: number;
    startClientY: number;
    origOffsetX: number;
    origOffsetY: number;
    origPanX: number;
    origPanY: number;
    pinId?: string;
    origPin?: OutputMapAnnotationPin;
    layoutHandle?: LayoutDragHandle;
    origRect?: OutputMaskRect;
    fieldId?: string;
    origField?: OutputDynamicFieldDef;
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
  const mapWidthCmText = (mapClipRect.width / PX_PER_CM).toFixed(1).replace(/\.0$/, '');
  const mapHeightCmText = (mapClipRect.height / PX_PER_CM).toFixed(1).replace(/\.0$/, '');
  const showMapMask = outputConfig.showMapMask !== false;
  const mapPhoto = outputConfig.mapPhoto || null;
  const maskLocked = Boolean(outputConfig.maskLocked);

  const toggleMaskLock = useCallback(() => {
    const nextLocked = !Boolean(useEditorStore.getState().outputConfig.maskLocked);
    useEditorStore.getState().updateOutputConfig({ maskLocked: nextLocked });
    if (nextLocked) {
      setActiveMaskZone('none');
      setIsDraggingArtwork(false);
      setIsPinchingArtwork(false);
      showToast('已鎖住遮罩：底圖與作品已固定，現在可新增與調整定位標');
    } else {
      setSelectedMapPinId(null);
      showToast('已解鎖遮罩：可縮放拖曳底圖與作品（定位標已鎖定防誤觸）');
    }
  }, [showToast]);

  useEffect(() => {
    if (maskLocked) {
      setActiveMaskZone('none');
      setIsDraggingArtwork(false);
      setIsPinchingArtwork(false);
    } else {
      setSelectedMapPinId(null);
    }
  }, [maskLocked]);

  const mapCompassAngle = normalizeCompassAngle(outputConfig.mapCompassAngle || 0);
  const mapCompassStyleId: OutputCompassStyleId =
    outputConfig.mapCompassStyleId || DEFAULT_COMPASS_STYLE_ID;
  const mapCompassDiameterCm = normalizeCompassDiameterCm(outputConfig.mapCompassDiameterCm);
  const mapCompassRadiusPx = getCompassRadiusPx(mapCompassDiameterCm);
  const mapCompassShowAngleLabel = Boolean(outputConfig.mapCompassShowAngleLabel);
  const hasCustomCompassPosition =
    typeof outputConfig.mapCompassOffsetX === 'number' &&
    Number.isFinite(outputConfig.mapCompassOffsetX) &&
    typeof outputConfig.mapCompassOffsetY === 'number' &&
    Number.isFinite(outputConfig.mapCompassOffsetY);

  const [customCompasses, setCustomCompasses] = useState<CustomCompassItem[]>(() =>
    loadCustomCompasses()
  );
  const compassFileInputRef = useRef<HTMLInputElement>(null);
  const [compassAngleDraft, setCompassAngleDraft] = useState(() =>
    Number.isInteger(mapCompassAngle) ? String(mapCompassAngle) : mapCompassAngle.toFixed(1)
  );
  const compassAngleFocusedRef = useRef(false);
  const compassSliderDraggingRef = useRef(false);
  const [isAdjustingMapAngle, setIsAdjustingMapAngle] = useState(false);

  useEffect(() => {
    if (!isAdjustingMapAngle) return;
    const handleGlobalPointerEnd = () => {
      if (compassSliderDraggingRef.current) {
        compassSliderDraggingRef.current = false;
        if (!compassAngleFocusedRef.current) {
          setIsAdjustingMapAngle(false);
        }
      }
    };
    window.addEventListener('pointerup', handleGlobalPointerEnd);
    window.addEventListener('pointercancel', handleGlobalPointerEnd);
    return () => {
      window.removeEventListener('pointerup', handleGlobalPointerEnd);
      window.removeEventListener('pointercancel', handleGlobalPointerEnd);
    };
  }, [isAdjustingMapAngle]);

  useEffect(() => {
    if (maskLocked || editMode !== 'fill') {
      compassSliderDraggingRef.current = false;
      setIsAdjustingMapAngle(false);
    }
  }, [maskLocked, editMode]);

  useEffect(() => {
    if (!compassAngleFocusedRef.current) {
      setCompassAngleDraft(
        Number.isInteger(mapCompassAngle) ? String(mapCompassAngle) : mapCompassAngle.toFixed(1)
      );
    }
  }, [mapCompassAngle]);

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
  const mapCompassCenter = useMemo(
    () =>
      getMapCompassCenter(mapClipRect, mapCompassDiameterCm, {
        x: outputConfig.mapCompassOffsetX,
        y: outputConfig.mapCompassOffsetY,
      }),
    [
      mapClipRect,
      mapCompassDiameterCm,
      outputConfig.mapCompassOffsetX,
      outputConfig.mapCompassOffsetY,
    ]
  );
  const liveCompassInnerSvg = useMemo(
    () =>
      renderCompassGraphicSvg({
        styleId: mapCompassStyleId,
        customDataUrl: outputConfig.mapCompassCustomDataUrl,
        diameterCm: mapCompassDiameterCm,
        angleDeg: mapCompassAngle,
        highlightActive: activeMaskZone === 'map',
      }),
    [
      mapCompassStyleId,
      outputConfig.mapCompassCustomDataUrl,
      mapCompassDiameterCm,
      mapCompassAngle,
      activeMaskZone,
    ]
  );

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

  const commitCompassAngleDraft = useCallback(
    (raw: string) => {
      const parsed = Number(raw.trim());
      if (Number.isFinite(parsed)) {
        const next = normalizeCompassAngle(parsed);
        setMapCompassAngle(next);
        setCompassAngleDraft(Number.isInteger(next) ? String(next) : next.toFixed(1));
      } else {
        setCompassAngleDraft(
          Number.isInteger(mapCompassAngle) ? String(mapCompassAngle) : mapCompassAngle.toFixed(1)
        );
      }
    },
    [mapCompassAngle, setMapCompassAngle]
  );

  const handleSelectCompassStyle = useCallback(
    (styleId: OutputCompassStyleId, customDataUrl: string | null = null) => {
      updateOutputConfig({
        mapCompassStyleId: styleId,
        mapCompassCustomDataUrl: customDataUrl,
      });
    },
    [updateOutputConfig]
  );

  const handleImportCompassFile = useCallback(
    async (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      e.target.value = '';
      if (!file) return;
      try {
        const imported = await readCompassImageFile(file);
        const { item, list } = addCustomCompass(imported.name, imported.dataUrl);
        setCustomCompasses(list);
        updateOutputConfig({
          mapCompassStyleId: item.id,
          mapCompassCustomDataUrl: item.dataUrl,
        });
        showToast(`已匯入並套用指北針「${item.name}」`);
      } catch (err) {
        showToast(err instanceof Error ? err.message : '指北針匯入失敗');
      }
    },
    [updateOutputConfig, showToast]
  );

  const handleDeleteCustomCompass = useCallback(
    (item: CustomCompassItem) => {
      const next = removeCustomCompass(item.id);
      setCustomCompasses(next);
      if (outputConfig.mapCompassStyleId === item.id) {
        updateOutputConfig({
          mapCompassStyleId: DEFAULT_COMPASS_STYLE_ID,
          mapCompassCustomDataUrl: null,
        });
      }
      showToast(`已刪除自訂指北針「${item.name}」`);
    },
    [outputConfig.mapCompassStyleId, updateOutputConfig, showToast]
  );

  const addMapAnnotationPin = useCallback(() => {
    const st = useEditorStore.getState();
    if (!st.outputConfig.maskLocked) {
      showToast('請先點擊上方「鎖住遮罩」後，再新增與設定定位標');
      return;
    }
    const curList = st.outputConfig.mapAnnotations || [];
    const created = createDefaultMapAnnotationPin(curList.length);
    updateOutputConfig({
      showMapMask: true,
      mapAnnotations: [...curList, created],
    });
    setSelectedMapPinId(created.id);
    showToast(
      `已新增定位標 #${curList.length + 1}（拖紅圓／藍線平移、拉圓底伸拉點伸縮紅線、拖頂端把手旋轉）`
    );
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
        showToast(`已匯入地圖相片：${file.name}`);
      } catch (err) {
        const msg = err instanceof Error ? err.message : '地圖相片匯入失敗';
        showToast(msg);
      }
    },
    [updateOutputConfig, showToast]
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

  const customTableTemplates = useMemo(
    () => getAvailableOutputTemplates(customBlocks, showAllCustomBlocks),
    [customBlocks, showAllCustomBlocks]
  );

  const activeCustomBlock = useMemo(
    () => customBlocks.find((cb) => cb.id === outputConfig.templateId) || null,
    [customBlocks, outputConfig.templateId]
  );

  const isLegacyTemplateSelected = Boolean(outputConfig.templateId && !activeCustomBlock);
  const scaleCtx = useMemo(() => ({ scaleCm, scaleM }), [scaleCm, scaleM]);

  const dynamicFields = useMemo(
    () => resolveOutputDynamicFields(outputConfig, customBlocks),
    [outputConfig, customBlocks]
  );

  const selectedField = useMemo(
    () => dynamicFields.find((f) => f.id === selectedFieldId) || null,
    [dynamicFields, selectedFieldId]
  );

  const fieldColorCommit = useCommittedColorPicker();

  useEffect(() => {
    fieldColorCommit.flushCommit();
  }, [selectedFieldId, fieldColorCommit.flushCommit]);

  const handleApplyColorToAllFields = useCallback(
    (rawHex: string) => {
      const normalized = normalizeHexColor(rawHex) || TEXT_DEFAULT_COLOR;
      if (dynamicFields.length === 0) return;
      fieldColorCommit.flushCommit();
      updateOutputConfig({
        dynamicFields: dynamicFields.map((f) => ({ ...f, color: normalized })),
      });
      showToast(
        `已將顏色 ${formatHexDisplay(normalized)} 套用至全部 ${dynamicFields.length} 個欄位`
      );
    },
    [dynamicFields, fieldColorCommit, updateOutputConfig, showToast]
  );

  const handleAddDynamicField = useCallback(() => {
    const created = createDefaultDynamicField(dynamicFields.length, paper);
    upsertOutputDynamicField(created);
    setEditMode('layout');
    setSelectedFieldId(created.id);
    setPanelTab('fields');
    showToast(`已新增「${created.label}」，請拖曳至表格欄位位置並調整大小`);
  }, [dynamicFields.length, paper, upsertOutputDynamicField, showToast]);

  // 套用自訂「圖表」範本時，將紙張／遮罩／動態欄位版型異動於 350ms 防抖後自動寫回該圖表範本（開啟舊檔或切換範本不主動覆蓋）
  const syncedTableLayoutRef = useRef<{ templateId: string; serialized: string } | null>(null);
  const pendingTableLayoutSyncRef = useRef<{
    blockId: string;
    snapshot: ReturnType<typeof buildTableLayoutSnapshotFromConfig>;
    serialized: string;
  } | null>(null);
  const tableLayoutSyncTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const updateCustomBlockOutputLayoutRef = useRef(updateCustomBlockOutputLayout);
  updateCustomBlockOutputLayoutRef.current = updateCustomBlockOutputLayout;

  const flushPendingTableLayoutSync = useCallback(() => {
    if (tableLayoutSyncTimerRef.current) {
      clearTimeout(tableLayoutSyncTimerRef.current);
      tableLayoutSyncTimerRef.current = null;
    }
    const pending = pendingTableLayoutSyncRef.current;
    pendingTableLayoutSyncRef.current = null;
    if (!pending) return;
    syncedTableLayoutRef.current = {
      templateId: pending.blockId,
      serialized: pending.serialized,
    };
    updateCustomBlockOutputLayoutRef.current(pending.blockId, pending.snapshot);
  }, []);

  const currentTableLayoutSnapshot = useMemo(
    () =>
      activeCustomBlock ? buildTableLayoutSnapshotFromConfig(outputConfig, customBlocks) : null,
    [activeCustomBlock, outputConfig, customBlocks]
  );

  const currentTableLayoutSerialized = useMemo(
    () => (currentTableLayoutSnapshot ? JSON.stringify(currentTableLayoutSnapshot) : ''),
    [currentTableLayoutSnapshot]
  );

  useEffect(() => {
    if (!activeCustomBlock || !currentTableLayoutSnapshot) {
      flushPendingTableLayoutSync();
      syncedTableLayoutRef.current = null;
      return;
    }

    const activeId = activeCustomBlock.id;
    const prev = syncedTableLayoutRef.current;
    if (!prev || prev.templateId !== activeId) {
      flushPendingTableLayoutSync();
      syncedTableLayoutRef.current = {
        templateId: activeId,
        serialized: currentTableLayoutSerialized,
      };
      return;
    }

    if (prev.serialized === currentTableLayoutSerialized) {
      return;
    }

    pendingTableLayoutSyncRef.current = {
      blockId: activeId,
      snapshot: currentTableLayoutSnapshot,
      serialized: currentTableLayoutSerialized,
    };
    if (tableLayoutSyncTimerRef.current) {
      clearTimeout(tableLayoutSyncTimerRef.current);
    }
    tableLayoutSyncTimerRef.current = setTimeout(() => {
      tableLayoutSyncTimerRef.current = null;
      flushPendingTableLayoutSync();
    }, 350);
  }, [
    activeCustomBlock?.id,
    currentTableLayoutSnapshot,
    currentTableLayoutSerialized,
    flushPendingTableLayoutSync,
  ]);

  useEffect(() => {
    return () => {
      flushPendingTableLayoutSync();
    };
  }, [flushPendingTableLayoutSync]);

  const elementsSvgMarkup = useMemo(
    () =>
      renderElementsToSvgString(stampElements, scaleCtx, customBlocks, blockMetadata, {
        blockGroups,
        blockMetadata,
        customCategories,
      }),
    [stampElements, scaleCtx, customBlocks, blockGroups, blockMetadata, customCategories]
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

  const dynamicFieldsSvgMarkup = useMemo(
    () => renderOutputDynamicFieldsSvg(outputConfig, scaleCtx, customBlocks, 'output_live_dyn'),
    [outputConfig, scaleCtx, customBlocks]
  );

  const fitPaperToPreview = useCallback(() => {
    const el = previewContainerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const zx = (rect.width - 72) / paper.width;
    const zy = (rect.height - 96) / paper.height;
    const nextZoom = Number(Math.min(1.25, Math.max(OUTPUT_MIN_SCALE, Math.min(zx, zy))).toFixed(4));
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

      if (!cfg.maskLocked && zone === 'map' && cfg.showMapMask !== false && cfg.mapPhoto) {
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
          OUTPUT_MIN_SCALE,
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

      if (!cfg.maskLocked && (zone === 'main' || e.shiftKey)) {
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

        // 1. 若未鎖定且已啟用地圖小遮罩：雙指縮放與平移地圖相片（含指北針旋轉反變換）
        if (
          !maskLocked &&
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

        // 2. 若未鎖定且已啟用主遮罩區：雙指縮放與平移主畫布作品；若已鎖定一律縮放預覽紙張
        const pinchTarget = resolveOutputPinchTarget(
          touchSessionZoneRef.current === 'main',
          dragTarget,
          maskLocked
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

    // 優先級 0：版型配置模式（可自由拖移與 8 向縮放大遮罩、小遮罩與各動態文字輸入框）
    if (editMode === 'layout') {
      const layoutEl = e.button !== 1 ? targetEl?.closest?.('[data-layout-target]') : null;
      if (layoutEl) {
        const targetType = layoutEl.getAttribute('data-layout-target');
        const handle = (layoutEl.getAttribute('data-layout-handle') || 'move') as LayoutDragHandle;
        if (targetType === 'main_mask') {
          setSelectedFieldId(null);
          dragRef.current = {
            mode: 'layout_main_mask',
            startClientX: e.clientX,
            startClientY: e.clientY,
            origOffsetX: 0,
            origOffsetY: 0,
            origPanX: viewPan.x,
            origPanY: viewPan.y,
            layoutHandle: handle,
            origRect: { ...clipRect },
          };
          setIsDraggingArtwork(false);
          return;
        }
        if (targetType === 'map_mask' && showMapMask) {
          setSelectedFieldId(null);
          dragRef.current = {
            mode: 'layout_map_mask',
            startClientX: e.clientX,
            startClientY: e.clientY,
            origOffsetX: 0,
            origOffsetY: 0,
            origPanX: viewPan.x,
            origPanY: viewPan.y,
            layoutHandle: handle,
            origRect: { ...mapClipRect },
          };
          setIsDraggingArtwork(false);
          return;
        }
        if (targetType === 'map_compass' && showMapMask) {
          setSelectedFieldId(null);
          dragRef.current = {
            mode: 'layout_map_compass',
            startClientX: e.clientX,
            startClientY: e.clientY,
            origOffsetX: mapCompassCenter.x,
            origOffsetY: mapCompassCenter.y,
            origPanX: viewPan.x,
            origPanY: viewPan.y,
          };
          setIsDraggingArtwork(false);
          return;
        }
        if (targetType === 'dyn_field') {
          const fid = layoutEl.getAttribute('data-layout-field-id') || '';
          const field = dynamicFields.find((f) => f.id === fid);
          if (field) {
            setSelectedFieldId(field.id);
            dragRef.current = {
              mode: 'layout_dyn_field',
              startClientX: e.clientX,
              startClientY: e.clientY,
              origOffsetX: 0,
              origOffsetY: 0,
              origPanX: viewPan.x,
              origPanY: viewPan.y,
              layoutHandle: handle,
              origRect: { x: field.x, y: field.y, width: field.width, height: field.height },
              fieldId: field.id,
              origField: { ...field },
            };
            setIsDraggingArtwork(false);
            return;
          }
        }
      }

      // 版型配置模式下點空白處：取消選取動態欄位並平移預覽紙張（不誤拉作品與地圖）
      setSelectedFieldId(null);
      dragRef.current = {
        mode: 'view',
        startClientX: e.clientX,
        startClientY: e.clientY,
        origOffsetX: 0,
        origOffsetY: 0,
        origPanX: viewPan.x,
        origPanY: viewPan.y,
      };
      return;
    }

    // 出圖填寫模式：若點擊畫布其他處則先關閉正在輸入的動態框
    if (editingFieldId && !targetEl?.closest?.('[data-dyn-inline-editor="true"]')) {
      setEditingFieldId(null);
    }

    // 已鎖住遮罩：底圖與作品鎖定不動，此時才允許點選／平移／伸拉／旋轉定位標；點空白處則平移整張紙張
    if (maskLocked) {
      setActiveMaskZone('none');
      const pinHandleEl = targetEl?.closest?.('[data-map-pin-id]');
      if (showMapMask && e.button !== 1 && pinHandleEl) {
        const pinId = pinHandleEl.getAttribute('data-map-pin-id') || '';
        const pinPart = pinHandleEl.getAttribute('data-map-pin-part') || 'pin';
        const origPin = mapAnnotations.find((p) => p.id === pinId);
        if (origPin) {
          setSelectedMapPinId(pinId);
          const modeMap: Record<string, typeof dragRef.current.mode> = {
            pin: 'map_pin',
            stem: 'map_pin_stem',
            rotate: 'map_pin_rotate',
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

      setSelectedMapPinId(null);
      setIsDraggingArtwork(false);
      dragRef.current = {
        mode: 'view',
        startClientX: e.clientX,
        startClientY: e.clientY,
        origOffsetX: outputConfig.artworkOffsetX || 0,
        origOffsetY: outputConfig.artworkOffsetY || 0,
        origPanX: viewPan.x,
        origPanY: viewPan.y,
      };
      return;
    }

    // 優先級 1：拖曳位置略圖左下角「360° 連動指北針」（遮罩未鎖定時調整地圖角度）
    if (showMapMask && e.button !== 1 && downPaper && targetEl?.closest?.('[data-map-compass="true"]')) {
      setActiveMaskZone('map');
      setIsAdjustingMapAngle(true);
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

    // 優先級 2（遮罩未鎖定）：點擊「位置略圖遮罩」→ 其次「主遮罩區」→ 其餘視為遮罩區外恢復正常（不攔截定位標以免誤判）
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
            OUTPUT_MIN_SCALE,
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
        Math.min(2.6, Math.max(OUTPUT_MIN_SCALE, p.startZoom * (curDist / p.startDist))).toFixed(4)
      );
      const containerRect = previewContainerRef.current?.getBoundingClientRect();
      if (containerRect) {
        const cx = containerRect.left + containerRect.width / 2;
        const cy = containerRect.top + containerRect.height / 2;
        const ratio = nextZoom / Math.max(OUTPUT_MIN_SCALE, p.startZoom);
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

    const worldDx = dx / Math.max(OUTPUT_MIN_SCALE, viewZoom);
    const worldDy = dy / Math.max(OUTPUT_MIN_SCALE, viewZoom);

    if (d.mode === 'layout_main_mask' && d.origRect) {
      const nextRect = computeResizedMaskRect(
        d.origRect,
        d.layoutHandle || 'move',
        worldDx,
        worldDy,
        paper,
        60,
        60
      );
      updateOutputConfig({ mainMaskRect: nextRect });
      return;
    }

    if (d.mode === 'layout_map_mask' && d.origRect) {
      const nextRect = computeResizedMaskRect(
        d.origRect,
        d.layoutHandle || 'move',
        worldDx,
        worldDy,
        paper,
        48,
        48
      );
      updateOutputConfig({ mapMaskRect: nextRect });
      return;
    }

    if (d.mode === 'layout_map_compass') {
      const halfW = paper.width / 2;
      const halfH = paper.height / 2;
      const nextX = Math.max(-halfW + 12, Math.min(halfW - 12, d.origOffsetX + worldDx));
      const nextY = Math.max(-halfH + 12, Math.min(halfH - 12, d.origOffsetY + worldDy));
      updateOutputConfig({
        mapCompassOffsetX: Number(nextX.toFixed(1)),
        mapCompassOffsetY: Number(nextY.toFixed(1)),
      });
      return;
    }

    if (d.mode === 'layout_dyn_field' && d.origRect && d.origField) {
      const nextRect = computeResizedMaskRect(
        d.origRect,
        d.layoutHandle || 'move',
        worldDx,
        worldDy,
        paper,
        28,
        18
      );
      upsertOutputDynamicField({
        ...d.origField,
        x: nextRect.x,
        y: nextRect.y,
        width: nextRect.width,
        height: nextRect.height,
      });
      return;
    }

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
        d.mode === 'map_pin_stem' ||
        d.mode === 'map_pin_rotate' ||
        d.mode === 'map_leader_end' ||
        d.mode === 'map_ref_p1' ||
        d.mode === 'map_ref_p2' ||
        d.mode === 'map_label') &&
      d.pinId &&
      d.origPin
    ) {
      const r1 = (v: number) => Number(v.toFixed(1));
      if (d.mode === 'map_pin_stem' || d.mode === 'map_pin_rotate') {
        const paperRect = paperRef.current?.getBoundingClientRect();
        if (paperRect) {
          const curPaper = clientToPaperPoint(e.clientX, e.clientY, paperRect, paper.width, paper.height);
          const mapLocalPt = paperToMapLocalPoint(curPaper, mapCenter, mapCompassAngle);
          if (d.mode === 'map_pin_stem') {
            const stretched = computePinStretchAnchoredAtBar(d.origPin, mapLocalPt);
            updateMapAnnotationPin(d.pinId, stretched);
          } else {
            updateMapAnnotationPin(d.pinId, {
              angle: computePinAngleFromMapPoint(d.origPin, mapLocalPt),
            });
          }
        }
        return;
      }

      const localDelta = paperDeltaToMapLocalDelta({ x: worldDx, y: worldDy }, mapCompassAngle);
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
          labelOffsetX: r1((d.origPin.labelOffsetX || 0) + localDelta.x),
          labelOffsetY: r1((d.origPin.labelOffsetY || 0) + localDelta.y),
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
    const endedMode = dragRef.current.mode;
    dragRef.current.mode = null;
    setIsDraggingArtwork(false);
    if (endedMode === 'compass' && !compassAngleFocusedRef.current) {
      setIsAdjustingMapAngle(false);
    }
  };

  const artTransform = `translate(${(outputConfig.artworkOffsetX || 0).toFixed(2)}, ${(
    outputConfig.artworkOffsetY || 0
  ).toFixed(2)}) rotate(${(outputConfig.artworkAngle || 0).toFixed(2)}) scale(${Math.max(
    0.05,
    outputConfig.artworkScale || 1
  ).toFixed(4)})`;

  const scaleLabel = getScaleCompactLabel(scaleCtx);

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
                            ).toFixed(2)}) scale(${Math.max(OUTPUT_MIN_SCALE, mapPhoto.scale || 1).toFixed(4)})`}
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

                        {/* 多組一體化定位標記（直徑 2cm 紅空心圓 + 圓上伸拉點 + 2cm 藍基準線 + 整體旋轉把手 + 正向 OF/DP 文字；僅鎖住遮罩後可操作） */}
                        {mapAnnotations.map((pin) => {
                          const isSel = maskLocked && pin.id === selectedMapPinId;
                          const g = resolveMapPinGeometry(pin, mapCompassAngle);
                          const ofText = formatOfDpLine('OF', pin.ofValue);
                          const dpText = formatOfDpLine('DP', pin.dpValue);
                          const counterDeg = -mapCompassAngle;
                          return (
                            <g
                              key={pin.id}
                              className="map-annotation-pin"
                              pointerEvents={maskLocked ? undefined : 'none'}
                            >
                              {/* 一體化圖形群組（紅圓、紅線、藍基準線隨 angle 整體旋轉） */}
                              <g
                                transform={`translate(${pin.x.toFixed(1)}, ${pin.y.toFixed(
                                  1
                                )}) rotate(${g.angleDeg.toFixed(1)})`}
                              >
                                {/* 選中光暈 */}
                                {isSel && (
                                  <circle
                                    cx={0}
                                    cy={0}
                                    r={g.circleR + 6}
                                    fill="#dc2626"
                                    fillOpacity={0.08}
                                    stroke="#dc2626"
                                    strokeWidth={1}
                                    strokeDasharray="4 3"
                                    className="pointer-events-none"
                                  />
                                )}

                                {/* 紅線拖移熱區（拖動紅圓、紅線或藍線本體可平移整組） */}
                                <line
                                  x1={0}
                                  y1={g.circleR}
                                  x2={0}
                                  y2={g.barY}
                                  stroke="transparent"
                                  strokeWidth={Math.max(16, g.circleStroke + 10)}
                                  data-map-pin-id={pin.id}
                                  data-map-pin-part="pin"
                                  className={maskLocked ? 'cursor-move' : 'pointer-events-none'}
                                />
                                {/* 圓下可拉伸紅色直線（拉伸時不改變圓與藍線大小） */}
                                <line
                                  x1={0}
                                  y1={g.circleR}
                                  x2={0}
                                  y2={g.barY}
                                  stroke="#dc2626"
                                  strokeWidth={g.circleStroke}
                                  strokeLinecap="butt"
                                  className="pointer-events-none"
                                />

                                {/* 上方直徑 2cm 紅色空心圓（拖曳平移整組定位標記） */}
                                <circle
                                  cx={0}
                                  cy={0}
                                  r={g.circleR + 4}
                                  fill="transparent"
                                  data-map-pin-id={pin.id}
                                  data-map-pin-part="pin"
                                  className={maskLocked ? 'cursor-move' : 'pointer-events-none'}
                                />
                                <circle
                                  cx={0}
                                  cy={0}
                                  r={g.circleR}
                                  fill="none"
                                  stroke="#dc2626"
                                  strokeWidth={g.circleStroke}
                                  className="pointer-events-none"
                                />

                                {/* 下方 2cm 藍色圓頭水平基準線（本體可拖曳平移，無伸拉點） */}
                                {pin.showRefLine !== false && (
                                  <>
                                    <line
                                      x1={-g.barHalfWidth}
                                      y1={g.barY}
                                      x2={g.barHalfWidth}
                                      y2={g.barY}
                                      stroke="transparent"
                                      strokeWidth={Math.max(18, g.barStroke + 10)}
                                      strokeLinecap="round"
                                      data-map-pin-id={pin.id}
                                      data-map-pin-part="pin"
                                      className={maskLocked ? 'cursor-move' : 'pointer-events-none'}
                                    />
                                    <line
                                      x1={-g.barHalfWidth}
                                      y1={g.barY}
                                      x2={g.barHalfWidth}
                                      y2={g.barY}
                                      stroke="#2563eb"
                                      strokeWidth={g.barStroke}
                                      strokeLinecap="round"
                                      className="pointer-events-none"
                                    />
                                  </>
                                )}

                                {/* 紅圓底緣伸拉控點（伸拉點在圓上，拉動時藍線不動、紅圓沿軸移動伸縮紅線，上下圖形不變形） */}
                                <circle
                                  cx={0}
                                  cy={g.circleR}
                                  r={15}
                                  fill="transparent"
                                  data-map-pin-id={pin.id}
                                  data-map-pin-part="stem"
                                  className={maskLocked ? 'cursor-ns-resize' : 'pointer-events-none'}
                                />
                                {isSel && (
                                  <>
                                    <circle
                                      cx={0}
                                      cy={g.circleR}
                                      r={6.5}
                                      fill="#ffffff"
                                      stroke="#dc2626"
                                      strokeWidth={2.2}
                                      className="pointer-events-none"
                                    />
                                    <circle
                                      cx={0}
                                      cy={g.circleR}
                                      r={2.2}
                                      fill="#dc2626"
                                      className="pointer-events-none"
                                    />
                                  </>
                                )}

                                {/* 頂端整體旋轉控點（選中時顯示，360° 旋轉整組定位標記） */}
                                {isSel && (
                                  <g>
                                    <line
                                      x1={0}
                                      y1={-g.circleR}
                                      x2={0}
                                      y2={g.rotateHandleY + 6}
                                      stroke="#e11d48"
                                      strokeWidth={1.4}
                                      strokeDasharray="3 2.5"
                                      className="pointer-events-none"
                                    />
                                    <circle
                                      cx={0}
                                      cy={g.rotateHandleY}
                                      r={16}
                                      fill="transparent"
                                      data-map-pin-id={pin.id}
                                      data-map-pin-part="rotate"
                                      className="cursor-grab active:cursor-grabbing"
                                    />
                                    <circle
                                      cx={0}
                                      cy={g.rotateHandleY}
                                      r={6.5}
                                      fill="#ffffff"
                                      stroke="#e11d48"
                                      strokeWidth={2.2}
                                      className="pointer-events-none"
                                    />
                                    <circle
                                      cx={0}
                                      cy={g.rotateHandleY}
                                      r={2.2}
                                      fill="#e11d48"
                                      className="pointer-events-none"
                                    />
                                  </g>
                                )}
                              </g>

                              {/* 底下紅色 OF / DP 文字（跟隨旋轉至藍線外側，自動維持水平正向不倒字，鎖罩時亦可拖移微調） */}
                              <g
                                transform={`translate(${g.labelPos.x.toFixed(1)}, ${g.labelPos.y.toFixed(
                                  1
                                )}) rotate(${counterDeg.toFixed(1)})`}
                              >
                                <rect
                                  x={-52 * g.scale}
                                  y={-22 * g.scale}
                                  width={104 * g.scale}
                                  height={46 * g.scale}
                                  rx={5}
                                  fill={isSel ? 'rgba(220, 38, 38, 0.08)' : 'transparent'}
                                  stroke={isSel ? '#dc2626' : 'none'}
                                  strokeWidth={1}
                                  strokeDasharray="4 3"
                                  data-map-pin-id={pin.id}
                                  data-map-pin-part="label"
                                  className={maskLocked ? 'cursor-move' : 'pointer-events-none'}
                                />
                                <text
                                  x={0}
                                  y={g.line1Y}
                                  textAnchor="middle"
                                  fontSize={g.fontSize}
                                  fontWeight={700}
                                  fill="#dc2626"
                                  stroke="#ffffff"
                                  strokeWidth={3.5}
                                  paintOrder="stroke"
                                  data-map-pin-id={pin.id}
                                  data-map-pin-part="label"
                                  className={
                                    maskLocked ? 'cursor-move select-none' : 'pointer-events-none select-none'
                                  }
                                >
                                  {ofText}
                                </text>
                                <text
                                  x={0}
                                  y={g.line2Y}
                                  textAnchor="middle"
                                  fontSize={g.fontSize}
                                  fontWeight={700}
                                  fill="#dc2626"
                                  stroke="#ffffff"
                                  strokeWidth={3.5}
                                  paintOrder="stroke"
                                  data-map-pin-id={pin.id}
                                  data-map-pin-part="label"
                                  className={
                                    maskLocked ? 'cursor-move select-none' : 'pointer-events-none select-none'
                                  }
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

              {/* 表格圖層（圖塊庫「圖表」分類自訂表格） */}
              <g dangerouslySetInnerHTML={{ __html: tableMaskSvgMarkup }} />

              {/* 動態文字輸入框向量輸出圖層 */}
              <g dangerouslySetInnerHTML={{ __html: dynamicFieldsSvgMarkup }} />

              {/* 位置略圖 360° 可拖曳連動指北針（預設直徑 4 cm，同步旋轉底圖與所有定位／支距標註） */}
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
                  <circle
                    cx={0}
                    cy={0}
                    r={mapCompassRadiusPx + 6}
                    fill="transparent"
                    data-map-compass="true"
                  />
                  <g
                    className="pointer-events-none"
                    dangerouslySetInnerHTML={{ __html: liveCompassInnerSvg }}
                  />
                  {editMode !== 'fill' && (
                    <text
                      x={0}
                      y={mapCompassRadiusPx + 14}
                      textAnchor="middle"
                      fontSize={11}
                      fontWeight={700}
                      fill="#64748b"
                      fontFamily="monospace"
                      className="pointer-events-none"
                    >
                      {`${Number.isInteger(mapCompassAngle) ? mapCompassAngle : mapCompassAngle.toFixed(1)}°`}
                    </text>
                  )}
                </g>
              )}

              {/* 點擊主遮罩區啟用／拖曳對位／雙指縮放時，於最上層清晰顯示主遮罩虛線框 */}
              {editMode === 'fill' && (activeMaskZone === 'main' || isDraggingArtwork) && (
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

              {/* 調整地圖角度時於遮罩內顯示不動的淺灰細線九宮格（供水平／垂直校準，結束後自動消失，不列入匯出） */}
              {showMapMask && isAdjustingMapAngle && (
                <g
                  id="output-live-map-calibration-grid"
                  clipPath="url(#output-live-map-clip)"
                  pointerEvents="none"
                >
                  {[1 / 3, 2 / 3].map((ratio) => {
                    const gx = mapClipRect.x + mapClipRect.width * ratio;
                    const gy = mapClipRect.y + mapClipRect.height * ratio;
                    return (
                      <g key={ratio}>
                        <line
                          x1={gx}
                          y1={mapClipRect.y}
                          x2={gx}
                          y2={mapClipRect.y + mapClipRect.height}
                          stroke="#ffffff"
                          strokeOpacity={0.55}
                          strokeWidth={2}
                        />
                        <line
                          x1={gx}
                          y1={mapClipRect.y}
                          x2={gx}
                          y2={mapClipRect.y + mapClipRect.height}
                          stroke="#94a3b8"
                          strokeOpacity={0.85}
                          strokeWidth={0.9}
                        />
                        <line
                          x1={mapClipRect.x}
                          y1={gy}
                          x2={mapClipRect.x + mapClipRect.width}
                          y2={gy}
                          stroke="#ffffff"
                          strokeOpacity={0.55}
                          strokeWidth={2}
                        />
                        <line
                          x1={mapClipRect.x}
                          y1={gy}
                          x2={mapClipRect.x + mapClipRect.width}
                          y2={gy}
                          stroke="#94a3b8"
                          strokeOpacity={0.85}
                          strokeWidth={0.9}
                        />
                      </g>
                    );
                  })}
                </g>
              )}

              {/* 點擊地圖小遮罩啟用時，於最上層清晰顯示地圖遮罩虛線框 */}
              {editMode === 'fill' && showMapMask && activeMaskZone === 'map' && (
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

            {/* 尚未匯入地圖相片且尚無定位標記時，於小遮罩中央顯示精簡純圖標匯入入口（僅填寫模式預覽顯示，不列入出圖） */}
            {editMode === 'fill' && showMapMask && !mapPhoto && mapAnnotations.length === 0 && (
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
                    data-tooltip={`匯入地圖相片（${mapWidthCmText}×${mapHeightCmText}cm，僅限 PNG / JPEG）`}
                    data-tooltip-pos="bottom"
                    aria-label={`匯入 ${mapWidthCmText}×${mapHeightCmText}cm 地圖相片`}
                    className="px-3.5 py-2 rounded-2xl bg-white/90 hover:bg-emerald-50 border border-slate-300/90 hover:border-emerald-400 text-slate-600 hover:text-emerald-700 shadow-sm flex flex-col items-center gap-1 transition"
                  >
                    <ImagePlus className="w-6 h-6" />
                    <span className="font-mono text-xs font-bold tracking-tight">
                      {mapWidthCmText}×{mapHeightCmText}cm
                    </span>
                  </button>
                  <button
                    type="button"
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={addMapAnnotationPin}
                    data-tooltip={
                      maskLocked
                        ? '於位置略圖新增定位標'
                        : '需先點擊上方「鎖住遮罩」後才能新增定位標'
                    }
                    className={`px-2.5 py-1 rounded-full text-[11px] font-bold shadow-sm flex items-center gap-1 transition ${
                      maskLocked
                        ? 'bg-rose-600/90 hover:bg-rose-700 text-white'
                        : 'bg-slate-200/95 hover:bg-slate-300 text-slate-600 border border-slate-300'
                    }`}
                  >
                    {maskLocked ? (
                      <MapPin className="w-3 h-3" />
                    ) : (
                      <Lock className="w-3 h-3" />
                    )}
                    <span>{maskLocked ? '新增定位標' : '鎖罩後新增定位標'}</span>
                  </button>
                </div>
              </div>
            )}

            {/* 出圖填寫模式：指北針下方角度數字（點擊即可直接輸入精準度數微調） */}
            {editMode === 'fill' && showMapMask && (
              <div
                style={{
                  left: mapCompassCenter.x + paper.width / 2,
                  top: mapCompassCenter.y + paper.height / 2 + mapCompassRadiusPx + 4,
                  transform: 'translateX(-50%)',
                }}
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => e.stopPropagation()}
                className="no-print absolute z-10 inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-white/92 border border-slate-300/90 hover:border-rose-400 focus-within:border-rose-500 focus-within:ring-2 focus-within:ring-rose-200 shadow-xs transition"
              >
                <input
                  type="number"
                  inputMode="decimal"
                  step={0.5}
                  aria-label="直接輸入指北針角度（度）"
                  title="點擊輸入精準角度（0～359.9°）"
                  value={compassAngleDraft}
                  onFocus={(e) => {
                    compassAngleFocusedRef.current = true;
                    setIsAdjustingMapAngle(true);
                    e.currentTarget.select();
                  }}
                  onChange={(e) => {
                    const raw = e.target.value;
                    setCompassAngleDraft(raw);
                    const parsed = Number(raw.trim());
                    if (raw.trim() !== '' && Number.isFinite(parsed)) {
                      setMapCompassAngle(parsed);
                    }
                  }}
                  onBlur={(e) => {
                    compassAngleFocusedRef.current = false;
                    setIsAdjustingMapAngle(false);
                    commitCompassAngleDraft(e.currentTarget.value);
                  }}
                  onKeyDown={(e) => {
                    e.stopPropagation();
                    if (isImeComposingEvent(e)) return;
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      compassAngleFocusedRef.current = false;
                      commitCompassAngleDraft(e.currentTarget.value);
                      e.currentTarget.blur();
                    } else if (e.key === 'Escape') {
                      e.preventDefault();
                      compassAngleFocusedRef.current = false;
                      setCompassAngleDraft(
                        Number.isInteger(mapCompassAngle)
                          ? String(mapCompassAngle)
                          : mapCompassAngle.toFixed(1)
                      );
                      e.currentTarget.blur();
                    }
                  }}
                  className="w-11 bg-transparent text-center font-mono text-[11px] font-bold text-slate-700 focus:text-rose-600 focus:outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                />
                <span className="font-mono text-[10.5px] font-bold text-slate-500 select-none">
                  °
                </span>
              </div>
            )}

            {/* 出圖填寫模式：表格上的動態文字輸入框（點擊原地即時改字） */}
            {editMode === 'fill' &&
              dynamicFields.map((field) => {
                const resolved = resolveDynamicFieldDisplayValue(field, outputConfig, scaleCtx);
                const isEditing = editingFieldId === field.id;
                const align = normalizeTextAlign(field.textAlign ?? 'left');
                return (
                  <div
                    key={field.id}
                    data-dyn-inline-editor="true"
                    style={{
                      left: field.x + paper.width / 2,
                      top: field.y + paper.height / 2,
                      width: field.width,
                      height: field.height,
                    }}
                    className="absolute"
                    onPointerDown={(e) => e.stopPropagation()}
                  >
                    {isEditing ? (
                      <div className="relative w-full h-full">
                        <textarea
                          autoFocus
                          value={resolved.text}
                          placeholder={`${field.label}（Enter 換行）`}
                          onChange={(e) =>
                            setOutputDynamicFieldValue(field.id, e.target.value, field.binding)
                          }
                          onKeyDown={(e) => {
                            e.stopPropagation();
                            if (isImeComposingEvent(e)) return;
                            if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                              e.preventDefault();
                              setEditingFieldId(null);
                            } else if (e.key === 'Escape') {
                              e.preventDefault();
                              setEditingFieldId(null);
                            }
                          }}
                          onBlur={() => setEditingFieldId(null)}
                          style={{
                            fontSize: `${field.fontSize || 12}px`,
                            fontFamily: resolveTextFontFamily(field.fontFamily),
                            fontWeight: field.fontWeight || 600,
                            color: field.color || TEXT_DEFAULT_COLOR,
                            textAlign: align,
                            lineHeight: 1.25,
                          }}
                          className="w-full h-full px-1 py-0.5 bg-white/95 border-2 border-blue-500 rounded-sm shadow-md resize-none focus:outline-none overflow-y-auto"
                        />
                        <button
                          type="button"
                          onPointerDown={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                          }}
                          onClick={(e) => {
                            e.stopPropagation();
                            setEditingFieldId(null);
                          }}
                          aria-label={`完成編輯 ${field.label}`}
                          title="完成 (Ctrl+Enter 或點擊框外)"
                          className="no-print absolute -top-6 right-0 z-20 px-2 py-0.5 rounded-md bg-blue-600 hover:bg-blue-700 text-white text-[10px] font-bold shadow-md flex items-center gap-0.5 transition"
                        >
                          <span>✓ 完成</span>
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedFieldId(field.id);
                          setEditingFieldId(field.id);
                        }}
                        data-tooltip={`點擊即時編輯：${field.label}`}
                        data-tooltip-pos="top"
                        aria-label={`編輯動態欄位：${field.label}`}
                        className={`w-full h-full rounded-xs transition flex items-center px-1 ${
                          resolved.text
                            ? 'border border-transparent hover:border-blue-400/80 hover:bg-blue-50/25'
                            : 'border border-dashed border-amber-400/80 bg-amber-50/35 hover:bg-amber-100/50'
                        }`}
                      >
                        {!resolved.text && (
                          <span
                            style={{ textAlign: align }}
                            className="w-full text-[10px] text-amber-700/85 truncate pointer-events-none"
                          >
                            {field.label}
                          </span>
                        )}
                      </button>
                    )}
                  </div>
                );
              })}

            {/* 版型配置模式：大遮罩、小遮罩與各動態文字框之可拖曳／8向縮放互動層 */}
            {editMode === 'layout' && (
              <>
                {/* 1. 大遮罩（貼圖作品視窗） */}
                <div
                  data-layout-target="main_mask"
                  data-layout-handle="move"
                  style={{
                    left: clipRect.x + paper.width / 2,
                    top: clipRect.y + paper.height / 2,
                    width: clipRect.width,
                    height: clipRect.height,
                  }}
                  className="absolute border-2 border-dashed border-blue-600 bg-blue-500/8 cursor-move select-none"
                >
                  <div className="pointer-events-none absolute -top-6 left-0 px-2 py-0.5 rounded-t-md bg-blue-600 text-white text-[11px] font-bold whitespace-nowrap shadow-xs">
                    大遮罩（作品區）· {Math.round(clipRect.width)}×{Math.round(clipRect.height)}px
                  </div>
                  {RESIZE_HANDLES.map((h) => (
                    <div
                      key={h.handle}
                      data-layout-target="main_mask"
                      data-layout-handle={h.handle}
                      className={`absolute ${h.posClass} w-3.5 h-3.5 rounded-full bg-white border-2 border-blue-600 shadow-xs ${h.cursorClass}`}
                    />
                  ))}
                </div>

                {/* 2. 小遮罩（位置略圖相片視窗） */}
                {showMapMask && (
                  <div
                    data-layout-target="map_mask"
                    data-layout-handle="move"
                    style={{
                      left: mapClipRect.x + paper.width / 2,
                      top: mapClipRect.y + paper.height / 2,
                      width: mapClipRect.width,
                      height: mapClipRect.height,
                    }}
                    className="absolute border-2 border-dashed border-purple-600 bg-purple-500/12 cursor-move select-none"
                  >
                    <div className="pointer-events-none absolute -top-6 left-0 px-2 py-0.5 rounded-t-md bg-purple-600 text-white text-[11px] font-bold whitespace-nowrap shadow-xs">
                      小遮罩（略圖）· {mapWidthCmText}×{mapHeightCmText}cm
                    </div>
                    {RESIZE_HANDLES.map((h) => (
                      <div
                        key={h.handle}
                        data-layout-target="map_mask"
                        data-layout-handle={h.handle}
                        className={`absolute ${h.posClass} w-3.5 h-3.5 rounded-full bg-white border-2 border-purple-600 shadow-xs ${h.cursorClass}`}
                      />
                    ))}
                  </div>
                )}

                {/* 2.5 指北針（版型配置模式下可自由拖移紙張位置） */}
                {showMapMask && (
                  <div
                    data-layout-target="map_compass"
                    data-layout-handle="move"
                    style={{
                      left: mapCompassCenter.x + paper.width / 2 - mapCompassRadiusPx,
                      top: mapCompassCenter.y + paper.height / 2 - mapCompassRadiusPx,
                      width: mapCompassRadiusPx * 2,
                      height: mapCompassRadiusPx * 2,
                    }}
                    className="absolute rounded-full border-2 border-dashed border-rose-500 bg-rose-500/10 hover:bg-rose-500/18 cursor-move select-none z-10"
                  >
                    <div className="pointer-events-none absolute -top-6 left-1/2 -translate-x-1/2 px-2 py-0.5 rounded-md bg-rose-600 text-white text-[10.5px] font-bold whitespace-nowrap shadow-xs">
                      指北針 · Ø{mapCompassDiameterCm.toFixed(1)}cm（可拖移）
                    </div>
                  </div>
                )}

                {/* 3. 各動態文字輸入框（可自由拖至表格任意欄位並調整寬高） */}
                {dynamicFields.map((field) => {
                  const isSel = field.id === selectedFieldId;
                  return (
                    <div
                      key={field.id}
                      data-layout-target="dyn_field"
                      data-layout-field-id={field.id}
                      data-layout-handle="move"
                      style={{
                        left: field.x + paper.width / 2,
                        top: field.y + paper.height / 2,
                        width: field.width,
                        height: field.height,
                      }}
                      className={`absolute border-2 cursor-move select-none transition-colors ${
                        isSel
                          ? 'border-amber-500 bg-amber-400/20 ring-2 ring-amber-400/40 z-20'
                          : 'border-dashed border-amber-500/90 bg-amber-300/12 hover:bg-amber-300/22 z-10'
                      }`}
                    >
                      <div
                        className={`pointer-events-none absolute -top-5 left-0 px-1.5 py-0.2 rounded-t text-[10px] font-bold whitespace-nowrap ${
                          isSel ? 'bg-amber-600 text-white' : 'bg-amber-500/90 text-white'
                        }`}
                      >
                        {field.label}
                      </div>
                      {isSel && (
                        <button
                          type="button"
                          onPointerDown={(e) => e.stopPropagation()}
                          onClick={(e) => {
                            e.stopPropagation();
                            deleteOutputDynamicField(field.id);
                            setSelectedFieldId(null);
                            showToast(`已刪除動態欄位「${field.label}」`);
                          }}
                          aria-label={`刪除動態欄位 ${field.label}`}
                          className="absolute -top-5 right-0 w-5 h-5 rounded-t bg-rose-600 hover:bg-rose-700 text-white flex items-center justify-center shadow-xs"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      )}
                      {RESIZE_HANDLES.map((h) => (
                        <div
                          key={h.handle}
                          data-layout-target="dyn_field"
                          data-layout-field-id={field.id}
                          data-layout-handle={h.handle}
                          className={`absolute ${h.posClass} w-3 h-3 rounded-full bg-white border-2 border-amber-600 shadow-xs ${h.cursorClass}`}
                        />
                      ))}
                    </div>
                  );
                })}
              </>
            )}
          </div>

          {/* 頂部浮動操作列容器：模式切換／鎖住遮罩／縮放比例／地圖標記列統一排版，避免窄螢幕互相遮擋 */}
          <div className="no-print pointer-events-none absolute top-3 left-3 right-3 z-20 flex flex-col items-start gap-1.5 md:flex-row md:flex-wrap md:items-center">
            <div
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => e.stopPropagation()}
              className="pointer-events-auto flex flex-wrap items-center gap-1.5 max-w-full"
            >
              <div className="inline-flex items-center p-0.5 rounded-xl bg-white/95 backdrop-blur-md border border-slate-200 shadow-lg text-xs">
                <button
                  type="button"
                  onClick={() => setEditMode('fill')}
                  className={`px-2.5 py-1 rounded-lg font-bold flex items-center gap-1 transition ${
                    editMode === 'fill'
                      ? 'bg-emerald-600 text-white shadow-xs'
                      : 'text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  <Type className="w-3.5 h-3.5" />
                  <span>出圖填寫</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setEditMode('layout');
                    setPanelOpen(true);
                  }}
                  className={`px-2.5 py-1 rounded-lg font-bold flex items-center gap-1 transition ${
                    editMode === 'layout'
                      ? 'bg-amber-500 text-white shadow-xs'
                      : 'text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  <LayoutGrid className="w-3.5 h-3.5" />
                  <span>版型配置</span>
                </button>
              </div>

              {editMode === 'fill' && (
                <button
                  type="button"
                  id="output-mask-lock-btn"
                  onClick={toggleMaskLock}
                  aria-pressed={maskLocked}
                  aria-label={maskLocked ? '解鎖遮罩' : '鎖住遮罩'}
                  data-tooltip={
                    maskLocked
                      ? '遮罩已鎖定：底圖與作品固定，可新增與設定定位標、雙指縮放整張紙張（點擊解鎖）'
                      : '鎖住遮罩，避免雙指縮放誤觸底圖／作品，並啟用定位標設定'
                  }
                  className={`px-2.5 py-1.5 rounded-xl border font-bold flex items-center gap-1 shadow-lg text-xs transition ${
                    maskLocked
                      ? 'bg-amber-500 text-white border-amber-600 hover:bg-amber-600'
                      : 'bg-white/95 backdrop-blur-md text-slate-700 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  {maskLocked ? (
                    <>
                      <Lock className="w-3.5 h-3.5" />
                      <span>已鎖遮罩</span>
                    </>
                  ) : (
                    <>
                      <Unlock className="w-3.5 h-3.5 text-slate-500" />
                      <span>鎖住遮罩</span>
                    </>
                  )}
                </button>
              )}

              {editMode === 'layout' && (
                <div className="inline-flex items-center gap-1 p-0.5 rounded-xl bg-white/95 backdrop-blur-md border border-amber-200 shadow-lg text-xs">
                  <button
                    type="button"
                    onClick={handleAddDynamicField}
                    className="px-2.5 py-1 rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-800 font-bold flex items-center gap-1 transition"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>新增文字框</span>
                  </button>
                  {activeCustomBlock && (
                    <span className="px-2 py-1 text-[11px] font-semibold text-emerald-700 flex items-center gap-1">
                      <Check className="w-3.5 h-3.5" />
                      <span>版型自動同步</span>
                    </span>
                  )}
                </div>
              )}
            </div>

            {/* 遮罩區或地圖小遮罩啟用／鎖住遮罩定位標模式時顯示目前比例與快速新增／編輯標記列（自動換行／並排絕不重疊） */}
            {editMode === 'fill' && (activeMaskZone === 'main' || (isPinchingArtwork && activeMaskZone !== 'map')) && (
              <div className="pointer-events-none px-3 py-1 rounded-full bg-blue-600/85 backdrop-blur-md text-white font-mono text-xs font-semibold shadow-lg flex items-center gap-1.5">
                <span className="w-1.5 h-1.5 rounded-full bg-white animate-pulse" />
                <span>{Math.round((outputConfig.artworkScale || 1) * 100)}%</span>
              </div>
            )}
            {editMode === 'fill' && showMapMask && (maskLocked || activeMaskZone === 'map') && (
              <div
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => e.stopPropagation()}
                className={`pointer-events-auto flex flex-wrap items-center gap-1.5 max-w-full px-2.5 py-1.5 rounded-2xl bg-white/95 backdrop-blur-md border shadow-lg text-xs ${
                  maskLocked ? 'border-rose-300' : 'border-emerald-300'
                }`}
              >
              {maskLocked ? (
                <span className="px-2 py-0.5 rounded-full bg-amber-500 text-white text-[11px] font-bold flex items-center gap-1">
                  <MapPin className="w-3 h-3" />
                  <span>定位標模式</span>
                </span>
              ) : (
                <span className="px-2 py-0.5 rounded-full bg-emerald-600 text-white font-mono text-[11px] font-bold">
                  {mapWidthCmText}×{mapHeightCmText}cm
                  {mapPhoto ? ` · ${Math.round((mapPhoto.scale || 1) * 100)}%` : ''}
                  {` · ${Math.round(mapCompassAngle)}°`}
                </span>
              )}
              <button
                type="button"
                onClick={addMapAnnotationPin}
                data-tooltip={
                  maskLocked
                    ? '新增直徑 2cm 定位標（拖圓底紅點伸縮、拖頂點旋轉）'
                    : '需先點擊上方「鎖住遮罩」後才能新增定位標'
                }
                className={`px-2 py-0.5 rounded-lg text-[11px] font-bold flex items-center gap-1 transition ${
                  maskLocked
                    ? 'bg-rose-600 hover:bg-rose-700 text-white'
                    : 'bg-slate-200 hover:bg-slate-300 text-slate-600'
                }`}
              >
                {maskLocked ? <Plus className="w-3 h-3" /> : <Lock className="w-3 h-3" />}
                <span>{maskLocked ? '新增定位標' : '鎖罩後新增定位標'}</span>
              </button>
              {!maskLocked && mapCompassAngle !== 0 && (
                <button
                  type="button"
                  onClick={() => setMapCompassAngle(0)}
                  className="px-1.5 py-0.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-600 text-[11px] font-semibold"
                >
                  指北 0°
                </button>
              )}
              {maskLocked && selectedMapPin && (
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
                  <label className="flex items-center gap-0.5 bg-slate-50 border border-slate-200 rounded-lg px-1.5 py-0.5">
                    <span className="text-[10px] font-bold text-slate-500">角度</span>
                    <input
                      type="number"
                      inputMode="decimal"
                      step={5}
                      value={Math.round(normalizeCompassAngle(selectedMapPin.angle || 0))}
                      onChange={(e) => {
                        const val = Number(e.target.value);
                        if (Number.isFinite(val)) {
                          updateMapAnnotationPin(selectedMapPin.id, {
                            angle: normalizeCompassAngle(val),
                          });
                        }
                      }}
                      className="w-10 bg-transparent text-right font-mono text-[11px] font-bold text-slate-800 focus:outline-none"
                    />
                    <span className="text-[10px] font-mono text-slate-500">°</span>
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
          </div>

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
              表格與紙張
            </button>
            <button
              type="button"
              onClick={() => setPanelTab('fields')}
              className={`py-1.5 rounded-md font-bold transition flex items-center justify-center gap-1 ${
                panelTab === 'fields'
                  ? 'bg-white text-slate-900 shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <span>動態資料</span>
              {dynamicFields.length > 0 && (
                <span className="px-1 py-0.2 rounded-full bg-amber-100 text-amber-800 text-[9.5px] font-mono">
                  {dynamicFields.length}
                </span>
              )}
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
              <span>大小遮罩</span>
            </button>
          </div>
        </div>

        {/* 面板主內容捲動區 */}
        <div className="flex-1 overflow-y-auto p-3 space-y-4 text-xs">
          {/* ============ TAB 1：紙張規格與「圖表」自訂表格選擇 ============ */}
          {panelTab === 'templates' && (
            <>
              <div>
                <div className="text-[11px] font-bold text-slate-600 mb-1.5">
                  一、出圖紙張規格（4 種）
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  {PAPER_SIZE_LIST.map((sizeKey) => {
                    const spec = OUTPUT_PAPER_SIZES[sizeKey];
                    const active = outputConfig.paperSize === sizeKey;
                    return (
                      <button
                        key={sizeKey}
                        type="button"
                        onClick={() => {
                          updateOutputConfig({ paperSize: sizeKey });
                          requestAnimationFrame(() => fitPaperToPreview());
                        }}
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

              {isLegacyTemplateSelected && (
                <div className="rounded-xl border border-amber-300 bg-amber-50/80 p-2.5 text-[11px] text-amber-900 space-y-1 leading-relaxed">
                  <div className="font-bold">此舊專案正使用舊版內建表格</div>
                  <p className="text-[10.5px] opacity-90">
                    出圖區已改為直接由圖塊庫「圖表」分類選取表格，請由下方挑選您的表格（或切換為空白紙張）。
                  </p>
                </div>
              )}

              {/* 二、由圖塊庫「圖表」分類選擇表格（移除內建表格） */}
              <div>
                <div className="flex items-center justify-between mb-1.5 gap-2">
                  <span className="text-[11px] font-bold text-slate-600">
                    二、選擇表格（圖塊庫「圖表」分類）
                  </span>
                  {customBlocks.length > customTableTemplates.length && (
                    <button
                      type="button"
                      onClick={() => setShowAllCustomBlocks((v) => !v)}
                      className="text-[10.5px] font-semibold text-blue-600 hover:underline shrink-0"
                    >
                      {showAllCustomBlocks ? '僅顯示圖表分類' : '顯示全部圖塊'}
                    </button>
                  )}
                </div>

                {customTableTemplates.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-3.5 text-center space-y-2.5">
                    <p className="text-[11px] text-slate-600 leading-relaxed">
                      圖塊庫「<strong>圖表</strong>」分類尚無表格。請先至繪圖區繪製表格後，框選並拖曳至右側圖庫「圖表」分類，即可在此套用並配置專屬動態文字框與大小遮罩。
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        setActiveCategory('FRAME_BLOCK');
                        setWorkspaceMode('DRAW');
                        showToast('已切換至繪圖區並開啟「圖表」分類，畫完框選拖至右側即可建立表格');
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-bold shadow-xs transition"
                    >
                      <PenTool className="w-3.5 h-3.5" />
                      <span>前往繪圖區建立圖表</span>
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
                            setSelectedFieldId(null);
                            setEditingFieldId(null);
                            requestAnimationFrame(() => fitPaperToPreview());
                            showToast(`已套用圖表：${tpl.name}`);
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
                            <div className="text-[10px] text-slate-500 mt-0.5 truncate">
                              {tpl.description}
                            </div>
                          </div>
                          {active && (
                            <span className="shrink-0 w-5 h-5 rounded-full bg-emerald-600 text-white flex items-center justify-center">
                              <Check className="w-3 h-3" />
                            </span>
                          )}
                        </button>
                      );
                    })}

                    <button
                      type="button"
                      onClick={() => {
                        selectOutputTemplate('', customBlocks);
                        setSelectedFieldId(null);
                        setEditingFieldId(null);
                        showToast('已切換為空白紙張（不套用表格）');
                      }}
                      className={`w-full text-left px-3 py-1.5 rounded-xl border text-[11px] font-semibold transition flex items-center justify-between ${
                        !outputConfig.templateId
                          ? 'border-blue-400 bg-blue-50/70 text-blue-800'
                          : 'border-dashed border-slate-300 bg-slate-50/60 text-slate-500 hover:bg-slate-100'
                      }`}
                    >
                      <span>空白紙張（不套用表格）</span>
                      {!outputConfig.templateId && <Check className="w-3.5 h-3.5 text-blue-600" />}
                    </button>
                  </div>
                )}
              </div>

              {/* 三、此表格專屬版型（大小遮罩與動態文字框） */}
              <div className="pt-2 border-t border-slate-200 space-y-2">
                <div className="text-[11px] font-bold text-slate-600">
                  三、此表格專屬版型（大小遮罩與動態文字框）
                </div>
                <p className="text-[10.5px] text-slate-500 leading-relaxed">
                  進入「版型配置模式」可直接拖拉大遮罩、小遮罩與動態文字框；所有版型調整皆自動同步寫回此「圖表」範本，日後開新案套用即自動就位。
                </p>
                <button
                  type="button"
                  onClick={() => setEditMode((m) => (m === 'layout' ? 'fill' : 'layout'))}
                  className={`w-full py-1.5 px-2 rounded-lg text-[11px] font-bold flex items-center justify-center gap-1 border transition ${
                    editMode === 'layout'
                      ? 'bg-amber-500 text-white border-amber-500 hover:bg-amber-600'
                      : 'bg-amber-50 text-amber-800 border-amber-300 hover:bg-amber-100'
                  }`}
                >
                  <LayoutGrid className="w-3.5 h-3.5" />
                  <span>{editMode === 'layout' ? '返回填寫模式' : '編輯版型配置'}</span>
                </button>
                {activeCustomBlock && (
                  <div className="text-[10px] font-semibold text-emerald-700 flex items-center gap-1">
                    <Check className="w-3 h-3 shrink-0" />
                    <span>版型變更已自動同步至「{activeCustomBlock.name}」範本</span>
                  </div>
                )}
              </div>
            </>
          )}

          {/* ============ TAB 2：每份表格專屬之動態文字輸入框與填寫資料 ============ */}
          {panelTab === 'fields' && (
            <div className="space-y-3">
              {/* 頂部操作列：新增動態文字框 ＋ 切換版型配置 */}
              <div className="rounded-xl bg-amber-50/75 border border-amber-200/80 p-2.5 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-bold text-amber-900">
                    {activeCustomBlock ? `「${activeCustomBlock.name}」動態欄位` : '動態文字輸入框'}
                  </span>
                  <button
                    type="button"
                    onClick={handleAddDynamicField}
                    className="px-2 py-1 rounded-lg bg-amber-500 hover:bg-amber-600 text-white text-[10.5px] font-bold flex items-center gap-1 shadow-2xs transition"
                  >
                    <Plus className="w-3 h-3" />
                    <span>新增文字框</span>
                  </button>
                </div>
                <p className="text-[10.5px] text-amber-900/85 leading-relaxed">
                  <strong>出圖填寫模式</strong>下點畫布文字框即可即時改字；切換至<strong>版型配置模式</strong>可將框拖移至表格內任何欄位並拉調整寬高（變更自動同步至圖表範本）。
                </p>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setEditMode((m) => (m === 'layout' ? 'fill' : 'layout'))}
                    className="flex-1 py-1 px-2 rounded-lg bg-white border border-amber-300 hover:bg-amber-100/60 text-amber-900 text-[10.5px] font-bold transition"
                  >
                    {editMode === 'layout' ? '完成擺位（切回填寫）' : '在畫布上拖曳擺位'}
                  </button>
                </div>
              </div>

              {dynamicFields.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-4 text-center space-y-2">
                  <p className="text-[11px] text-slate-500 leading-relaxed">
                    此表格尚未建立任何動態文字輸入框。點擊上方「<strong>＋ 新增文字框</strong>」即可在表格中安排任意數量的可填寫欄位。
                  </p>
                </div>
              ) : (
                <div className="space-y-2">
                  {dynamicFields.map((field) => {
                    const resolved = resolveDynamicFieldDisplayValue(field, outputConfig, scaleCtx);
                    const isSel = field.id === selectedFieldId;
                    const isBound = Boolean(field.binding && field.binding !== 'none');
                    const isCaseLinked = isCaseInfoFrameBinding(field.binding);
                    return (
                      <div
                        key={field.id}
                        onClick={() => setSelectedFieldId(field.id)}
                        className={`rounded-xl border p-2 space-y-1.5 transition cursor-pointer ${
                          isSel
                            ? 'border-amber-400 bg-amber-50/40 ring-1 ring-amber-200'
                            : 'border-slate-200 bg-white hover:border-slate-300'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1.5">
                          <div className="flex items-center gap-1 min-w-0">
                            <span className="text-[11px] font-bold text-slate-800 truncate">
                              {field.label}
                            </span>
                            {isBound && (
                              <span
                                className={`px-1.5 py-0.2 rounded text-[9.5px] font-semibold shrink-0 ${
                                  isCaseLinked
                                    ? 'bg-blue-100 text-blue-700'
                                    : resolved.isManual
                                      ? 'bg-amber-100 text-amber-800'
                                      : 'bg-blue-100 text-blue-700'
                                }`}
                              >
                                {isCaseLinked
                                  ? '已連動'
                                  : resolved.isManual
                                    ? '手動覆寫'
                                    : '自動帶入'}
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            {isBound && !isCaseLinked && resolved.isManual && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  clearOutputDynamicFieldValue(field.id);
                                  showToast(`已將「${field.label}」還原為自動帶入`);
                                }}
                                className="px-1.5 py-0.5 rounded bg-slate-100 hover:bg-blue-100 text-slate-600 hover:text-blue-700 text-[9.5px] font-semibold"
                              >
                                還原
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                deleteOutputDynamicField(field.id);
                                if (selectedFieldId === field.id) setSelectedFieldId(null);
                                showToast(`已刪除動態欄位「${field.label}」`);
                              }}
                              aria-label={`刪除 ${field.label}`}
                              className="p-1 rounded hover:bg-rose-100 text-slate-400 hover:text-rose-600 transition"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          </div>
                        </div>

                        <textarea
                          rows={resolved.text.includes('\n') ? 2 : 1}
                          value={resolved.text}
                          onClick={(e) => e.stopPropagation()}
                          onChange={(e) =>
                            setOutputDynamicFieldValue(field.id, e.target.value, field.binding)
                          }
                          placeholder={`輸入 ${field.label}（亦可直接點畫布輸入）`}
                          className="w-full px-2 py-1 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/30 resize-y"
                        />
                      </div>
                    );
                  })}
                </div>
              )}

              {/* 選中動態文字框的詳細樣式、自動帶入與座標設定 */}
              {selectedField && (
                <div className="pt-2 border-t border-slate-200 space-y-2.5 bg-slate-50/80 rounded-xl p-2.5 border">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-bold text-slate-700">
                      欄位樣式與位置設定
                    </span>
                    <span className="text-[10px] font-mono text-slate-400">
                      {Math.round(selectedField.width)}×{Math.round(selectedField.height)}px
                    </span>
                  </div>

                  <div>
                    <label className="block text-[10.5px] font-semibold text-slate-600 mb-0.5">
                      欄位名稱
                    </label>
                    <input
                      type="text"
                      value={selectedField.label}
                      onChange={(e) =>
                        upsertOutputDynamicField({ ...selectedField, label: e.target.value })
                      }
                      className="w-full px-2 py-1 text-xs border border-slate-300 rounded-lg bg-white"
                    />
                  </div>

                  <div>
                    <label className="block text-[10.5px] font-semibold text-slate-600 mb-0.5">
                      自動帶入來源（選填）
                    </label>
                    <select
                      value={selectedField.binding || 'none'}
                      onChange={(e) =>
                        upsertOutputDynamicField({
                          ...selectedField,
                          binding: e.target.value as OutputDynamicFieldBinding,
                        })
                      }
                      className="w-full px-2 py-1 text-xs border border-slate-300 rounded-lg bg-white"
                    >
                      {OUTPUT_DYNAMIC_FIELD_BINDINGS.map((opt) => (
                        <option key={opt.id} value={opt.id}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="grid grid-cols-2 gap-1.5">
                    <div>
                      <label className="block text-[10.5px] font-semibold text-slate-600 mb-0.5">
                        字型
                      </label>
                      <select
                        value={selectedField.fontFamily || 'sans'}
                        onChange={(e) =>
                          upsertOutputDynamicField({ ...selectedField, fontFamily: e.target.value })
                        }
                        className="w-full px-1.5 py-1 text-[11px] border border-slate-300 rounded-lg bg-white"
                      >
                        {TEXT_FONT_OPTIONS.map((opt) => (
                          <option key={opt.id} value={opt.id}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-[10.5px] font-semibold text-slate-600 mb-0.5">
                        字級 (px)
                      </label>
                      <input
                        type="number"
                        min={7}
                        max={72}
                        step={1}
                        value={selectedField.fontSize || 12}
                        onChange={(e) =>
                          upsertOutputDynamicField({
                            ...selectedField,
                            fontSize: Math.max(7, Math.min(72, Number(e.target.value) || 12)),
                          })
                        }
                        className="w-full px-2 py-1 text-xs font-mono border border-slate-300 rounded-lg bg-white"
                      />
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <div className="inline-flex rounded-md border border-slate-200 bg-white p-0.5 gap-0.5">
                      {(['left', 'center', 'right'] as TextAlignMode[]).map((mode) => {
                        const active = normalizeTextAlign(selectedField.textAlign ?? 'left') === mode;
                        const label = mode === 'left' ? '靠左' : mode === 'right' ? '靠右' : '置中';
                        return (
                          <button
                            key={mode}
                            type="button"
                            onClick={() =>
                              upsertOutputDynamicField({ ...selectedField, textAlign: mode })
                            }
                            className={`px-2 py-0.5 rounded text-[10px] font-bold transition ${
                              active ? 'bg-blue-600 text-white' : 'text-slate-600 hover:bg-slate-100'
                            }`}
                          >
                            {label}
                          </button>
                        );
                      })}
                    </div>

                    <div className="inline-flex rounded-md border border-slate-200 bg-white p-0.5 gap-0.5">
                      {TEXT_FONT_WEIGHT_OPTIONS.map((opt) => {
                        const active = (selectedField.fontWeight || 600) === opt.weight;
                        return (
                          <button
                            key={opt.weight}
                            type="button"
                            onClick={() =>
                              upsertOutputDynamicField({ ...selectedField, fontWeight: opt.weight })
                            }
                            className={`px-1.5 py-0.5 rounded text-[10px] transition ${
                              active ? 'bg-blue-600 text-white' : 'text-slate-600 hover:bg-slate-100'
                            }`}
                          >
                            {opt.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* 文字顏色：預設色票＋自訂調色盤＋HEX 色碼＋常用色佇列＋一鍵套用全部欄位 */}
                  {(() => {
                    const activeFieldColor =
                      normalizeHexColor(selectedField.color) || TEXT_DEFAULT_COLOR;
                    return (
                      <div className="space-y-1.5 rounded-lg border border-slate-200/80 bg-white/90 p-2">
                        <div className="flex items-center justify-between gap-1.5">
                          <span className="text-[10.5px] font-semibold text-slate-600">
                            文字顏色
                          </span>
                          <div className="flex items-center gap-1.5">
                            <HexColorInput
                              value={activeFieldColor}
                              ariaLabel="文字色碼"
                              onChange={(hex) =>
                                upsertOutputDynamicField({ ...selectedField, color: hex })
                              }
                            />
                            <label
                              title="開啟自訂調色盤"
                              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded border border-slate-300 bg-white text-[10px] font-semibold text-slate-600 cursor-pointer hover:border-blue-400 hover:text-blue-700 shrink-0"
                            >
                              <input
                                type="color"
                                aria-label="文字顏色"
                                value={activeFieldColor}
                                onChange={(e) => {
                                  const nextHex = e.target.value;
                                  upsertOutputDynamicField({ ...selectedField, color: nextHex });
                                  fieldColorCommit.scheduleCommit(nextHex);
                                }}
                                onBlur={() => fieldColorCommit.flushCommit()}
                                className="w-3.5 h-3.5 border-0 p-0 bg-transparent cursor-pointer"
                              />
                              <span>自訂</span>
                            </label>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5">
                          {TEXT_COLOR_SWATCHES.map((sw) => {
                            const active = activeFieldColor === sw.hex;
                            return (
                              <button
                                key={sw.hex}
                                type="button"
                                title={sw.label}
                                aria-label={`文字顏色：${sw.label}`}
                                onClick={() =>
                                  upsertOutputDynamicField({ ...selectedField, color: sw.hex })
                                }
                                style={{ backgroundColor: sw.hex }}
                                className={`w-5 h-5 rounded-full transition ${
                                  active
                                    ? 'ring-2 ring-offset-1 ring-slate-800 scale-105'
                                    : 'border border-black/15 opacity-90 hover:opacity-100 hover:scale-105'
                                }`}
                              />
                            );
                          })}
                        </div>

                        <div className="pt-1 border-t border-slate-100">
                          <FavoriteColorQueue
                            activeColor={activeFieldColor}
                            onSelect={(hex) =>
                              upsertOutputDynamicField({ ...selectedField, color: hex })
                            }
                            showWhenEmpty
                          />
                        </div>

                        {dynamicFields.length > 1 && (
                          <div className="pt-1 border-t border-slate-100 flex justify-end">
                            <button
                              type="button"
                              onClick={() => handleApplyColorToAllFields(activeFieldColor)}
                              className="px-2 py-0.5 rounded-md border border-blue-200 bg-blue-50/80 hover:bg-blue-100 text-[10px] font-semibold text-blue-700 transition"
                            >
                              套用此色至全部 {dynamicFields.length} 個欄位
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })()}

                  <div className="grid grid-cols-4 gap-1">
                    {(
                      [
                        ['x', 'X'],
                        ['y', 'Y'],
                        ['width', '寬'],
                        ['height', '高'],
                      ] as const
                    ).map(([k, lbl]) => (
                      <label key={k} className="block">
                        <span className="block text-[9.5px] font-semibold text-slate-500">{lbl}</span>
                        <input
                          type="number"
                          step={2}
                          value={Math.round(selectedField[k])}
                          onChange={(e) => {
                            const val = Number(e.target.value);
                            if (!Number.isFinite(val)) return;
                            const nextVal =
                              k === 'width'
                                ? Math.max(24, val)
                                : k === 'height'
                                  ? Math.max(16, val)
                                  : val;
                            upsertOutputDynamicField({ ...selectedField, [k]: nextVal });
                          }}
                          className="w-full px-1 py-0.5 text-[11px] font-mono border border-slate-300 rounded bg-white"
                        />
                      </label>
                    ))}
                  </div>
                </div>
              )}

              {/* 案件基本資料與比例尺快速入口 */}
              <div className="pt-2 border-t border-slate-200 flex items-center justify-between gap-2 text-[11px]">
                <button
                  type="button"
                  onClick={openCaseInfoModal}
                  className="flex-1 py-1.5 px-2 rounded-lg bg-white border border-slate-300 hover:border-blue-400 text-slate-700 hover:text-blue-700 font-semibold transition flex items-center justify-center gap-1"
                >
                  <ClipboardList className="w-3.5 h-3.5" />
                  <span>案件基本資料</span>
                </button>
                <button
                  type="button"
                  onClick={openSettingsModal}
                  className="py-1.5 px-2.5 rounded-lg bg-white border border-slate-300 hover:bg-slate-100 text-slate-700 font-semibold font-mono"
                >
                  比例 {scaleLabel}
                </button>
              </div>
            </div>
          )}

          {/* ============ TAB 3：貼圖作品遮罩對位與裁切微調 ============ */}
          {panelTab === 'align' && (
            <div className="space-y-4">
              {maskLocked && (
                <div className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-[11px]">
                  <span className="flex items-center gap-1.5 font-semibold">
                    <Lock className="w-3.5 h-3.5 shrink-0" />
                    <span>遮罩已鎖定，請先解鎖再調整作品位置與比例</span>
                  </span>
                  <button
                    type="button"
                    onClick={toggleMaskLock}
                    className="shrink-0 px-2 py-0.5 rounded-lg bg-amber-500 hover:bg-amber-600 text-white font-bold transition"
                  >
                    解鎖
                  </button>
                </div>
              )}

              <div>
                <div className="text-[11px] font-bold text-slate-600 mb-1.5">快速對位</div>
                <div className="grid grid-cols-3 gap-1.5">
                  <button
                    type="button"
                    disabled={maskLocked}
                    onClick={() => {
                      if (maskLocked) return;
                      autoFitOutputArtwork(customBlocks);
                      showToast('已自動適配貼圖作品至表格遮罩視窗');
                    }}
                    className="px-2 py-1.5 rounded-lg bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-45 disabled:pointer-events-none font-bold text-[11px] transition"
                  >
                    自動適配
                  </button>
                  <button
                    type="button"
                    disabled={maskLocked}
                    onClick={() => updateOutputConfig({ artworkScale: 1 })}
                    className="px-2 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-45 disabled:pointer-events-none text-slate-700 font-semibold text-[11px]"
                  >
                    1:1 原比例
                  </button>
                  <button
                    type="button"
                    disabled={maskLocked}
                    onClick={() => {
                      if (maskLocked) return;
                      resetOutputArtworkTransform();
                      showToast('已重設貼圖作品位置與比例');
                    }}
                    className="px-2 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-45 disabled:pointer-events-none text-slate-700 font-semibold text-[11px]"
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
                  min={1}
                  max={400}
                  step={1}
                  disabled={maskLocked}
                  value={Math.round((outputConfig.artworkScale || 1) * 100)}
                  onChange={(e) =>
                    updateOutputConfig({
                      artworkScale: Number((Number(e.target.value) / 100).toFixed(3)),
                    })
                  }
                  className="w-full accent-blue-600 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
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
                    地圖相片小遮罩（{mapWidthCmText}×{mapHeightCmText}cm）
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

                {/* 360° 連動指北針控制（直接輸入精準角度、滑桿、4 cm 尺寸微調、多款樣式與自訂匯入） */}
                <div className="pt-2 border-t border-slate-100 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10.5px] font-bold text-slate-600 flex items-center gap-1">
                      <Compass className="w-3.5 h-3.5 text-rose-600" />
                      <span>360° 連動指北針</span>
                    </span>
                    <div className="flex items-center gap-1">
                      <input
                        type="number"
                        inputMode="decimal"
                        step={0.5}
                        aria-label="指北針角度（度）"
                        value={compassAngleDraft}
                        onFocus={(e) => {
                          compassAngleFocusedRef.current = true;
                          setIsAdjustingMapAngle(true);
                          e.currentTarget.select();
                        }}
                        onChange={(e) => {
                          const raw = e.target.value;
                          setCompassAngleDraft(raw);
                          const parsed = Number(raw.trim());
                          if (raw.trim() !== '' && Number.isFinite(parsed)) {
                            setMapCompassAngle(parsed);
                          }
                        }}
                        onBlur={(e) => {
                          compassAngleFocusedRef.current = false;
                          setIsAdjustingMapAngle(false);
                          commitCompassAngleDraft(e.currentTarget.value);
                        }}
                        onKeyDown={(e) => {
                          if (isImeComposingEvent(e)) return;
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            compassAngleFocusedRef.current = false;
                            setIsAdjustingMapAngle(false);
                            commitCompassAngleDraft(e.currentTarget.value);
                            e.currentTarget.blur();
                          } else if (e.key === 'Escape') {
                            e.preventDefault();
                            compassAngleFocusedRef.current = false;
                            setIsAdjustingMapAngle(false);
                            setCompassAngleDraft(
                              Number.isInteger(mapCompassAngle)
                                ? String(mapCompassAngle)
                                : mapCompassAngle.toFixed(1)
                            );
                            e.currentTarget.blur();
                          }
                        }}
                        className="w-16 px-1.5 py-0.5 rounded-md border border-rose-200 bg-white text-right font-mono text-[11px] font-bold text-rose-600 focus:outline-none focus:border-rose-500 focus:ring-1 focus:ring-rose-200"
                      />
                      <span className="font-mono text-[11px] font-bold text-rose-600">°</span>
                    </div>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={359}
                    step={1}
                    value={Math.round(mapCompassAngle) % 360}
                    onPointerDown={() => {
                      compassSliderDraggingRef.current = true;
                      setIsAdjustingMapAngle(true);
                    }}
                    onPointerUp={() => {
                      compassSliderDraggingRef.current = false;
                      if (!compassAngleFocusedRef.current) setIsAdjustingMapAngle(false);
                    }}
                    onPointerCancel={() => {
                      compassSliderDraggingRef.current = false;
                      if (!compassAngleFocusedRef.current) setIsAdjustingMapAngle(false);
                    }}
                    onBlur={() => {
                      compassSliderDraggingRef.current = false;
                      if (!compassAngleFocusedRef.current) setIsAdjustingMapAngle(false);
                    }}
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
                          Math.round(mapCompassAngle) % 360 === deg
                            ? 'border-rose-500 bg-rose-50 text-rose-700'
                            : 'border-slate-200 bg-white hover:bg-slate-50 text-slate-600'
                        }`}
                      >
                        {deg}°
                      </button>
                    ))}
                  </div>

                  {/* 直徑尺寸（預設 4.0 cm） */}
                  <div className="pt-1 space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] font-semibold text-slate-500">
                        指北針直徑
                      </span>
                      <div className="flex items-center gap-1.5">
                        <span className="font-mono text-[10.5px] font-bold text-slate-700">
                          {mapCompassDiameterCm.toFixed(1)} cm
                        </span>
                        {mapCompassDiameterCm !== DEFAULT_COMPASS_DIAMETER_CM && (
                          <button
                            type="button"
                            onClick={() =>
                              updateOutputConfig({
                                mapCompassDiameterCm: DEFAULT_COMPASS_DIAMETER_CM,
                              })
                            }
                            className="text-[9.5px] font-semibold text-blue-600 hover:underline"
                          >
                            重設 4cm
                          </button>
                        )}
                      </div>
                    </div>
                    <input
                      type="range"
                      min={MIN_COMPASS_DIAMETER_CM}
                      max={MAX_COMPASS_DIAMETER_CM}
                      step={0.5}
                      value={mapCompassDiameterCm}
                      onChange={(e) =>
                        updateOutputConfig({
                          mapCompassDiameterCm: normalizeCompassDiameterCm(Number(e.target.value)),
                        })
                      }
                      className="w-full accent-slate-600 cursor-pointer"
                    />
                  </div>

                  {/* 匯出角度文字顯示切換 ＋ 還原拖移位置 */}
                  <div className="flex items-center justify-between gap-2 pt-0.5">
                    <label className="inline-flex items-center gap-1.5 text-[10.5px] text-slate-600 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={mapCompassShowAngleLabel}
                        onChange={(e) =>
                          updateOutputConfig({ mapCompassShowAngleLabel: e.target.checked })
                        }
                        className="rounded border-slate-300 text-rose-600 focus:ring-rose-500"
                      />
                      <span>匯出顯示角度文字</span>
                    </label>
                    {hasCustomCompassPosition && (
                      <button
                        type="button"
                        onClick={() => {
                          updateOutputConfig({
                            mapCompassOffsetX: null,
                            mapCompassOffsetY: null,
                          });
                          showToast('指北針已還原至略圖左下方預設位置');
                        }}
                        className="text-[10px] font-semibold text-blue-600 hover:underline shrink-0"
                      >
                        還原位置
                      </button>
                    )}
                  </div>

                  {/* 指北針樣式選擇（5 款內建 ＋ 自訂匯入收藏庫） */}
                  <div className="pt-1.5 border-t border-slate-100 space-y-1.5">
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-[10px] font-semibold text-slate-500">
                        指北針樣式（版型模式可拖移位置）
                      </span>
                      <button
                        type="button"
                        onClick={() => compassFileInputRef.current?.click()}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 text-[10px] font-bold transition shrink-0"
                      >
                        <ImagePlus className="w-3 h-3" />
                        <span>匯入指北針</span>
                      </button>
                      <input
                        ref={compassFileInputRef}
                        type="file"
                        accept=".svg,.png,.jpg,.jpeg,.webp,image/svg+xml,image/png,image/jpeg,image/webp"
                        onChange={handleImportCompassFile}
                        className="hidden"
                      />
                    </div>

                    <div className="grid grid-cols-3 gap-1.5">
                      {BUILTIN_COMPASS_STYLES.map((st) => {
                        const active = mapCompassStyleId === st.id;
                        return (
                          <button
                            key={st.id}
                            type="button"
                            onClick={() => handleSelectCompassStyle(st.id, null)}
                            title={st.desc}
                            className={`flex flex-col items-center gap-1 p-1.5 rounded-lg border transition ${
                              active
                                ? 'border-rose-500 bg-rose-50/70 ring-1 ring-rose-300'
                                : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50'
                            }`}
                          >
                            <div
                              className="w-10 h-10 pointer-events-none"
                              dangerouslySetInnerHTML={{
                                __html: buildCompassStyleThumbSvg(st.id),
                              }}
                            />
                            <span
                              className={`text-[9.5px] font-semibold truncate max-w-full ${
                                active ? 'text-rose-700' : 'text-slate-600'
                              }`}
                            >
                              {st.name}
                            </span>
                          </button>
                        );
                      })}

                      {customCompasses.map((item) => {
                        const active = mapCompassStyleId === item.id;
                        return (
                          <div
                            key={item.id}
                            className={`relative flex flex-col items-center gap-1 p-1.5 rounded-lg border transition ${
                              active
                                ? 'border-rose-500 bg-rose-50/70 ring-1 ring-rose-300'
                                : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50'
                            }`}
                          >
                            <button
                              type="button"
                              onClick={() => handleSelectCompassStyle(item.id, item.dataUrl)}
                              title={`套用自訂指北針：${item.name}`}
                              className="flex flex-col items-center gap-1 w-full"
                            >
                              <div
                                className="w-10 h-10 pointer-events-none"
                                dangerouslySetInnerHTML={{
                                  __html: buildCompassStyleThumbSvg(item.id, item.dataUrl),
                                }}
                              />
                              <span
                                className={`text-[9.5px] font-semibold truncate max-w-full ${
                                  active ? 'text-rose-700' : 'text-slate-600'
                                }`}
                              >
                                {item.name}
                              </span>
                            </button>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleDeleteCustomCompass(item);
                              }}
                              aria-label={`刪除自訂指北針 ${item.name}`}
                              title="刪除自訂指北針"
                              className="absolute -top-1.5 -right-1.5 w-4 h-4 rounded-full bg-slate-700 hover:bg-rose-600 text-white flex items-center justify-center shadow-xs transition"
                            >
                              <X className="w-2.5 h-2.5" />
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>

                {/* 多組紅色定位標記與 OF / DP 支距標註管理（需先鎖住遮罩才可新增與調整，以免操作底圖時誤觸） */}
                <div className="pt-2 border-t border-slate-100 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10.5px] font-bold text-slate-600 flex items-center gap-1">
                      <MapPin className="w-3.5 h-3.5 text-rose-600" />
                      <span>定位與支距標記 ({mapAnnotations.length})</span>
                    </span>
                    <button
                      type="button"
                      onClick={addMapAnnotationPin}
                      className={`px-2 py-1 rounded-lg text-[10.5px] font-bold flex items-center gap-1 transition ${
                        maskLocked
                          ? 'bg-rose-600 hover:bg-rose-700 text-white'
                          : 'bg-slate-200 hover:bg-slate-300 text-slate-600'
                      }`}
                    >
                      {maskLocked ? <Plus className="w-3 h-3" /> : <Lock className="w-3 h-3" />}
                      <span>新增標記</span>
                    </button>
                  </div>

                  {!maskLocked && (
                    <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-[10.5px]">
                      <span className="flex items-center gap-1 font-semibold leading-snug">
                        <Lock className="w-3 h-3 shrink-0" />
                        <span>需先鎖住遮罩，才可新增或設定定位標（避免操作底圖時誤觸）</span>
                      </span>
                      <button
                        type="button"
                        onClick={toggleMaskLock}
                        className="shrink-0 px-2 py-0.5 rounded-lg bg-amber-500 hover:bg-amber-600 text-white font-bold transition"
                      >
                        鎖住遮罩
                      </button>
                    </div>
                  )}

                  {mapAnnotations.length > 0 && (
                    <div className="space-y-1.5 max-h-48 overflow-y-auto pr-0.5">
                      {mapAnnotations.map((pin, idx) => {
                        const isSel = maskLocked && pin.id === selectedMapPinId;
                        return (
                          <div
                            key={pin.id}
                            onClick={() => {
                              if (!maskLocked) {
                                showToast('請先點擊「鎖住遮罩」後，再設定定位標');
                                return;
                              }
                              setSelectedMapPinId(pin.id);
                            }}
                            className={`p-2 rounded-xl border space-y-1.5 transition ${
                              !maskLocked
                                ? 'border-slate-200 bg-slate-50/70 opacity-65 cursor-not-allowed'
                                : isSel
                                  ? 'border-rose-400 bg-rose-50/50 ring-1 ring-rose-200 cursor-pointer'
                                  : 'border-slate-200 bg-white hover:bg-slate-50 cursor-pointer'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-1">
                              <span className="text-[10.5px] font-bold text-rose-700">
                                標記 #{idx + 1}
                              </span>
                              <div className="flex items-center gap-1">
                                <button
                                  type="button"
                                  disabled={!maskLocked}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    if (!maskLocked) return;
                                    updateMapAnnotationPin(pin.id, {
                                      showRefLine: pin.showRefLine === false,
                                    });
                                  }}
                                  className={`px-1.5 py-0.5 rounded text-[10px] font-semibold border disabled:pointer-events-none ${
                                    pin.showRefLine !== false
                                      ? 'border-blue-200 bg-blue-50 text-blue-700'
                                      : 'border-slate-200 bg-slate-100 text-slate-500'
                                  }`}
                                >
                                  藍基準線
                                </button>
                                <button
                                  type="button"
                                  disabled={!maskLocked}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    if (!maskLocked) return;
                                    deleteMapAnnotationPin(pin.id);
                                  }}
                                  aria-label={`刪除標記 #${idx + 1}`}
                                  className="p-1 rounded hover:bg-rose-100 text-slate-400 hover:text-rose-600 disabled:pointer-events-none transition"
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
                                  disabled={!maskLocked}
                                  value={pin.ofValue}
                                  onClick={(e) => e.stopPropagation()}
                                  onChange={(e) =>
                                    updateMapAnnotationPin(pin.id, { ofValue: e.target.value })
                                  }
                                  placeholder="3.1"
                                  className="w-full min-w-0 text-[11px] font-mono text-slate-800 focus:outline-none disabled:cursor-not-allowed"
                                />
                              </label>
                              <label className="flex items-center gap-1 bg-white border border-slate-200 rounded-lg px-1.5 py-0.5">
                                <span className="text-[10px] font-bold text-rose-600 shrink-0">DP</span>
                                <input
                                  type="text"
                                  disabled={!maskLocked}
                                  value={pin.dpValue}
                                  onClick={(e) => e.stopPropagation()}
                                  onChange={(e) =>
                                    updateMapAnnotationPin(pin.id, { dpValue: e.target.value })
                                  }
                                  placeholder="1.55"
                                  className="w-full min-w-0 text-[11px] font-mono text-slate-800 focus:outline-none disabled:cursor-not-allowed"
                                />
                              </label>
                            </div>

                            {/* 旋轉角度與紅線長度微調 */}
                            <div
                              onClick={(e) => e.stopPropagation()}
                              className="grid grid-cols-2 gap-1.5 pt-0.5"
                            >
                              <label className="flex items-center gap-1 bg-white border border-slate-200 rounded-lg px-1.5 py-0.5">
                                <span className="text-[10px] font-semibold text-slate-500 shrink-0">
                                  角度
                                </span>
                                <input
                                  type="number"
                                  inputMode="decimal"
                                  step={1}
                                  disabled={!maskLocked}
                                  value={Math.round(normalizeCompassAngle(pin.angle || 0))}
                                  onChange={(e) => {
                                    const val = Number(e.target.value);
                                    if (Number.isFinite(val)) {
                                      updateMapAnnotationPin(pin.id, {
                                        angle: normalizeCompassAngle(val),
                                      });
                                    }
                                  }}
                                  className="w-full min-w-0 text-right text-[11px] font-mono text-slate-800 focus:outline-none disabled:cursor-not-allowed"
                                />
                                <span className="text-[10px] font-mono text-slate-400">°</span>
                              </label>
                              <label className="flex items-center gap-1 bg-white border border-slate-200 rounded-lg px-1.5 py-0.5">
                                <span className="text-[10px] font-semibold text-slate-500 shrink-0">
                                  紅線
                                </span>
                                <input
                                  type="number"
                                  min={MIN_PIN_STEM_LENGTH}
                                  max={MAX_PIN_STEM_LENGTH}
                                  step={2}
                                  disabled={!maskLocked}
                                  value={Math.round(normalizePinStemLength(pin.stemLength))}
                                  onChange={(e) => {
                                    const val = Number(e.target.value);
                                    if (Number.isFinite(val)) {
                                      updateMapAnnotationPin(pin.id, {
                                        stemLength: normalizePinStemLength(val),
                                      });
                                    }
                                  }}
                                  className="w-full min-w-0 text-right text-[11px] font-mono text-slate-800 focus:outline-none disabled:cursor-not-allowed"
                                />
                                <span className="text-[9.5px] font-mono text-slate-400">px</span>
                              </label>
                            </div>

                            {isSel && (
                              <div
                                onClick={(e) => e.stopPropagation()}
                                className="pt-1 border-t border-rose-200/70 space-y-1.5"
                              >
                                <div className="flex items-center gap-2">
                                  <span className="text-[9.5px] font-semibold text-slate-500 w-10 shrink-0">
                                    比例
                                  </span>
                                  <input
                                    type="range"
                                    min={MIN_PIN_SCALE}
                                    max={MAX_PIN_SCALE}
                                    step={0.1}
                                    value={normalizePinScale(pin.scale)}
                                    onChange={(e) =>
                                      updateMapAnnotationPin(pin.id, {
                                        scale: normalizePinScale(Number(e.target.value)),
                                      })
                                    }
                                    className="flex-1 accent-rose-600 cursor-pointer"
                                  />
                                  <span className="font-mono text-[10px] font-semibold text-slate-700 w-11 text-right">
                                    {Math.round(normalizePinScale(pin.scale) * 100)}%
                                  </span>
                                </div>
                                <div className="flex items-center gap-2">
                                  <span className="text-[9.5px] font-semibold text-slate-500 w-10 shrink-0">
                                    藍線長
                                  </span>
                                  <input
                                    type="range"
                                    min={MIN_PIN_BAR_WIDTH_CM}
                                    max={MAX_PIN_BAR_WIDTH_CM}
                                    step={0.1}
                                    value={Number((normalizePinBarWidth(pin.barWidth) / PX_PER_CM).toFixed(1))}
                                    onChange={(e) =>
                                      updateMapAnnotationPin(pin.id, {
                                        barWidth: normalizePinBarWidth(
                                          Number((Number(e.target.value) * PX_PER_CM).toFixed(2))
                                        ),
                                      })
                                    }
                                    className="flex-1 accent-blue-600 cursor-pointer"
                                  />
                                  <span className="font-mono text-[10px] font-semibold text-slate-700 w-11 text-right">
                                    {(normalizePinBarWidth(pin.barWidth) / PX_PER_CM).toFixed(1)}cm
                                  </span>
                                </div>
                                <div className="flex items-center justify-between gap-2 pt-0.5">
                                  {(pin.scale !== undefined &&
                                    normalizePinScale(pin.scale) !== DEFAULT_PIN_SCALE) ||
                                  (pin.barWidth !== undefined &&
                                    normalizePinBarWidth(pin.barWidth) !== DEFAULT_PIN_BAR_WIDTH) ||
                                  (pin.stemLength !== undefined &&
                                    normalizePinStemLength(pin.stemLength) !==
                                      DEFAULT_PIN_STEM_LENGTH) ? (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        updateMapAnnotationPin(pin.id, {
                                          stemLength: DEFAULT_PIN_STEM_LENGTH,
                                          scale: DEFAULT_PIN_SCALE,
                                          barWidth: DEFAULT_PIN_BAR_WIDTH,
                                        })
                                      }
                                      className="text-[9.5px] font-semibold text-blue-600 hover:underline"
                                    >
                                      重設預設比例
                                    </button>
                                  ) : (
                                    <span className="text-[9.5px] text-slate-400">
                                      拖圓底紅點伸縮紅線 · 拖頂點旋轉
                                    </span>
                                  )}
                                  {((pin.labelOffsetX || 0) !== 0 ||
                                    (pin.labelOffsetY || 0) !== 0) && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        updateMapAnnotationPin(pin.id, {
                                          labelOffsetX: 0,
                                          labelOffsetY: 0,
                                        })
                                      }
                                      className="text-[9.5px] font-semibold text-blue-600 hover:underline shrink-0"
                                    >
                                      歸位文字
                                    </button>
                                  )}
                                </div>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>

              {/* 大遮罩（貼圖作品視窗）位置與尺寸設定 */}
              <div className="pt-2 border-t border-slate-200 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-bold text-blue-800">
                    大遮罩（貼圖作品視窗）
                  </span>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => setEditMode('layout')}
                      className="px-2 py-0.5 rounded-md bg-blue-50 hover:bg-blue-100 border border-blue-200 text-blue-700 text-[10px] font-bold transition"
                    >
                      畫布拖拉
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        updateOutputConfig({ mainMaskRect: null });
                        showToast('大遮罩已重設為預設邊距');
                      }}
                      className="px-1.5 py-0.5 rounded-md border border-slate-200 bg-white hover:bg-slate-100 text-slate-600 text-[10px] font-semibold"
                    >
                      重設
                    </button>
                  </div>
                </div>
                <div className="grid grid-cols-4 gap-1">
                  {(
                    [
                      ['x', 'X'],
                      ['y', 'Y'],
                      ['width', '寬'],
                      ['height', '高'],
                    ] as const
                  ).map(([k, lbl]) => (
                    <label key={k} className="block">
                      <span className="block text-[9.5px] font-semibold text-slate-500">{lbl}</span>
                      <input
                        type="number"
                        step={4}
                        value={Math.round(clipRect[k])}
                        onChange={(e) => {
                          const val = Number(e.target.value);
                          if (!Number.isFinite(val)) return;
                          const nextVal = k === 'width' || k === 'height' ? Math.max(60, val) : val;
                          updateOutputConfig({
                            mainMaskRect: { ...clipRect, [k]: nextVal },
                          });
                        }}
                        className="w-full px-1 py-0.5 text-[11px] font-mono border border-slate-300 rounded bg-white"
                      />
                    </label>
                  ))}
                </div>
              </div>

              {/* 小遮罩（位置略圖相片視窗）位置與尺寸設定 */}
              <div className="pt-2 border-t border-slate-200 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-bold text-purple-800">
                    小遮罩（略圖視窗 · {mapWidthCmText}×{mapHeightCmText}cm）
                  </span>
                  <div className="flex items-center gap-1">
                    {([10, 15] as const).map((cm) => {
                      const px = Math.round(cm * PX_PER_CM);
                      const isActive =
                        Math.abs(mapClipRect.width - px) < 2 && Math.abs(mapClipRect.height - px) < 2;
                      return (
                        <button
                          key={cm}
                          type="button"
                          onClick={() => {
                            updateOutputConfig({
                              showMapMask: true,
                              mapMaskRect: {
                                x: mapClipRect.x,
                                y: mapClipRect.y,
                                width: Math.min(px, paper.width),
                                height: Math.min(px, paper.height),
                              },
                            });
                            showToast(`小遮罩已設為 ${cm}×${cm}cm`);
                          }}
                          className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-bold border transition ${
                            isActive
                              ? 'bg-purple-600 text-white border-purple-600'
                              : 'bg-white text-slate-600 border-slate-200 hover:bg-purple-50 hover:text-purple-700'
                          }`}
                        >
                          {cm}cm
                        </button>
                      );
                    })}
                    <button
                      type="button"
                      onClick={() => {
                        updateOutputConfig({ mapMaskRect: null });
                        showToast(`小遮罩已重設為預設位置（${mapSizeCm}×${mapSizeCm}cm）`);
                      }}
                      className="px-1.5 py-0.5 rounded-md border border-slate-200 bg-white hover:bg-slate-100 text-slate-600 text-[10px] font-semibold"
                    >
                      重設
                    </button>
                  </div>
                </div>
                <div className="grid grid-cols-4 gap-1">
                  {(
                    [
                      ['x', 'X'],
                      ['y', 'Y'],
                      ['width', '寬'],
                      ['height', '高'],
                    ] as const
                  ).map(([k, lbl]) => (
                    <label key={k} className="block">
                      <span className="block text-[9.5px] font-semibold text-slate-500">{lbl}</span>
                      <input
                        type="number"
                        step={4}
                        value={Math.round(mapClipRect[k])}
                        onChange={(e) => {
                          const val = Number(e.target.value);
                          if (!Number.isFinite(val)) return;
                          const nextVal = k === 'width' || k === 'height' ? Math.max(48, val) : val;
                          updateOutputConfig({
                            showMapMask: true,
                            mapMaskRect: { ...mapClipRect, [k]: nextVal },
                          });
                        }}
                        className="w-full px-1 py-0.5 text-[11px] font-mono border border-slate-300 rounded bg-white"
                      />
                    </label>
                  ))}
                </div>
              </div>

              {/* 表格本體在紙張上的縮放與位移微調 */}
              {activeCustomBlock && (
                <div className="pt-2 border-t border-slate-200 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-bold text-slate-700">
                      表格縮放與位置微調
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        updateOutputConfig({ tableScale: 1, tableOffsetX: 0, tableOffsetY: 0 });
                        showToast('已恢復表格自動鋪滿紙張');
                      }}
                      className="px-1.5 py-0.5 rounded-md border border-slate-200 bg-white hover:bg-slate-100 text-slate-600 text-[10px] font-semibold"
                    >
                      恢復自動鋪滿
                    </button>
                  </div>
                  <div>
                    <div className="flex items-center justify-between mb-0.5">
                      <span className="text-[10.5px] text-slate-600">表格比例</span>
                      <span className="font-mono text-[11px] font-bold text-slate-800">
                        {Math.round((outputConfig.tableScale ?? 1) * 100)}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={50}
                      max={200}
                      step={1}
                      value={Math.round((outputConfig.tableScale ?? 1) * 100)}
                      onChange={(e) =>
                        updateOutputConfig({
                          tableScale: Number((Number(e.target.value) / 100).toFixed(3)),
                        })
                      }
                      className="w-full accent-slate-700 cursor-pointer"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <label className="block">
                      <span className="block text-[10px] font-semibold text-slate-500">表格偏移 X</span>
                      <input
                        type="number"
                        step={4}
                        value={Math.round(outputConfig.tableOffsetX ?? 0)}
                        onChange={(e) =>
                          updateOutputConfig({ tableOffsetX: Number(e.target.value) || 0 })
                        }
                        className="w-full px-2 py-1 text-xs font-mono border border-slate-300 rounded-lg bg-white"
                      />
                    </label>
                    <label className="block">
                      <span className="block text-[10px] font-semibold text-slate-500">表格偏移 Y</span>
                      <input
                        type="number"
                        step={4}
                        value={Math.round(outputConfig.tableOffsetY ?? 0)}
                        onChange={(e) =>
                          updateOutputConfig({ tableOffsetY: Number(e.target.value) || 0 })
                        }
                        className="w-full px-2 py-1 text-xs font-mono border border-slate-300 rounded-lg bg-white"
                      />
                    </label>
                  </div>
                  <div className="pt-1 text-[10.5px] font-semibold text-emerald-700 flex items-center justify-center gap-1.5">
                    <Check className="w-3.5 h-3.5 shrink-0" />
                    <span>以上遮罩與表格位置已自動同步至此圖表預設版型</span>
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
