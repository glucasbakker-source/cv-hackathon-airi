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
}

function formatDateTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString("ru-RU", {
    day: "2-digit",
    month: "2-digit",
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

  const totalChecks = items.length;
  const totalFruits = items.reduce((sum, item) => sum + item.total_objects, 0);
  const totalsByClass = FRUIT_CLASSES.reduce(
    (acc, cls) => {
      acc[cls] = items.reduce((sum, item) => sum + (item.counts[cls] ?? 0), 0);
      return acc;
    },
    {} as Record<(typeof FRUIT_CLASSES)[number], number>,
  );
  const rarestClass = FRUIT_CLASSES.reduce(
    (minCls, cls) =>
      totalsByClass[cls] < totalsByClass[minCls] ? cls : minCls,
    FRUIT_CLASSES[0],
  );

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
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h3 className="text-xs font-semibold text-stone-900 dark:text-stone-100">
            Сохранённые сцены (SQLite)
          </h3>
          <p className="text-[11px] text-stone-500 dark:text-stone-400">
            Восстановление рамок после перезагрузки и экспорт
          </p>
        </div>

        <button
          type="button"
          onClick={onRefresh}
          disabled={loading}
          className="inline-flex h-7 items-center gap-1 rounded-md border border-stone-200 bg-white px-2.5 text-[11px] font-medium text-stone-700 transition hover:bg-stone-50 disabled:opacity-50 dark:border-stone-800 dark:bg-[#12151B] dark:text-stone-200 dark:hover:bg-[#1E222B]"
        >
          <RefreshCw className={`h-3 w-3 ${loading ? "animate-spin" : ""}`} />
          Обновить
        </button>
      </div>

      <div className="space-y-2 rounded-lg border border-stone-200 bg-stone-50 p-2.5 dark:border-stone-800 dark:bg-[#12151B]">
        <div className="flex items-center justify-between gap-2">
          <label
            htmlFor={selectAllId}
            className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-stone-700 dark:text-stone-300"
          >
            <input
              id={selectAllId}
              type="checkbox"
              checked={allSelected}
              disabled={items.length === 0}
              onChange={toggleSelectAll}
              className="h-3.5 w-3.5 rounded border-stone-300 dark:border-stone-700"
            />
            <span className="tabular-nums">
              Выбрано {visibleSelectedIds.length} из {items.length}
            </span>
          </label>
        </div>

        <div className="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            disabled={visibleSelectedIds.length === 0 || exportingKey !== null}
            onClick={() =>
              void runExport("sel-csv", "csv", visibleSelectedIds)
            }
            className="inline-flex h-7 items-center justify-center gap-1 rounded-md border border-stone-200 bg-white px-2 text-[11px] font-medium text-stone-700 transition hover:bg-stone-100 disabled:cursor-not-allowed disabled:opacity-45 dark:border-stone-800 dark:bg-[#171A21] dark:text-stone-200 dark:hover:bg-[#222733]"
          >
            <FileSpreadsheet className="h-3 w-3 text-stone-600 dark:text-stone-400" />
            Выбр. CSV
          </button>

          <button
            type="button"
            disabled={visibleSelectedIds.length === 0 || exportingKey !== null}
            onClick={() =>
              void runExport("sel-json", "json", visibleSelectedIds)
            }
            className="inline-flex h-7 items-center justify-center gap-1 rounded-md border border-stone-200 bg-white px-2 text-[11px] font-medium text-stone-700 transition hover:bg-stone-100 disabled:cursor-not-allowed disabled:opacity-45 dark:border-stone-800 dark:bg-[#171A21] dark:text-stone-200 dark:hover:bg-[#222733]"
          >
            <FileJson className="h-3 w-3 text-stone-600 dark:text-stone-400" />
            Выбр. JSON
          </button>

          <button
            type="button"
            disabled={items.length === 0 || exportingKey !== null}
            onClick={() => void runExport("all-csv", "csv")}
            className="inline-flex h-7 items-center justify-center gap-1 rounded-md border border-stone-200 bg-white px-2 text-[11px] font-medium text-stone-700 transition hover:bg-stone-100 disabled:cursor-not-allowed disabled:opacity-45 dark:border-stone-800 dark:bg-[#171A21] dark:text-stone-200 dark:hover:bg-[#222733]"
          >
            <FileSpreadsheet className="h-3 w-3 text-stone-600 dark:text-stone-400" />
            Вся CSV
          </button>

          <button
            type="button"
            disabled={items.length === 0 || exportingKey !== null}
            onClick={() => void runExport("all-json", "json")}
            className="inline-flex h-7 items-center justify-center gap-1 rounded-md border border-stone-200 bg-white px-2 text-[11px] font-medium text-stone-700 transition hover:bg-stone-100 disabled:cursor-not-allowed disabled:opacity-45 dark:border-stone-800 dark:bg-[#171A21] dark:text-stone-200 dark:hover:bg-[#222733]"
          >
            <FileJson className="h-3 w-3 text-stone-600 dark:text-stone-400" />
            Вся JSON
          </button>
        </div>
      </div>

      {(error || exportError) && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-900 dark:border-rose-900/60 dark:bg-rose-950/45 dark:text-rose-200"
        >
          <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-600 dark:text-rose-400" />
          <span>{exportError ?? error}</span>
        </div>
      )}

      {loading && items.length === 0 ? (
        <div className="flex items-center justify-center gap-2 rounded-lg border border-stone-200 bg-stone-50 py-10 text-xs text-stone-500 dark:border-stone-800 dark:bg-[#12151B] dark:text-stone-400">
          <Loader2 className="h-4 w-4 animate-spin text-stone-600 dark:text-stone-300" />
          Загрузка истории...
        </div>
      ) : items.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-stone-200 bg-stone-50/60 px-4 py-10 text-center dark:border-stone-800 dark:bg-[#12151B]/60">
          <History className="mb-2 h-6 w-6 text-stone-400 dark:text-stone-500" />
          <p className="text-xs font-medium text-stone-700 dark:text-stone-300">
            История проверок пока пуста
          </p>
          <p className="mt-1 text-[11px] text-stone-500 dark:text-stone-400">
            Распознайте фото на холсте слева и нажмите «Сохранить в историю».
          </p>
        </div>
      ) : (
        <div className="space-y-2.5">
          <div className="rounded-lg border border-stone-200 bg-stone-50/90 p-2.5 dark:border-stone-800 dark:bg-[#12151B]">
            <div className="flex flex-wrap items-center justify-between gap-1.5 text-[11px]">
              <div className="flex flex-wrap items-center gap-2 text-stone-600 dark:text-stone-300">
                <span className="tabular-nums">
                  Всего проверок:{" "}
                  <strong className="font-mono font-semibold text-stone-900 dark:text-stone-100">
                    {totalChecks}
                  </strong>
                </span>
                <span className="text-stone-300 dark:text-stone-700">·</span>
                <span className="tabular-nums">
                  Всего учтено плодов:{" "}
                  <strong className="font-mono font-semibold text-stone-900 dark:text-stone-100">
                    {totalFruits}
                  </strong>
                </span>
              </div>
              <span className="inline-flex items-center rounded border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-[10px] font-medium tabular-nums text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/45 dark:text-amber-200">
                Дефицит: {FRUIT_META[rarestClass].labelRu} (
                {totalsByClass[rarestClass]})
              </span>
            </div>
            <div className="mt-2 grid grid-cols-4 gap-1">
              {FRUIT_CLASSES.map((cls) => (
                <div
                  key={cls}
                  className="flex items-center justify-between gap-1 rounded border border-stone-200/80 bg-white px-1.5 py-1 text-[10px] dark:border-stone-800 dark:bg-[#171A21]"
                >
                  <span className="inline-flex min-w-0 items-center gap-1 truncate text-stone-600 dark:text-stone-300">
                    <span
                      className="h-1.5 w-1.5 shrink-0 rounded-full"
                      style={{ backgroundColor: FRUIT_META[cls].stroke }}
                    />
                    <span className="truncate">{FRUIT_META[cls].labelRu}</span>
                  </span>
                  <span className="font-mono font-semibold tabular-nums text-stone-900 dark:text-stone-100">
                    {totalsByClass[cls]}
                  </span>
                </div>
              ))}
            </div>
          </div>

          {items.map((item) => {
            const isSelected = visibleSelectedIds.includes(item.id);
            const isActive = activeRecordId === item.id;
            const isOpening = openingRecordId === item.id;
            const isDeleting = deletingRecordId === item.id;

            return (
              <article
                key={item.id}
                className={`rounded-lg border p-2.5 transition ${
                  isActive
                    ? "border-stone-900 bg-stone-50/90 dark:border-stone-300 dark:bg-[#1D212A]"
                    : "border-stone-200 bg-white hover:border-stone-300 dark:border-stone-800 dark:bg-[#12151B] dark:hover:border-stone-700"
                }`}
              >
                <div className="flex items-start gap-2.5">
                  <input
                    type="checkbox"
                    aria-label={`Выбрать запись #${item.id}`}
                    checked={isSelected}
                    onChange={() => toggleItem(item.id)}
                    className="mt-1 h-3.5 w-3.5 shrink-0 rounded border-stone-300 dark:border-stone-700"
                  />

                  <button
                    type="button"
                    onClick={() => onOpenRecord(item.id)}
                    title="Открыть сцену на холсте"
                    className="h-14 w-16 shrink-0 overflow-hidden rounded-md border border-stone-200 bg-stone-100 dark:border-stone-800 dark:bg-[#171A21]"
                  >
                    <img
                      src={item.image_url}
                      alt={`Сцена #${item.id}`}
                      loading="lazy"
                      className="h-full w-full object-cover"
                    />
                  </button>

                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => onOpenRecord(item.id)}
                        className="text-left text-xs font-semibold tabular-nums text-stone-900 hover:underline dark:text-stone-100"
                      >
                        Сцена #{item.id}
                      </button>
                      <span className="font-mono text-[10px] tabular-nums text-stone-500 dark:text-stone-400">
                        {formatDateTime(item.created_at)}
                      </span>
                    </div>

                    <div className="mt-1 flex flex-wrap items-center gap-1.5 font-mono text-[10px] tabular-nums text-stone-600 dark:text-stone-300">
                      <span className="rounded bg-stone-100 px-1.5 py-0.5 dark:bg-[#1E222B]">
                        Всего: {item.total_objects}
                      </span>
                      <span className="rounded bg-stone-100 px-1.5 py-0.5 dark:bg-[#1E222B]">
                        conf {item.conf_used.toFixed(2)}
                      </span>
                    </div>

                    <div className="mt-1.5 flex flex-wrap gap-1">
                      {FRUIT_CLASSES.map((cls) => (
                        <span
                          key={cls}
                          className={`inline-flex items-center rounded border px-1.5 py-0.5 text-[10px] font-medium tabular-nums ${FRUIT_META[cls].badgeClass}`}
                        >
                          {FRUIT_META[cls].labelRu}: {item.counts[cls] ?? 0}
                        </span>
                      ))}
                    </div>

                    {item.note && (
                      <p className="mt-1.5 truncate text-[11px] text-stone-600 dark:text-stone-400">
                        {item.note}
                      </p>
                    )}
                  </div>
                </div>

                <div className="mt-2 flex items-center justify-end gap-1.5 border-t border-stone-100 pt-2 dark:border-stone-800">
                  <button
                    type="button"
                    disabled={isOpening || isDeleting}
                    onClick={() => onOpenRecord(item.id)}
                    className="inline-flex h-7 items-center gap-1 rounded-md border border-stone-200 bg-white px-2.5 text-[11px] font-medium text-stone-800 transition hover:bg-stone-50 disabled:opacity-50 dark:border-stone-800 dark:bg-[#171A21] dark:text-stone-200 dark:hover:bg-[#222733]"
                  >
                    {isOpening ? (
                      <Loader2 className="h-3 w-3 animate-spin" />
                    ) : (
                      <ExternalLink className="h-3 w-3 text-stone-500 dark:text-stone-400" />
                    )}
                    Открыть
                  </button>

                  <button
                    type="button"
                    disabled={isDeleting || isOpening}
                    onClick={() => onDeleteRecord(item.id)}
                    className="inline-flex h-7 items-center gap-1 rounded-md border border-rose-200 bg-rose-50 px-2.5 text-[11px] font-medium text-rose-800 transition hover:bg-rose-100 disabled:opacity-50 dark:border-rose-900/60 dark:bg-rose-950/45 dark:text-rose-200 dark:hover:bg-rose-950/75"
                  >
                    {isDeleting ? (
                      <Loader2 className="h-3 w-3 animate-spin" />
                    ) : (
                      <Trash2 className="h-3 w-3" />
                    )}
                    Удалить
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
