import {
  ArrowDownWideNarrow,
  ArrowLeft,
  ArrowRight,
  Calendar,
  Camera,
  ChevronLeft,
  ChevronRight,
  Download,
  FileText,
  GripVertical,
  ImagePlus,
  Loader2,
  MapPin,
  MessageSquare,
  Minus,
  Plus,
  Printer,
  Trash2,
  X,
  ZoomIn,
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
import { useEditorStore } from '../../store/useEditorStore';
import { useUiStore } from '../../store/useUiStore';
import type { ProjectPhotoItem } from '../../types/project';
import {
  A4_PHOTO_PER_PAGE_MAX,
  A4_PHOTO_PER_PAGE_MIN,
  A4_PHOTO_PER_PAGE_PRESETS,
  captureQuickGeoCoordText,
  clampPhotosPerPage,
  composePhotoLocationText,
  compressPhotoFile,
  computeA4PhotoGridLayout,
  computeNextPinchColumns,
  downloadSingleProjectPhoto,
  formatCaseLabel,
  formatPhotoBytes,
  formatPhotoDateTime,
  type GalleryColumns,
  isSupportedPhotoFile,
  printA4PhotoReportPdf,
} from '../../utils/projectPhoto';

export interface PhotoArchiveWorkspaceHandle {
  openPhotoPicker: () => void;
}

const GRID_COL_CLASS_MAP: Record<GalleryColumns, string> = {
  1: 'grid-cols-1',
  2: 'grid-cols-2',
  3: 'grid-cols-3',
  4: 'grid-cols-4',
};

export const PhotoArchiveWorkspace = forwardRef<PhotoArchiveWorkspaceHandle>(
  function PhotoArchiveWorkspace(_props, ref) {
    const fileInputRef = useRef<HTMLInputElement>(null);
    const cameraInputRef = useRef<HTMLInputElement>(null);

    // 單點氣泡 vs 雙擊開大圖手勢區分計時器
    const singleTapTimerRef = useRef<number | null>(null);
    const lastTapRef = useRef<{ id: string; time: number } | null>(null);

    // 雙指捏放（Pinch-to-Zoom）控制網格欄數
    const pinchStartDistRef = useRef<number | null>(null);

    // Detail Modal 手機左右滑動手勢
    const modalSwipeStartRef = useRef<{ x: number; y: number } | null>(null);

    const projectName = useEditorStore((s) => s.projectName);
    const caseInfo = useEditorStore((s) => s.caseInfo);
    const frameJobNo = useEditorStore((s) => s.outputConfig.frameData.jobNo);
    const frameAddress = useEditorStore((s) => s.outputConfig.frameData.address);
    const jobNo = caseInfo.projectCode || frameJobNo;
    const address = caseInfo.projectLocation || frameAddress;
    const photos = useEditorStore((s) => s.photos);
    const addPhotos = useEditorStore((s) => s.addPhotos);
    const deletePhoto = useEditorStore((s) => s.deletePhoto);
    const reorderPhotos = useEditorStore((s) => s.reorderPhotos);
    const sortPhotosNewestFirst = useEditorStore((s) => s.sortPhotosNewestFirst);
    const updatePhotoNote = useEditorStore((s) => s.updatePhotoNote);

    const showToast = useUiStore((s) => s.showToast);

    // 網格欄位數（1～4 欄，預設 3 欄）
    const [columns, setColumns] = useState<GalleryColumns>(3);
    // 單點顯示的浮動說明氣泡對象 ID
    const [popoverPhotoId, setPopoverPhotoId] = useState<string | null>(null);
    // 詳細檢視與編輯彈窗對象 ID
    const [detailPhotoId, setDetailPhotoId] = useState<string | null>(null);

    const [importingProgress, setImportingProgress] = useState<{
      done: number;
      total: number;
    } | null>(null);
    const [isFileDragOver, setIsFileDragOver] = useState(false);
    const [dragPhotoIndex, setDragPhotoIndex] = useState<number | null>(null);
    const [dropPhotoIndex, setDropPhotoIndex] = useState<number | null>(null);
    const [pendingDeletePhoto, setPendingDeletePhoto] = useState<ProjectPhotoItem | null>(null);

    // A4 施工相片紀錄表 PDF 設定面板（每頁 1～16 張可調）
    const [pdfPanelOpen, setPdfPanelOpen] = useState(false);
    const [photosPerPage, setPhotosPerPage] = useState<number>(6);

    const caseLabel = useMemo(() => formatCaseLabel(projectName, jobNo), [projectName, jobNo]);
    const effectiveJobNo = useMemo(
      () => (jobNo || '').trim() || (projectName || '').trim() || '未命名案件',
      [jobNo, projectName]
    );
    const effectiveAddress = useMemo(() => (address || '').trim(), [address]);
    const modalHeaderTitle = useMemo(() => {
      if (effectiveAddress && !effectiveJobNo.includes(effectiveAddress)) {
        return `${effectiveJobNo} ${effectiveAddress}`;
      }
      return effectiveJobNo;
    }, [effectiveAddress, effectiveJobNo]);

    const totalSizeBytes = useMemo(
      () => photos.reduce((sum, p) => sum + (p.sizeBytes || 0), 0),
      [photos]
    );

    const a4Layout = useMemo(() => computeA4PhotoGridLayout(photosPerPage), [photosPerPage]);
    const estimatedPdfPages = useMemo(
      () => Math.max(1, Math.ceil(photos.length / a4Layout.perPage)),
      [photos.length, a4Layout.perPage]
    );

    const detailIndex = useMemo(
      () => (detailPhotoId ? photos.findIndex((p) => p.id === detailPhotoId) : -1),
      [detailPhotoId, photos]
    );
    const detailPhoto = detailIndex >= 0 ? photos[detailIndex] : null;

    useImperativeHandle(ref, () => ({
      openPhotoPicker: () => {
        fileInputRef.current?.click();
      },
    }));

    useEffect(() => {
      return () => {
        if (singleTapTimerRef.current !== null) {
          window.clearTimeout(singleTapTimerRef.current);
        }
      };
    }, []);

    useEffect(() => {
      if (detailPhotoId && detailIndex < 0) {
        setDetailPhotoId(null);
      }
    }, [detailPhotoId, detailIndex]);

    useEffect(() => {
      if (popoverPhotoId && !photos.some((p) => p.id === popoverPhotoId)) {
        setPopoverPhotoId(null);
      }
    }, [popoverPhotoId, photos]);

    // 詳細檢視彈窗快捷鍵：Esc 關閉、左右鍵切換相片
    useEffect(() => {
      if (!detailPhoto) return;
      const onKeyDown = (e: KeyboardEvent) => {
        const target = e.target as HTMLElement | null;
        const tag = target?.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA' || target?.isContentEditable) {
          if (e.key === 'Escape') {
            target?.blur();
          }
          return;
        }
        if (e.key === 'Escape') {
          e.preventDefault();
          setDetailPhotoId(null);
        } else if (e.key === 'ArrowLeft' && detailIndex > 0) {
          e.preventDefault();
          setDetailPhotoId(photos[detailIndex - 1].id);
        } else if (e.key === 'ArrowRight' && detailIndex < photos.length - 1) {
          e.preventDefault();
          setDetailPhotoId(photos[detailIndex + 1].id);
        }
      };
      window.addEventListener('keydown', onKeyDown);
      return () => window.removeEventListener('keydown', onKeyDown);
    }, [detailPhoto, detailIndex, photos]);

    const openDetailModal = useCallback((photoId: string) => {
      if (singleTapTimerRef.current !== null) {
        window.clearTimeout(singleTapTimerRef.current);
        singleTapTimerRef.current = null;
      }
      setPopoverPhotoId(null);
      setDetailPhotoId(photoId);
    }, []);

    const handleCardClick = useCallback(
      (photoId: string) => {
        const now = Date.now();
        const prevTap = lastTapRef.current;

        // 雙擊／快速雙點（260ms 內）直接開啟詳細檢視彈窗
        if (prevTap && prevTap.id === photoId && now - prevTap.time < 260) {
          lastTapRef.current = null;
          openDetailModal(photoId);
          return;
        }

        lastTapRef.current = { id: photoId, time: now };
        if (singleTapTimerRef.current !== null) {
          window.clearTimeout(singleTapTimerRef.current);
        }
        singleTapTimerRef.current = window.setTimeout(() => {
          singleTapTimerRef.current = null;
          setPopoverPhotoId((cur) => (cur === photoId ? null : photoId));
        }, 230);
      },
      [openDetailModal]
    );

    const handleImportFiles = useCallback(
      async (fileList: FileList | File[] | null, opts?: { fromCamera?: boolean }) => {
        if (!fileList) return;
        const files = Array.from(fileList).filter((f) => isSupportedPhotoFile(f));
        if (files.length === 0) {
          showToast('請選擇圖片檔案（JPG / PNG / WebP 等）');
          return;
        }

        setImportingProgress({ done: 0, total: files.length });

        const geoCoord = opts?.fromCamera ? await captureQuickGeoCoordText(2000) : null;
        const boundLocation = composePhotoLocationText(effectiveAddress, geoCoord);

        const compressed: ProjectPhotoItem[] = [];
        let failedCount = 0;

        for (let i = 0; i < files.length; i += 1) {
          try {
            const item = await compressPhotoFile(files[i], {
              jobNo: effectiveJobNo,
              location: boundLocation,
            });
            compressed.push(item);
          } catch {
            failedCount += 1;
          }
          setImportingProgress({ done: i + 1, total: files.length });
        }

        setImportingProgress(null);

        if (compressed.length > 0) {
          addPhotos(compressed);
          setPopoverPhotoId(null);
          const avgKb = Math.round(
            compressed.reduce((s, p) => s + p.sizeBytes, 0) / compressed.length / 1024
          );
          showToast(
            failedCount > 0
              ? `已歸檔 ${compressed.length} 張相片（平均 ${avgKb} KB），${failedCount} 張失敗`
              : `已歸檔 ${compressed.length} 張現場相片（最新已置頂，平均約 ${avgKb} KB）`
          );
        } else {
          showToast('相片匯入失敗，請確認檔案格式是否正常');
        }
      },
      [addPhotos, effectiveAddress, effectiveJobNo, showToast]
    );

    const handleExportSingle = useCallback(
      (photo: ProjectPhotoItem) => {
        try {
          downloadSingleProjectPhoto(photo, { projectName });
          showToast('已匯出原貌相片 (.jpg)');
        } catch {
          showToast('單張相片匯出失敗');
        }
      },
      [projectName, showToast]
    );

    const handlePrintA4Pdf = useCallback(() => {
      if (photos.length === 0) {
        showToast('請先匯入現場相片再產出 A4 紀錄表');
        return;
      }
      printA4PhotoReportPdf(photos, {
        projectName,
        jobNo: effectiveJobNo,
        address: effectiveAddress,
        perPage: a4Layout.perPage,
      });
      setPdfPanelOpen(false);
    }, [a4Layout.perPage, effectiveAddress, effectiveJobNo, photos, projectName, showToast]);

    const handleConfirmDelete = () => {
      if (!pendingDeletePhoto) return;
      const targetId = pendingDeletePhoto.id;
      if (detailPhotoId === targetId) {
        const nextPhoto = photos[detailIndex + 1] ?? photos[detailIndex - 1] ?? null;
        setDetailPhotoId(nextPhoto ? nextPhoto.id : null);
      }
      if (popoverPhotoId === targetId) {
        setPopoverPhotoId(null);
      }
      deletePhoto(targetId);
      setPendingDeletePhoto(null);
      showToast('已刪除相片');
    };

    // 雙指捏放（Pinch-to-Zoom）事件
    const handleGridTouchStart = (e: React.TouchEvent) => {
      if (e.touches.length === 2) {
        const dx = e.touches[0].clientX - e.touches[1].clientX;
        const dy = e.touches[0].clientY - e.touches[1].clientY;
        pinchStartDistRef.current = Math.hypot(dx, dy);
        setPopoverPhotoId(null);
      }
    };

    const handleGridTouchMove = (e: React.TouchEvent) => {
      if (e.touches.length === 2 && pinchStartDistRef.current) {
        const dx = e.touches[0].clientX - e.touches[1].clientX;
        const dy = e.touches[0].clientY - e.touches[1].clientY;
        const dist = Math.hypot(dx, dy);
        const ratio = dist / Math.max(10, pinchStartDistRef.current);
        const nextCols = computeNextPinchColumns(columns, ratio);
        if (nextCols !== columns) {
          setColumns(nextCols);
          pinchStartDistRef.current = dist;
        }
      }
    };

    const handleGridTouchEnd = (e: React.TouchEvent) => {
      if (e.touches.length < 2) {
        pinchStartDistRef.current = null;
      }
    };

    return (
      <section
        id="photo-archive-workspace"
        aria-label="相片存留區"
        onDragOver={(e) => {
          if (dragPhotoIndex !== null) return;
          if (e.dataTransfer.types.includes('Files')) {
            e.preventDefault();
            setIsFileDragOver(true);
          }
        }}
        onDragLeave={(e) => {
          if (e.currentTarget === e.target) setIsFileDragOver(false);
        }}
        onDrop={(e) => {
          if (dragPhotoIndex !== null) return;
          e.preventDefault();
          setIsFileDragOver(false);
          if (e.dataTransfer.files?.length) {
            void handleImportFiles(e.dataTransfer.files);
          }
        }}
        className="flex-1 min-w-0 min-h-0 flex flex-col bg-slate-100/90 relative overflow-hidden"
      >
        {/* 外部檔案拖放覆蓋提示 */}
        {isFileDragOver && (
          <div className="pointer-events-none absolute inset-3 z-30 rounded-2xl border-2 border-dashed border-amber-500 bg-amber-50/92 backdrop-blur-xs flex flex-col items-center justify-center gap-2 text-amber-800">
            <ImagePlus className="w-10 h-10" />
            <p className="text-sm font-bold">放開滑鼠即可批次歸檔現場相片</p>
            <p className="text-xs text-amber-700/85">
              自動綁定案號「{effectiveJobNo}」與拍攝時間，最新拍攝自動置頂
            </p>
          </div>
        )}

        {/* 主工具列 */}
        <div className="shrink-0 bg-white/95 border-b border-slate-200/90 px-3 sm:px-5 py-2.5 flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
              <Camera className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-sm font-bold text-slate-800 leading-tight">相片存留區</h2>
                <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-50 text-amber-700 border border-amber-200/80">
                  {photos.length} 張
                  {photos.length > 0 ? ` · ${formatPhotoBytes(totalSizeBytes)}` : ''}
                </span>
              </div>
              <p className="text-[11px] text-slate-500 truncate mt-0.5" title={caseLabel}>
                案號：{effectiveJobNo}
                {effectiveAddress ? ` · 地點：${effectiveAddress}` : ''}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap">
            {/* 手機端即時拍照匯入 */}
            <button
              type="button"
              disabled={Boolean(importingProgress)}
              onClick={() => cameraInputRef.current?.click()}
              data-tooltip="呼叫手機相機即時拍攝並自動綁定地點與時間"
              data-tooltip-pos="bottom"
              className="h-8 px-2.5 sm:px-3 rounded-xl border border-amber-300 bg-amber-50 hover:bg-amber-100 disabled:opacity-60 text-amber-800 text-xs font-semibold inline-flex items-center gap-1.5 transition active:scale-95"
            >
              <Camera className="w-3.5 h-3.5" />
              <span>拍照</span>
            </button>

            {/* 電腦／多張批次選取匯入 */}
            <button
              type="button"
              disabled={Boolean(importingProgress)}
              onClick={() => fileInputRef.current?.click()}
              className="h-8 px-2.5 sm:px-3 rounded-xl bg-amber-600 hover:bg-amber-700 disabled:opacity-60 text-white text-xs font-semibold inline-flex items-center gap-1.5 shadow-xs transition active:scale-95"
            >
              {importingProgress ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>
                    處理中 ({importingProgress.done}/{importingProgress.total})
                  </span>
                </>
              ) : (
                <>
                  <ImagePlus className="w-3.5 h-3.5" />
                  <span>批次匯入</span>
                </>
              )}
            </button>

            {/* 一鍵產出 A4 施工相片紀錄表（1～16 張／頁） */}
            <button
              type="button"
              disabled={photos.length === 0}
              onClick={() => setPdfPanelOpen(true)}
              data-tooltip="設定每頁 1～16 張並產出 A4 施工相片紀錄表 (PDF)"
              data-tooltip-pos="bottom"
              className="h-8 px-2.5 sm:px-3 rounded-xl bg-slate-800 hover:bg-slate-900 disabled:opacity-40 text-white text-xs font-semibold inline-flex items-center gap-1.5 shadow-xs transition active:scale-95"
            >
              <FileText className="w-3.5 h-3.5" />
              <span>A4 紀錄表 PDF</span>
            </button>
          </div>
        </div>

        {/* 工具列下方狀態提示與欄數／排序控制列 */}
        <div className="shrink-0 bg-slate-50/95 border-b border-slate-200/80 px-3 sm:px-5 py-1.5 flex items-center justify-between gap-2 text-[11px]">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={() => {
                sortPhotosNewestFirst();
                setPopoverPhotoId(null);
                showToast('已依最新拍攝時間由新到舊排列');
              }}
              data-tooltip="點擊重新依最新拍攝時間置頂排序"
              data-tooltip-pos="bottom"
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-white border border-slate-200/90 hover:border-amber-300 hover:text-amber-700 text-slate-600 font-semibold transition shrink-0"
            >
              <ArrowDownWideNarrow className="w-3 h-3 text-amber-600" />
              <span>最新拍攝優先 ↓</span>
            </button>
            <span className="hidden md:inline text-slate-400 truncate">
              單點顯示說明 · 雙擊開啟大圖／編輯 · 手機支援雙指捏放縮放欄數
            </span>
          </div>

          {/* 1～4 欄切換（雙指捏放亦會即時連動此狀態） */}
          <div
            className="flex items-center gap-1 shrink-0"
            aria-label="相片網格顯示欄數"
          >
            <span className="text-[10.5px] text-slate-400 hidden sm:inline mr-0.5">欄數</span>
            {([1, 2, 3, 4] as const).map((col) => (
              <button
                key={col}
                type="button"
                onClick={() => {
                  setColumns(col);
                  setPopoverPhotoId(null);
                }}
                aria-pressed={columns === col}
                className={`w-6 h-6 rounded-lg text-[11px] font-mono font-semibold border transition ${
                  columns === col
                    ? 'border-amber-500 bg-amber-500 text-white shadow-2xs'
                    : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-100'
                }`}
              >
                {col}
              </button>
            ))}
          </div>
        </div>

        {/* 簡潔響應式網格區（支援雙指捏放 1～4 欄、單點浮動氣泡、雙擊大圖） */}
        <div
          onClick={() => setPopoverPhotoId(null)}
          onScroll={() => {
            if (popoverPhotoId) setPopoverPhotoId(null);
          }}
          onTouchStart={handleGridTouchStart}
          onTouchMove={handleGridTouchMove}
          onTouchEnd={handleGridTouchEnd}
          className="flex-1 min-h-0 overflow-y-auto p-2.5 sm:p-4 touch-pan-y"
        >
          {photos.length === 0 ? (
            <div className="h-full min-h-[320px] flex items-center justify-center">
              <div className="w-full max-w-md rounded-2xl border-2 border-dashed border-slate-300 bg-white/90 p-7 text-center shadow-xs">
                <div className="w-12 h-12 mx-auto rounded-2xl bg-amber-50 border border-amber-200/80 text-amber-600 flex items-center justify-center mb-3">
                  <Camera className="w-6 h-6" />
                </div>
                <h3 className="text-sm font-bold text-slate-800">尚未匯入現場相片</h3>
                <p className="text-xs text-slate-500 leading-relaxed mt-1.5">
                  手機端可點「<strong className="text-slate-700">拍照</strong>
                  」即時拍攝；電腦端可點「<strong className="text-slate-700">批次匯入</strong>
                  」或直接將多張照片拖曳至此處。最新拍攝的照片將自動置頂排列。
                </p>
                <div className="mt-4 flex items-center justify-center gap-2 flex-wrap">
                  <button
                    type="button"
                    disabled={Boolean(importingProgress)}
                    onClick={() => cameraInputRef.current?.click()}
                    className="h-9 px-3.5 rounded-xl border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-800 text-xs font-semibold inline-flex items-center gap-1.5 transition"
                  >
                    <Camera className="w-4 h-4" />
                    <span>手機拍照</span>
                  </button>
                  <button
                    type="button"
                    disabled={Boolean(importingProgress)}
                    onClick={() => fileInputRef.current?.click()}
                    className="h-9 px-4 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 shadow-xs transition"
                  >
                    <ImagePlus className="w-4 h-4" />
                    <span>選擇多張相片</span>
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <div
              className={`grid ${GRID_COL_CLASS_MAP[columns]} gap-2 sm:gap-3.5 max-w-7xl mx-auto transition-all duration-200 ease-out`}
            >
              {photos.map((photo, index) => {
                const isDragging = dragPhotoIndex === index;
                const isDropTarget =
                  dropPhotoIndex === index && dragPhotoIndex !== null && dragPhotoIndex !== index;
                const isPopoverOpen = popoverPhotoId === photo.id;
                const noteText = (photo.note || '').trim();
                const displayLocation = (photo.location || effectiveAddress || '').trim();

                return (
                  <article
                    key={photo.id}
                    draggable
                    onDragStart={(e) => {
                      setPopoverPhotoId(null);
                      setDragPhotoIndex(index);
                      setDropPhotoIndex(index);
                      e.dataTransfer.effectAllowed = 'move';
                      e.dataTransfer.setData('text/plain', photo.id);
                    }}
                    onDragOver={(e) => {
                      if (dragPhotoIndex === null) return;
                      e.preventDefault();
                      e.dataTransfer.dropEffect = 'move';
                      if (dropPhotoIndex !== index) {
                        setDropPhotoIndex(index);
                      }
                    }}
                    onDrop={(e) => {
                      if (dragPhotoIndex === null) return;
                      e.preventDefault();
                      e.stopPropagation();
                      if (dragPhotoIndex !== index) {
                        reorderPhotos(dragPhotoIndex, index);
                      }
                      setDragPhotoIndex(null);
                      setDropPhotoIndex(null);
                    }}
                    onDragEnd={() => {
                      setDragPhotoIndex(null);
                      setDropPhotoIndex(null);
                    }}
                    className={`relative group rounded-xl sm:rounded-2xl transition-all duration-200 ${
                      isPopoverOpen ? 'z-20' : 'z-0'
                    }`}
                  >
                    {/* 簡潔縮圖本體（預設隱藏文字說明） */}
                    <div
                      role="button"
                      tabIndex={0}
                      onClick={(e) => {
                        e.stopPropagation();
                        handleCardClick(photo.id);
                      }}
                      onDoubleClick={(e) => {
                        e.stopPropagation();
                        openDetailModal(photo.id);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          openDetailModal(photo.id);
                        }
                      }}
                      className={`relative aspect-[4/3] bg-slate-900 rounded-xl sm:rounded-2xl overflow-hidden cursor-pointer select-none border transition-all duration-200 ${
                        isDragging
                          ? 'opacity-45 border-amber-400 scale-[0.97]'
                          : isDropTarget
                            ? 'border-amber-500 ring-2 ring-amber-300'
                            : isPopoverOpen
                              ? 'border-amber-500 ring-2 ring-amber-400/70 shadow-lg'
                              : 'border-slate-200/90 shadow-2xs hover:shadow-md'
                      }`}
                    >
                      <img
                        src={photo.dataUrl}
                        alt={noteText || photo.fileName}
                        loading="lazy"
                        draggable={false}
                        className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-200"
                      />

                      {/* 左上角：第一張顯示「最新（剛拍）」，其餘顯示精簡序號 */}
                      {index === 0 ? (
                        <span className="absolute top-1.5 left-1.5 px-2 py-0.5 rounded-full bg-amber-500/95 text-white text-[10px] font-bold shadow-xs backdrop-blur-xs inline-flex items-center gap-0.5">
                          <span>最新</span>
                          {columns <= 2 && <span className="opacity-90">(剛拍)</span>}
                        </span>
                      ) : (
                        <span className="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded-full bg-slate-900/65 text-white text-[10px] font-mono font-semibold backdrop-blur-xs inline-flex items-center gap-0.5">
                          <GripVertical className="w-2.5 h-2.5 opacity-75 hidden sm:inline" />
                          #{index + 1}
                        </span>
                      )}

                      {/* 有備註時於右上角顯示微小圖示提示，不遮擋畫面 */}
                      {noteText && (
                        <span
                          title="已填寫施工備註（單點檢視）"
                          className="absolute top-1.5 right-1.5 w-5 h-5 rounded-full bg-slate-900/65 text-amber-300 flex items-center justify-center backdrop-blur-xs"
                        >
                          <MessageSquare className="w-2.5 h-2.5" />
                        </span>
                      )}
                    </div>

                    {/* 單點時顯示之浮動說明氣泡（Popover） */}
                    {isPopoverOpen && (
                      <div
                        role="dialog"
                        aria-label="相片簡要說明"
                        onClick={(e) => e.stopPropagation()}
                        className="absolute left-1/2 -translate-x-1/2 bottom-full mb-2 w-60 max-w-[85vw] rounded-2xl bg-slate-900/95 text-white p-3 shadow-2xl border border-white/15 backdrop-blur-md z-30 animate-in fade-in zoom-in-95 duration-150"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <span className="text-[11px] font-mono text-amber-300 flex items-center gap-1">
                            <Calendar className="w-3 h-3 shrink-0" />
                            {formatPhotoDateTime(photo.takenAt)}
                          </span>
                          <div className="flex items-center gap-0.5 shrink-0">
                            <button
                              type="button"
                              disabled={index === 0}
                              onClick={() => reorderPhotos(index, index - 1)}
                              aria-label="往前移一張"
                              className="w-5 h-5 rounded hover:bg-white/15 disabled:opacity-30 flex items-center justify-center"
                            >
                              <ArrowLeft className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              disabled={index === photos.length - 1}
                              onClick={() => reorderPhotos(index, index + 1)}
                              aria-label="往後移一張"
                              className="w-5 h-5 rounded hover:bg-white/15 disabled:opacity-30 flex items-center justify-center"
                            >
                              <ArrowRight className="w-3 h-3" />
                            </button>
                          </div>
                        </div>

                        {displayLocation && (
                          <p className="text-[11px] text-slate-300 flex items-center gap-1 mt-1 truncate">
                            <MapPin className="w-3 h-3 shrink-0 text-slate-400" />
                            <span className="truncate">{displayLocation}</span>
                          </p>
                        )}

                        <p className="text-xs text-white/95 mt-1.5 leading-snug break-words">
                          <span className="text-slate-400">備註：</span>
                          {noteText || <span className="text-slate-400 italic">尚未填寫施工備註</span>}
                        </p>

                        <button
                          type="button"
                          onClick={() => openDetailModal(photo.id)}
                          className="mt-2.5 w-full h-8 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition"
                        >
                          <ZoomIn className="w-3.5 h-3.5" />
                          <span>檢視大圖／編輯</span>
                        </button>
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </div>

        {/* 手機相機即時拍攝（iPhone Chrome / Android） */}
        <input
          ref={cameraInputRef}
          type="file"
          accept="image/*"
          capture="environment"
          className="hidden"
          onChange={(e) => {
            void handleImportFiles(e.target.files, { fromCamera: true });
            e.target.value = '';
          }}
        />

        {/* 桌面／批次多張相片選擇器 */}
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          multiple
          className="hidden"
          onChange={(e) => {
            void handleImportFiles(e.target.files);
            e.target.value = '';
          }}
        />

        {/* A4 施工相片紀錄表（1～16 張／頁）排版設定彈窗 */}
        {pdfPanelOpen && (
          <div
            role="dialog"
            aria-modal="true"
            aria-label="產出 A4 施工相片紀錄表"
            onClick={(e) => {
              if (e.target === e.currentTarget) setPdfPanelOpen(false);
            }}
            className="fixed inset-0 z-50 bg-slate-900/55 backdrop-blur-xs flex items-center justify-center p-4 no-print"
          >
            <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-md p-5 space-y-4">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className="text-base font-bold text-slate-800 flex items-center gap-2">
                    <FileText className="w-4 h-4 text-amber-600" />
                    <span>A4 施工相片紀錄表（PDF）</span>
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    自動帶入案號、工程地點、拍攝時間與備註說明
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setPdfPanelOpen(false)}
                  aria-label="關閉設定"
                  className="w-7 h-7 rounded-lg hover:bg-slate-100 text-slate-500 flex items-center justify-center"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="rounded-xl bg-slate-50 border border-slate-200/80 p-3 text-xs space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-500">專案案號：</span>
                  <span className="font-semibold text-slate-800 truncate">{effectiveJobNo}</span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-500">工程地點：</span>
                  <span className="font-medium text-slate-700 truncate">
                    {effectiveAddress || '（未填寫，可至出圖區補填）'}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-500">相片總數：</span>
                  <span className="font-mono font-semibold text-amber-700">
                    {photos.length} 張 → 預計 {estimatedPdfPages} 頁 A4
                  </span>
                </div>
              </div>

              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-700">每頁顯示張數（1～16 張）</span>
                  <span className="text-xs font-mono font-semibold text-amber-700 bg-amber-50 px-2 py-0.5 rounded-md border border-amber-200/80">
                    {a4Layout.cols} 欄 × {a4Layout.rows} 列
                  </span>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={photosPerPage <= A4_PHOTO_PER_PAGE_MIN}
                    onClick={() => setPhotosPerPage((n) => clampPhotosPerPage(n - 1))}
                    aria-label="減少每頁張數"
                    className="w-9 h-9 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-35 flex items-center justify-center text-slate-700"
                  >
                    <Minus className="w-4 h-4" />
                  </button>
                  <input
                    type="range"
                    min={A4_PHOTO_PER_PAGE_MIN}
                    max={A4_PHOTO_PER_PAGE_MAX}
                    value={photosPerPage}
                    onChange={(e) => setPhotosPerPage(clampPhotosPerPage(Number(e.target.value)))}
                    aria-label="每頁顯示相片張數滑桿"
                    className="flex-1 accent-amber-600"
                  />
                  <button
                    type="button"
                    disabled={photosPerPage >= A4_PHOTO_PER_PAGE_MAX}
                    onClick={() => setPhotosPerPage((n) => clampPhotosPerPage(n + 1))}
                    aria-label="增加每頁張數"
                    className="w-9 h-9 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-35 flex items-center justify-center text-slate-700"
                  >
                    <Plus className="w-4 h-4" />
                  </button>
                  <span className="w-12 text-center font-mono text-sm font-bold text-slate-800">
                    {photosPerPage} 張
                  </span>
                </div>

                <div className="grid grid-cols-4 gap-1.5">
                  {A4_PHOTO_PER_PAGE_PRESETS.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setPhotosPerPage(preset)}
                      className={`h-8 rounded-lg text-xs font-semibold border transition ${
                        photosPerPage === preset
                          ? 'border-amber-500 bg-amber-500 text-white shadow-2xs'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      {preset} 張／頁
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setPdfPanelOpen(false)}
                  className="px-3.5 py-2 text-xs font-medium rounded-xl border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                >
                  取消
                </button>
                <button
                  type="button"
                  onClick={handlePrintA4Pdf}
                  className="px-4 py-2 text-xs font-semibold rounded-xl bg-slate-900 hover:bg-slate-800 text-white inline-flex items-center gap-1.5 shadow-xs"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>產出 A4 PDF / 列印</span>
                </button>
              </div>
            </div>
          </div>
        )}

        {/* 相片詳細檢視與編輯彈窗（Photo Detail Modal） */}
        {detailPhoto && (
          <div
            role="dialog"
            aria-modal="true"
            aria-label="相片詳細檢視與編輯"
            onClick={(e) => {
              if (e.target === e.currentTarget) setDetailPhotoId(null);
            }}
            className="fixed inset-0 z-50 bg-slate-950/92 backdrop-blur-sm flex flex-col p-3 sm:p-5 no-print"
          >
            {/* 頂部工具列：左側案件標題，右側「匯出 JPG」「刪除」「關閉（✕）」 */}
            <div className="shrink-0 flex items-center justify-between gap-2 text-white mb-2.5">
              <div className="flex items-center gap-2 min-w-0">
                <span className="px-2 py-0.5 rounded-full bg-white/15 text-xs font-mono font-semibold shrink-0">
                  {detailIndex + 1} / {photos.length}
                </span>
                <span
                  className="text-xs sm:text-sm font-bold truncate"
                  title={modalHeaderTitle}
                >
                  {modalHeaderTitle}
                </span>
              </div>

              <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => handleExportSingle(detailPhoto)}
                  className="h-8 px-2.5 sm:px-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 shadow-xs transition"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>匯出 JPG</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPendingDeletePhoto(detailPhoto)}
                  className="h-8 px-2.5 sm:px-3 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 shadow-xs transition"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>刪除</span>
                </button>
                <button
                  type="button"
                  onClick={() => setDetailPhotoId(null)}
                  aria-label="關閉"
                  className="w-8 h-8 rounded-xl bg-white/15 hover:bg-white/25 text-white flex items-center justify-center transition"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* 中央大圖檢視（無浮水印原貌，支援 < > 箭頭與手機左右滑動切換） */}
            <div
              onClick={(e) => {
                if (e.target === e.currentTarget) setDetailPhotoId(null);
              }}
              onTouchStart={(e) => {
                if (e.touches.length === 1) {
                  modalSwipeStartRef.current = {
                    x: e.touches[0].clientX,
                    y: e.touches[0].clientY,
                  };
                }
              }}
              onTouchEnd={(e) => {
                const start = modalSwipeStartRef.current;
                modalSwipeStartRef.current = null;
                if (!start || e.changedTouches.length !== 1) return;
                const dx = e.changedTouches[0].clientX - start.x;
                const dy = e.changedTouches[0].clientY - start.y;
                if (Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(dy) * 1.2) {
                  if (dx < 0 && detailIndex < photos.length - 1) {
                    setDetailPhotoId(photos[detailIndex + 1].id);
                  } else if (dx > 0 && detailIndex > 0) {
                    setDetailPhotoId(photos[detailIndex - 1].id);
                  }
                }
              }}
              className="flex-1 min-h-0 relative flex items-center justify-center overflow-hidden touch-pan-y"
            >
              {detailIndex > 0 && (
                <button
                  type="button"
                  onClick={() => setDetailPhotoId(photos[detailIndex - 1].id)}
                  aria-label="上一張相片"
                  className="absolute left-1 sm:left-2 z-10 w-10 h-10 rounded-full bg-slate-900/70 hover:bg-slate-900 text-white border border-white/15 flex items-center justify-center transition"
                >
                  <ChevronLeft className="w-5 h-5" />
                </button>
              )}

              <img
                src={detailPhoto.dataUrl}
                alt={detailPhoto.note?.trim() || detailPhoto.fileName}
                className="max-w-full max-h-[60vh] sm:max-h-[66vh] object-contain rounded-xl shadow-2xl select-none"
              />

              {detailIndex < photos.length - 1 && (
                <button
                  type="button"
                  onClick={() => setDetailPhotoId(photos[detailIndex + 1].id)}
                  aria-label="下一張相片"
                  className="absolute right-1 sm:right-2 z-10 w-10 h-10 rounded-full bg-slate-900/70 hover:bg-slate-900 text-white border border-white/15 flex items-center justify-center transition"
                >
                  <ChevronRight className="w-5 h-5" />
                </button>
              )}
            </div>

            {/* 底部資訊與施工備註即時編輯區 */}
            <div className="shrink-0 mt-3 w-full max-w-4xl mx-auto bg-white/95 rounded-2xl p-3.5 sm:p-4 shadow-xl border border-slate-200/80 space-y-2.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                <div className="flex items-center gap-1.5 min-w-0">
                  <span className="text-slate-500 font-semibold shrink-0">案件名稱：</span>
                  <span className="font-bold text-slate-800 truncate" title={caseLabel}>
                    {caseLabel}
                  </span>
                </div>
                <div className="flex items-center gap-1.5 sm:justify-end">
                  <span className="text-slate-500 font-semibold shrink-0">拍攝時間：</span>
                  <span className="font-mono font-semibold text-amber-700 bg-amber-50 border border-amber-200/80 px-2 py-0.5 rounded-md">
                    {formatPhotoDateTime(detailPhoto.takenAt)}
                  </span>
                </div>
              </div>

              <label className="flex flex-col gap-1">
                <span className="text-[11px] font-semibold text-slate-600 flex items-center gap-1">
                  <MessageSquare className="w-3 h-3 text-amber-600" />
                  施工備註
                </span>
                <input
                  type="text"
                  value={detailPhoto.note || ''}
                  onChange={(e) => updatePhotoNote(detailPhoto.id, e.target.value)}
                  placeholder="輸入現場備註..."
                  className="h-9 px-3 rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:border-amber-500 text-xs sm:text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-amber-100 transition"
                />
              </label>
            </div>
          </div>
        )}

        {/* 刪除單張相片確認對話框 */}
        {pendingDeletePhoto && (
          <div
            role="dialog"
            aria-modal="true"
            aria-label="確認刪除相片"
            onClick={(e) => {
              if (e.target === e.currentTarget) setPendingDeletePhoto(null);
            }}
            className="fixed inset-0 z-[60] bg-slate-900/55 backdrop-blur-xs flex items-center justify-center p-4 no-print"
          >
            <div className="bg-white rounded-2xl shadow-xl border border-slate-200 w-full max-w-sm p-5">
              <h3 className="text-sm font-bold text-slate-800">確認刪除此現場相片？</h3>
              <p className="text-xs text-slate-600 mt-1.5 leading-relaxed">
                將從此專案移除「<strong>{pendingDeletePhoto.fileName}</strong>
                」（拍攝時間：{formatPhotoDateTime(pendingDeletePhoto.takenAt)}），此動作無法復原。
              </p>
              <div className="flex items-center justify-end gap-2 mt-4">
                <button
                  type="button"
                  onClick={() => setPendingDeletePhoto(null)}
                  className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                >
                  取消
                </button>
                <button
                  type="button"
                  onClick={handleConfirmDelete}
                  className="px-3.5 py-1.5 text-xs font-semibold rounded-lg bg-rose-600 text-white hover:bg-rose-700"
                >
                  確定刪除
                </button>
              </div>
            </div>
          </div>
        )}
      </section>
    );
  }
);
