import { Activity, ExternalLink, Moon, ScanEye, Sun } from "lucide-react";
import type { HealthResponse } from "../types";

export type ThemeMode = "light" | "dark";

interface HeaderProps {
  health: HealthResponse | null;
  healthLoading: boolean;
  healthError: string | null;
  onRetryHealth: () => void;
  theme: ThemeMode;
  onChangeTheme: (next: ThemeMode) => void;
}

export function Header({
  health,
  healthLoading,
  healthError,
  onRetryHealth,
  theme,
  onChangeTheme,
}: HeaderProps) {
  const isOnline = health?.status?.toLowerCase() === "ok";
  const isMockMode = health?.mode === "mock";

  return (
    <header className="sticky top-0 z-20 border-b border-stone-200 bg-white/95 backdrop-blur-sm dark:border-stone-800 dark:bg-[#171A21]/95">
      <div className="mx-auto flex h-12 max-w-[1440px] items-center justify-between gap-3 px-3.5 sm:px-5">
        <div className="flex min-w-0 items-center gap-2.5">
          <ScanEye className="h-4 w-4 shrink-0 text-stone-900 dark:text-stone-100" />
          <span className="text-sm font-semibold tracking-tight text-stone-900 dark:text-stone-100">
            FruitControl
          </span>
          <span className="hidden h-3.5 w-px bg-stone-200 dark:bg-stone-800 sm:inline-block" />
          <span className="hidden truncate text-xs text-stone-500 dark:text-stone-400 sm:inline">
            Контроль выкладки витрины и КБЖУ
          </span>
        </div>

        <div className="flex items-center gap-2">
          {healthLoading ? (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-stone-200 bg-stone-50 px-2.5 py-1 text-[11px] font-medium text-stone-600 dark:border-stone-800 dark:bg-[#12151B] dark:text-stone-300">
              <Activity className="h-3 w-3 animate-pulse text-stone-500 dark:text-stone-400" />
              Проверка API...
            </span>
          ) : isOnline && health ? (
            <>
              <span
                className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${
                  isMockMode
                    ? "border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/45 dark:text-amber-200"
                    : "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/45 dark:text-emerald-200"
                }`}
              >
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    isMockMode ? "bg-amber-500" : "bg-emerald-600 dark:bg-emerald-400"
                  }`}
                />
                {isMockMode ? "MOCK" : "ONNX"} · {health.model_name}
              </span>
              <span className="hidden items-center gap-1 rounded-md border border-stone-200 bg-stone-50 px-2 py-0.5 font-mono text-[11px] tabular-nums text-stone-600 dark:border-stone-800 dark:bg-[#12151B] dark:text-stone-300 md:inline-flex">
                {health.device.toUpperCase()} · conf{" "}
                {health.default_conf.toFixed(2)}
              </span>
            </>
          ) : (
            <button
              type="button"
              onClick={onRetryHealth}
              title={healthError ?? "Сервер недоступен"}
              className="inline-flex items-center gap-1.5 rounded-full border border-rose-200 bg-rose-50 px-2.5 py-0.5 text-[11px] font-medium text-rose-800 transition hover:bg-rose-100 dark:border-rose-900/60 dark:bg-rose-950/50 dark:text-rose-200 dark:hover:bg-rose-950/80"
            >
              <span className="h-1.5 w-1.5 rounded-full bg-rose-600 dark:bg-rose-400" />
              API недоступен · Повторить
            </button>
          )}

          <div
            role="group"
            aria-label="Тема оформления"
            className="inline-flex h-7 items-center rounded-lg border border-stone-200 bg-stone-100/80 p-0.5 dark:border-stone-800 dark:bg-[#12151B]"
          >
            <button
              type="button"
              aria-pressed={theme === "light"}
              aria-label="Светлая тема"
              title="Светлая тема"
              onClick={() => onChangeTheme("light")}
              className={`inline-flex h-full items-center gap-1 rounded-md px-2 text-[11px] transition focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-stone-900 dark:focus-visible:outline-stone-200 ${
                theme === "light"
                  ? "border border-stone-300 bg-white font-medium text-stone-900"
                  : "border border-transparent text-stone-500 hover:text-stone-900 dark:text-stone-400 dark:hover:text-stone-200"
              }`}
            >
              <Sun className="h-3 w-3" />
              <span className="hidden sm:inline">Светлая</span>
            </button>
            <button
              type="button"
              aria-pressed={theme === "dark"}
              aria-label="Тёмная тема"
              title="Тёмная тема"
              onClick={() => onChangeTheme("dark")}
              className={`inline-flex h-full items-center gap-1 rounded-md px-2 text-[11px] transition focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-stone-900 dark:focus-visible:outline-stone-200 ${
                theme === "dark"
                  ? "border border-stone-300 bg-white font-medium text-stone-900 dark:border-stone-700 dark:bg-[#222733] dark:text-stone-100"
                  : "border border-transparent text-stone-500 hover:text-stone-900 dark:text-stone-400 dark:hover:text-stone-200"
              }`}
            >
              <Moon className="h-3 w-3" />
              <span className="hidden sm:inline">Тёмная</span>
            </button>
          </div>

          <a
            href="/docs"
            target="_blank"
            rel="noreferrer"
            className="inline-flex h-7 items-center gap-1 rounded-md border border-stone-200 bg-white px-2.5 text-[11px] font-medium text-stone-600 transition hover:border-stone-300 hover:bg-stone-50 hover:text-stone-900 dark:border-stone-800 dark:bg-[#12151B] dark:text-stone-300 dark:hover:border-stone-700 dark:hover:bg-[#1E222B] dark:hover:text-stone-100"
          >
            API Docs
            <ExternalLink className="h-3 w-3" />
          </a>
        </div>
      </div>
    </header>
  );
}
