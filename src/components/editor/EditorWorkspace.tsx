import { Minimize } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { computeBlockPlacement, type SafeViewportWorld } from '../../engine/blockPlacement';
import { buildLibraryBlockFromCanvasElements } from '../../engine/customBlockBuilder';
import {
  downloadGisoFile,
  downloadLibraryFile,
  downloadOutputPngFile,
  downloadOutputSvgFile,
  printOutputStandalonePdf,
} from '../../engine/exporter';
import { getArrowKeyNudgeDelta } from '../../engine/orthoDrag';
import { clientToWorldPoint } from '../../engine/viewport';
import { getActiveDeviceProfile } from '../../store/useDeviceStore';
import { useEditorStore } from '../../store/useEditorStore';
import { useLibraryStore } from '../../store/useLibraryStore';
import { useProjectStore } from '../../store/useProjectStore';
import { useUiStore } from '../../store/useUiStore';
import type { LibraryStoragePayload } from '../../types/block';
import { countFrameManualOverrides } from '../../types/caseInfo';
import type { Point } from '../../types/element';
import type { ProjectStatus, SavedProject } from '../../types/project';
import { createUniqueId } from '../../utils/id';
import { learnSnapCorrectionIfEligible } from '../../utils/snapPreferenceLearning';
import { FloatingActionBar } from '../floating/FloatingActionBar';
import { RightLibraryPanel, type RightLibraryPanelHandle } from '../library/RightLibraryPanel';
import { BomModal } from '../modals/BomModal';
import { CaseBasicInfoModal } from '../modals/CaseBasicInfoModal';
import { ClearCanvasModal } from '../modals/ClearCanvasModal';
import { SaveProjectModal } from '../modals/SaveProjectModal';
import { SettingsModal } from '../modals/SettingsModal';
import { CanvasViewport, type CanvasViewportHandle } from './CanvasViewport';
import { LeftDrawToolbar } from './LeftDrawToolbar';
import { OutputWorkspace, type OutputWorkspaceHandle } from './OutputWorkspace';
import {
  PhotoArchiveWorkspace,
  type PhotoArchiveWorkspaceHandle,
} from './PhotoArchiveWorkspace';
import { StatusFooter } from './StatusFooter';
import { TopToolbar } from './TopToolbar';

