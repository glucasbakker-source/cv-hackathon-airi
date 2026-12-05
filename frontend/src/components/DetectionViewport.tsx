import { useId, useState } from "react";
import {
  AlertCircle,
  AlertTriangle,
  BookmarkPlus,
  Camera,
  CheckCircle2,
  Download,
  Eye,
  EyeOff,
  History,
  Image as ImageIcon,
  Loader2,
  Upload,
  X,
} from "lucide-react";
import { FRUIT_META } from "../constants";
import type { FruitClass, PredictResponse } from "../types";
import { downloadAnnotatedPng, measureLabelWidth } from "../utils/export";
import { validateImageFile } from "./UploadAndDemos";

interface DetectionViewportProps {
  previewUrl: string | null;
  filename: string | null;
  result: PredictResponse | null;
  isPredicting: boolean;
  error: string | null;
  hoveredIndex: number | null;
  selectedClass: FruitClass | null;
  showBoxes: boolean;
  onToggleBoxes: () => void;
  onHoverIndex: (index: number | null) => void;
  onClearClassFilter: () => void;
  onSelectFile: (file: File) => void;
  onValidationError: (message: string) => void;
  onOpenCamera: () => void;
  activeHistoryId: number | null;
  activeHistoryCreatedAt: string | null;
  note: string;
  onChangeNote: (next: string) => void;
  isSavingHistory: boolean;
  saveStatus: { type: "success" | "error"; text: string } | null;
  onSaveToHistory: () => void;
  onOpenHistoryTab: () => void;
}

