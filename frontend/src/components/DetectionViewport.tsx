import { useEffect, useId, useMemo, useState } from "react";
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
  Pin,
  Upload,
  X,
} from "lucide-react";
import { FRUIT_META } from "../constants";
import type { FruitClass, PredictResponse } from "../types";
import {
  type DetectionLabelMode,
  downloadAnnotatedPng,
  getExpandedActivePillRect,
  layoutDetectionLabels,
  type PositionedDetectionLabel,
} from "../utils/export";
import { validateImageFile } from "./UploadAndDemos";

interface DetectionViewportProps {
  previewUrl: string | null;
  filename: string | null;
  result: PredictResponse | null;
  isPredicting: boolean;
  error: string | null;
  hoveredIndex: number | null;
  pinnedIndex?: number | null;
  labelMode?: DetectionLabelMode;
  selectedClass: FruitClass | null;
  showBoxes: boolean;
  onToggleBoxes: () => void;
  onHoverIndex: (index: number | null) => void;
  onPinIndex?: (index: number | null) => void;
  onChangeLabelMode?: (mode: DetectionLabelMode) => void;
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
  pinnedIndex,
  labelMode,
  selectedClass,
  showBoxes,
  onToggleBoxes,
  onHoverIndex,
  onPinIndex,
  onChangeLabelMode,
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
  const [localPinnedIndex, setLocalPinnedIndex] = useState<number | null>(null);
  const [localLabelMode, setLocalLabelMode] =
    useState<DetectionLabelMode>("full");
  const [exportError, setExportError] = useState<string | null>(null);
  const [isExportingPng, setIsExportingPng] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const noteInputId = useId();

  const currentLabelMode = labelMode ?? localLabelMode;
  const setLabelModeValue = onChangeLabelMode ?? setLocalLabelMode;

  const rawPinnedIndex = pinnedIndex !== undefined ? pinnedIndex : localPinnedIndex;
  const setPinnedIndexValue = onPinIndex ?? setLocalPinnedIndex;

  useEffect(() => {
    if (pinnedIndex === undefined) {
      setLocalPinnedIndex(null);
    }
  }, [pinnedIndex, result]);

  const detectionCount = result?.detections.length ?? 0;
  const effectivePinnedIndex =
    rawPinnedIndex !== null &&
    rawPinnedIndex >= 0 &&
    rawPinnedIndex < detectionCount
      ? rawPinnedIndex
      : null;

  const effectiveHoveredIndex =
    hoveredIndex !== null &&
    hoveredIndex >= 0 &&
    hoveredIndex < detectionCount
      ? hoveredIndex
      : null;

  const activeIndex = effectiveHoveredIndex ?? effectivePinnedIndex;