export function EditorWorkspace() {
  const canvasRef = useRef<CanvasViewportHandle>(null);
  const outputRef = useRef<OutputWorkspaceHandle>(null);
  const photoWorkspaceRef = useRef<PhotoArchiveWorkspaceHandle>(null);
  const libraryRef = useRef<RightLibraryPanelHandle>(null);
  const libFileInputRef = useRef<HTMLInputElement>(null);

  const [cursorWorld, setCursorWorld] = useState<Point>({ x: 0, y: 0 });
  const [containerSize, setContainerSize] = useState({ width: 960, height: 680 });
  const [autoSaveState, setAutoSaveState] = useState<'saved' | 'saving'>('saved');

  const projectId = useEditorStore((s) => s.projectId);
  const workspaceMode = useEditorStore((s) => s.workspaceMode);
  const elements = useEditorStore((s) => s.elements);
  const drawElements = useEditorStore((s) => s.drawElements);
  const stampElements = useEditorStore((s) => s.stampElements);
  const outputConfig = useEditorStore((s) => s.outputConfig);
  const caseInfo = useEditorStore((s) => s.caseInfo);
  const updateCaseInfo = useEditorStore((s) => s.updateCaseInfo);
  const photos = useEditorStore((s) => s.photos);
  const canvasSize = useEditorStore((s) => s.canvasSize);
  const scaleCm = useEditorStore((s) => s.scaleCm);
  const scaleM = useEditorStore((s) => s.scaleM);
  const projectName = useEditorStore((s) => s.projectName);
  const projectStatus = useEditorStore((s) => s.projectStatus);

  const upsertProject = useProjectStore((s) => s.upsertProject);
  const importGisoFiles = useProjectStore((s) => s.importGisoFiles);
  const activeCategory = useLibraryStore((s) => s.activeCategory);
  const customBlocks = useLibraryStore((s) => s.customBlocks);
  const exportLibPayload = useLibraryStore((s) => s.exportPayload);
  const importLibPayload = useLibraryStore((s) => s.importPayload);

  const setActiveView = useUiStore((s) => s.setActiveView);
  const showToast = useUiStore((s) => s.showToast);
  const isFullscreen = useUiStore((s) => s.isFullscreen);
  const setFullscreen = useUiStore((s) => s.setFullscreen);
  const libraryPanelOpen = useUiStore((s) => s.libraryPanelOpen);
  const caseInfoModalOpen = useUiStore((s) => s.caseInfoModalOpen);
  const closeCaseInfoModal = useUiStore((s) => s.closeCaseInfoModal);

  const initializedViewModesRef = useRef<Set<string>>(new Set());
  const nativeFsEnteredRef = useRef(false);

  const toggleFullscreenMode = useCallback(() => {
    const currentlyFullscreen = useUiStore.getState().isFullscreen;
    const next = !currentlyFullscreen;
    setFullscreen(next);

    const docEl = document.documentElement as HTMLElement & {
      webkitRequestFullscreen?: () => Promise<void> | void;
    };
    const doc = document as Document & {
      webkitFullscreenElement?: Element | null;
      webkitExitFullscreen?: () => Promise<void> | void;
    };

    if (next) {
      try {
        const req = docEl.requestFullscreen?.() ?? docEl.webkitRequestFullscreen?.();
        if (req && typeof (req as Promise<void>).catch === 'function') {
          (req as Promise<void>).catch(() => {
            // iPhone Chrome / WebKit 不支援原生 Fullscreen API 時，維持應用內無邊框全螢幕
          });
        }
      } catch {
        // 靜默降級為應用內無邊框全螢幕
      }
      // iPhone Chrome：捲動觸發收合瀏覽器上下網址與導航列
      window.scrollTo(0, 1);
      window.setTimeout(() => window.scrollTo(0, 1), 80);
      const showKeys = getActiveDeviceProfile().layout.showKeyboardHints;
      showToast(
        showKeys
          ? '已進入全螢幕作業模式（點擊右上角按鈕或按 Esc 恢復）'
          : '已進入全螢幕作業模式（輕點右上角按鈕即可恢復）'
      );
    } else {
      nativeFsEnteredRef.current = false;
      try {
        const activeNativeFs = doc.fullscreenElement || doc.webkitFullscreenElement;
        if (activeNativeFs) {
          const ex = doc.exitFullscreen?.() ?? doc.webkitExitFullscreen?.();
          if (ex && typeof (ex as Promise<void>).catch === 'function') {
            (ex as Promise<void>).catch(() => {});
          }
        }
      } catch {
        // 忽略原生退出失敗
      }
      showToast('已恢復標準檢視');
    }
  }, [setFullscreen, showToast]);

  // 同步瀏覽器原生 Fullscreen 退出事件（例如桌面瀏覽器按 Esc 退出原生全螢幕）
  useEffect(() => {
    const onNativeFsChange = () => {
      const doc = document as Document & { webkitFullscreenElement?: Element | null };
      const activeNativeFs = Boolean(doc.fullscreenElement || doc.webkitFullscreenElement);
      if (activeNativeFs) {
        nativeFsEnteredRef.current = true;
      } else if (nativeFsEnteredRef.current) {
        nativeFsEnteredRef.current = false;
        if (useUiStore.getState().isFullscreen) {
          setFullscreen(false);
        }
      }
    };
    document.addEventListener('fullscreenchange', onNativeFsChange);
    document.addEventListener('webkitfullscreenchange', onNativeFsChange);
    return () => {
      document.removeEventListener('fullscreenchange', onNativeFsChange);
      document.removeEventListener('webkitfullscreenchange', onNativeFsChange);
    };
  }, [setFullscreen]);

  useEffect(() => {
    initializedViewModesRef.current.clear();
  }, [projectId]);

  // 追蹤中央畫布容器尺寸（供浮動功能列邊界 clamp）並於首次進入繪圖／貼圖區時置中視角
  useEffect(() => {
    if (workspaceMode === 'OUTPUT' || workspaceMode === 'PHOTOS') return;
    const syncSize = () => {
      const rect = canvasRef.current?.getContainerRect();
      if (rect) setContainerSize({ width: rect.width, height: rect.height });
    };
    syncSize();
    const shouldFit = !initializedViewModesRef.current.has(workspaceMode);
    const timer = setTimeout(() => {
      syncSize();
      if (shouldFit) {
        initializedViewModesRef.current.add(workspaceMode);
        canvasRef.current?.resetViewToFit();
      }
    }, 40);
    window.addEventListener('resize', syncSize);
    const canvasEl = document.getElementById('canvas-container');
    let ro: ResizeObserver | null = null;
    if (canvasEl && typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(syncSize);
      ro.observe(canvasEl);
    }
    return () => {
      clearTimeout(timer);
      window.removeEventListener('resize', syncSize);
      ro?.disconnect();
    };
  }, [projectId, workspaceMode, isFullscreen, libraryPanelOpen]);

  const persistCurrentProject = useCallback(
    (silent = true, override?: { id?: string; name?: string; status?: ProjectStatus }) => {
      const st = useEditorStore.getState();
      const currentCategory = useLibraryStore.getState().activeCategory;
      const id = override?.id || st.projectId || `proj_${Date.now()}`;
      const name = override?.name || st.projectName;
      const status = override?.status || st.projectStatus;
      const saved: SavedProject = {
        id,
        name,
        status,
        updatedAt: new Date().toISOString(),
        payload: st.buildPayload(currentCategory),
      };
      upsertProject(saved);
      setAutoSaveState('saved');
      if (!silent) {
        showToast(`已自動儲存至本機：${name}`);
      }
      return saved;
    },
    [upsertProject, showToast]
  );

  // 1) 開啟檔案進入編輯器即刻自動存檔
  useEffect(() => {
    if (!projectId) return;
    persistCurrentProject(true);
  }, [projectId, persistCurrentProject]);

  // 2) 新增物件、切換工作區、更動圖塊類別、調整出圖區設定或變更相片後即時自動儲存（150ms 防抖動）
  useEffect(() => {
    if (!projectId) return;
    setAutoSaveState('saving');
    const t = setTimeout(() => {
      persistCurrentProject(true);
    }, 150);
    return () => clearTimeout(t);
  }, [
    projectId,
    workspaceMode,
    activeCategory,
    elements,
    drawElements,
    stampElements,
    outputConfig,
    caseInfo,
    photos,
    canvasSize,
    scaleCm,
    scaleM,
    projectName,
    projectStatus,
    persistCurrentProject,
  ]);

  // 3) 關閉頁面、切換分頁或離開編輯器前強制立即同步落盤
  useEffect(() => {
    if (!projectId) return;
    const flushSave = () => {
      persistCurrentProject(true);
    };
    const onVisChange = () => {
      if (document.visibilityState === 'hidden') flushSave();
    };
    window.addEventListener('beforeunload', flushSave);
    document.addEventListener('visibilitychange', onVisChange);
    return () => {
      window.removeEventListener('beforeunload', flushSave);
      document.removeEventListener('visibilitychange', onVisChange);
      flushSave();
    };
  }, [projectId, persistCurrentProject]);

  // 全域快捷鍵
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const targetEl = e.target as HTMLElement | null;
      const tag = targetEl?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || targetEl?.isContentEditable) {
        return;
      }

      const st = useEditorStore.getState();
      const ctrl = e.ctrlKey || e.metaKey;

      if (ctrl && e.key.toLowerCase() === 's') {
        e.preventDefault();
        persistCurrentProject(false);
        return;
      }

      if (e.key === 'Escape' && useUiStore.getState().isFullscreen) {
        e.preventDefault();
        toggleFullscreenMode();
        return;
      }

      // 出圖區與相片存留區僅保留儲存與退出全螢幕快捷鍵，避免誤刪或誤觸畫布工具
      if (st.workspaceMode === 'OUTPUT' || st.workspaceMode === 'PHOTOS') return;

      if (ctrl && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) {
          if (st.redo()) showToast('已復原 (Redo)');
        } else {
          if (st.undo()) showToast('已回上一步 (Undo)');
        }
        return;
      }
      if (ctrl && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        if (st.redo()) showToast('已復原 (Redo)');
        return;
      }
      if (ctrl && e.key.toLowerCase() === 'd') {
        e.preventDefault();
        st.duplicateSelected();
        return;
      }
      if (ctrl && e.key.toLowerCase() === 'g') {
        e.preventDefault();
        if (st.selectedIds.length === 1) {
          const cnt = st.ungroupCustomBlock(
            st.selectedIds[0],
            useLibraryStore.getState().customBlocks,
            useLibraryStore.getState().blockMetadata
          );
          if (cnt > 0) {
            showToast(`已解除圖塊群組（拆解為 ${cnt} 個物件）`);
            return;
          }
        }
        const res = st.toggleGroupSelected();
        if (res === 'grouped') showToast('已鎖定群組');
        if (res === 'ungrouped') showToast('已解除群組');
        return;
      }

      // 方向鍵「畫布圖面 1mm」定點微動（固定圖面 1mm 不隨比例尺縮放，不顯示距離標籤或輔助線）
      const arrowDelta = !ctrl && !e.altKey ? getArrowKeyNudgeDelta(e.key) : null;
      if (arrowDelta && st.selectedIds.length > 0) {
        const ui = useUiStore.getState();
        if (
          ui.settingsModalOpen ||
          ui.saveModalOpen ||
          ui.bomModalOpen ||
          ui.clearModalOpen ||
          ui.cloudSyncModalOpen
        ) {
          return;
        }
        const movableIds = st.elements
          .filter((el) => st.selectedIds.includes(el.id) && !el.locked)
          .map((el) => el.id);
        if (movableIds.length === 0) return;

        e.preventDefault();
        // 單次點按各記 1 步 Undo；按住不放（e.repeat）合併為同 1 步 Undo
        st.nudgeSelected(arrowDelta.dx, arrowDelta.dy, !e.repeat);
        const libSt = useLibraryStore.getState();
        useEditorStore
          .getState()
          .reconcileElementConnections(movableIds, libSt.customBlocks, libSt.blockMetadata);
        return;
      }

      if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        st.deleteSelected();
        return;
      }
      if (e.key === 'Escape') {
        st.clearSelection();
        st.setActiveTool('SELECT');
        return;
      }
      if (e.key === '0' || e.key === 'Home') {
        e.preventDefault();
        canvasRef.current?.resetViewToFit();
        return;
      }
      if (e.key === '[') {
        if (st.workspaceMode === 'DRAW' && st.activeTool === 'ERASER') {
          st.setEraserSize(st.eraserSize - 8);
          return;
        }
        st.adjustCanvasAngle(-15);
        return;
      }
      if (e.key === ']') {
        if (st.workspaceMode === 'DRAW' && st.activeTool === 'ERASER') {
          st.setEraserSize(st.eraserSize + 8);
          return;
        }
        st.adjustCanvasAngle(15);
        return;
      }

      if (!ctrl && e.key.toLowerCase() === 'r' && st.selectedIds.length > 0) {
        const libSt = useLibraryStore.getState();
        e.preventDefault();
        st.rotateSelectedByDirection(
          e.shiftKey ? 'ccw' : 'cw',
          libSt.customBlocks,
          libSt.blockMetadata
        );
        learnSnapCorrectionIfEligible({ force: true });
        return;
      }

      if (st.workspaceMode === 'DRAW') {
        const keyMap: Record<string, Parameters<typeof st.setActiveTool>[0]> = {
          v: 'SELECT',
          m: 'MARQUEE',
          h: 'PAN',
          l: 'LINE',
          a: 'CURVE',
          p: 'FREEHAND',
          g: 'POLYGON',
          r: 'POLYGON',
          c: 'POLYGON',
          f: 'FILL',
          t: 'TEXT',
          e: 'ERASER',
        };
        const tool = keyMap[e.key.toLowerCase()];
        if (tool && !ctrl) {
          st.setActiveTool(tool);
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [persistCurrentProject, showToast, toggleFullscreenMode]);

  const handleReturnToGallery = () => {
    if (useUiStore.getState().isFullscreen) {
      toggleFullscreenMode();
    }
    persistCurrentProject(true);
    setActiveView('gallery');
  };

  const handleConfirmSaveModal = (
    name: string,
    status: ProjectStatus,
    isSaveAs: boolean,
    alsoDownload: boolean
  ) => {
    const st = useEditorStore.getState();
    st.setProjectMeta(name, status);
    const newId = isSaveAs ? createUniqueId('proj') : st.projectId || undefined;
    const saved = persistCurrentProject(false, { id: newId, name, status });
    if (isSaveAs) {
      useEditorStore.setState({ projectId: saved.id });
    }
    if (alsoDownload) {
      downloadGisoFile(saved.name, saved.status, saved.payload);
    }
  };

  const handleAddBlockToCenter = (defId: string) => {
    const st = useEditorStore.getState();
    const libSt = useLibraryStore.getState();
    const uiSt = useUiStore.getState();
    const profile = getActiveDeviceProfile();
    const isMobileDock = profile.layout.libraryPlacement === 'bottom-dock';
    const rect = canvasRef.current?.getContainerRect();

    let safeViewport: SafeViewportWorld = {
      center: { x: 0, y: 0 },
      bounds: { minX: -240, maxX: 240, minY: -180, maxY: 180 },
    };

    if (rect && rect.width > 0 && rect.height > 0) {
      const leftInset = !isMobileDock && st.workspaceMode === 'DRAW' && uiSt.drawToolbarOpen ? 60 : 12;
      const rightInset = !isMobileDock && uiSt.libraryPanelOpen ? 84 : 12;
      const topInset = isMobileDock && st.workspaceMode === 'DRAW' && uiSt.drawToolbarOpen ? 56 : 16;
      let bottomInset = 24;
      if (isMobileDock) {
        if (uiSt.libraryPanelOpen) {
          const dockHeight =
            typeof document !== 'undefined'
              ? document.getElementById('mobile-library-dock')?.getBoundingClientRect().height || 116
              : 116;
          bottomInset = dockHeight + 12;
        } else {
          bottomInset = 52;
        }
      }

      const safeLeft = rect.left + Math.min(leftInset, rect.width * 0.35);
      const safeRight = rect.right - Math.min(rightInset, rect.width * 0.35);
      const safeTop = rect.top + Math.min(topInset, rect.height * 0.35);
      const safeBottom = rect.bottom - Math.min(bottomInset, rect.height * 0.45);
      const vp = {
        panX: st.panX,
        panY: st.panY,
        zoom: st.zoom,
        canvasAngle: st.canvasAngle,
      };
      const center = clientToWorldPoint(
        (safeLeft + safeRight) / 2,
        (safeTop + safeBottom) / 2,
        rect,
        vp
      );
      const tl = clientToWorldPoint(safeLeft, safeTop, rect, vp);
      const tr = clientToWorldPoint(safeRight, safeTop, rect, vp);
      const bl = clientToWorldPoint(safeLeft, safeBottom, rect, vp);
      const br = clientToWorldPoint(safeRight, safeBottom, rect, vp);
      const xs = [tl.x, tr.x, bl.x, br.x];
      const ys = [tl.y, tr.y, bl.y, br.y];
      safeViewport = {
        center,
        bounds: {
          minX: Math.min(...xs),
          maxX: Math.max(...xs),
          minY: Math.min(...ys),
          maxY: Math.max(...ys),
        },
      };
    }

    const extraDefaults = libSt.getBlockEffectiveDefaults(defId);

    // 貼圖區（STAMP）限定：套用三大智慧放置與連續接續點純向量貼附規則（桌面版與手機版一致）
    if (st.workspaceMode === 'STAMP') {
      const effectiveAnchorIds =
        st.selectedIds.length > 0
          ? st.selectedIds
          : st.lastAnchoredBlockId && st.elements.some((e) => e.id === st.lastAnchoredBlockId)
            ? [st.lastAnchoredBlockId]
            : [];

      const placement = computeBlockPlacement({
        defId,
        elements: st.elements,
        connections: st.connections,
        selectedIds: effectiveAnchorIds,
        safeViewport,
        scaleCtx: { scaleCm: st.scaleCm, scaleM: st.scaleM },
        customBlocks: libSt.customBlocks,
        blockMetadata: libSt.blockMetadata,
        extra: extraDefaults,
        snapPreferenceCatalog: libSt.snapPreferenceCatalog,
      });

      const resolvedExtra = {
        ...extraDefaults,
        ...(placement.angle !== undefined ? { angle: placement.angle } : {}),
        ...(placement.flipX !== undefined ? { flipX: placement.flipX } : {}),
        ...(placement.flipY !== undefined ? { flipY: placement.flipY } : {}),
      };

      const created = st.createAndAddElement(
        defId,
        placement.x,
        placement.y,
        libSt.customBlocks,
        resolvedExtra,
        true,
        true,
        libSt.blockMetadata,
        placement.connection
          ? {
              targetElId: placement.connection.targetElId,
              targetCpId: placement.connection.targetCpId,
              sourceCpId: placement.connection.sourceCpId,
            }
          : undefined
      );

      if (placement.rule === 'C_SNAP_CHAIN' && placement.connection) {
        st.setRecentSnapContext({
          placedElId: created.id,
          targetElId: placement.connection.targetElId,
        });
      } else {
        st.setRecentSnapContext(null);
      }

      if (
        placement.rule === 'C_SNAP_CHAIN' &&
        placement.connection &&
        placement.candidates &&
        placement.candidates.length > 1
      ) {
        st.setLastSnapChainSession({
          placedElId: created.id,
          anchorElId: placement.connection.targetElId,
          defId,
          candidates: placement.candidates,
          activeIndex: 0,
        });
      } else {
        st.setLastSnapChainSession(null);
      }
      return;
    }

    // 繪圖區（DRAW）：單純於可視中心帶入純幾何物件並切回選取工具（不套用貼圖區接續鏈結）
    if (st.workspaceMode === 'DRAW' && st.activeTool !== 'SELECT') {
      st.setActiveTool('SELECT');
    }

    st.createAndAddElement(
      defId,
      safeViewport.center.x,
      safeViewport.center.y,
      libSt.customBlocks,
      extraDefaults,
      true,
      true,
      libSt.blockMetadata
    );
  };

  // 從畫布拖曳選取物件進入右側窄版圖塊區（繪圖區與貼圖區皆開放，常用類別不允許拖入）
  const handleLibraryDragHover = (clientX: number, clientY: number) => {
    const mode = useEditorStore.getState().workspaceMode;
    if (mode !== 'DRAW' && mode !== 'STAMP') return false;
    if (!useUiStore.getState().libraryPanelOpen) return false;
    if (useLibraryStore.getState().activeCategory === 'FAVORITES') return false;
    return libraryRef.current?.updateDropIndicator(clientX, clientY) ?? false;
  };

  const handleLibraryDragDrop = (clientX: number, clientY: number) => {
    const mode = useEditorStore.getState().workspaceMode;
    if (mode !== 'DRAW' && mode !== 'STAMP') return false;
    if (!useUiStore.getState().libraryPanelOpen) return false;
    const libSt = useLibraryStore.getState();
    if (libSt.activeCategory === 'FAVORITES') return false;
    const dropRes = libraryRef.current?.commitDrop(clientX, clientY);
    if (!dropRes) return false;

    const st = useEditorStore.getState();
    const selSet = new Set(st.selectedIds);
    const selEls = st.elements.filter((el) => selSet.has(el.id));
    if (selEls.length === 0) return false;

    const built = buildLibraryBlockFromCanvasElements(
      selEls,
      libSt.activeCategory,
      { scaleCm: st.scaleCm, scaleM: st.scaleM },
      libSt.customBlocks,
      libSt.blockMetadata,
      libSt.blockGroups
    );
    if (!built) return false;

    const { block: newBlock, metadata: initialMeta } = built;

    if (dropRes.mode === 'merge') {
      libSt.insertCustomBlock(newBlock, libSt.activeCategory, 0, initialMeta);
      const merged = useLibraryStore
        .getState()
        .mergeIntoGroup(newBlock.id, dropRes.targetEntryId, libSt.activeCategory);
      if (merged) {
        showToast(`✓ 已將「${newBlock.name}」直接併入圖塊群（共 ${merged.memberIds.length} 個）`);
      } else {
        showToast(`✓ 已永久新增圖塊「${newBlock.name}」至右側圖庫`);
      }
      return true;
    }

    libSt.insertCustomBlock(newBlock, libSt.activeCategory, dropRes.index, initialMeta);
    showToast(`✓ 已永久新增圖塊「${newBlock.name}」至右側圖庫`);
    return true;
  };

  const handleLibraryDragEnd = () => {
    libraryRef.current?.clearDropIndicator();
  };

  const handleExportLibrary = () => {
    downloadLibraryFile(exportLibPayload());
    showToast('已匯出永久範本圖庫 (.gisolib)');
  };

  const handleImportLibraryFile = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    try {
      const text = await files[0].text();
      const parsed = JSON.parse(text) as LibraryStoragePayload;
      if (parsed.format !== 'GISO_LIBRARY') {
        showToast('非有效的 .gisolib 圖庫檔案');
        return;
      }
      importLibPayload(parsed, true);
      showToast(`已成功匯入 ${parsed.customBlocks?.length || 0} 個自訂圖塊`);
    } catch {
      showToast('圖庫檔案解析失敗');
    }
  };

  const handleImportDroppedFiles = async (files: File[]) => {
    const libFiles = files.filter((f) => f.name.toLowerCase().endsWith('.gisolib'));
    if (libFiles.length > 0) {
      const dt = new DataTransfer();
      dt.items.add(libFiles[0]);
      await handleImportLibraryFile(dt.files);
      return;
    }
    const count = await importGisoFiles(files);
    if (count > 0) showToast(`已匯入 ${count} 份 .giso 專案至專案總覽`);
  };

  const getBomOptions = () => {
    const lib = useLibraryStore.getState();
    return {
      blockGroups: lib.blockGroups,
      blockMetadata: lib.blockMetadata,
      customCategories: lib.customCategories,
    };
  };

  const handleExportOutputPng = () => {
    const st = useEditorStore.getState();
    void downloadOutputPngFile(st.projectName, st.buildPayload(), customBlocks, getBomOptions())
      .then(() => showToast('已匯出出圖區高解析 PNG 圖檔'))
      .catch(() => showToast('PNG 匯出失敗'));
  };

  const handleExportOutputSvg = () => {
    const st = useEditorStore.getState();
    downloadOutputSvgFile(st.projectName, st.buildPayload(), customBlocks, getBomOptions());
    showToast('已匯出出圖區 SVG 向量圖檔');
  };

  const handlePrintOutputPdf = () => {
    const st = useEditorStore.getState();
    printOutputStandalonePdf(st.projectName, st.buildPayload(), customBlocks, getBomOptions());
  };

  return (
    <div
      id="editor-workspace"
      className="app-viewport-dvh w-screen overflow-hidden flex flex-col bg-slate-100 text-slate-800 relative"
    >
      {!isFullscreen && (
        <TopToolbar
          onReturnToGallery={handleReturnToGallery}
          onResetView={() => {
            if (useEditorStore.getState().workspaceMode === 'OUTPUT') {
              outputRef.current?.fitPaperToPreview();
            } else {
              canvasRef.current?.resetViewToFit();
            }
          }}
          onZoomStep={(factor) => {
            if (useEditorStore.getState().workspaceMode === 'OUTPUT') {
              outputRef.current?.zoomByStep(factor);
            } else {
              canvasRef.current?.zoomByCenter(factor);
            }
          }}
          onExportGiso={() => {
            const st = useEditorStore.getState();
            downloadGisoFile(
              st.projectName,
              st.projectStatus,
              st.buildPayload(useLibraryStore.getState().activeCategory)
            );
            showToast('已下載 .giso 專案檔');
          }}
          onExportPng={handleExportOutputPng}
          onExportSvg={handleExportOutputSvg}
          onPrintPdf={handlePrintOutputPdf}
          onOutputImportMap={() => outputRef.current?.openMapFilePicker()}
          onOutputClearMap={() => outputRef.current?.clearMapPhoto()}
          onOutputToggleMapMask={() => outputRef.current?.toggleMapMask()}
          onImportPhotos={() => photoWorkspaceRef.current?.openPhotoPicker()}
          onToggleFullscreen={toggleFullscreenMode}
        />
      )}

      {isFullscreen && (
        <button
          type="button"
          id="exit-fullscreen-btn"
          onClick={toggleFullscreenMode}
          onPointerDown={(e) => e.stopPropagation()}
          onTouchStart={(e) => e.stopPropagation()}
          data-tooltip="退出全螢幕模式 (Esc)"
          data-tooltip-pos="bottom"
          aria-label="退出全螢幕模式"
          className="fixed top-2 right-2 z-40 safe-area-top h-8 px-2.5 rounded-full bg-slate-900/75 hover:bg-slate-900 text-white backdrop-blur-md border border-white/15 shadow-lg flex items-center gap-1.5 text-[11px] font-semibold transition active:scale-95 no-print"
        >
          <Minimize className="w-3.5 h-3.5" />
          <span>退出全螢幕</span>
        </button>
      )}

      <main id="editor-main" className="flex-1 flex min-h-0 overflow-hidden relative">
        {workspaceMode === 'PHOTOS' ? (
          <PhotoArchiveWorkspace ref={photoWorkspaceRef} />
        ) : workspaceMode === 'OUTPUT' ? (
          <OutputWorkspace
            ref={outputRef}
            onExportPng={handleExportOutputPng}
            onExportSvg={handleExportOutputSvg}
            onPrintPdf={handlePrintOutputPdf}
          />
        ) : (
          <>
            {workspaceMode === 'DRAW' && <LeftDrawToolbar />}

            <CanvasViewport
              ref={canvasRef}
              onCursorWorldChange={setCursorWorld}
              onImportFiles={(files) => void handleImportDroppedFiles(files)}
              onLibraryDragHover={handleLibraryDragHover}
              onLibraryDragDrop={handleLibraryDragDrop}
              onLibraryDragEnd={handleLibraryDragEnd}
            >
              <FloatingActionBar containerSize={containerSize} />
            </CanvasViewport>

            <RightLibraryPanel
              ref={libraryRef}
              onAddBlockToCenter={handleAddBlockToCenter}
              onExportLibrary={handleExportLibrary}
              onImportLibrary={() => libFileInputRef.current?.click()}
            />
          </>
        )}
      </main>

      {!isFullscreen && <StatusFooter cursorWorld={cursorWorld} autoSaveState={autoSaveState} />}

      {/* 彈窗模組 */}
      <SettingsModal
        onExportLibrary={handleExportLibrary}
        onImportLibrary={() => libFileInputRef.current?.click()}
      />
      <CaseBasicInfoModal
        open={caseInfoModalOpen}
        mode="edit"
        initialValue={caseInfo}
        manualOverrideCount={countFrameManualOverrides(outputConfig.frameManualOverrides)}
        onClose={closeCaseInfoModal}
        onSubmit={(nextInfo) => {
          updateCaseInfo(nextInfo);
          closeCaseInfoModal();
          showToast(`已更新案件基本資料：${useEditorStore.getState().projectName}`);
        }}
      />
      <SaveProjectModal onConfirmSave={handleConfirmSaveModal} />
      <BomModal />
      <ClearCanvasModal />

      {/* 隱藏 .gisolib 匯入器 */}
      <input
        ref={libFileInputRef}
        type="file"
        accept=".gisolib,application/json"
        className="hidden"
        onChange={(e) => {
          void handleImportLibraryFile(e.target.files);
          e.target.value = '';
        }}
      />
    </div>
  );
}
