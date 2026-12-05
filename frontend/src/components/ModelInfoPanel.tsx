import { Cpu, RefreshCw, ShieldAlert } from "lucide-react";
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
        <span className="font-medium text-slate-300">{title}</span>
        <span className="font-mono text-[11px] text-slate-400">
          n = {metrics.sample_count}
        </span>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <div className="rounded-xl border border-slate-800 bg-slate-950/60 px-3 py-2">
          <div className="text-[11px] text-slate-400">mAP@0.50</div>
          <div className="font-mono text-sm font-semibold tabular-nums text-emerald-300">
            {formatMetric(metrics.mAP50)}
          </div>
        </div>
        <div className="rounded-xl border border-slate-800 bg-slate-950/60 px-3 py-2">
          <div className="text-[11px] text-slate-400">mAP@0.50:0.95</div>
          <div className="font-mono text-sm font-semibold tabular-nums text-emerald-300">
            {formatMetric(metrics.mAP50_95)}
          </div>
        </div>
        <div className="rounded-xl border border-slate-800 bg-slate-950/60 px-3 py-2">
          <div className="text-[11px] text-slate-400">Macro F1</div>
          <div className="font-mono text-sm font-semibold tabular-nums text-cyan-300">
            {formatMetric(metrics.macro_f1)}
          </div>
        </div>
        <div className="rounded-xl border border-slate-800 bg-slate-950/60 px-3 py-2">
          <div className="text-[11px] text-slate-400">Count MAE</div>
          <div className="font-mono text-sm font-semibold tabular-nums text-slate-100">
            {formatMetric(metrics.count_mae)}
          </div>
        </div>
      </div>

      <div
        tabIndex={0}
        role="region"
        aria-label={`Метрики по классам: ${title}`}
        className="table-wrapper rounded-xl border border-slate-800 bg-slate-950/50 p-2"
      >
        <table className="w-full border-collapse text-left font-mono text-[11px]">
          <thead>
            <tr className="border-b border-slate-800 text-slate-400">
              <th className="py-1 pr-2 font-sans font-medium">Класс</th>
              <th className="px-1.5 py-1 text-right font-medium">P</th>
              <th className="px-1.5 py-1 text-right font-medium">R</th>
              <th className="py-1 pl-1.5 text-right font-medium">F1</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/60">
            {FRUIT_CLASSES.map((cls) => {
              const row = metrics.per_class?.[cls];
              return (
                <tr key={cls}>
                  <th scope="row" className="py-1 pr-2 font-sans font-medium text-slate-200">
                    {FRUIT_META[cls].labelRu}
                  </th>
                  <td className="px-1.5 py-1 text-right text-slate-300">
                    {formatMetric(row?.precision)}
                  </td>
                  <td className="px-1.5 py-1 text-right text-slate-300">
                    {formatMetric(row?.recall)}
                  </td>
                  <td className="py-1 pl-1.5 text-right text-cyan-300">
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
    <section className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4 shadow-sm">
      <div className="mb-3 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Cpu className="h-4 w-4 text-cyan-400" />
          <h2 className="text-sm font-semibold text-slate-100">
            О модели и ограничениях
          </h2>
        </div>
        <button
          type="button"
          onClick={onRetry}
          disabled={loading}
          title="Обновить /api/model-info"
          className="rounded-lg border border-slate-700 bg-slate-800/70 p-1.5 text-slate-300 transition hover:bg-slate-700 disabled:opacity-50"
        >
          <RefreshCw
            className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`}
          />
        </button>
      </div>

      {loading && !modelInfo ? (
        <div className="rounded-xl border border-slate-800 bg-slate-950/50 p-3 text-xs text-slate-400">
          Загрузка метаданных из <code>/api/model-info</code>...
        </div>
      ) : error && !modelInfo ? (
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-200">
          <p>{error}</p>
          <button
            type="button"
            onClick={onRetry}
            className="mt-2 rounded-lg border border-rose-400/40 bg-rose-500/20 px-2.5 py-1 text-xs font-medium text-rose-100 hover:bg-rose-500/30"
          >
            Повторить запрос
          </button>
        </div>
      ) : modelInfo ? (
        <div className="space-y-3">
          <div className="rounded-xl border border-slate-800 bg-slate-950/60 px-3 py-2.5">
            <div className="text-[11px] uppercase tracking-wider text-slate-400">
              Архитектура
            </div>
            <div className="mt-0.5 text-sm font-semibold text-slate-100">
              {modelInfo.architecture}
            </div>
            <div className="mt-1.5 flex flex-wrap gap-1.5 font-mono text-[11px] text-slate-400">
              <span className="rounded bg-slate-800/80 px-1.5 py-0.5">
                conf {modelInfo.conf_threshold.toFixed(2)}
              </span>
              <span className="rounded bg-slate-800/80 px-1.5 py-0.5">
                IoU {modelInfo.iou_threshold.toFixed(2)}
              </span>
              <span className="rounded bg-slate-800/80 px-1.5 py-0.5">
                CPU ~{modelInfo.avg_cpu_latency_ms.toFixed(1)} мс
              </span>
            </div>
            {modelInfo.hardware_specs && (
              <div className="mt-1.5 text-[11px] text-slate-500">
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
            <div className="rounded-xl border border-slate-800 bg-slate-950/50 px-3 py-2 text-xs text-slate-400">
              <span className="font-medium text-slate-300">
                Тест организаторов:
              </span>{" "}
              ожидает финального прогона (metrics_organizer_test: null).
            </div>
          )}

          <div>
            <div className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-slate-400">
              <ShieldAlert className="h-3.5 w-3.5 text-amber-400" />
              Ограничения
            </div>
            {modelInfo.limitations.length > 0 ? (
              <ul className="space-y-1.5 rounded-xl border border-slate-800 bg-slate-950/60 p-3 text-xs text-slate-300">
                {modelInfo.limitations.map((item, idx) => (
                  <li key={idx} className="flex items-start gap-2">
                    <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-amber-400" />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <div className="rounded-xl border border-slate-800 bg-slate-950/50 px-3 py-2 text-xs text-slate-500">
                Ограничения не указаны в ответе сервера.
              </div>
            )}
          </div>
        </div>
      ) : null}
    </section>
  );
}
