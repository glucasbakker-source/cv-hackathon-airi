import { Calculator, Info, RotateCcw } from "lucide-react";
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
    <section className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4 shadow-sm">
      <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Calculator className="h-4 w-4 text-emerald-400" />
          <h2 className="text-sm font-semibold text-slate-100">
            КБЖУ порции
          </h2>
        </div>

        <button
          type="button"
          disabled={!counts}
          onClick={onResetPortionsByCount}
          title="Пересчитать граммовку по числу найденных плодов"
          className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800/80 px-2.5 py-1 text-[11px] font-medium text-slate-200 transition hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-45"
        >
          <RotateCcw className="h-3 w-3" />
          По числу штук
        </button>
      </div>

      <div className="mb-3 rounded-xl border border-slate-800 bg-slate-950/60 px-3 py-2 text-[11px] text-slate-300">
        <div className="flex items-center justify-between gap-2">
          <span className="font-semibold text-emerald-300">
            Источник: {nutritionRef.source}
          </span>
          <span className="text-slate-400">База на 100 г</span>
        </div>
        <p className="mt-1 flex items-start gap-1.5 text-slate-400">
          <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-cyan-400" />
          <span>
            Ориентир без весов: дефолтная масса задаётся по числу найденных штук
            и среднему весу плода — введите точную массу в граммах при наличии весов.
          </span>
        </p>
      </div>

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
              className="rounded-xl border border-slate-800 bg-slate-950/60 p-2.5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-100">
                    <span
                      className="h-2.5 w-2.5 shrink-0 rounded-full"
                      style={{ backgroundColor: meta.stroke }}
                    />
                    <span>{meta.labelRu}</span>
                    {counts && (
                      <span className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] text-slate-300">
                        {detectedCount} шт.
                      </span>
                    )}
                  </div>
                  <div className="mt-0.5 text-[11px] text-slate-400">
                    {ref.kcal} ккал · Б {ref.protein} / Ж {ref.fat} / У {ref.carbs} на 100 г · ~{ref.typical_unit_g} г/шт.
                  </div>
                </div>

                <div className="flex items-center gap-1.5">
                  <label
                    htmlFor={inputId}
                    className="text-[11px] text-slate-400"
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
                    className="w-20 rounded-lg border border-slate-700 bg-slate-900 px-2 py-1 text-right font-mono text-xs tabular-nums text-slate-100 focus:border-cyan-400 focus:outline-none"
                  />
                  <span className="text-xs text-slate-400">г</span>
                </div>
              </div>

              {grams > 0 && (
                <div className="mt-1.5 flex items-center justify-between border-t border-slate-800/70 pt-1.5 font-mono text-[11px] text-slate-300">
                  <span className="font-semibold text-emerald-300">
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

      <div className="mt-3 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3">
        <div className="flex items-center justify-between text-xs">
          <span className="font-semibold text-emerald-200">
            Итого по введённой массе
          </span>
          <span className="font-mono font-semibold text-emerald-100">
            {Math.round(totals.grams)} г
          </span>
        </div>
        <div className="mt-2 grid grid-cols-4 gap-2 text-center font-mono">
          <div className="rounded-lg bg-slate-950/60 px-2 py-1.5">
            <div className="text-[10px] text-slate-400">Ккал</div>
            <div className="text-sm font-bold tabular-nums text-emerald-300">
              {Math.round(totals.kcal)}
            </div>
          </div>
          <div className="rounded-lg bg-slate-950/60 px-2 py-1.5">
            <div className="text-[10px] text-slate-400">Белки</div>
            <div className="text-sm font-bold tabular-nums text-slate-100">
              {totals.protein.toFixed(1)}
            </div>
          </div>
          <div className="rounded-lg bg-slate-950/60 px-2 py-1.5">
            <div className="text-[10px] text-slate-400">Жиры</div>
            <div className="text-sm font-bold tabular-nums text-slate-100">
              {totals.fat.toFixed(1)}
            </div>
          </div>
          <div className="rounded-lg bg-slate-950/60 px-2 py-1.5">
            <div className="text-[10px] text-slate-400">Углеводы</div>
            <div className="text-sm font-bold tabular-nums text-slate-100">
              {totals.carbs.toFixed(1)}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
