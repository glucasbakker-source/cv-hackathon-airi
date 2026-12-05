import { useState } from "react";
import {
  BarChart3,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Download,
  FileJson,
  FileSpreadsheet,
  ImageDown,
  RotateCcw,
  Target,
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
}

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
}: StatsAndDisplayPlanProps) {
  const [pngError, setPngError] = useState<string | null>(null);
  const safeFilename = filename ?? "scene.jpg";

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
      );
    } catch (err) {
      setPngError(
        err instanceof Error ? err.message : "Ошибка экспорта PNG",
      );
    }
  };

  return (
    <section className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4 shadow-sm">
      <div className="mb-3 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <BarChart3 className="h-4 w-4 text-cyan-400" />
          <h2 className="text-sm font-semibold text-slate-100">
            Подсчёт и план выкладки
          </h2>
        </div>
        {result && (
          <span className="rounded-md bg-slate-800 px-2 py-0.5 font-mono text-xs text-slate-300">
            conf {result.conf_used.toFixed(2)}
          </span>
        )}
      </div>

      <div className="grid grid-cols-2 gap-2.5">
        <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3">
          <div className="flex items-center gap-1.5 text-xs text-slate-400">
            <Target className="h-3.5 w-3.5 text-cyan-400" />
            Всего фруктов
          </div>
          <div className="mt-1 font-mono text-xl font-bold tabular-nums text-slate-100">
            {result ? result.total_objects : "—"}
          </div>
        </div>

        <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3">
          <div className="flex items-center gap-1.5 text-xs text-slate-400">
            <Clock className="h-3.5 w-3.5 text-amber-400" />
            Время инференса
          </div>
          <div className="mt-1 font-mono text-xl font-bold tabular-nums text-slate-100">
            {result ? `${result.latency_ms.toFixed(1)} мс` : "—"}
          </div>
        </div>
      </div>

      <div className="mt-3 grid grid-cols-2 gap-2">
        {FRUIT_CLASSES.map((cls) => {
          const meta = FRUIT_META[cls];
          const count = result ? (result.counts[cls] ?? 0) : null;
          return (
            <div
              key={cls}
              className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-950/60 px-3 py-2 text-xs"
            >
              <div className="flex min-w-0 items-center gap-2">
                <span
                  className="h-2.5 w-2.5 shrink-0 rounded-full"
                  style={{ backgroundColor: meta.stroke }}
                />
                <div className="min-w-0">
                  <div className="truncate font-medium text-slate-200">
                    {meta.labelRu}
                  </div>
                  <div className="font-mono text-[10px] text-slate-500">
                    {cls}
                  </div>
                </div>
              </div>
              <span className="rounded-md bg-slate-800 px-2 py-0.5 font-mono text-sm font-bold tabular-nums text-slate-100">
                {count ?? "—"}
              </span>
            </div>
          );
        })}
      </div>

      <div className="mt-4 rounded-xl border border-slate-800 bg-slate-950/60 p-3">
        <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <ClipboardCheck className="h-4 w-4 text-cyan-400" />
            <h3 className="text-xs font-semibold text-slate-100">
              План выкладки витрины
            </h3>
          </div>
          <div className="flex items-center gap-1.5">
            {result && (
              <span
                className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold ${
                  totalDeficit === 0
                    ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-200"
                    : "border-amber-500/40 bg-amber-500/15 text-amber-200"
                }`}
              >
                {totalDeficit === 0 ? (
                  <>
                    <CheckCircle2 className="h-3 w-3" />
                    Витрина в норме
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
              className="rounded-lg border border-slate-700 bg-slate-800/80 p-1 text-slate-300 transition hover:bg-slate-700"
            >
              <RotateCcw className="h-3 w-3" />
            </button>
          </div>
        </div>

        <div
          tabIndex={0}
          role="region"
          aria-label="Таблица плана выкладки витрины"
          className="table-wrapper"
        >
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-slate-800 text-[11px] text-slate-400">
                <th className="py-1.5 pr-2 font-medium">Фрукт</th>
                <th className="px-2 py-1.5 text-center font-medium">Факт</th>
                <th className="px-2 py-1.5 text-center font-medium">План</th>
                <th className="py-1.5 pl-2 text-right font-medium">Статус</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {FRUIT_CLASSES.map((cls) => {
                const meta = FRUIT_META[cls];
                const actual = result ? (result.counts[cls] ?? 0) : null;
                const target = displayTargets[cls] ?? 0;
                const deficit =
                  actual !== null ? Math.max(0, target - actual) : 0;

                return (
                  <tr key={cls}>
                    <th scope="row" className="py-2 pr-2 font-medium text-slate-200">
                      <span className="inline-flex items-center gap-1.5">
                        <span
                          className="h-2 w-2 rounded-full"
                          style={{ backgroundColor: meta.stroke }}
                        />
                        {meta.labelRu}
                      </span>
                    </th>
                    <td className="px-2 py-2 text-center font-mono tabular-nums text-slate-200">
                      {actual ?? "—"}
                    </td>
                    <td className="px-2 py-2 text-center">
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
                        className="w-14 rounded-md border border-slate-700 bg-slate-900 px-1.5 py-1 text-center font-mono text-xs tabular-nums text-slate-100 focus:border-cyan-400 focus:outline-none"
                      />
                    </td>
                    <td className="py-2 pl-2 text-right">
                      {actual === null ? (
                        <span className="text-slate-500">—</span>
                      ) : deficit > 0 ? (
                        <span className="inline-block rounded-md border border-amber-500/40 bg-amber-500/15 px-2 py-0.5 font-mono text-[11px] font-semibold text-amber-200">
                          +{deficit} шт.
                        </span>
                      ) : target === 0 ? (
                        <span className="text-[11px] text-slate-500">
                          План 0
                        </span>
                      ) : (
                        <span className="inline-block rounded-md border border-emerald-500/35 bg-emerald-500/10 px-2 py-0.5 text-[11px] font-semibold text-emerald-300">
                          Норма ✓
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

      <div className="mt-3 grid grid-cols-3 gap-2">
        <button
          type="button"
          disabled={!result || !previewUrl}
          onClick={() => void handlePngDownload()}
          className="inline-flex items-center justify-center gap-1 rounded-xl border border-slate-700 bg-slate-800/80 px-2 py-2 text-xs font-medium text-slate-100 transition hover:border-cyan-500/50 hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-45"
        >
          <ImageDown className="h-3.5 w-3.5 text-cyan-400" />
          PNG
        </button>
        <button
          type="button"
          disabled={!result}
          onClick={() =>
            result &&
            downloadJsonReport(result, portionGrams, nutritionRef, safeFilename)
          }
          className="inline-flex items-center justify-center gap-1 rounded-xl border border-slate-700 bg-slate-800/80 px-2 py-2 text-xs font-medium text-slate-100 transition hover:border-cyan-500/50 hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-45"
        >
          <FileJson className="h-3.5 w-3.5 text-cyan-400" />
          JSON
        </button>
        <button
          type="button"
          disabled={!result}
          onClick={() =>
            result && downloadCsvReport(result, portionGrams, safeFilename)
          }
          className="inline-flex items-center justify-center gap-1 rounded-xl border border-slate-700 bg-slate-800/80 px-2 py-2 text-xs font-medium text-slate-100 transition hover:border-emerald-500/50 hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-45"
        >
          <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-400" />
          CSV
        </button>
      </div>

      {pngError && (
        <p className="mt-2 text-xs text-rose-300">{pngError}</p>
      )}

      {result && result.detections.length > 0 && (
        <div className="mt-4">
          <div className="mb-1.5 flex items-center justify-between text-xs font-medium text-slate-400">
            <span>Детекции ({result.detections.length})</span>
            <span className="inline-flex items-center gap-1 text-[11px] text-slate-500">
              <Download className="h-3 w-3" />
              Наведите для подсветки
            </span>
          </div>
          <div className="max-h-48 space-y-1.5 overflow-y-auto pr-1">
            {result.detections.map((det, idx) => {
              const meta = FRUIT_META[det.class_name] ?? FRUIT_META.apple;
              const isHovered = hoveredIndex === idx;
              return (
                <div
                  key={`${det.class_id}-${idx}`}
                  onMouseEnter={() => onHoverIndex(idx)}
                  onMouseLeave={() => onHoverIndex(null)}
                  className={`flex cursor-pointer items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-xs transition ${
                    isHovered
                      ? "border-cyan-400/70 bg-cyan-500/10"
                      : "border-slate-800 bg-slate-950/60 hover:border-slate-700"
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <span
                      className="h-2.5 w-2.5 shrink-0 rounded-full"
                      style={{ backgroundColor: meta.stroke }}
                    />
                    <span className="truncate font-medium text-slate-200">
                      #{idx + 1} {det.class_name}
                    </span>
                  </div>
                  <div className="flex shrink-0 items-center gap-2 font-mono text-[11px]">
                    <span className="text-slate-400">
                      [{det.bbox_xyxy.map((v) => Math.round(v)).join(", ")}]
                    </span>
                    <span className="rounded bg-slate-800 px-1.5 py-0.5 font-semibold text-cyan-300">
                      {(det.confidence * 100).toFixed(1)}%
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
}