function formatSavedTime(iso: string | null): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString("ru-RU", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function DetectionViewport({
  previewUrl,
  filename,
  result,
  isPredicting,
  error,
  hoveredIndex,
  selectedClass,
  showBoxes,
  onToggleBoxes,
  onHoverIndex,
  onClearClassFilter,
  onSelectFile,
  onValidationError,
  onOpenCamera,
  activeHistoryId,
  activeHistoryCreatedAt,
  note,
  onChangeNote,
  isSavingHistory,
  saveStatus,
  onSaveToHistory,
  onOpenHistoryTab,
}: DetectionViewportProps) {
  const [naturalSize, setNaturalSize] = useState<{
    width: number;
    height: number;
  } | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const [isExportingPng, setIsExportingPng] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const noteInputId = useId();

  const imgWidth = result?.image_width ?? naturalSize?.width ?? 0;
  const imgHeight = result?.image_height ?? naturalSize?.height ?? 0;
  const canRenderSvg = showBoxes && result && imgWidth > 0 && imgHeight > 0;

  const baseScale =
    imgWidth > 0 ? Math.max(1, Math.min(imgWidth, imgHeight) / 640) : 1;
  const strokeWidth = 2.25 * baseScale;
  const fontSize = Math.round(13 * baseScale);
  const labelHeight = Math.round(21 * baseScale);
  const padX = 6 * baseScale;

  const handleDownloadPng = async () => {
    if (!previewUrl || !result) return;
    setExportError(null);
    setIsExportingPng(true);
    try {
      await downloadAnnotatedPng(
        previewUrl,
        result.detections,
        imgWidth,
        imgHeight,
        filename ?? "scene.jpg",
      );
    } catch (err) {
      setExportError(
        err instanceof Error ? err.message : "Не удалось сохранить PNG",
      );
    } finally {
      setIsExportingPng(false);
    }
  };

  const handleDropFile = (file: File | undefined) => {
    if (!file) return;
    const validationError = validateImageFile(file);
    if (validationError) {
      onValidationError(validationError);
      return;
    }
    onSelectFile(file);
  };

  const orderedDetections = result
    ? result.detections
        .map((det, idx) => ({ det, idx }))
        .sort((a, b) => {
          const rank = (item: { det: (typeof result.detections)[number]; idx: number }) => {
            if (hoveredIndex === item.idx) return 2;
            if (selectedClass === null || item.det.class_name === selectedClass) {
              return 1;
            }
            return 0;
          };
          return rank(a) - rank(b);
        })
    : [];

  return (
    <section className="overflow-hidden rounded-xl border border-stone-200 bg-white dark:border-stone-800 dark:bg-[#171A21]">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-200 px-3.5 py-2 dark:border-stone-800">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <span className="truncate text-xs font-semibold text-stone-900 dark:text-stone-100">
            {filename ?? "Холст детекций"}
          </span>
          {result && (
            <span className="rounded bg-stone-100 px-1.5 py-0.5 font-mono text-[11px] tabular-nums text-stone-600 dark:bg-[#12151B] dark:text-stone-300">
              {result.image_width}×{result.image_height} ·{" "}
              {result.latency_ms.toFixed(1)} мс
            </span>
          )}
          {activeHistoryId !== null && (
            <span className="inline-flex items-center gap-1 rounded border border-stone-200 bg-stone-100 px-2 py-0.5 text-[11px] font-medium tabular-nums text-stone-700 dark:border-stone-800 dark:bg-[#12151B] dark:text-stone-300">
              <History className="h-3 w-3 text-stone-500 dark:text-stone-400" />
              История #{activeHistoryId}
              {activeHistoryCreatedAt
                ? ` · ${formatSavedTime(activeHistoryCreatedAt)}`
                : ""}
            </span>
          )}
          {selectedClass && (
            <button
              type="button"
              onClick={onClearClassFilter}
              className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium transition hover:opacity-85 ${FRUIT_META[selectedClass].badgeClass}`}
            >
              <span>Класс: {FRUIT_META[selectedClass].labelRu}</span>
              <X className="h-3 w-3" />
            </button>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={onToggleBoxes}
            disabled={!result}
            className="inline-flex h-7 items-center gap-1.5 rounded-md border border-stone-200 bg-white px-2.5 text-[11px] font-medium text-stone-700 transition hover:border-stone-300 hover:bg-stone-50 disabled:cursor-not-allowed disabled:opacity-45 dark:border-stone-800 dark:bg-[#12151B] dark:text-stone-200 dark:hover:border-stone-700 dark:hover:bg-[#1E222B]"
          >
            {showBoxes ? (
              <>
                <EyeOff className="h-3.5 w-3.5 text-stone-500 dark:text-stone-400" />
                Скрыть рамки
              </>
            ) : (
              <>
                <Eye className="h-3.5 w-3.5 text-stone-500 dark:text-stone-400" />
                Показать рамки
              </>
            )}
          </button>

          <button
            type="button"
            onClick={() => void handleDownloadPng()}
            disabled={!previewUrl || !result || isExportingPng}
            className="inline-flex h-7 items-center gap-1.5 rounded-md border border-stone-200 bg-white px-2.5 text-[11px] font-medium text-stone-700 transition hover:border-stone-300 hover:bg-stone-50 disabled:cursor-not-allowed disabled:opacity-45 dark:border-stone-800 dark:bg-[#12151B] dark:text-stone-200 dark:hover:border-stone-700 dark:hover:bg-[#1E222B]"
          >
            {isExportingPng ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin text-stone-600 dark:text-stone-300" />
            ) : (
              <Download className="h-3.5 w-3.5 text-stone-600 dark:text-stone-400" />
            )}
            Скачать PNG
          </button>
        </div>
      </div>

      {(error || exportError || (result && result.warnings.length > 0)) && (
        <div className="space-y-1.5 border-b border-stone-200 bg-stone-50/70 px-3.5 py-2 dark:border-stone-800 dark:bg-[#12151B]">
          {error && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-900 dark:border-rose-900/60 dark:bg-rose-950/45 dark:text-rose-200"
            >
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-600 dark:text-rose-400" />
              <span>{error}</span>
            </div>
          )}

          {exportError && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-900 dark:border-rose-900/60 dark:bg-rose-950/45 dark:text-rose-200"
            >
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-600 dark:text-rose-400" />
              <span>{exportError}</span>
            </div>
          )}

          {result && result.warnings.length > 0 && (
            <div
              role="status"
              className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/45 dark:text-amber-200"
            >
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600 dark:text-amber-400" />
              <div className="space-y-0.5">
                {result.warnings.map((warning, idx) => (
                  <p key={idx}>
                    {warning}
                    {warning.toLowerCase().includes("low lighting") && (
                      <span className="text-amber-800 dark:text-amber-300">
                        {" "}
                        — слабое освещение, попробуйте пресет «Полнота 0.20»
                      </span>
                    )}
                  </p>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      <div
        onDragOver={(e) => {
          e.preventDefault();
          setIsDragging(true);
        }}
        onDragLeave={(e) => {
          e.preventDefault();
          setIsDragging(false);
        }}
        onDrop={(e) => {
          e.preventDefault();
          setIsDragging(false);
          handleDropFile(e.dataTransfer.files?.[0]);
        }}
        className={`relative flex min-h-[280px] items-center justify-center overflow-hidden p-3 transition lg:h-[calc(100dvh-16.5rem)] lg:min-h-[340px] ${
          isDragging
            ? "bg-stone-200/70 ring-2 ring-inset ring-stone-400 dark:bg-stone-800/70 dark:ring-stone-600"
            : "bg-[#F0EFEA] dark:bg-[#111318]"
        }`}
      >
        {!previewUrl ? (
          <div className="flex max-w-md flex-col items-center justify-center px-4 py-10 text-center">
            <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-xl border border-stone-200 bg-white text-stone-500 dark:border-stone-800 dark:bg-[#171A21] dark:text-stone-400">
              <ImageIcon className="h-5 w-5" />
            </div>
            <p className="text-sm font-medium text-stone-800 dark:text-stone-200">
              Перетащите фото витрины сюда или выберите демо-пример
            </p>
            <p className="mt-1 text-xs text-stone-500 dark:text-stone-400">
              JPEG, PNG или WebP до 15 МБ · классы: apple, banana, pear, orange
            </p>
            <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
              <label className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg bg-stone-900 px-3 text-xs font-medium text-white transition hover:bg-stone-800 dark:bg-stone-100 dark:text-stone-950 dark:hover:bg-white">
                <Upload className="h-3.5 w-3.5" />
                Выбрать файл
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp"
                  className="hidden"
                  onChange={(e) => {
                    handleDropFile(e.target.files?.[0]);
                    e.target.value = "";
                  }}
                />
              </label>
              <button
                type="button"
                onClick={onOpenCamera}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-stone-300 bg-white px-3 text-xs font-medium text-stone-800 transition hover:bg-stone-50 dark:border-stone-700 dark:bg-[#171A21] dark:text-stone-200 dark:hover:bg-[#1E222B]"
              >
                <Camera className="h-3.5 w-3.5 text-stone-600 dark:text-stone-400" />
                Снимок с камеры
              </button>
            </div>
          </div>
        ) : (
          <div className="relative inline-block max-h-full max-w-full">
            <img
              src={previewUrl}
              alt="Анализируемое фото витрины"
              onLoad={(e) => {
                setNaturalSize({
                  width: e.currentTarget.naturalWidth,
                  height: e.currentTarget.naturalHeight,
                });
              }}
              className="block max-h-[460px] w-auto max-w-full select-none rounded-lg object-contain lg:max-h-[calc(100dvh-18rem)]"
            />

            {canRenderSvg && (
              <svg
                viewBox={`0 0 ${imgWidth} ${imgHeight}`}
                preserveAspectRatio="none"
                className="pointer-events-none absolute inset-0 h-full w-full rounded-lg"
              >
                {orderedDetections.map(({ det, idx }) => {
                  const [rawX1, rawY1, rawX2, rawY2] = det.bbox_xyxy;
                  const x1 = Math.max(0, Math.min(rawX1, rawX2));
                  const y1 = Math.max(0, Math.min(rawY1, rawY2));
                  const x2 = Math.min(imgWidth, Math.max(rawX1, rawX2));
                  const y2 = Math.min(imgHeight, Math.max(rawY1, rawY2));
                  const width = Math.max(1, x2 - x1);
                  const height = Math.max(1, y2 - y1);

                  const meta = FRUIT_META[det.class_name] ?? FRUIT_META.apple;
                  const isHovered = hoveredIndex === idx;
                  const isClassMatch =
                    selectedClass === null || det.class_name === selectedClass;
                  const isDimmed = selectedClass !== null && !isClassMatch && !isHovered;

                  const labelText = `${meta.labelRu} ${(det.confidence * 100).toFixed(0)}%`;
                  const textWidth = measureLabelWidth(labelText, fontSize);
                  const pillWidth = Math.max(
                    48 * baseScale,
                    textWidth + padX * 2,
                  );

                  const touchesTop = y1 < labelHeight + 3 * baseScale;
                  const pillX = touchesTop
                    ? Math.max(0, Math.min(x1 + 3 * baseScale, imgWidth - pillWidth))
                    : Math.max(0, Math.min(x1, imgWidth - pillWidth));
                  const pillY = touchesTop
                    ? Math.min(imgHeight - labelHeight, y1 + 3 * baseScale)
                    : y1 - labelHeight - 2 * baseScale;

                  return (
                    <g
                      key={`${det.class_id}-${idx}`}
                      opacity={isDimmed ? 0.22 : 1}
                      className="pointer-events-auto cursor-pointer transition-opacity duration-150"
                      onMouseEnter={() => onHoverIndex(idx)}
                      onMouseLeave={() => onHoverIndex(null)}
                    >
                      <rect
                        x={x1}
                        y={y1}
                        width={width}
                        height={height}
                        fill={
                          isHovered || (selectedClass !== null && isClassMatch)
                            ? meta.fill
                            : "transparent"
                        }
                        stroke={meta.stroke}
                        strokeWidth={
                          isHovered
                            ? strokeWidth * 1.55
                            : selectedClass !== null && isClassMatch
                              ? strokeWidth * 1.3
                              : strokeWidth
                        }
                        rx={3 * baseScale}
                      />
                      <rect
                        x={pillX}
                        y={pillY}
                        width={pillWidth}
                        height={labelHeight}
                        fill={meta.labelBg}
                        rx={3 * baseScale}
                      />
                      <text
                        x={pillX + padX}
                        y={pillY + labelHeight / 2}
                        dominantBaseline="central"
                        fill={meta.text}
                        fontSize={fontSize}
                        fontWeight="600"
                        fontFamily="ui-sans-serif, system-ui, -apple-system, sans-serif"
                        style={{ fontVariantNumeric: "tabular-nums" }}
                      >
                        {labelText}
                      </text>
                    </g>
                  );
                })}
              </svg>
            )}
          </div>
        )}

        {isPredicting && (
          <div className="absolute inset-0 flex items-center justify-center bg-[#F7F7F5]/75 backdrop-blur-[1px] dark:bg-[#0F1115]/75">
            <div className="flex items-center gap-2 rounded-lg border border-stone-200 bg-white px-3.5 py-2 text-xs font-medium text-stone-800 shadow-sm dark:border-stone-800 dark:bg-[#171A21] dark:text-stone-100">
              <Loader2 className="h-3.5 w-3.5 animate-spin text-stone-700 dark:text-stone-300" />
              Распознавание кадра...
            </div>
          </div>
        )}
      </div>

      <div className="border-t border-stone-200 bg-stone-50/60 px-3.5 py-2.5 dark:border-stone-800 dark:bg-[#12151B]/80">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            onSaveToHistory();
          }}
          className="flex flex-col gap-2 sm:flex-row sm:items-center"
        >
          <label htmlFor={noteInputId} className="sr-only">
            Заметка к проверке витрины
          </label>
          <input
            id={noteInputId}
            type="text"
            name="note"
            maxLength={160}
            value={note}
            onChange={(e) => onChangeNote(e.target.value)}
            placeholder="Заметка к проверке (например: Линия раздачи №1)"
            className="h-8 flex-1 rounded-lg border border-stone-200 bg-white px-3 text-xs text-stone-900 placeholder:text-stone-400 focus:border-stone-500 focus:outline-none dark:border-stone-800 dark:bg-[#171A21] dark:text-stone-100 dark:placeholder:text-stone-500 dark:focus:border-stone-500"
          />

          <button
            type="submit"
            disabled={!result || !previewUrl || isPredicting || isSavingHistory}
            className="inline-flex h-8 shrink-0 items-center justify-center gap-1.5 rounded-lg bg-stone-900 px-3.5 text-xs font-medium text-white transition hover:bg-stone-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-stone-900 disabled:cursor-not-allowed disabled:opacity-45 dark:bg-stone-100 dark:text-stone-950 dark:hover:bg-white dark:focus-visible:outline-stone-200"
          >
            {isSavingHistory ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <BookmarkPlus className="h-3.5 w-3.5" />
            )}
            Сохранить в историю
          </button>
        </form>

        {saveStatus && (
          <div
            role="status"
            aria-live="polite"
            className={`mt-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-xs ${
              saveStatus.type === "success"
                ? "border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-900/60 dark:bg-emerald-950/45 dark:text-emerald-200"
                : "border-rose-200 bg-rose-50 text-rose-900 dark:border-rose-900/60 dark:bg-rose-950/45 dark:text-rose-200"
            }`}
          >
            <span className="inline-flex items-center gap-1.5">
              {saveStatus.type === "success" ? (
                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
              ) : (
                <AlertCircle className="h-3.5 w-3.5 text-rose-600 dark:text-rose-400" />
              )}
              {saveStatus.text}
            </span>
            {saveStatus.type === "success" && (
              <button
                type="button"
                onClick={onOpenHistoryTab}
                className="font-medium text-emerald-800 underline decoration-emerald-400 underline-offset-2 hover:text-emerald-950 dark:text-emerald-200 dark:decoration-emerald-600 dark:hover:text-white"
              >
                Открыть историю →
              </button>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
