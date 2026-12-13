import {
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
  downloadSingleProjectPhoto,
  formatCaseLabel,
  formatPhotoBytes,
  formatPhotoDateTime,
  fromDatetimeLocalValue,
  isSupportedPhotoFile,
  printA4PhotoReportPdf,
  toDatetimeLocalValue,
} from '../../utils/projectPhoto';

export interface PhotoArchiveWorkspaceHandle {
  openPhotoPicker: () => void;
}

export const PhotoArchiveWorkspace = forwardRef<PhotoArchiveWorkspaceHandle>(
  function PhotoArchiveWorkspace(_props, ref) {
    const fileInputRef = useRef<HTMLInputElement>(null);
    const cameraInputRef = useRef<HTMLInputElement>(null);

    const projectName = useEditorStore((s) => s.projectName);
    const jobNo = useEditorStore((s) => s.outputConfig.frameData.jobNo);
    const address = useEditorStore((s) => s.outputConfig.frameData.address);
    const photos = useEditorStore((s) => s.photos);
    const addPhotos = useEditorStore((s) => s.addPhotos);
    const deletePhoto = useEditorStore((s) => s.deletePhoto);
    const reorderPhotos = useEditorStore((s) => s.reorderPhotos);
    const updatePhotoNote = useEditorStore((s) => s.updatePhotoNote);
    const updatePhotoLocation = useEditorStore((s) => s.updatePhotoLocation);
    const updatePhotoTakenAt = useEditorStore((s) => s.updatePhotoTakenAt);

    const showToast = useUiStore((s) => s.showToast);

    const [importingProgress, setImportingProgress] = useState<{
      done: number;
      total: number;
    } | null>(null);
    const [isFileDragOver, setIsFileDragOver] = useState(false);
    const [dragPhotoIndex, setDragPhotoIndex] = useState<number | null>(null);
    const [dropPhotoIndex, setDropPhotoIndex] = useState<number | null>(null);
    const [lightboxPhotoId, setLightboxPhotoId] = useState<string | null>(null);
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

    const totalSizeBytes = useMemo(
      () => photos.reduce((sum, p) => sum + (p.sizeBytes || 0), 0),
      [photos]
    );

    const a4Layout = useMemo(() => computeA4PhotoGridLayout(photosPerPage), [photosPerPage]);
    const estimatedPdfPages = useMemo(
      () => Math.max(1, Math.ceil(photos.length / a4Layout.perPage)),
      [photos.length, a4Layout.perPage]
    );

    const lightboxIndex = useMemo(
      () => (lightboxPhotoId ? photos.findIndex((p) => p.id === lightboxPhotoId) : -1),
      [lightboxPhotoId, photos]
    );
    const lightboxPhoto = lightboxIndex >= 0 ? photos[lightboxIndex] : null;

    useImperativeHandle(ref, () => ({
      openPhotoPicker: () => {
        fileInputRef.current?.click();
      },
    }));

    useEffect(() => {
      if (lightboxPhotoId && lightboxIndex < 0) {
        setLightboxPhotoId(null);
      }
    }, [lightboxPhotoId, lightboxIndex]);

    useEffect(() => {
      if (!lightboxPhoto) return;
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
          setLightboxPhotoId(null);
        } else if (e.key === 'ArrowLeft' && lightboxIndex > 0) {
          e.preventDefault();
          setLightboxPhotoId(photos[lightboxIndex - 1].id);
        } else if (e.key === 'ArrowRight' && lightboxIndex < photos.length - 1) {
          e.preventDefault();
          setLightboxPhotoId(photos[lightboxIndex + 1].id);
        }
      };
      window.addEventListener('keydown', onKeyDown);
      return () => window.removeEventListener('keydown', onKeyDown);
    }, [lightboxPhoto, lightboxIndex, photos]);

    const handleImportFiles = useCallback(
      async (fileList: FileList | File[] | null, opts?: { fromCamera?: boolean }) => {
        if (!fileList) return;
        const files = Array.from(fileList).filter((f) => isSupportedPhotoFile(f));
        if (files.length === 0) {
          showToast('請選擇圖片檔案（JPG / PNG / WebP 等）');
          return;
        }

        setImportingProgress({ done: 0, total: files.length });

        // 手機拍照時快速嘗試附加現場 GPS 座標（逾時或未授權不阻斷匯入）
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
          const avgKb = Math.round(
            compressed.reduce((s, p) => s + p.sizeBytes, 0) / compressed.length / 1024
          );
          showToast(
            failedCount > 0
              ? `已歸檔 ${compressed.length} 張相片（平均 ${avgKb} KB），${failedCount} 張失敗`
              : `已歸檔 ${compressed.length} 張現場相片（平均約 ${avgKb} KB）`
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
          showToast('已下載原貌相片 (.jpg)');
        } catch {
          showToast('單張相片下載失敗');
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
      if (lightboxPhotoId === targetId) {
        const nextPhoto = photos[lightboxIndex + 1] ?? photos[lightboxIndex - 1] ?? null;
        setLightboxPhotoId(nextPhoto ? nextPhoto.id : null);
      }
      deletePhoto(targetId);
      setPendingDeletePhoto(null);
      showToast('已刪除相片');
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
              自動綁定案號「{effectiveJobNo}」與拍攝時間，維持影像原貌（無浮水印）
            </p>
          </div>
        )}

        {/* 相片區次功能列 */}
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

        {/* 響應式相片網格區（無階段分類、無浮水印） */}
        <div className="flex-1 min-h-0 overflow-y-auto p-3 sm:p-5">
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
                  」或直接將多張照片拖曳至此處。系統將自動綁定案號、地點與拍攝時間，維持影像原貌。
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
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4 max-w-7xl mx-auto">
              {photos.map((photo, index) => {
                const isDragging = dragPhotoIndex === index;
                const isDropTarget =
                  dropPhotoIndex === index && dragPhotoIndex !== null && dragPhotoIndex !== index;
                const displayLocation = (photo.location || effectiveAddress || '').trim();

                return (
                  <article
                    key={photo.id}
                    draggable
                    onDragStart={(e) => {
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
                    className={`group bg-white rounded-2xl border shadow-2xs transition overflow-hidden flex flex-col ${
                      isDragging
                        ? 'opacity-45 border-amber-400 scale-[0.98]'
                        : isDropTarget
                          ? 'border-amber-500 ring-2 ring-amber-300'
                          : 'border-slate-200/90 hover:shadow-md'
                    }`}
                  >
                    {/* 純淨相片縮圖（無浮水印遮擋；支援拖曳排序與點擊大圖預覽） */}
                    <div
                      role="button"
                      tabIndex={0}
                      onClick={() => setLightboxPhotoId(photo.id)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          setLightboxPhotoId(photo.id);
                        }
                      }}
                      className="relative aspect-[4/3] bg-slate-900 overflow-hidden cursor-pointer select-none"
                    >
                      <img
                        src={photo.dataUrl}
                        alt={photo.note?.trim() || photo.fileName}
                        loading="lazy"
                        draggable={false}
                        className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-200"
                      />
                      <span
                        title="可拖曳卡片調整排列順序"
                        className="absolute top-2 left-2 px-2 py-0.5 rounded-full bg-slate-900/75 text-white text-[10px] font-mono font-semibold backdrop-blur-xs inline-flex items-center gap-1 cursor-grab active:cursor-grabbing"
                      >
                        <GripVertical className="w-2.5 h-2.5 opacity-80" />#{index + 1}
                      </span>
                      <span className="absolute top-2 right-2 w-7 h-7 rounded-full bg-slate-900/65 text-white opacity-0 group-hover:opacity-100 transition flex items-center justify-center backdrop-blur-xs">
                        <ZoomIn className="w-3.5 h-3.5" />
                      </span>
                    </div>

                    {/* 綁定資訊：拍攝時間、工程地點／案號、文字說明（備註）與單張操作 */}
                    <div className="p-2.5 flex-1 flex flex-col gap-1.5">
                      <div className="flex items-center justify-between gap-1.5 text-[11px] font-mono text-amber-700">
                        <span className="inline-flex items-center gap-1 truncate">
                          <Calendar className="w-3 h-3 shrink-0" />
                          <span>{formatPhotoDateTime(photo.takenAt)}</span>
                        </span>
                        <span className="text-[10px] text-slate-400 shrink-0">
                          {formatPhotoBytes(photo.sizeBytes)}
                        </span>
                      </div>

                      {displayLocation && (
                        <p
                          className="text-[11px] text-slate-600 flex items-center gap-1 truncate"
                          title={displayLocation}
                        >
                          <MapPin className="w-3 h-3 text-slate-400 shrink-0" />
                          <span className="truncate">{displayLocation}</span>
                        </p>
                      )}

                      <div className="flex items-center gap-1.5 mt-0.5">
                        <MessageSquare className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        <input
                          type="text"
                          value={photo.note || ''}
                          onChange={(e) => updatePhotoNote(photo.id, e.target.value)}
                          placeholder="新增說明備註（將帶入 A4 紀錄表）"
                          aria-label={`第 ${index + 1} 張相片備註`}
                          className="w-full text-xs text-slate-700 placeholder:text-slate-400 bg-slate-50 hover:bg-slate-100/80 focus:bg-white border border-slate-200/80 focus:border-amber-400 rounded-lg px-2 py-1 focus:outline-none focus:ring-2 focus:ring-amber-100 transition"
                        />
                      </div>

                      <div className="flex items-center justify-between gap-1 pt-1.5 mt-auto border-t border-slate-100">
                        {/* 觸控與鍵盤友好的排序微調鈕 */}
                        <div className="flex items-center gap-0.5">
                          <button
                            type="button"
                            disabled={index === 0}
                            onClick={() => reorderPhotos(index, index - 1)}
                            data-tooltip="往前移動"
                            data-tooltip-pos="top"
                            aria-label="往前移動"
                            className="w-6 h-6 rounded-md hover:bg-slate-100 text-slate-500 disabled:opacity-25 flex items-center justify-center transition"
                          >
                            <ArrowLeft className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            disabled={index === photos.length - 1}
                            onClick={() => reorderPhotos(index, index + 1)}
                            data-tooltip="往後移動"
                            data-tooltip-pos="top"
                            aria-label="往後移動"
                            className="w-6 h-6 rounded-md hover:bg-slate-100 text-slate-500 disabled:opacity-25 flex items-center justify-center transition"
                          >
                            <ArrowRight className="w-3 h-3" />
                          </button>
                        </div>

                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => setLightboxPhotoId(photo.id)}
                            data-tooltip="全螢幕大圖檢視"
                            data-tooltip-pos="top"
                            aria-label="大圖檢視"
                            className="w-7 h-7 rounded-lg hover:bg-slate-100 text-slate-600 flex items-center justify-center transition"
                          >
                            <ZoomIn className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleExportSingle(photo)}
                            data-tooltip="下載無浮水印原貌相片"
                            data-tooltip-pos="top"
                            aria-label="下載單張相片"
                            className="w-7 h-7 rounded-lg hover:bg-amber-50 text-amber-700 flex items-center justify-center transition"
                          >
                            <Download className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setPendingDeletePhoto(photo)}
                            data-tooltip="刪除相片"
                            data-tooltip-pos="top"
                            aria-label="刪除相片"
                            className="w-7 h-7 rounded-lg hover:bg-rose-50 text-slate-400 hover:text-rose-600 flex items-center justify-center transition"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    </div>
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

              {/* 案件連動資訊摘要 */}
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

              {/* 每頁張數自由調整（1～16 張） */}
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

                {/* 常用張數快速切換鈕 */}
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

        {/* 全螢幕 Lightbox 原圖檢視 */}
        {lightboxPhoto && (
          <div
            role="dialog"
            aria-modal="true"
            aria-label="相片大圖檢視"
            onClick={(e) => {
              if (e.target === e.currentTarget) setLightboxPhotoId(null);
            }}
            className="fixed inset-0 z-50 bg-slate-950/90 backdrop-blur-sm flex flex-col p-3 sm:p-5 no-print"
          >
            <div className="shrink-0 flex items-center justify-between gap-2 text-white mb-2.5">
              <div className="flex items-center gap-2 min-w-0">
                <span className="px-2 py-0.5 rounded-full bg-white/15 text-xs font-mono font-semibold shrink-0">
                  {lightboxIndex + 1} / {photos.length}
                </span>
                <span className="text-xs sm:text-sm font-semibold truncate">
                  {lightboxPhoto.fileName}
                </span>
                <span className="hidden sm:inline text-[11px] font-mono text-slate-300 shrink-0">
                  {lightboxPhoto.width > 0 && lightboxPhoto.height > 0
                    ? `${lightboxPhoto.width}×${lightboxPhoto.height}px · `
                    : ''}
                  {formatPhotoBytes(lightboxPhoto.sizeBytes)}
                </span>
              </div>

              <button
                type="button"
                onClick={() => setLightboxPhotoId(null)}
                aria-label="關閉大圖檢視"
                className="w-9 h-9 rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center transition shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 min-h-0 relative flex items-center justify-center overflow-hidden">
              {lightboxIndex > 0 && (
                <button
                  type="button"
                  onClick={() => setLightboxPhotoId(photos[lightboxIndex - 1].id)}
                  aria-label="上一張相片"
                  className="absolute left-1 sm:left-2 z-10 w-10 h-10 rounded-full bg-slate-900/70 hover:bg-slate-900 text-white border border-white/15 flex items-center justify-center transition"
                >
                  <ChevronLeft className="w-5 h-5" />
                </button>
              )}

              <img
                src={lightboxPhoto.dataUrl}
                alt={lightboxPhoto.note?.trim() || lightboxPhoto.fileName}
                className="max-w-full max-h-[60vh] sm:max-h-[65vh] object-contain rounded-xl shadow-2xl"
              />

              {lightboxIndex < photos.length - 1 && (
                <button
                  type="button"
                  onClick={() => setLightboxPhotoId(photos[lightboxIndex + 1].id)}
                  aria-label="下一張相片"
                  className="absolute right-1 sm:right-2 z-10 w-10 h-10 rounded-full bg-slate-900/70 hover:bg-slate-900 text-white border border-white/15 flex items-center justify-center transition"
                >
                  <ChevronRight className="w-5 h-5" />
                </button>
              )}
            </div>

            {/* 底部綁定資訊、編輯欄與下載／刪除列 */}
            <div className="shrink-0 mt-3 w-full max-w-4xl mx-auto bg-white/95 rounded-2xl p-3 sm:p-3.5 shadow-xl border border-slate-200/80 flex flex-col gap-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-bold text-slate-800 truncate">
                  案號：{lightboxPhoto.jobNo || effectiveJobNo}
                </span>
                <span className="font-mono text-amber-700 bg-amber-50 border border-amber-200/80 px-2 py-0.5 rounded-md inline-flex items-center gap-1 shrink-0">
                  <Calendar className="w-3 h-3" />
                  {formatPhotoDateTime(lightboxPhoto.takenAt)}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <label className="flex flex-col gap-1">
                  <span className="text-[11px] font-semibold text-slate-600 flex items-center gap-1">
                    <Calendar className="w-3 h-3 text-amber-600" />
                    拍攝時間戳記
                  </span>
                  <input
                    type="datetime-local"
                    value={toDatetimeLocalValue(lightboxPhoto.takenAt)}
                    onChange={(e) => {
                      const nextIso = fromDatetimeLocalValue(e.target.value);
                      if (nextIso) updatePhotoTakenAt(lightboxPhoto.id, nextIso);
                    }}
                    className="h-8 px-2.5 rounded-lg border border-slate-200 bg-slate-50 focus:bg-white focus:border-amber-500 text-xs font-mono text-slate-800 focus:outline-none"
                  />
                </label>

                <label className="flex flex-col gap-1">
                  <span className="text-[11px] font-semibold text-slate-600 flex items-center gap-1">
                    <MapPin className="w-3 h-3 text-amber-600" />
                    工程地點 / 定位
                  </span>
                  <input
                    type="text"
                    value={lightboxPhoto.location ?? effectiveAddress}
                    onChange={(e) => updatePhotoLocation(lightboxPhoto.id, e.target.value)}
                    placeholder="工程地點..."
                    className="h-8 px-2.5 rounded-lg border border-slate-200 bg-slate-50 focus:bg-white focus:border-amber-500 text-xs text-slate-800 focus:outline-none"
                  />
                </label>

                <label className="flex flex-col gap-1">
                  <span className="text-[11px] font-semibold text-slate-600 flex items-center gap-1">
                    <MessageSquare className="w-3 h-3 text-amber-600" />
                    文字說明（備註）
                  </span>
                  <input
                    type="text"
                    value={lightboxPhoto.note || ''}
                    onChange={(e) => updatePhotoNote(lightboxPhoto.id, e.target.value)}
                    placeholder="輸入說明..."
                    className="h-8 px-2.5 rounded-lg border border-slate-200 bg-slate-50 focus:bg-white focus:border-amber-500 text-xs text-slate-800 focus:outline-none"
                  />
                </label>
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setPendingDeletePhoto(lightboxPhoto)}
                  className="h-8 px-3 rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-semibold inline-flex items-center gap-1.5 transition"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>刪除相片</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleExportSingle(lightboxPhoto)}
                  className="h-8 px-3.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 shadow-xs transition"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>下載原貌相片</span>
                </button>
              </div>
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