  useEffect(() => {
    if (effectivePinnedIndex === null) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setPinnedIndexValue(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [effectivePinnedIndex, setPinnedIndexValue]);

  const imgWidth = result?.image_width ?? naturalSize?.width ?? 0;
  const imgHeight = result?.image_height ?? naturalSize?.height ?? 0;
  const canRenderSvg = showBoxes && result && imgWidth > 0 && imgHeight > 0;

  const layout = useMemo(() => {
    if (!result || imgWidth <= 0 || imgHeight <= 0) {
      return null;
    }
    return layoutDetectionLabels(result.detections, imgWidth, imgHeight, {
      labelMode: currentLabelMode,
    });
  }, [currentLabelMode, imgHeight, imgWidth, result]);

  const handleTogglePin = (idx: number) => {
    setPinnedIndexValue(effectivePinnedIndex === idx ? null : idx);
  };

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
        { labelMode: currentLabelMode },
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

  const {
    inactiveBoxes,
    inactiveLabels,
    activeItem,
    hitBoxes,
    hitLabels,
  } = useMemo(() => {
    if (!layout) {
      return {
        inactiveBoxes: [] as PositionedDetectionLabel[],
        inactiveLabels: [] as PositionedDetectionLabel[],
        activeItem: null as PositionedDetectionLabel | null,
        hitBoxes: [] as PositionedDetectionLabel[],
        hitLabels: [] as PositionedDetectionLabel[],
      };
    }

    const inactive: PositionedDetectionLabel[] = [];
    let active: PositionedDetectionLabel | null = null;
    for (const item of layout.items) {
      if (item.idx === activeIndex) {
        active = item;
      } else {
        inactive.push(item);
      }
    }

    const classTier = (item: PositionedDetectionLabel) =>
      selectedClass === null || item.det.class_name === selectedClass ? 1 : 0;

    // Largest boxes first so smaller boxes stay on top for accurate hover/click
    const sortBoxes = (list: PositionedDetectionLabel[]) =>
      [...list].sort((a, b) => {
        const tierDiff = classTier(a) - classTier(b);
        if (tierDiff !== 0) return tierDiff;
        return b.box.area - a.box.area;
      });

    const sortLabels = (list: PositionedDetectionLabel[]) =>
      [...list].sort((a, b) => {
        const tierDiff = classTier(a) - classTier(b);
        if (tierDiff !== 0) return tierDiff;
        return a.idx - b.idx;
      });

    return {
      inactiveBoxes: sortBoxes(inactive),
      inactiveLabels: sortLabels(inactive),
      activeItem: active,
      hitBoxes: sortBoxes(layout.items),
      hitLabels: sortLabels(layout.items),
    };
  }, [activeIndex, layout, selectedClass]);

  const pinnedDet =
    effectivePinnedIndex !== null && result
      ? result.detections[effectivePinnedIndex]
      : null;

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
          {pinnedDet && effectivePinnedIndex !== null && (
            <button
              type="button"
              onClick={() => setPinnedIndexValue(null)}
              title="Снять фиксацию рамки (Esc)"
              className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium tabular-nums transition hover:opacity-85 ${
                (FRUIT_META[pinnedDet.class_name] ?? FRUIT_META.apple)
                  .badgeClass
              }`}
            >
              <Pin className="h-2.5 w-2.5" />
              <span>
                #{effectivePinnedIndex + 1}{" "}
                {(FRUIT_META[pinnedDet.class_name] ?? FRUIT_META.apple).labelRu}
              </span>
              <X className="h-3 w-3" />
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <div
            role="group"
            aria-label="Режим подписей детекций"
            className={`inline-flex h-7 items-center rounded-md border border-stone-200 bg-stone-100/80 p-0.5 dark:border-stone-800 dark:bg-[#12151B] ${
              !result || !showBoxes ? "opacity-45" : ""
            }`}
          >
            <button
              type="button"
              aria-pressed={currentLabelMode === "full"}
              disabled={!result || !showBoxes}
              onClick={() => setLabelModeValue("full")}
              title="Полные подписи (#1 Яблоко 91%)"
              className={`inline-flex h-full items-center rounded px-2 text-[11px] font-medium transition focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-stone-900 disabled:cursor-not-allowed dark:focus-visible:outline-stone-200 ${
                currentLabelMode === "full"
                  ? "bg-white text-stone-900 shadow-sm dark:bg-[#222733] dark:text-stone-100"
                  : "text-stone-600 hover:text-stone-900 dark:text-stone-400 dark:hover:text-stone-100"
              }`}
            >
              Полные
            </button>
            <button
              type="button"
              aria-pressed={currentLabelMode === "compact"}
              disabled={!result || !showBoxes}
              onClick={() => setLabelModeValue("compact")}
              title="Компактные номера (#1, #2…) для плотных сцен"
              className={`inline-flex h-full items-center rounded px-2 text-[11px] font-medium transition focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-stone-900 disabled:cursor-not-allowed dark:focus-visible:outline-stone-200 ${
                currentLabelMode === "compact"
                  ? "bg-white text-stone-900 shadow-sm dark:bg-[#222733] dark:text-stone-100"
                  : "text-stone-600 hover:text-stone-900 dark:text-stone-400 dark:hover:text-stone-100"
              }`}
            >
              Номера
            </button>
          </div>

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
        onClick={(e) => {
          if (e.target === e.currentTarget && effectivePinnedIndex !== null) {
            setPinnedIndexValue(null);
          }
        }}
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
              Перетащите фото витрины, вставьте через Ctrl+V или выберите
              демо-пример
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

            {canRenderSvg && layout && (
              <svg
                viewBox={`0 0 ${imgWidth} ${imgHeight}`}
                preserveAspectRatio="none"
                onMouseLeave={() => onHoverIndex(null)}
                className="pointer-events-none absolute inset-0 h-full w-full rounded-lg"
              >
                {/* Visual Layer 1: Inactive bounding boxes (largest area -> smallest area) */}
                <g data-layer="boxes" pointerEvents="none">
                  {inactiveBoxes.map((item) => {
                    const meta =
                      FRUIT_META[item.det.class_name] ?? FRUIT_META.apple;
                    const isClassMatch =
                      selectedClass === null ||
                      item.det.class_name === selectedClass;
                    const opacity =
                      activeIndex !== null
                        ? 0.16
                        : selectedClass !== null && !isClassMatch
                          ? 0.22
                          : 1;
                    const boxStroke =
                      selectedClass !== null &&
                      isClassMatch &&
                      activeIndex === null
                        ? layout.metrics.strokeWidth * 1.25
                        : layout.metrics.strokeWidth;

                    return (
                      <g
                        key={`box-${item.det.class_id}-${item.idx}`}
                        opacity={opacity}
                        className="transition-opacity duration-150"
                      >
                        <rect
                          x={item.box.x1}
                          y={item.box.y1}
                          width={item.box.width}
                          height={item.box.height}
                          fill="none"
                          stroke="rgba(15, 17, 21, 0.52)"
                          strokeWidth={boxStroke + layout.metrics.outerHaloExtra}
                          rx={layout.metrics.cornerRadius}
                        />
                        <rect
                          x={item.box.x1}
                          y={item.box.y1}
                          width={item.box.width}
                          height={item.box.height}
                          fill="none"
                          stroke="rgba(255, 255, 255, 0.78)"
                          strokeWidth={boxStroke + layout.metrics.innerHaloExtra}
                          rx={layout.metrics.cornerRadius}
                        />
                        <rect
                          x={item.box.x1}
                          y={item.box.y1}
                          width={item.box.width}
                          height={item.box.height}
                          fill={
                            selectedClass !== null &&
                            isClassMatch &&
                            activeIndex === null
                              ? meta.fill
                              : "transparent"
                          }
                          stroke={meta.stroke}
                          strokeWidth={boxStroke}
                          rx={layout.metrics.cornerRadius}
                        />
                      </g>
                    );
                  })}
                </g>

                {/* Visual Layer 2: Inactive leader lines & label pills (strictly above all boxes) */}
                <g data-layer="labels" pointerEvents="none">
                  {inactiveLabels.map((item) => {
                    const meta =
                      FRUIT_META[item.det.class_name] ?? FRUIT_META.apple;
                    const isClassMatch =
                      selectedClass === null ||
                      item.det.class_name === selectedClass;
                    const opacity =
                      activeIndex !== null
                        ? 0.16
                        : selectedClass !== null && !isClassMatch
                          ? 0.22
                          : 1;
                    const {
                      baseScale,
                      fontSize,
                      compactFontSize,
                      padX,
                      cornerRadius,
                    } = layout.metrics;

                    return (
                      <g
                        key={`label-${item.det.class_id}-${item.idx}`}
                        opacity={opacity}
                        className="transition-opacity duration-150"
                      >
                        {item.leader && (
                          <g>
                            <line
                              x1={item.leader.x1}
                              y1={item.leader.y1}
                              x2={item.leader.x2}
                              y2={item.leader.y2}
                              stroke="rgba(15, 17, 21, 0.52)"
                              strokeWidth={2.8 * baseScale}
                              strokeLinecap="round"
                            />
                            <line
                              x1={item.leader.x1}
                              y1={item.leader.y1}
                              x2={item.leader.x2}
                              y2={item.leader.y2}
                              stroke={meta.stroke}
                              strokeWidth={1.4 * baseScale}
                              strokeLinecap="round"
                            />
                            <circle
                              cx={item.leader.x2}
                              cy={item.leader.y2}
                              r={2.3 * baseScale}
                              fill="#FFFFFF"
                            />
                            <circle
                              cx={item.leader.x2}
                              cy={item.leader.y2}
                              r={1.5 * baseScale}
                              fill={meta.stroke}
                            />
                          </g>
                        )}
                        <rect
                          x={item.pillX}
                          y={item.pillY}
                          width={item.pillW}
                          height={item.pillH}
                          fill={meta.labelBg}
                          stroke={
                            item.isCompactPill
                              ? "rgba(255, 255, 255, 0.92)"
                              : "rgba(15, 17, 21, 0.35)"
                          }
                          strokeWidth={
                            (item.isCompactPill ? 1.25 : 0.9) * baseScale
                          }
                          rx={item.isCompactPill ? item.pillH / 2 : cornerRadius}
                        />
                        <text
                          x={
                            item.isCompactPill
                              ? item.pillX + item.pillW / 2
                              : item.pillX + padX
                          }
                          y={item.pillY + item.pillH / 2}
                          textAnchor={item.isCompactPill ? "middle" : "start"}
                          dominantBaseline="central"
                          fill={meta.text}
                          fontSize={
                            item.isCompactPill ? compactFontSize : fontSize
                          }
                          fontWeight={item.isCompactPill ? "700" : "600"}
                          fontFamily="ui-sans-serif, system-ui, -apple-system, sans-serif"
                          style={{ fontVariantNumeric: "tabular-nums" }}
                        >
                          {item.displayText}
                        </text>
                      </g>
                    );
                  })}
                </g>

                {/* Visual Layer 3: Active (hovered or pinned) detection isolated on very top */}
                {activeItem && (() => {
                  const meta =
                    FRUIT_META[activeItem.det.class_name] ?? FRUIT_META.apple;
                  const {
                    baseScale,
                    strokeWidth,
                    outerHaloExtra,
                    innerHaloExtra,
                    fontSize,
                    padX,
                    cornerRadius,
                  } = layout.metrics;
                  const activeStroke = strokeWidth * 1.6;
                  const dotScale = Math.max(
                    0.55,
                    Math.min(
                      1,
                      Math.min(activeItem.box.width, activeItem.box.height) /
                        (18 * baseScale),
                    ),
                  );

                  const pillRect = activeItem.isCompactPill
                    ? getExpandedActivePillRect(
                        activeItem,
                        layout.metrics,
                        imgWidth,
                        imgHeight,
                      )
                    : {
                        x: activeItem.pillX,
                        y: activeItem.pillY,
                        w: activeItem.pillW,
                        h: activeItem.pillH,
                      };

                  return (
                    <g data-layer="active" pointerEvents="none">
                      {/* Active box with halo, translucent tint, thicker border, and center dot */}
                      <rect
                        x={activeItem.box.x1}
                        y={activeItem.box.y1}
                        width={activeItem.box.width}
                        height={activeItem.box.height}
                        fill="none"
                        stroke="rgba(15, 17, 21, 0.62)"
                        strokeWidth={activeStroke + outerHaloExtra * 1.15}
                        rx={cornerRadius}
                      />
                      <rect
                        x={activeItem.box.x1}
                        y={activeItem.box.y1}
                        width={activeItem.box.width}
                        height={activeItem.box.height}
                        fill="none"
                        stroke="rgba(255, 255, 255, 0.9)"
                        strokeWidth={activeStroke + innerHaloExtra * 1.15}
                        rx={cornerRadius}
                      />
                      <rect
                        x={activeItem.box.x1}
                        y={activeItem.box.y1}
                        width={activeItem.box.width}
                        height={activeItem.box.height}
                        fill={meta.fill}
                        stroke={meta.stroke}
                        strokeWidth={activeStroke}
                        rx={cornerRadius}
                      />
                      <circle
                        cx={activeItem.box.cx}
                        cy={activeItem.box.cy}
                        r={4.2 * baseScale * dotScale}
                        fill="rgba(15, 17, 21, 0.65)"
                      />
                      <circle
                        cx={activeItem.box.cx}
                        cy={activeItem.box.cy}
                        r={3.1 * baseScale * dotScale}
                        fill="#FFFFFF"
                      />
                      <circle
                        cx={activeItem.box.cx}
                        cy={activeItem.box.cy}
                        r={2.0 * baseScale * dotScale}
                        fill={meta.stroke}
                      />

                      {/* Active leader line (if displaced) */}
                      {activeItem.leader && (
                        <g>
                          <line
                            x1={activeItem.leader.x1}
                            y1={activeItem.leader.y1}
                            x2={activeItem.leader.x2}
                            y2={activeItem.leader.y2}
                            stroke="rgba(15, 17, 21, 0.65)"
                            strokeWidth={3.2 * baseScale}
                            strokeLinecap="round"
                          />
                          <line
                            x1={activeItem.leader.x1}
                            y1={activeItem.leader.y1}
                            x2={activeItem.leader.x2}
                            y2={activeItem.leader.y2}
                            stroke={meta.stroke}
                            strokeWidth={1.7 * baseScale}
                            strokeLinecap="round"
                          />
                          <circle
                            cx={activeItem.leader.x2}
                            cy={activeItem.leader.y2}
                            r={2.6 * baseScale}
                            fill="#FFFFFF"
                          />
                          <circle
                            cx={activeItem.leader.x2}
                            cy={activeItem.leader.y2}
                            r={1.7 * baseScale}
                            fill={meta.stroke}
                          />
                        </g>
                      )}

                      {/* Active pill (always full text, even in compact mode) */}
                      <rect
                        x={pillRect.x}
                        y={pillRect.y}
                        width={pillRect.w}
                        height={pillRect.h}
                        fill={meta.labelBg}
                        stroke="rgba(255, 255, 255, 0.94)"
                        strokeWidth={1.35 * baseScale}
                        rx={cornerRadius}
                      />
                      <text
                        x={pillRect.x + padX}
                        y={pillRect.y + pillRect.h / 2}
                        dominantBaseline="central"
                        fill={meta.text}
                        fontSize={fontSize}
                        fontWeight="600"
                        fontFamily="ui-sans-serif, system-ui, -apple-system, sans-serif"
                        style={{ fontVariantNumeric: "tabular-nums" }}
                      >
                        {activeItem.fullText}
                      </text>
                    </g>
                  );
                })()}

                {/* Interactive Hit Layer:
                    1. Backdrop clears hover/pin on empty canvas space
                    2. Box hit targets sorted largest -> smallest so nested small boxes stay reachable
                    3. Label pill hit targets above boxes (and active expanded pill on very top) */}
                <g data-layer="hit-targets">
                  <rect
                    x={0}
                    y={0}
                    width={imgWidth}
                    height={imgHeight}
                    fill="transparent"
                    pointerEvents={activeIndex !== null ? "all" : "none"}
                    className={
                      effectivePinnedIndex !== null
                        ? "cursor-default"
                        : undefined
                    }
                    onMouseEnter={() => onHoverIndex(null)}
                    onClick={() => setPinnedIndexValue(null)}
                  />
                  {hitBoxes.map((item) => (
                    <rect
                      key={`hit-box-${item.det.class_id}-${item.idx}`}
                      x={item.box.x1}
                      y={item.box.y1}
                      width={item.box.width}
                      height={item.box.height}
                      fill="transparent"
                      pointerEvents="all"
                      className="cursor-pointer"
                      onMouseEnter={() => onHoverIndex(item.idx)}
                      onClick={(e) => {
                        e.stopPropagation();
                        handleTogglePin(item.idx);
                      }}
                    />
                  ))}
                  {hitLabels.map((item) => (
                    <rect
                      key={`hit-label-${item.det.class_id}-${item.idx}`}
                      x={item.pillX}
                      y={item.pillY}
                      width={item.pillW}
                      height={item.pillH}
                      rx={
                        item.isCompactPill
                          ? item.pillH / 2
                          : layout.metrics.cornerRadius
                      }
                      fill="transparent"
                      pointerEvents="all"
                      className="cursor-pointer"
                      onMouseEnter={() => onHoverIndex(item.idx)}
                      onClick={(e) => {
                        e.stopPropagation();
                        handleTogglePin(item.idx);
                      }}
                    />
                  ))}
                  {activeItem && activeItem.isCompactPill && (() => {
                    const expanded = getExpandedActivePillRect(
                      activeItem,
                      layout.metrics,
                      imgWidth,
                      imgHeight,
                    );
                    return (
                      <rect
                        x={expanded.x}
                        y={expanded.y}
                        width={expanded.w}
                        height={expanded.h}
                        rx={layout.metrics.cornerRadius}
                        fill="transparent"
                        pointerEvents="all"
                        className="cursor-pointer"
                        onMouseEnter={() => onHoverIndex(activeItem.idx)}
                        onClick={(e) => {
                          e.stopPropagation();
                          handleTogglePin(activeItem.idx);
                        }}
                      />
                    );
                  })()}
                </g>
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
