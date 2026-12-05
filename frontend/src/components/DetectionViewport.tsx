import { useId, useState } from "react";
import {
  AlertCircle,
  AlertTriangle,
  BookmarkPlus,
  CheckCircle2,
  Download,
  Eye,
  EyeOff,
  History,
  Image as ImageIcon,
  Loader2,
} from "lucide-react";
import { FRUIT_META } from "../constants";
import type { PredictResponse } from "../types";
import { downloadAnnotatedPng } from "../utils/export";

interface DetectionViewportProps {
  previewUrl: string | null;
  filename: string | null;
  result: PredictResponse | null;
  isPredicting: boolean;
  error: string | null;
  hoveredIndex: number | null;
  showBoxes: boolean;
  onToggleBoxes: () => void;
  onHoverIndex: (index: number | null) => void;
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
  showBoxes,
  onToggleBoxes,
  onHoverIndex,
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
  const noteInputId = useId();

  const imgWidth = result?.image_width ?? naturalSize?.width ?? 0;
  const imgHeight = result?.image_height ?? naturalSize?.height ?? 0;
  const canRenderSvg = showBoxes && result && imgWidth > 0 && imgHeight > 0;

  const baseScale =
    imgWidth > 0 ? Math.max(1, Math.min(imgWidth, imgHeight) / 640) : 1;
  const strokeWidth = 2.5 * baseScale;
  const fontSize = Math.round(13 * baseScale);
  const labelHeight = Math.round(21 * baseScale);
  const charWidth = 7.6 * baseScale;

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

