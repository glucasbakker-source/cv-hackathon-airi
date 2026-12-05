import { useRef, useState } from "react";
import { ImagePlus, Loader2, Sparkles, Upload } from "lucide-react";
import {
  ALLOWED_EXTENSIONS,
  ALLOWED_MIME_TYPES,
  DEMO_SAMPLES,
  MAX_FILE_SIZE_BYTES,
} from "../constants";
import type { DemoSample } from "../types";

interface UploadAndDemosProps {
  activeDemoId: string | null;
  currentFilename: string | null;
  isPredicting: boolean;
  onSelectFile: (file: File) => void;
  onSelectDemo: (demo: DemoSample) => void;
  onValidationError: (message: string) => void;
}

function isSupportedImage(file: File): boolean {
  if (
    ALLOWED_MIME_TYPES.includes(
      file.type as (typeof ALLOWED_MIME_TYPES)[number],
    )
  ) {
    return true;
  }
  const lowerName = file.name.toLowerCase();
  return ALLOWED_EXTENSIONS.some((ext) => lowerName.endsWith(ext));
}

export function UploadAndDemos({
  activeDemoId,
  currentFilename,
  isPredicting,
  onSelectFile,
  onSelectDemo,
  onValidationError,
}: UploadAndDemosProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  const handleFile = (file: File | undefined) => {
    if (!file) return;
    if (!isSupportedImage(file)) {
      onValidationError(
        "Неподдерживаемый формат файла. Выберите изображение JPG, PNG или WebP.",
      );
      return;
    }
    if (file.size > MAX_FILE_SIZE_BYTES) {
      onValidationError("Размер файла превышает лимит 15 МБ.");
      return;
    }
    onSelectFile(file);
  };

  return (
    <section className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4 shadow-sm">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <ImagePlus className="h-4 w-4 text-cyan-400" />
          <h2 className="text-sm font-semibold text-slate-100">
            Фото витрины или порции
          </h2>
        </div>
        {currentFilename && (
          <span className="max-w-xs truncate rounded-md bg-slate-800 px-2 py-0.5 font-mono text-xs text-slate-300">
            {currentFilename}
          </span>
        )}
      </div>

      <div
        role="button"
        tabIndex={0}
        aria-label="Загрузить фото витрины перетаскиванием или выбором файла"
        onClick={() => inputRef.current?.click()}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            inputRef.current?.click();
          }
        }}
        onDragOver={(e) => {
          e.preventDefault();
          setIsDragging(true);
        }}
        onDragLeave={(e) => {
          e.preventDefault();
          setIsDragging(false);
        }}
        onDrop={(e) => {
          e.preventDefault();
          setIsDragging(false);
          handleFile(e.dataTransfer.files?.[0]);
        }}
        className={`group flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed px-4 py-5 text-center transition focus-visible:outline-2 focus-visible:outline-cyan-400 ${
          isDragging
            ? "border-cyan-400 bg-cyan-500/10"
            : "border-slate-700 bg-slate-950/50 hover:border-cyan-500/60 hover:bg-slate-900"
        }`}
      >
        <input
          ref={inputRef}
          type="file"
          accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp"
          className="hidden"
          onChange={(e) => {
            handleFile(e.target.files?.[0]);
            e.target.value = "";
          }}
        />
        <div className="mb-2 flex h-10 w-10 items-center justify-center rounded-full bg-slate-800 text-cyan-400 transition group-hover:scale-105 group-hover:bg-cyan-500/20">
          {isPredicting ? (
            <Loader2 className="h-5 w-5 animate-spin" />
          ) : (
            <Upload className="h-5 w-5" />
          )}
        </div>
        <p className="text-sm font-medium text-slate-200">
          Перетащите фото сюда или{" "}
          <span className="text-cyan-400 underline decoration-cyan-400/50 underline-offset-2">
            выберите файл
          </span>
        </p>
        <p className="mt-1 text-xs text-slate-400">
          JPEG, PNG, WebP · до 15 МБ · классы:{" "}
          <span className="font-mono text-slate-300">
            apple, banana, pear, orange
          </span>
        </p>
      </div>

      <div className="mt-4">
        <div className="mb-2 flex items-center gap-1.5 text-xs font-medium text-slate-400">
          <Sparkles className="h-3.5 w-3.5 text-amber-400" />
          <span>Готовые демо-примеры (1 клик):</span>
        </div>
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 xl:grid-cols-4">
          {DEMO_SAMPLES.map((demo) => {
            const isActive = activeDemoId === demo.id;
            return (
              <button
                key={demo.id}
                type="button"
                disabled={isPredicting}
                onClick={() => onSelectDemo(demo)}
                className={`flex items-center gap-2.5 rounded-xl border p-2 text-left transition focus-visible:outline-2 focus-visible:outline-cyan-400 disabled:cursor-not-allowed disabled:opacity-60 ${
                  isActive
                    ? "border-cyan-400 bg-cyan-500/15 ring-1 ring-cyan-400/40"
                    : "border-slate-800 bg-slate-950/60 hover:border-slate-600 hover:bg-slate-800/70"
                }`}
              >
                <img
                  src={demo.path}
                  alt={demo.title}
                  className="h-11 w-11 shrink-0 rounded-lg border border-slate-700/80 object-cover"
                />
                <div className="min-w-0">
                  <div className="truncate text-xs font-semibold text-slate-100">
                    {demo.title}
                  </div>
                  <div className="truncate text-[11px] text-slate-400">
                    {demo.subtitle}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </section>
  );
}
