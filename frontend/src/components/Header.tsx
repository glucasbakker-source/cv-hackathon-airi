import {
  Activity,
  Cpu,
  ExternalLink,
  History,
  ScanEye,
  ShieldCheck,
} from "lucide-react";
import type { HealthResponse } from "../types";

export type AppTab = "inspector" | "history";

interface HeaderProps {
  health: HealthResponse | null;
  healthLoading: boolean;
  healthError: string | null;
  onRetryHealth: () => void;
  activeTab: AppTab;
  onSelectTab: (tab: AppTab) => void;
  historyCount: number;
}

export function Header({
  health,
  healthLoading,
  healthError,
  onRetryHealth,
  activeTab,
  onSelectTab,
  historyCount,
}: HeaderProps) {
  const isOnline = health?.status?.toLowerCase() === "ok";
  const isMockMode = health?.mode === "mock";

  return (
    <header className="sticky top-0 z-20 border-b border-slate-800/90 bg-slate-900/90 backdrop-blur-md">
      <div className="mx-auto max-w-7xl px-4 pt-3 sm:px-6">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-cyan-500/15 text-cyan-400 ring-1 ring-cyan-500/30">
              <ScanEye className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-base font-semibold tracking-tight text-slate-100 sm:text-lg">
                FruitControl CV
              </h1>
              <p className="text-xs text-slate-400">
                Контроль выкладки витрины столовой · подсчёт и КБЖУ
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {healthLoading ? (
              <span className="inline-flex items-center gap-2 rounded-full border border-slate-700 bg-slate-800/80 px-3 py-1 text-xs text-slate-300">
                <Activity className="h-3.5 w-3.5 animate-pulse text-cyan-400" />
                Проверка API...
              </span>
            ) : isOnline && health ? (
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium ${
                    isMockMode
                      ? "border-amber-500/40 bg-amber-500/10 text-amber-200"
                      : "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
                  }`}
                >
                  <span
                    className={`h-2 w-2 rounded-full ${
                      isMockMode ? "bg-amber-400" : "bg-emerald-400"
                    }`}
                  />
                  {isMockMode ? "API онлайн · MOCK" : "API онлайн · ONNX"} ·{" "}
                  {health.model_name}
                </span>
                <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-700 bg-slate-800/80 px-2.5 py-1 text-xs text-slate-300">
                  <Cpu className="h-3.5 w-3.5 text-slate-400" />
                  {health.device.toUpperCase()} · conf:{" "}
                  <span className="font-mono text-slate-100">
                    {health.default_conf.toFixed(2)}
                  </span>
                </span>
              </div>
            ) : (
              <button
                type="button"
                onClick={onRetryHealth}
                title={healthError ?? "Сервер недоступен"}
                className="inline-flex items-center gap-1.5 rounded-full border border-rose-500/40 bg-rose-500/10 px-3 py-1 text-xs font-medium text-rose-300 transition hover:bg-rose-500/20"
              >
                <span className="h-2 w-2 rounded-full bg-rose-400" />
                API недоступен · Повторить
              </button>
            )}

            <a
              href="/docs"
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800/60 px-2.5 py-1 text-xs font-medium text-slate-300 transition hover:border-slate-600 hover:bg-slate-800 hover:text-white"
            >
              Swagger /docs
              <ExternalLink className="h-3 w-3" />
            </a>
          </div>
        </div>

        <div
          role="tablist"
          aria-label="Разделы системы"
          className="flex items-center gap-2 overflow-x-auto border-t border-slate-800/70 pt-1"
        >
          <button
            type="button"
            role="tab"
            id="tab-inspector"
            aria-selected={activeTab === "inspector"}
            onClick={() => onSelectTab("inspector")}
            className={`relative inline-flex shrink-0 items-center gap-2 px-3 py-2.5 text-xs font-semibold transition focus-visible:outline-2 focus-visible:outline-cyan-400 sm:text-sm ${
              activeTab === "inspector"
                ? "border-b-2 border-cyan-400 text-cyan-300"
                : "border-b-2 border-transparent text-slate-400 hover:text-slate-200"
            }`}
          >
            <ShieldCheck className="h-4 w-4" />
            <span>Контроль витрины</span>
          </button>

          <button
            type="button"
            role="tab"
            id="tab-history"
            aria-selected={activeTab === "history"}
            onClick={() => onSelectTab("history")}
            className={`relative inline-flex shrink-0 items-center gap-2 px-3 py-2.5 text-xs font-semibold transition focus-visible:outline-2 focus-visible:outline-cyan-400 sm:text-sm ${
              activeTab === "history"
                ? "border-b-2 border-cyan-400 text-cyan-300"
                : "border-b-2 border-transparent text-slate-400 hover:text-slate-200"
            }`}
          >
            <History className="h-4 w-4" />
            <span>История проверок</span>
            <span className="rounded-full bg-slate-800 px-2 py-0.5 font-mono text-[11px] tabular-nums text-slate-200">
              {historyCount}
            </span>
          </button>
        </div>
      </div>
    </header>
  );
}
