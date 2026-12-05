import { useState } from "react";
import {
  CheckCircle2,
  FileJson,
  FileSpreadsheet,
  ImageDown,
  Pin,
  RotateCcw,
  X,
} from "lucide-react";
import { FRUIT_CLASSES, FRUIT_META } from "../constants";
import type {
  DisplayTargets,
  FruitClass,
  NutritionReference,
  PortionGrams,
  PredictResponse,
} from "../types";
import {
  type DetectionLabelMode,
  downloadAnnotatedPng,
  downloadCsvReport,
  downloadJsonReport,
} from "../utils/export";

interface StatsAndDisplayPlanProps {
  result: PredictResponse | null;
  previewUrl: string | null;
  filename: string | null;
  portionGrams: PortionGrams;
  nutritionRef: NutritionReference;
  displayTargets: DisplayTargets;
  onChangeDisplayTarget: (cls: FruitClass, value: number) => void;
  onResetDisplayTargets: () => void;
  hoveredIndex: number | null;
  onHoverIndex: (index: number | null) => void;
  pinnedIndex?: number | null;
  onPinIndex?: (index: number | null) => void;
  labelMode?: DetectionLabelMode;
  selectedClass: FruitClass | null;
  onToggleClassFilter: (cls: FruitClass) => void;
}

const DISPLAY_PLAN_PRESETS: Array<{
  id: string;
  label: string;
  targets: DisplayTargets;
}> = [
  {
    id: "coffee-point",
    label: "Кофе-поинт",
    targets: { apple: 8, banana: 10, pear: 6, orange: 6 },
  },
  {
    id: "basket-intake",
    label: "Приёмка корзины",
    targets: { apple: 15, banana: 18, pear: 12, orange: 12 },
  },
];

