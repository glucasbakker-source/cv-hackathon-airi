import { RefreshCw } from "lucide-react";
import { FRUIT_CLASSES, FRUIT_META } from "../constants";
import type { DatasetMetrics, ModelInfoResponse } from "../types";

interface ModelInfoPanelProps {
  modelInfo: ModelInfoResponse | null;
  loading: boolean;
  error: string | null;
  onRetry: () => void;
}

function formatMetric(value: number | undefined): string {
  if (typeof value !== "number" || !Number.isFinite(value)) return "—";
  return value.toFixed(3);
}

function metricPercent(value: number | undefined): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(100, Math.round(value * 100)));
}

function MetricsSection({
  title,
  metrics,
}: {
  title: string;
  metrics: DatasetMetrics;
}) {
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between text-xs">
        <span className="font-semibold text-stone-800 dark:text-stone-200">
          {title}
        </span>
        <span className="font-mono text-[11px] tabular-nums text-stone-500 dark:text-stone-400">
          n = {metrics.sample_count}
        </span>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <div className="rounded-lg border border-stone-200/80 bg-stone-50 px-2.5 py-2 dark:border-stone-800 dark:bg-[#12151B]">
          <div className="text-[11px] text-stone-500 dark:text-stone-400">
            mAP@0.50
          </div>
          <div className="font-mono text-sm font-semibold tabular-nums text-stone-900 dark:text-stone-100">
            {formatMetric(metrics.mAP50)}
          </div>
          <div className="mt-1.5 h-[3px] w-full overflow-hidden rounded-full bg-stone-200/80 dark:bg-stone-800">
            <div
              className="h-full rounded-full bg-stone-700 dark:bg-stone-300"
              style={{ width: `${metricPercent(metrics.mAP50)}%` }}
            />
          </div>
        </div>
        <div className="rounded-lg border border-stone-200/80 bg-stone-50 px-2.5 py-2 dark:border-stone-800 dark:bg-[#12151B]">
          <div className="text-[11px] text-stone-500 dark:text-stone-400">
            mAP@0.50:0.95
          </div>
          <div className="font-mono text-sm font-semibold tabular-nums text-stone-900 dark:text-stone-100">
            {formatMetric(metrics.mAP50_95)}
          </div>
          <div className="mt-1.5 h-[3px] w-full overflow-hidden rounded-full bg-stone-200/80 dark:bg-stone-800">
            <div
              className="h-full rounded-full bg-stone-700 dark:bg-stone-300"
              style={{ width: `${metricPercent(metrics.mAP50_95)}%` }}
            />
          </div>
        </div>
        <div className="rounded-lg border border-stone-200/80 bg-stone-50 px-2.5 py-2 dark:border-stone-800 dark:bg-[#12151B]">
          <div className="text-[11px] text-stone-500 dark:text-stone-400">
            Macro F1
          </div>
          <div className="font-mono text-sm font-semibold tabular-nums text-stone-900 dark:text-stone-100">
            {formatMetric(metrics.macro_f1)}
          </div>
          <div className="mt-1.5 h-[3px] w-full overflow-hidden rounded-full bg-stone-200/80 dark:bg-stone-800">
            <div
              className="h-full rounded-full bg-stone-700 dark:bg-stone-300"
              style={{ width: `${metricPercent(metrics.macro_f1)}%` }}
            />
          </div>
        </div>
        <div className="rounded-lg border border-stone-200/80 bg-stone-50 px-2.5 py-2 dark:border-stone-800 dark:bg-[#12151B]">
          <div className="text-[11px] text-stone-500 dark:text-stone-400">
            Count MAE
          </div>
          <div className="font-mono text-sm font-semibold tabular-nums text-stone-900 dark:text-stone-100">
            {formatMetric(metrics.count_mae)}
          </div>
        </div>
      </div>

      <div
        tabIndex={0}
        role="region"
        aria-label={`Метрики по классам: ${title}`}
        className="table-wrapper rounded-lg border border-stone-200 bg-white p-2 dark:border-stone-800 dark:bg-[#171A21]"
      >
        <table className="w-full border-collapse text-left font-mono text-[11px] tabular-nums">
          <thead>
            <tr className="border-b border-stone-200 text-stone-500 dark:border-stone-800 dark:text-stone-400">
              <th className="py-1 pr-2 font-sans font-medium">Класс</th>
              <th className="px-1.5 py-1 text-right font-medium">P</th>
              <th className="px-1.5 py-1 text-right font-medium">R</th>
              <th className="py-1 pl-1.5 text-right font-medium">F1</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-stone-100 dark:divide-stone-800/80">
            {FRUIT_CLASSES.map((cls) => {
              const row = metrics.per_class?.[cls];
              return (
                <tr key={cls}>
                  <th
                    scope="row"
                    className="py-1 pr-2 font-sans font-medium text-stone-800 dark:text-stone-200"
                  >
                    <span className="inline-flex items-center gap-1.5">
                      <span
                        className="h-2 w-2 rounded-full"
                        style={{ backgroundColor: FRUIT_META[cls].stroke }}
                      />
                      {FRUIT_META[cls].labelRu}
                    </span>
                  </th>
                  <td className="px-1.5 py-1 text-right text-stone-600 dark:text-stone-300">
                    {formatMetric(row?.precision)}
                  </td>
                  <td className="px-1.5 py-1 text-right text-stone-600 dark:text-stone-300">
                    {formatMetric(row?.recall)}
                  </td>
                  <td className="py-1 pl-1.5 text-right font-semibold text-stone-900 dark:text-stone-100">
                    {formatMetric(row?.f1)}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function ModelInfoPanel({
  modelInfo,
  loading,
  error,
  onRetry,
}: ModelInfoPanelProps) {
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h3 className="text-xs font-semibold text-stone-900 dark:text-stone-100">
            Карточка модели
          </h3>
          <p className="text-[11px] text-stone-500 dark:text-stone-400">
            Данные из <code>/api/model-info</code>
          </p>
        </div>

        <button
          type="button"
          onClick={onRetry}
          disabled={loading}
          title="Обновить /api/model-info"
          className="inline-flex h-7 items-center gap-1 rounded-md border border-stone-200 bg-white px-2.5 text-[11px] font-medium text-stone-700 transition hover:bg-stone-50 disabled:opacity-50 dark:border-stone-800 dark:bg-[#12151B] dark:text-stone-200 dark:hover:bg-[#1E222B]"
        >
          <RefreshCw className={`h-3 w-3 ${loading ? "animate-spin" : ""}`} />
          Обновить
        </button>
      </div>

      {loading && !modelInfo ? (
        <div className="rounded-lg border border-stone-200 bg-stone-50 p-3 text-xs text-stone-500 dark:border-stone-800 dark:bg-[#12151B] dark:text-stone-400">
          Загрузка метаданных модели...
        </div>
      ) : error && !modelInfo ? (
        <div className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-900 dark:border-rose-900/60 dark:bg-rose-950/45 dark:text-rose-200">
          <p>{error}</p>
          <button
            type="button"
            onClick={onRetry}
            className="mt-2 rounded-md border border-rose-200 bg-white px-2.5 py-1 text-xs font-medium text-rose-800 hover:bg-rose-100 dark:border-rose-900/60 dark:bg-[#171A21] dark:text-rose-200 dark:hover:bg-rose-950/60"
          >
            Повторить запрос
          </button>
        </div>
      ) : modelInfo ? (
        <div className="space-y-3">
          <div className="rounded-lg border border-stone-200 bg-stone-50 px-3 py-2.5 dark:border-stone-800 dark:bg-[#12151B]">
            <div className="text-[10px] font-medium uppercase tracking-wider text-stone-500 dark:text-stone-400">
              Архитектура
            </div>
            <div className="mt-0.5 text-xs font-semibold text-stone-900 dark:text-stone-100">
              {modelInfo.architecture}
            </div>
            <div className="mt-1.5 flex flex-wrap gap-1.5 font-mono text-[11px] tabular-nums text-stone-600 dark:text-stone-300">
              <span className="rounded border border-stone-200 bg-white px-1.5 py-0.5 dark:border-stone-800 dark:bg-[#171A21]">
                conf {modelInfo.conf_threshold.toFixed(2)}
              </span>
              <span className="rounded border border-stone-200 bg-white px-1.5 py-0.5 dark:border-stone-800 dark:bg-[#171A21]">
                IoU {modelInfo.iou_threshold.toFixed(2)}
              </span>
              <span className="rounded border border-stone-200 bg-white px-1.5 py-0.5 dark:border-stone-800 dark:bg-[#171A21]">
                CPU ~{modelInfo.avg_cpu_latency_ms.toFixed(1)} мс
              </span>
            </div>
            {modelInfo.hardware_specs && (
              <div className="mt-1.5 text-[11px] text-stone-500 dark:text-stone-400">
                {modelInfo.hardware_specs}
              </div>
            )}
          </div>

          <MetricsSection
            title="Валидация (own_val)"
            metrics={modelInfo.metrics_own_val}
          />

          {modelInfo.metrics_organizer_test ? (
            <MetricsSection
              title="Тест организаторов (organizer_test)"
              metrics={modelInfo.metrics_organizer_test}
            />
          ) : (
            <div className="rounded-lg border border-stone-200 bg-stone-50 px-3 py-2 text-xs text-stone-600 dark:border-stone-800 dark:bg-[#12151B] dark:text-stone-300">
              <span className="font-medium text-stone-800 dark:text-stone-100">
                Тест организаторов:
              </span>{" "}
              ожидает финального прогона (metrics_organizer_test: null).
            </div>
          )}

          <div>
            <div className="mb-1.5 text-xs font-semibold text-stone-800 dark:text-stone-200">
              Ограничения
            </div>
            {modelInfo.limitations.length > 0 ? (
              <ul className="space-y-1.5 rounded-lg border border-stone-200 bg-stone-50 p-3 text-xs text-stone-700 dark:border-stone-800 dark:bg-[#12151B] dark:text-stone-300">
                {modelInfo.limitations.map((item, idx) => (
                  <li key={idx} className="flex items-start gap-2">
                    <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-stone-400 dark:bg-stone-500" />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <div className="rounded-lg border border-stone-200 bg-stone-50 px-3 py-2 text-xs text-stone-500 dark:border-stone-800 dark:bg-[#12151B] dark:text-stone-400">
                Ограничения не указаны в ответе сервера.
              </div>
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}
