import { useId, useState } from "react";
import {
  AlertCircle,
  ExternalLink,
  FileJson,
  FileSpreadsheet,
  History,
  Loader2,
  RefreshCw,
  Trash2,
} from "lucide-react";
import { FRUIT_CLASSES, FRUIT_META } from "../constants";
import type { HistorySummaryItem } from "../types";

interface HistoryPanelProps {
  items: HistorySummaryItem[];
  loading: boolean;
  error: string | null;
  activeRecordId: number | null;
  openingRecordId: number | null;
  deletingRecordId: number | null;
  onRefresh: () => void;
  onOpenRecord: (id: number) => void;
  onDeleteRecord: (id: number) => void;
  onExport: (format: "csv" | "json", ids?: number[]) => Promise<void>;
  onGoToInspector: () => void;
}

function formatDateTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString("ru-RU", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function HistoryPanel({
  items,
  loading,
  error,
  activeRecordId,
  openingRecordId,
  deletingRecordId,
  onRefresh,
  onOpenRecord,
  onDeleteRecord,
  onExport,
  onGoToInspector,
}: HistoryPanelProps) {
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [exportingKey, setExportingKey] = useState<string | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const selectAllId = useId();

  const visibleSelectedIds = selectedIds.filter((id) =>
    items.some((item) => item.id === id),
  );
  const allSelected =
    items.length > 0 && visibleSelectedIds.length === items.length;

  const toggleSelectAll = () => {
    if (allSelected) {
      setSelectedIds([]);
    } else {
      setSelectedIds(items.map((item) => item.id));
    }
  };

  const toggleItem = (id: number) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  };

  const runExport = async (
    key: string,
    format: "csv" | "json",
    ids?: number[],
  ) => {
    setExportError(null);
    setExportingKey(key);
    try {
      await onExport(format, ids);
    } catch (err) {
      setExportError(
        err instanceof Error ? err.message : "Ошибка при экспорте истории",
      );
    } finally {
      setExportingKey(null);
    }
  };

  return (
    <section className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4 shadow-sm sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-4">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-cyan-500/15 text-cyan-400">
            <History className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-base font-semibold text-slate-100">
              История сохранённых сцен (SQLite)
            </h2>
            <p className="text-xs text-slate-400">
              Записи сохраняются между перезапусками сервера · кликните по
              карточке для повторного просмотра с рамками
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={onRefresh}
          disabled={loading}
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-medium text-slate-200 transition hover:bg-slate-700 disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          Обновить
        </button>
      </div>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-950/60 p-3">
        <label
          htmlFor={selectAllId}
          className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-200"
        >
          <input
            id={selectAllId}
            type="checkbox"
            checked={allSelected}
            disabled={items.length === 0}
            onChange={toggleSelectAll}
            className="h-4 w-4 rounded border-slate-600 bg-slate-900 accent-cyan-400"
          />
          <span>
            Выбрано:{" "}
            <span className="font-mono font-semibold text-cyan-300">
              {visibleSelectedIds.length}
            </span>{" "}
            из {items.length}
          </span>
        </label>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={visibleSelectedIds.length === 0 || exportingKey !== null}
            onClick={() =>
              void runExport("sel-csv", "csv", visibleSelectedIds)
            }
            className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-3 py-1.5 text-xs font-medium text-emerald-200 transition hover:bg-emerald-500/25 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <FileSpreadsheet className="h-3.5 w-3.5" />
            Экспорт выбранных CSV
          </button>

          <button
            type="button"
            disabled={visibleSelectedIds.length === 0 || exportingKey !== null}
            onClick={() =>
              void runExport("sel-json", "json", visibleSelectedIds)
            }
            className="inline-flex items-center gap-1.5 rounded-lg border border-cyan-500/40 bg-cyan-500/15 px-3 py-1.5 text-xs font-medium text-cyan-200 transition hover:bg-cyan-500/25 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <FileJson className="h-3.5 w-3.5" />
            Экспорт выбранных JSON
          </button>

          <button
            type="button"
            disabled={items.length === 0 || exportingKey !== null}
            onClick={() => void runExport("all-csv", "csv")}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 transition hover:border-emerald-500/50 hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-400" />
            Вся история CSV
          </button>

          <button
            type="button"
            disabled={items.length === 0 || exportingKey !== null}
            onClick={() => void runExport("all-json", "json")}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 transition hover:border-cyan-500/50 hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <FileJson className="h-3.5 w-3.5 text-cyan-400" />
            Вся история JSON
          </button>
        </div>
      </div>

      {(error || exportError) && (
        <div
          role="alert"
          className="mt-3 flex items-start gap-2 rounded-xl border border-rose-500/40 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
          <span>{exportError ?? error}</span>
        </div>
      )}

      {loading && items.length === 0 ? (
        <div className="mt-6 flex items-center justify-center gap-2 rounded-xl border border-slate-800 bg-slate-950/50 py-12 text-sm text-slate-400">
          <Loader2 className="h-4 w-4 animate-spin text-cyan-400" />
          Загрузка истории...
        </div>
      ) : items.length === 0 ? (
        <div className="mt-6 flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-800 bg-slate-950/40 px-4 py-14 text-center">
          <History className="mb-3 h-8 w-8 text-slate-500" />
          <p className="text-sm font-medium text-slate-200">
            История проверок пока пуста
          </p>
          <p className="mt-1 max-w-md text-xs text-slate-400">
            Проанализируйте фото витрины на вкладке «Контроль витрины» и нажмите
            «Сохранить сцену в историю».
          </p>
          <button
            type="button"
            onClick={onGoToInspector}
            className="mt-4 rounded-xl border border-cyan-500/40 bg-cyan-500/15 px-4 py-2 text-xs font-semibold text-cyan-200 transition hover:bg-cyan-500/25"
          >
            Перейти к проверке витрины
          </button>
        </div>
      ) : (
        <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2">
          {items.map((item) => {
            const isSelected = visibleSelectedIds.includes(item.id);
            const isActive = activeRecordId === item.id;
            const isOpening = openingRecordId === item.id;
            const isDeleting = deletingRecordId === item.id;

            return (
              <article
                key={item.id}
                className={`flex flex-col justify-between gap-3 rounded-xl border p-3 transition ${
                  isActive
                    ? "border-cyan-400 bg-cyan-500/10 ring-1 ring-cyan-400/30"
                    : "border-slate-800 bg-slate-950/60 hover:border-slate-700"
                }`}
              >
                <div className="flex items-start gap-3">
                  <input
                    type="checkbox"
                    aria-label={`Выбрать запись #${item.id}`}
                    checked={isSelected}
                    onChange={() => toggleItem(item.id)}
                    className="mt-1 h-4 w-4 shrink-0 rounded border-slate-600 bg-slate-900 accent-cyan-400"
                  />

                  <button
                    type="button"
                    onClick={() => onOpenRecord(item.id)}
                    className="group relative h-20 w-24 shrink-0 overflow-hidden rounded-lg border border-slate-700/80 bg-slate-900"
                    title="Открыть сцену с рамками"
                  >
                    <img
                      src={item.image_url}
                      alt={`Сцена #${item.id}`}
                      loading="lazy"
                      className="h-full w-full object-cover transition group-hover:scale-105"
                    />
                  </button>

                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <button
                        type="button"
                        onClick={() => onOpenRecord(item.id)}
                        className="text-left text-xs font-semibold text-slate-100 hover:text-cyan-300"
                      >
                        Сцена #{item.id}
                      </button>
                      <span className="font-mono text-[11px] text-slate-400">
                        {formatDateTime(item.created_at)}
                      </span>
                    </div>

                    <div className="mt-1 flex flex-wrap items-center gap-1.5 font-mono text-[11px] text-slate-300">
                      <span className="rounded bg-slate-800 px-1.5 py-0.5">
                        Всего: {item.total_objects}
                      </span>
                      <span className="rounded bg-slate-800 px-1.5 py-0.5 text-cyan-300">
                        conf {item.conf_used.toFixed(2)}
                      </span>
                    </div>

                    <div className="mt-2 flex flex-wrap gap-1">
                      {FRUIT_CLASSES.map((cls) => (
                        <span
                          key={cls}
                          className={`inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[10px] font-medium ${FRUIT_META[cls].badgeClass}`}
                        >
                          {FRUIT_META[cls].labelRu}: {item.counts[cls] ?? 0}
                        </span>
                      ))}
                    </div>

                    {item.note && (
                      <p className="mt-1.5 truncate text-xs text-slate-400">
                        {item.note}
                      </p>
                    )}
                  </div>
                </div>

                <div className="flex items-center justify-end gap-2 border-t border-slate-800/70 pt-2">
                  <button
                    type="button"
                    disabled={isOpening || isDeleting}
                    onClick={() => onOpenRecord(item.id)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-cyan-500/40 bg-cyan-500/15 px-2.5 py-1 text-xs font-medium text-cyan-200 transition hover:bg-cyan-500/25 disabled:opacity-50"
                  >
                    {isOpening ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <ExternalLink className="h-3.5 w-3.5" />
                    )}
                    Открыть на экране
                  </button>

                  <button
                    type="button"
                    disabled={isDeleting || isOpening}
                    onClick={() => onDeleteRecord(item.id)}
                    className="inline-flex items-center gap-1 rounded-lg border border-rose-500/35 bg-rose-500/10 px-2.5 py-1 text-xs font-medium text-rose-200 transition hover:bg-rose-500/20 disabled:opacity-50"
                  >
                    {isDeleting ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Trash2 className="h-3.5 w-3.5" />
                    )}
                    Удалить
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
