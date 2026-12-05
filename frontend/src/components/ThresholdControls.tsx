import { useId } from "react";
import { RefreshCw, SlidersHorizontal } from "lucide-react";
import { CONF_PRESETS, CONF_STEP, MAX_CONF, MIN_CONF } from "../constants";

interface ThresholdControlsProps {
  conf: number;
  defaultConf: number;
  hasImage: boolean;
  isPredicting: boolean;
  onChangeConf: (nextConf: number, immediate: boolean) => void;
  onRerun: () => void;
}

export function ThresholdControls({
  conf,
  defaultConf,
  hasImage,
  isPredicting,
  onChangeConf,
  onRerun,
}: ThresholdControlsProps) {
  const sliderId = useId();

  return (
    <section className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <SlidersHorizontal className="h-4 w-4 text-cyan-400" />
          <label
            htmlFor={sliderId}
            className="text-sm font-semibold text-slate-100"
          >
            Порог уверенности <code className="text-cyan-300">conf</code>
          </label>
        </div>

        <div className="flex items-center gap-2.5">
          <span className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1 font-mono text-sm font-semibold tabular-nums text-cyan-300">
            {conf.toFixed(2)} ({Math.round(conf * 100)}%)
          </span>
          <button
            type="button"
            disabled={!hasImage || isPredicting}
            onClick={onRerun}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 transition hover:border-slate-600 hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-45"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${isPredicting ? "animate-spin" : ""}`}
            />
            Повторить
          </button>
        </div>
      </div>

      <div className="mt-3">
        <input
          id={sliderId}
          type="range"
          min={MIN_CONF}
          max={MAX_CONF}
          step={CONF_STEP}
          value={conf}
          onChange={(e) => onChangeConf(Number(e.target.value), false)}
          className="h-2 w-full cursor-pointer rounded-lg bg-slate-800 accent-cyan-400 focus-visible:outline-2 focus-visible:outline-cyan-400"
        />
        <div className="mt-1 flex justify-between font-mono text-[11px] text-slate-500">
          <span>0.05</span>
          <span>{defaultConf.toFixed(2)} (сервер)</span>
          <span>0.55</span>
          <span>0.95</span>
        </div>
      </div>

      <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-3">
        {CONF_PRESETS.map((preset) => {
          const isSelected = Math.abs(conf - preset.value) < 0.005;
          return (
            <button
              key={preset.label}
              type="button"
              onClick={() => onChangeConf(preset.value, true)}
              title={preset.hint}
              className={`rounded-xl border px-3 py-2 text-left transition focus-visible:outline-2 focus-visible:outline-cyan-400 ${
                isSelected
                  ? "border-cyan-400 bg-cyan-500/15 text-cyan-200 ring-1 ring-cyan-400/40"
                  : "border-slate-800 bg-slate-950/60 text-slate-300 hover:border-slate-600 hover:bg-slate-800/70"
              }`}
            >
              <div className="text-xs font-semibold">{preset.label}</div>
              <div className="mt-0.5 text-[11px] text-slate-400">
                {preset.hint}
              </div>
            </button>
          );
        })}
      </div>
    </section>
  );
}