  return (
    <section className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4 shadow-sm">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <ImageIcon className="h-4 w-4 text-cyan-400" />
          <h2 className="text-sm font-semibold text-slate-100">
            Визуализация детекций
          </h2>
          {result && (
            <span className="rounded-md bg-slate-800 px-2 py-0.5 font-mono text-xs text-slate-300">
              {result.image_width}×{result.image_height}px
            </span>
          )}
          {activeHistoryId !== null && (
            <span className="inline-flex items-center gap-1 rounded-md border border-cyan-500/40 bg-cyan-500/10 px-2 py-0.5 text-xs font-medium text-cyan-200">
              <History className="h-3 w-3" />
              Сцена #{activeHistoryId} из истории
              {activeHistoryCreatedAt
                ? ` · ${formatSavedTime(activeHistoryCreatedAt)}`
                : ""}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onToggleBoxes}
            disabled={!result}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800/80 px-2.5 py-1.5 text-xs font-medium text-slate-200 transition hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-45"
          >
            {showBoxes ? (
              <>
                <EyeOff className="h-3.5 w-3.5" />
                Скрыть рамки
              </>
            ) : (
              <>
                <Eye className="h-3.5 w-3.5" />
                Показать рамки
              </>
            )}
          </button>

          <button
            type="button"
            onClick={() => void handleDownloadPng()}
            disabled={!previewUrl || !result || isExportingPng}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800/80 px-2.5 py-1.5 text-xs font-medium text-slate-200 transition hover:border-cyan-500/50 hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-45"
          >
            {isExportingPng ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin text-cyan-400" />
            ) : (
              <Download className="h-3.5 w-3.5 text-cyan-400" />
            )}
            Скачать PNG с рамками
          </button>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="mb-3 flex items-start gap-2.5 rounded-xl border border-rose-500/40 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
          <span>{error}</span>
        </div>
      )}

      {exportError && (
        <div
          role="alert"
          className="mb-3 flex items-start gap-2.5 rounded-xl border border-rose-500/40 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
          <span>{exportError}</span>
        </div>
      )}

      {result && result.warnings.length > 0 && (
        <div
          role="status"
          className="mb-3 flex items-start gap-2.5 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-200"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
          <div>
            <div className="font-semibold text-amber-300">
              Предупреждение качества кадра
            </div>
            <ul className="mt-0.5 space-y-0.5">
              {result.warnings.map((warning, idx) => (
                <li key={idx}>
                  {warning}
                  {warning.toLowerCase().includes("low lighting") && (
                    <span className="text-amber-300/90">
                      {" "}
                      — слабое освещение, попробуйте режим «Макс. полнота 0.20»
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}

      <div className="relative flex min-h-[340px] items-center justify-center overflow-hidden rounded-xl border border-slate-800 bg-slate-950/90 p-2">
        {!previewUrl ? (
          <div className="flex flex-col items-center justify-center px-4 py-14 text-center">
            <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-800/80 text-slate-400">
              <ImageIcon className="h-6 w-6" />
            </div>
            <p className="text-sm font-medium text-slate-300">
              Загрузите фото витрины или выберите один из 4 демо-примеров выше
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Отобразятся точные рамки <code className="text-slate-400">bbox_xyxy</code>,
              классы фруктов и уверенность в %
            </p>
          </div>
        ) : (
          <div className="relative inline-block max-w-full">
            <img
              src={previewUrl}
              alt="Анализируемое фото витрины"
              onLoad={(e) => {
                setNaturalSize({
                  width: e.currentTarget.naturalWidth,
                  height: e.currentTarget.naturalHeight,
                });
              }}
              className="block max-h-[560px] w-auto max-w-full select-none rounded-lg object-contain"
            />

            {canRenderSvg && (
              <svg
                viewBox={`0 0 ${imgWidth} ${imgHeight}`}
                preserveAspectRatio="none"
                className="pointer-events-none absolute inset-0 h-full w-full rounded-lg"
              >
                {result.detections.map((det, idx) => {
                  const [rawX1, rawY1, rawX2, rawY2] = det.bbox_xyxy;
                  const x1 = Math.max(0, Math.min(rawX1, rawX2));
                  const y1 = Math.max(0, Math.min(rawY1, rawY2));
                  const x2 = Math.min(imgWidth, Math.max(rawX1, rawX2));
                  const y2 = Math.min(imgHeight, Math.max(rawY1, rawY2));
                  const width = Math.max(1, x2 - x1);
                  const height = Math.max(1, y2 - y1);

                  const meta = FRUIT_META[det.class_name] ?? FRUIT_META.apple;
                  const isHovered = hoveredIndex === idx;
                  const labelText = `${det.class_name} ${(det.confidence * 100).toFixed(1)}%`;
                  const pillWidth = Math.max(
                    60 * baseScale,
                    labelText.length * charWidth + 12 * baseScale,
                  );
                  const pillX = Math.min(x1, Math.max(0, imgWidth - pillWidth));
                  const pillY =
                    y1 >= labelHeight + 2 * baseScale
                      ? y1 - labelHeight - 2 * baseScale
                      : Math.min(imgHeight - labelHeight, y1 + 2 * baseScale);

                  return (
                    <g
                      key={`${det.class_id}-${idx}`}
                      className="pointer-events-auto cursor-pointer"
                      onMouseEnter={() => onHoverIndex(idx)}
                      onMouseLeave={() => onHoverIndex(null)}
                    >
                      <rect
                        x={x1}
                        y={y1}
                        width={width}
                        height={height}
                        fill={isHovered ? meta.fill : "transparent"}
                        stroke={meta.stroke}
                        strokeWidth={isHovered ? strokeWidth * 1.65 : strokeWidth}
                        rx={3 * baseScale}
                      />
                      <rect
                        x={pillX}
                        y={pillY}
                        width={pillWidth}
                        height={labelHeight}
                        fill={meta.stroke}
                        rx={3 * baseScale}
                      />
                      <text
                        x={pillX + 6 * baseScale}
                        y={pillY + labelHeight * 0.72}
                        fill={meta.text}
                        fontSize={fontSize}
                        fontWeight="700"
                        fontFamily="ui-sans-serif, system-ui, sans-serif"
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
          <div className="absolute inset-0 flex items-center justify-center bg-slate-950/60 backdrop-blur-[1px]">
            <div className="flex items-center gap-2.5 rounded-xl border border-slate-700 bg-slate-900 px-4 py-2.5 text-sm font-medium text-slate-100 shadow-lg">
              <Loader2 className="h-4 w-4 animate-spin text-cyan-400" />
              Выполняется инференс...
            </div>
          </div>
        )}
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          onSaveToHistory();
        }}
        className="mt-4 flex flex-col gap-2.5 rounded-xl border border-slate-800/90 bg-slate-950/50 p-3 sm:flex-row sm:items-end"
      >
        <div className="flex-1">
          <label
            htmlFor={noteInputId}
            className="mb-1 block text-xs font-medium text-slate-300"
          >
            Заметка к проверке витрины (опционально)
          </label>
          <input
            id={noteInputId}
            type="text"
            name="note"
            maxLength={160}
            value={note}
            onChange={(e) => onChangeNote(e.target.value)}
            placeholder="Например: Линия раздачи №1 перед обедом"
            className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none"
          />
        </div>

        <button
          type="submit"
          disabled={!result || !previewUrl || isPredicting || isSavingHistory}
          className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl border border-cyan-400/50 bg-cyan-500/20 px-4 py-2 text-xs font-semibold text-cyan-100 transition hover:bg-cyan-500/30 focus-visible:outline-2 focus-visible:outline-cyan-400 disabled:cursor-not-allowed disabled:opacity-45 sm:h-[38px]"
        >
          {isSavingHistory ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <BookmarkPlus className="h-4 w-4" />
          )}
          Сохранить сцену в историю
        </button>
      </form>

      {saveStatus && (
        <div
          role="status"
          aria-live="polite"
          className={`mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs ${
            saveStatus.type === "success"
              ? "border-emerald-500/35 bg-emerald-500/10 text-emerald-200"
              : "border-rose-500/35 bg-rose-500/10 text-rose-200"
          }`}
        >
          <span className="inline-flex items-center gap-1.5">
            {saveStatus.type === "success" ? (
              <CheckCircle2 className="h-4 w-4 text-emerald-400" />
            ) : (
              <AlertCircle className="h-4 w-4 text-rose-400" />
            )}
            {saveStatus.text}
          </span>
          {saveStatus.type === "success" && (
            <button
              type="button"
              onClick={onOpenHistoryTab}
              className="rounded-lg border border-emerald-400/40 bg-emerald-500/20 px-2.5 py-1 text-[11px] font-semibold text-emerald-100 transition hover:bg-emerald-500/30"
            >
              Открыть историю →
            </button>
          )}
        </div>
      )}
    </section>
  );
}
