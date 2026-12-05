import { RotateCcw } from "lucide-react";
import { FRUIT_CLASSES, FRUIT_META } from "../constants";
import type {
  ClassCounts,
  FruitClass,
  NutritionReference,
  PortionGrams,
} from "../types";
import { computeClassNutrition, computeNutritionTotals } from "../utils/export";

interface NutritionPanelProps {
  counts: ClassCounts | null;
  portionGrams: PortionGrams;
  nutritionRef: NutritionReference;
  onChangePortionGrams: (cls: FruitClass, grams: number) => void;
  onResetPortionsByCount: () => void;
}

export function NutritionPanel({
  counts,
  portionGrams,
  nutritionRef,
  onChangePortionGrams,
  onResetPortionsByCount,
}: NutritionPanelProps) {
  const totals = computeNutritionTotals(portionGrams, nutritionRef);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-xs font-semibold text-stone-900 dark:text-stone-100">
            Расчёт КБЖУ порции
          </h3>
          <p className="text-[11px] text-stone-500 dark:text-stone-400">
            Сверка массы по накладной (кг) и расчёт КБЖУ · {nutritionRef.source}
          </p>
        </div>

        <button
          type="button"
          disabled={!counts}
          onClick={onResetPortionsByCount}
          title="Пересчитать граммовку по числу найденных плодов"
          className="inline-flex h-7 items-center gap-1 rounded-md border border-stone-200 bg-white px-2.5 text-[11px] font-medium text-stone-700 transition hover:border-stone-300 hover:bg-stone-50 disabled:cursor-not-allowed disabled:opacity-45 dark:border-stone-800 dark:bg-[#12151B] dark:text-stone-200 dark:hover:border-stone-700 dark:hover:bg-[#1E222B]"
        >
          <RotateCcw className="h-3 w-3" />
          По числу штук
        </button>
      </div>

      <p className="rounded-lg border border-stone-200/80 bg-stone-50 px-3 py-2 text-[11px] leading-relaxed text-stone-600 dark:border-stone-800 dark:bg-[#12151B] dark:text-stone-300">
        Масса автоматически оценивается по среднему весу найденных плодов. При
        взвешивании скорректируйте граммы вручную.
      </p>

      <div className="space-y-2">
        {FRUIT_CLASSES.map((cls) => {
          const meta = FRUIT_META[cls];
          const ref = nutritionRef.per_100g[cls];
          const detectedCount = counts ? (counts[cls] ?? 0) : 0;
          const grams = portionGrams[cls] ?? 0;
          const row = computeClassNutrition(cls, grams, nutritionRef);
          const inputId = `portion-grams-${cls}`;

          return (
            <div
              key={cls}
              className="rounded-lg border border-stone-200 bg-white p-2.5 dark:border-stone-800 dark:bg-[#12151B]"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-stone-900 dark:text-stone-100">
                    <span
                      className="h-2 w-2 shrink-0 rounded-full"
                      style={{ backgroundColor: meta.stroke }}
                    />
                    <span>{meta.labelRu}</span>
                    {counts && (
                      <span className="rounded bg-stone-100 px-1.5 py-0.5 font-mono text-[10px] tabular-nums text-stone-600 dark:bg-[#1E222B] dark:text-stone-300">
                        {detectedCount} шт.
                      </span>
                    )}
                  </div>
                  <div className="mt-0.5 text-[11px] tabular-nums text-stone-500 dark:text-stone-400">
                    {ref.kcal} ккал · Б {ref.protein} / Ж {ref.fat} / У{" "}
                    {ref.carbs} · ~{ref.typical_unit_g} г/шт.
                  </div>
                </div>

                <div className="flex items-center gap-1.5">
                  <label
                    htmlFor={inputId}
                    className="text-[11px] text-stone-500 dark:text-stone-400"
                  >
                    Масса:
                  </label>
                  <input
                    id={inputId}
                    type="number"
                    min={0}
                    max={50000}
                    step={10}
                    inputMode="decimal"
                    value={grams}
                    onChange={(e) => {
                      const parsed = Number(e.target.value);
                      onChangePortionGrams(
                        cls,
                        Number.isFinite(parsed) && parsed >= 0
                          ? Math.min(50000, Math.round(parsed * 10) / 10)
                          : 0,
                      );
                    }}
                    className="w-20 rounded-md border border-stone-200 bg-stone-50 px-2 py-1 text-right font-mono text-xs tabular-nums text-stone-900 focus:border-stone-500 focus:bg-white focus:outline-none dark:border-stone-700 dark:bg-[#171A21] dark:text-stone-100 dark:focus:border-stone-500 dark:focus:bg-[#1E222B]"
                  />
                  <span className="text-xs text-stone-500 dark:text-stone-400">
                    г
                  </span>
                </div>
              </div>

              {grams > 0 && (
                <div className="mt-2 flex items-center justify-between border-t border-stone-100 pt-1.5 font-mono text-[11px] tabular-nums text-stone-600 dark:border-stone-800 dark:text-stone-300">
                  <span className="font-semibold text-stone-900 dark:text-stone-100">
                    {Math.round(row.kcal)} ккал
                  </span>
                  <span>
                    Б {row.protein.toFixed(1)} г · Ж {row.fat.toFixed(1)} г · У{" "}
                    {row.carbs.toFixed(1)} г
                  </span>
                </div>
              )}
            </div>
          );
        })}
      </div>

      <div className="rounded-lg border border-stone-200 bg-stone-900 p-3 text-white dark:border-stone-800 dark:bg-[#12151B]">
        <div className="flex items-center justify-between text-xs">
          <span className="font-medium text-stone-200 dark:text-stone-300">
            Итого по введённой массе
          </span>
          <span className="inline-flex items-baseline gap-1.5 font-mono font-semibold tabular-nums text-white dark:text-stone-100">
            <span>{Math.round(totals.grams)} г</span>
            <span className="rounded bg-stone-800 px-1.5 py-0.5 text-[11px] font-medium text-emerald-300 dark:bg-[#1E222B] dark:text-emerald-300">
              {(totals.grams / 1000).toFixed(2)} кг
            </span>
          </span>
        </div>
        <div className="mt-2 grid grid-cols-4 gap-1.5 text-center font-mono">
          <div className="rounded-md bg-stone-800 px-1.5 py-1.5 dark:border dark:border-stone-800 dark:bg-[#171A21]">
            <div className="font-sans text-[10px] text-stone-400">Ккал</div>
            <div className="text-sm font-semibold tabular-nums text-white dark:text-stone-100">
              {Math.round(totals.kcal)}
            </div>
          </div>
          <div className="rounded-md bg-stone-800 px-1.5 py-1.5 dark:border dark:border-stone-800 dark:bg-[#171A21]">
            <div className="font-sans text-[10px] text-stone-400">Белки</div>
            <div className="text-sm font-semibold tabular-nums text-stone-100">
              {totals.protein.toFixed(1)}
            </div>
          </div>
          <div className="rounded-md bg-stone-800 px-1.5 py-1.5 dark:border dark:border-stone-800 dark:bg-[#171A21]">
            <div className="font-sans text-[10px] text-stone-400">Жиры</div>
            <div className="text-sm font-semibold tabular-nums text-stone-100">
              {totals.fat.toFixed(1)}
            </div>
          </div>
          <div className="rounded-md bg-stone-800 px-1.5 py-1.5 dark:border dark:border-stone-800 dark:bg-[#171A21]">
            <div className="font-sans text-[10px] text-stone-400">
              Углеводы
            </div>
            <div className="text-sm font-semibold tabular-nums text-stone-100">
              {totals.carbs.toFixed(1)}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