export function StatsAndDisplayPlan({
  result,
  previewUrl,
  filename,
  portionGrams,
  nutritionRef,
  displayTargets,
  onChangeDisplayTarget,
  onResetDisplayTargets,
  hoveredIndex,
  onHoverIndex,
  pinnedIndex = null,
  onPinIndex,
  labelMode = "full",
  selectedClass,
  onToggleClassFilter,
}: StatsAndDisplayPlanProps) {
  const [pngError, setPngError] = useState<string | null>(null);
  const safeFilename = filename ?? "scene.jpg";

  const applyPreset = (targets: DisplayTargets) => {
    for (const cls of FRUIT_CLASSES) {
      onChangeDisplayTarget(cls, targets[cls]);
    }
  };

  const totalDeficit = FRUIT_CLASSES.reduce((sum, cls) => {
    const actual = result?.counts[cls] ?? 0;
    const target = displayTargets[cls] ?? 0;
    return sum + Math.max(0, target - actual);
  }, 0);

  const handlePngDownload = async () => {
    if (!previewUrl || !result) return;
    setPngError(null);
    try {
      await downloadAnnotatedPng(
        previewUrl,
        result.detections,
        result.image_width,
        result.image_height,
        safeFilename,
        { labelMode },
      );
    } catch (err) {
      setPngError(
        err instanceof Error ? err.message : "Ошибка экспорта PNG",
      );
    }
  };

  const indexedDetections = result
    ? result.detections
        .map((det, idx) => ({ det, idx }))
        .filter(
          ({ det }) =>
            selectedClass === null || det.class_name === selectedClass,
        )
    : [];

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-3 gap-2">
        <div className="rounded-lg border border-stone-200/80 bg-stone-50 p-2.5 dark:border-stone-800 dark:bg-[#12151B]">
          <div className="text-[11px] text-stone-500 dark:text-stone-400">
            Всего плодов
          </div>
          <div className="mt-0.5 font-mono text-lg font-semibold tabular-nums text-stone-900 dark:text-stone-100">
            {result ? result.total_objects : "—"}
          </div>
        </div>
        <div className="rounded-lg border border-stone-200/80 bg-stone-50 p-2.5 dark:border-stone-800 dark:bg-[#12151B]">
          <div className="text-[11px] text-stone-500 dark:text-stone-400">
            Инференс
          </div>
          <div className="mt-0.5 font-mono text-lg font-semibold tabular-nums text-stone-900 dark:text-stone-100">
            {result ? `${result.latency_ms.toFixed(1)} мс` : "—"}
          </div>
        </div>
        <div className="rounded-lg border border-stone-200/80 bg-stone-50 p-2.5 dark:border-stone-800 dark:bg-[#12151B]">
          <div className="text-[11px] text-stone-500 dark:text-stone-400">
            Порог conf
          </div>
          <div className="mt-0.5 font-mono text-lg font-semibold tabular-nums text-stone-900 dark:text-stone-100">
            {result ? result.conf_used.toFixed(2) : "—"}
          </div>
        </div>
      </div>

      <div>
        <div className="mb-1.5 flex items-center justify-between gap-2">
          <span className="text-xs font-semibold text-stone-800 dark:text-stone-200">
            Сводка по классам
          </span>
          {selectedClass ? (
            <button
              type="button"
              onClick={() => onToggleClassFilter(selectedClass)}
              className="inline-flex items-center gap-1 text-[11px] font-medium text-stone-600 hover:text-stone-900 dark:text-stone-400 dark:hover:text-stone-100"
            >
              <span>Сбросить фильтр</span>
              <X className="h-3 w-3" />
            </button>
          ) : (
            <span className="text-[11px] text-stone-500 dark:text-stone-400">
              Нажмите на класс для подсветки
            </span>
          )}
        </div>

        <div className="grid grid-cols-2 gap-2">
          {FRUIT_CLASSES.map((cls) => {
            const meta = FRUIT_META[cls];
            const count = result ? (result.counts[cls] ?? 0) : null;
            const target = displayTargets[cls] ?? 0;
            const fillRatio =
              count !== null && target > 0
                ? Math.min(100, Math.round((count / target) * 100))
                : 0;
            const isSelected = selectedClass === cls;
            const isDimmed = selectedClass !== null && !isSelected;

            return (
              <button
                key={cls}
                type="button"
                aria-pressed={isSelected}
                onClick={() => onToggleClassFilter(cls)}
                className={`rounded-lg border px-2.5 py-2 text-left transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-stone-900 dark:focus-visible:outline-stone-200 ${
                  isSelected
                    ? meta.activeCardClass
                    : "border-stone-200 bg-white hover:border-stone-300 hover:bg-stone-50 dark:border-stone-800 dark:bg-[#12151B] dark:hover:border-stone-700 dark:hover:bg-[#1B1F28]"
                } ${isDimmed ? "opacity-60 hover:opacity-100" : ""}`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2">
                    <span
                      className="h-2.5 w-2.5 shrink-0 rounded-full"
                      style={{ backgroundColor: meta.stroke }}
                    />
                    <div className="min-w-0">
                      <div className="truncate text-xs font-semibold text-stone-900 dark:text-stone-100">
                        {meta.labelRu}
                      </div>
                      <div className="font-mono text-[10px] text-stone-500 dark:text-stone-400">
                        {cls}
                      </div>
                    </div>
                  </div>
                  <span className="rounded bg-stone-100 px-2 py-0.5 font-mono text-sm font-semibold tabular-nums text-stone-900 dark:bg-[#1E222B] dark:text-stone-100">
                    {count ?? "—"}
                  </span>
                </div>
                <div className="mt-2 h-[3px] w-full overflow-hidden rounded-full bg-stone-100 dark:bg-stone-800">
                  <div
                    className="h-full rounded-full transition-all duration-200"
                    style={{
                      width: `${fillRatio}%`,
                      backgroundColor: meta.stroke,
                    }}
                  />
                </div>
              </button>
            );
          })}
        </div>
      </div>

      <div className="rounded-lg border border-stone-200 bg-white p-3 dark:border-stone-800 dark:bg-[#12151B]">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-xs font-semibold text-stone-900 dark:text-stone-100">
            План выкладки витрины
          </h3>
          <div className="flex items-center gap-1.5">
            {result && (
              <span
                className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium tabular-nums ${
                  totalDeficit === 0
                    ? "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/45 dark:text-emerald-200"
                    : "border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/45 dark:text-amber-200"
                }`}
              >
                {totalDeficit === 0 ? (
                  <>
                    <CheckCircle2 className="h-3 w-3" />
                    Норма
                  </>
                ) : (
                  `Доложить: ${totalDeficit} шт.`
                )}
              </span>
            )}
            <button
              type="button"
              onClick={onResetDisplayTargets}
              title="Сбросить план выкладки к стандартным нормам"
              className="rounded-md border border-stone-200 bg-white p-1 text-stone-500 transition hover:bg-stone-50 hover:text-stone-900 dark:border-stone-800 dark:bg-[#171A21] dark:text-stone-400 dark:hover:bg-[#222733] dark:hover:text-stone-100"
            >
              <RotateCcw className="h-3 w-3" />
            </button>
          </div>
        </div>

        <div className="mb-2 flex flex-wrap items-center gap-1.5">
          <span className="text-[10px] font-medium text-stone-500 dark:text-stone-400">
            Пресеты:
          </span>
          {DISPLAY_PLAN_PRESETS.map((preset) => {
            const isActive = FRUIT_CLASSES.every(
              (cls) => (displayTargets[cls] ?? 0) === preset.targets[cls],
            );
            return (
              <button
                key={preset.id}
                type="button"
                aria-pressed={isActive}
                onClick={() => applyPreset(preset.targets)}
                title={`${preset.label}: Яблоки ${preset.targets.apple}, Бананы ${preset.targets.banana}, Груши ${preset.targets.pear}, Апельсины ${preset.targets.orange}`}
                className={`inline-flex h-6 items-center gap-1 rounded-md border px-2 text-[10px] font-medium transition ${
                  isActive
                    ? "border-stone-900 bg-stone-900 text-white dark:border-stone-200 dark:bg-stone-100 dark:text-stone-900"
                    : "border-stone-200 bg-stone-50 text-stone-700 hover:border-stone-300 hover:bg-stone-100 dark:border-stone-800 dark:bg-[#171A21] dark:text-stone-300 dark:hover:border-stone-700 dark:hover:bg-[#222733]"
                }`}
              >
                <span>{preset.label}</span>
                <span className="font-mono text-[9px] opacity-75">
                  {preset.targets.apple}/{preset.targets.banana}/
                  {preset.targets.pear}/{preset.targets.orange}
                </span>
              </button>
            );
          })}
        </div>

        <div
          tabIndex={0}
          role="region"
          aria-label="Таблица плана выкладки витрины"
          className="table-wrapper"
        >
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-stone-200 text-[11px] text-stone-500 dark:border-stone-800 dark:text-stone-400">
                <th className="py-1.5 pr-2 font-medium">Фрукт</th>
                <th className="px-2 py-1.5 text-center font-medium">Факт</th>
                <th className="px-2 py-1.5 text-center font-medium">План</th>
                <th className="py-1.5 pl-2 text-right font-medium">Статус</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100 dark:divide-stone-800/80">
              {FRUIT_CLASSES.map((cls) => {
                const meta = FRUIT_META[cls];
                const actual = result ? (result.counts[cls] ?? 0) : null;
                const target = displayTargets[cls] ?? 0;
                const deficit =
                  actual !== null ? Math.max(0, target - actual) : 0;

                return (
                  <tr key={cls}>
                    <th
                      scope="row"
                      className="py-1.5 pr-2 font-medium text-stone-800 dark:text-stone-200"
                    >
                      <span className="inline-flex items-center gap-1.5">
                        <span
                          className="h-2 w-2 rounded-full"
                          style={{ backgroundColor: meta.stroke }}
                        />
                        {meta.labelRu}
                      </span>
                    </th>
                    <td className="px-2 py-1.5 text-center font-mono tabular-nums text-stone-700 dark:text-stone-300">
                      {actual ?? "—"}
                    </td>
                    <td className="px-2 py-1.5 text-center">
                      <input
                        type="number"
                        min={0}
                        max={999}
                        step={1}
                        inputMode="numeric"
                        aria-label={`План выкладки: ${meta.labelRu}`}
                        value={target}
                        onChange={(e) => {
                          const raw = Math.floor(Number(e.target.value));
                          onChangeDisplayTarget(
                            cls,
                            Number.isFinite(raw) && raw >= 0
                              ? Math.min(999, raw)
                              : 0,
                          );
                        }}
                        className="w-14 rounded-md border border-stone-200 bg-stone-50 px-1.5 py-0.5 text-center font-mono text-xs tabular-nums text-stone-900 focus:border-stone-500 focus:bg-white focus:outline-none dark:border-stone-700 dark:bg-[#171A21] dark:text-stone-100 dark:focus:border-stone-500 dark:focus:bg-[#1E222B]"
                      />
                    </td>
                    <td className="py-1.5 pl-2 text-right">
                      {actual === null ? (
                        <span className="text-stone-400 dark:text-stone-600">
                          —
                        </span>
                      ) : deficit > 0 ? (
                        <span className="inline-block rounded border border-amber-200 bg-amber-50 px-1.5 py-0.5 font-mono text-[11px] font-semibold tabular-nums text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/45 dark:text-amber-200">
                          +{deficit} шт.
                        </span>
                      ) : target === 0 ? (
                        <span className="text-[11px] text-stone-400 dark:text-stone-500">
                          План 0
                        </span>
                      ) : (
                        <span className="inline-block rounded border border-emerald-200 bg-emerald-50 px-1.5 py-0.5 text-[11px] font-medium text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/45 dark:text-emerald-200">
                          Норма
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      <div>
        <div className="mb-1.5 text-xs font-semibold text-stone-800 dark:text-stone-200">
          Экспорт текущей сцены
        </div>
        <div className="grid grid-cols-3 gap-2">
          <button
            type="button"
            disabled={!result || !previewUrl}
            onClick={() => void handlePngDownload()}
            className="inline-flex h-8 items-center justify-center gap-1.5 rounded-lg border border-stone-200 bg-white px-2 text-xs font-medium text-stone-700 transition hover:border-stone-300 hover:bg-stone-50 hover:text-stone-900 disabled:cursor-not-allowed disabled:opacity-45 dark:border-stone-800 dark:bg-[#12151B] dark:text-stone-200 dark:hover:border-stone-700 dark:hover:bg-[#1E222B]"
          >
            <ImageDown className="h-3.5 w-3.5 text-stone-600 dark:text-stone-400" />
            PNG
          </button>
          <button
            type="button"
            disabled={!result}
            onClick={() =>
              result &&
              downloadJsonReport(result, portionGrams, nutritionRef, safeFilename)
            }
            className="inline-flex h-8 items-center justify-center gap-1.5 rounded-lg border border-stone-200 bg-white px-2 text-xs font-medium text-stone-700 transition hover:border-stone-300 hover:bg-stone-50 hover:text-stone-900 disabled:cursor-not-allowed disabled:opacity-45 dark:border-stone-800 dark:bg-[#12151B] dark:text-stone-200 dark:hover:border-stone-700 dark:hover:bg-[#1E222B]"
          >
            <FileJson className="h-3.5 w-3.5 text-stone-600 dark:text-stone-400" />
            JSON
          </button>
          <button
            type="button"
            disabled={!result}
            onClick={() =>
              result && downloadCsvReport(result, portionGrams, safeFilename)
            }
            className="inline-flex h-8 items-center justify-center gap-1.5 rounded-lg border border-stone-200 bg-white px-2 text-xs font-medium text-stone-700 transition hover:border-stone-300 hover:bg-stone-50 hover:text-stone-900 disabled:cursor-not-allowed disabled:opacity-45 dark:border-stone-800 dark:bg-[#12151B] dark:text-stone-200 dark:hover:border-stone-700 dark:hover:bg-[#1E222B]"
          >
            <FileSpreadsheet className="h-3.5 w-3.5 text-stone-600 dark:text-stone-400" />
            CSV
          </button>
        </div>
        {pngError && (
          <p className="mt-1.5 text-xs text-rose-700 dark:text-rose-400">
            {pngError}
          </p>
        )}
      </div>

      {result && result.detections.length > 0 && (
        <div>
          <div className="mb-1.5 flex items-center justify-between text-xs">
            <span className="font-semibold text-stone-800 dark:text-stone-200">
              Детекции ({indexedDetections.length}
              {selectedClass ? ` из ${result.detections.length}` : ""})
            </span>
            <span className="text-[11px] text-stone-500 dark:text-stone-400">
              {onPinIndex
                ? "Наведите или нажмите для фиксации"
                : "Наведите для подсветки"}
            </span>
          </div>
          <div className="max-h-44 space-y-1 overflow-y-auto pr-1">
            {indexedDetections.map(({ det, idx }) => {
              const meta = FRUIT_META[det.class_name] ?? FRUIT_META.apple;
              const isHovered = hoveredIndex === idx;
              const isPinned = pinnedIndex === idx;
              const isHighlighted = isHovered || isPinned;
              return (
                <button
                  key={`${det.class_id}-${idx}`}
                  type="button"
                  aria-pressed={isPinned}
                  onMouseEnter={() => onHoverIndex(idx)}
                  onMouseLeave={() => onHoverIndex(null)}
                  onFocus={() => onHoverIndex(idx)}
                  onBlur={() => onHoverIndex(null)}
                  onClick={() =>
                    onPinIndex?.(isPinned ? null : idx)
                  }
                  className={`flex w-full cursor-pointer items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-left text-xs transition focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-stone-900 dark:focus-visible:outline-stone-200 ${
                    isPinned
                      ? "border-stone-900 bg-stone-100 ring-1 ring-stone-900/15 dark:border-stone-300 dark:bg-[#222733] dark:ring-stone-300/20"
                      : isHighlighted
                        ? "border-stone-400 bg-stone-100 dark:border-stone-600 dark:bg-[#222733]"
                        : "border-stone-200 bg-white hover:border-stone-300 hover:bg-stone-50 dark:border-stone-800 dark:bg-[#12151B] dark:hover:border-stone-700 dark:hover:bg-[#1B1F28]"
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <span
                      className="h-2 w-2 shrink-0 rounded-full"
                      style={{ backgroundColor: meta.stroke }}
                    />
                    <span className="truncate font-medium text-stone-800 dark:text-stone-200">
                      <span className="font-mono text-stone-500 tabular-nums dark:text-stone-400">
                        #{idx + 1}
                      </span>{" "}
                      {meta.labelRu}
                    </span>
                    {isPinned && (
                      <Pin
                        className="h-3 w-3 shrink-0 text-stone-600 dark:text-stone-300"
                        aria-label="Закреплён"
                      />
                    )}
                  </div>
                  <div className="flex shrink-0 items-center gap-2 font-mono text-[11px] tabular-nums">
                    <span className="text-stone-400 dark:text-stone-500">
                      [{det.bbox_xyxy.map((v) => Math.round(v)).join(", ")}]
                    </span>
                    <span className="rounded bg-stone-100 px-1.5 py-0.5 font-semibold text-stone-900 dark:bg-[#1E222B] dark:text-stone-100">
                      {(det.confidence * 100).toFixed(1)}%
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
