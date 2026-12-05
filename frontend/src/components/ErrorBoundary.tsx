import { Component, type ErrorInfo, type ReactNode } from "react";
import { AlertTriangle, RotateCcw } from "lucide-react";

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<
  ErrorBoundaryProps,
  ErrorBoundaryState
> {
  state: ErrorBoundaryState = {
    hasError: false,
    message: "",
  };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error.message || "Непредвиденная ошибка интерфейса",
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error("UI ErrorBoundary caught:", error, info);
  }

  render(): ReactNode {
    if (this.state.hasError) {
      return (
        <div className="flex min-h-screen items-center justify-center bg-[#F7F7F5] p-6 text-stone-900 dark:bg-[#0F1115] dark:text-stone-100">
          <div className="w-full max-w-md rounded-xl border border-stone-200 bg-white p-6 dark:border-stone-800 dark:bg-[#171A21]">
            <div className="mb-3 flex items-center gap-2.5 text-rose-700 dark:text-rose-400">
              <AlertTriangle className="h-5 w-5 shrink-0" />
              <h1 className="text-base font-semibold">
                Произошла ошибка отображения
              </h1>
            </div>
            <p className="text-sm text-stone-600 dark:text-stone-300">
              {this.state.message}
            </p>
            <button
              type="button"
              onClick={() => {
                this.setState({ hasError: false, message: "" });
                window.location.reload();
              }}
              className="mt-4 inline-flex items-center gap-2 rounded-lg bg-stone-900 px-4 py-2 text-xs font-medium text-white transition hover:bg-stone-800 dark:bg-stone-100 dark:text-stone-950 dark:hover:bg-white"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Сбросить и перезагрузить
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
