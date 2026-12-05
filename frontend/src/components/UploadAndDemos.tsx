import { useRef, useState } from "react";
import { Camera, Loader2, Upload } from "lucide-react";
import {
  ALLOWED_EXTENSIONS,
  ALLOWED_MIME_TYPES,
  DEMO_SAMPLES,
  MAX_FILE_SIZE_BYTES,
} from "../constants";
import type { DemoSample } from "../types";

interface UploadAndDemosProps {
  activeDemoId: string | null;
  isPredicting: boolean;
  onSelectFile: (file: File) => void;
  onSelectDemo: (demo: DemoSample) => void;
  onOpenCamera: () => void;
  onValidationError: (message: string) => void;
}

const EXT_BY_MIME: Record<string, string> = {
  "image/jpeg": ".jpg",
  "image/png": ".png",
  "image/webp": ".webp",
};

const MIME_BY_EXT: Record<string, string> = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
};

function inferImageMime(name: string): string {
  const lower = name.toLowerCase();
  for (const [ext, mime] of Object.entries(MIME_BY_EXT)) {
    if (lower.endsWith(ext)) return mime;
  }
  return "";
}

function normalizeClipboardImageFile(file: File): File {
  const type = file.type || inferImageMime(file.name);
  const ext = EXT_BY_MIME[type] ?? ".png";
  const lowerName = file.name.trim().toLowerCase();
  const isGenericName =
    lowerName === "" ||
    lowerName === "blob" ||
    lowerName === "image.png" ||
    lowerName === "image.jpg" ||
    lowerName === "image.jpeg" ||
    lowerName === "image.webp";

  if (!isGenericName && type === file.type) {
    return file;
  }

  const now = new Date();
  const stamp = [now.getHours(), now.getMinutes(), now.getSeconds()]
    .map((part) => String(part).padStart(2, "0"))
    .join("");
  const name = isGenericName ? `clipboard-${stamp}${ext}` : file.name;
  return new File([file], name, {
    type,
    lastModified: file.lastModified || Date.now(),
  });
}

export function extractClipboardImageFile(
  data: DataTransfer | null,
): File | null {
  if (!data) return null;

  let fallbackImage: File | null = null;
  if (data.items) {
    for (const item of Array.from(data.items)) {
      if (item.kind !== "file") continue;
      const file = item.getAsFile();
      if (!file) continue;
      const mime = file.type || item.type || inferImageMime(file.name);
      if (
        ALLOWED_MIME_TYPES.includes(
          mime as (typeof ALLOWED_MIME_TYPES)[number],
        )
      ) {
        return normalizeClipboardImageFile(
          file.type ? file : new File([file], file.name, { type: mime }),
        );
      }
      if (!fallbackImage && mime.startsWith("image/")) {
        fallbackImage = file;
      }
    }
  }

  if (data.files) {
    for (const file of Array.from(data.files)) {
      const mime = file.type || inferImageMime(file.name);
      if (
        ALLOWED_MIME_TYPES.includes(
          mime as (typeof ALLOWED_MIME_TYPES)[number],
        )
      ) {
        return normalizeClipboardImageFile(
          file.type ? file : new File([file], file.name, { type: mime }),
        );
      }
      if (!fallbackImage && mime.startsWith("image/")) {
        fallbackImage = file;
      }
    }
  }

  return fallbackImage;
}

export function isSupportedImage(file: File): boolean {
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

export function validateImageFile(file: File): string | null {
  if (!isSupportedImage(file)) {
    return "Неподдерживаемый формат файла. Выберите изображение JPG, PNG или WebP.";
  }
  if (file.size > MAX_FILE_SIZE_BYTES) {
    return "Размер файла превышает лимит 15 МБ.";
  }
  return null;
}

export function UploadAndDemos({
  activeDemoId,
  isPredicting,
  onSelectFile,
  onSelectDemo,
  onOpenCamera,
  onValidationError,
}: UploadAndDemosProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  const handleFile = (file: File | undefined) => {
    if (!file) return;
    const error = validateImageFile(file);
    if (error) {
      onValidationError(error);
      return;
    }
    onSelectFile(file);
  };

  return (
    <div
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
      className={`flex flex-wrap items-center gap-2 px-3 py-2.5 transition ${
        isDragging
          ? "bg-stone-100 dark:bg-stone-800/60"
          : "bg-white dark:bg-[#171A21]"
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

      <button
        type="button"
        disabled={isPredicting}
        onClick={() => inputRef.current?.click()}
        title="Загрузить файл или вставить изображение из буфера обмена (Ctrl+V)"
        className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg bg-stone-900 px-3 text-xs font-medium text-white transition hover:bg-stone-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-stone-900 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-stone-100 dark:text-stone-950 dark:hover:bg-white dark:focus-visible:outline-stone-200"
      >
        {isPredicting ? (
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
        ) : (
          <Upload className="h-3.5 w-3.5" />
        )}
        Загрузить фото
      </button>

      <button
        type="button"
        disabled={isPredicting}
        onClick={onOpenCamera}
        className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-stone-200 bg-white px-2.5 text-xs font-medium text-stone-700 transition hover:border-stone-300 hover:bg-stone-50 hover:text-stone-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-stone-900 disabled:cursor-not-allowed disabled:opacity-50 dark:border-stone-800 dark:bg-[#12151B] dark:text-stone-200 dark:hover:border-stone-700 dark:hover:bg-[#1E222B] dark:hover:text-stone-100 dark:focus-visible:outline-stone-200"
      >
        <Camera className="h-3.5 w-3.5 text-stone-600 dark:text-stone-400" />
        Снимок с камеры
      </button>

      <span className="hidden h-5 w-px bg-stone-200 dark:bg-stone-800 sm:inline-block" />

      <div className="flex flex-wrap items-center gap-1.5">
        {DEMO_SAMPLES.map((demo) => {
          const isActive = activeDemoId === demo.id;
          return (
            <button
              key={demo.id}
              type="button"
              disabled={isPredicting}
              onClick={() => onSelectDemo(demo)}
              title={demo.subtitle}
              className={`inline-flex h-8 items-center gap-1.5 rounded-lg border px-2 text-xs font-medium transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-stone-900 disabled:cursor-not-allowed disabled:opacity-50 dark:focus-visible:outline-stone-200 ${
                isActive
                  ? "border-stone-900 bg-stone-900 text-white dark:border-stone-200 dark:bg-stone-100 dark:text-stone-950"
                  : "border-stone-200 bg-stone-50/70 text-stone-700 hover:border-stone-300 hover:bg-stone-100 hover:text-stone-900 dark:border-stone-800 dark:bg-[#12151B] dark:text-stone-300 dark:hover:border-stone-700 dark:hover:bg-[#1E222B] dark:hover:text-stone-100"
              }`}
            >
              <img
                src={demo.path}
                alt=""
                className="h-5 w-5 shrink-0 rounded object-cover"
              />
              <span className="whitespace-nowrap">{demo.title}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
