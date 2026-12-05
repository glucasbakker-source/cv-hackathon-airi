import { type CSSProperties, useId } from "react";
import { RefreshCw } from "lucide-react";
import { CONF_PRESETS, CONF_STEP, MAX_CONF, MIN_CONF } from "../constants";

interface ThresholdControlsProps {
  conf: number;
  hasImage: boolean;
  isPredicting: boolean;
  onChangeConf: (nextConf: number, immediate: boolean) => void;
  onRerun: () => void;
}

export function ThresholdControls({
  conf,
  hasImage,
  isPredicting,
  onChangeConf,
  onRerun,
}: ThresholdControlsProps) {
  const sliderId = useId();
  const sliderStyle = {
    "--control-value": conf,
    "--attr-min": MIN_CONF,
    "--attr-max": MAX_CONF,
  } as CSSProperties;

  return (
    <div className="flex flex-wrap items-center gap-2.5 bg-white px-3 py-2 dark:bg-[#171A21]">
      <div className="flex items-center gap-2">
        <label
          htmlFor={sliderId}
          className="whitespace-nowrap text-xs font-medium text-stone-600 dark:text-stone-400"
        >
          Порог{" "}
          <code className="font-mono text-stone-800 dark:text-stone-200">
            conf
          </code>
        </label>
        <span className="rounded-md border border-stone-200 bg-stone-50 px-2 py-0.5 font-mono text-xs font-semibold tabular-nums text-stone-900 dark:border-stone-800 dark:bg-[#12151B] dark:text-stone-100">
          {conf.toFixed(2)}
        </span>
      </div>

      <div className="flex min-w-[120px] flex-1 items-center">
        <input
          id={sliderId}
          type="range"
          min={MIN_CONF}
          max={MAX_CONF}
          step={CONF_STEP}
          value={conf}
          aria-valuetext={`${conf.toFixed(2)} (${Math.round(conf * 100)}%)`}
          style={sliderStyle}
          onChange={(e) => onChangeConf(Number(e.target.value), false)}
          className="conf-slider"
        />
      </div>

      <div
        role="group"
        aria-label="Пресеты порога уверенности"
        className="inline-flex items-center rounded-lg border border-stone-200 bg-stone-50 p-0.5 dark:border-stone-800 dark:bg-[#12151B]"
      >
        {CONF_PRESETS.map((preset) => {
          const isSelected = Math.abs(conf - preset.value) < 0.005;
          return (
            <button
              key={preset.label}
              type="button"
              onClick={() => onChangeConf(preset.value, true)}
              title={preset.hint}
              className={`rounded-md px-2 py-1 text-[11px] tabular-nums transition ${
                isSelected
                  ? "border border-stone-300 bg-white font-semibold text-stone-900 dark:border-stone-700 dark:bg-[#222733] dark:text-stone-100"
                  : "border border-transparent font-medium text-stone-600 hover:text-stone-900 dark:text-stone-400 dark:hover:text-stone-200"
              }`}
            >
              {preset.label}
            </button>
          );
        })}
      </div>

      <button
        type="button"
        disabled={!hasImage || isPredicting}
        onClick={onRerun}
        title="Повторно запустить детекцию с текущим порогом"
        className="inline-flex h-7 items-center gap-1 rounded-md border border-stone-200 bg-white px-2.5 text-[11px] font-medium text-stone-700 transition hover:border-stone-300 hover:bg-stone-50 hover:text-stone-900 disabled:cursor-not-allowed disabled:opacity-45 dark:border-stone-800 dark:bg-[#12151B] dark:text-stone-200 dark:hover:border-stone-700 dark:hover:bg-[#1E222B]"
      >
        <RefreshCw
          className={`h-3 w-3 ${isPredicting ? "animate-spin" : ""}`}
        />
        Повторить
      </button>
    </div>
  );
}
