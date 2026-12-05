import type {
  HealthResponse,
  HistoryFullRecord,
  HistorySummaryItem,
  ModelInfoResponse,
  PredictResponse,
  SceneSavePayload,
} from "./types";

export class ApiError extends Error {
  status?: number;

  constructor(message: string, status?: number) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

async function extractErrorMessage(response: Response): Promise<string> {
  const fallback = `Ошибка сервера (${response.status})`;
  try {
    const contentType = response.headers.get("content-type") ?? "";
    if (contentType.includes("application/json")) {
      const payload = (await response.json()) as {
        detail?: string | Array<{ msg?: string; loc?: Array<string | number> }>;
        message?: string;
      };
      if (typeof payload.detail === "string" && payload.detail.trim()) {
        return payload.detail;
      }
      if (Array.isArray(payload.detail) && payload.detail.length > 0) {
        return payload.detail
          .map((item) => item.msg ?? "Некорректный параметр")
          .join("; ");
      }
      if (typeof payload.message === "string" && payload.message.trim()) {
        return payload.message;
      }
    } else {
      const text = (await response.text()).trim();
      if (text) {
        return text.slice(0, 240);
      }
    }
  } catch {
    // Ignore body parse errors and return status-based fallback below.
  }

  if (response.status === 400) {
    return "Файл повреждён или формат изображения не поддерживается (нужен JPG, PNG или WebP до 15 МБ).";
  }
  if (response.status === 404) {
    return "Запрашиваемая запись не найдена.";
  }
  if (response.status === 422) {
    return "Проверьте параметры запроса (порог conf должен быть от 0.05 до 0.95).";
  }
  return fallback;
}

export async function fetchHealth(
  signal?: AbortSignal,
): Promise<HealthResponse> {
  const response = await fetch("/api/health", {
    method: "GET",
    signal,
    headers: { Accept: "application/json" },
  });
  if (!response.ok) {
    throw new ApiError(await extractErrorMessage(response), response.status);
  }
  return (await response.json()) as HealthResponse;
}

export async function fetchModelInfo(
  signal?: AbortSignal,
): Promise<ModelInfoResponse> {
  const response = await fetch("/api/model-info", {
    method: "GET",
    signal,
    headers: { Accept: "application/json" },
  });
  if (!response.ok) {
    throw new ApiError(await extractErrorMessage(response), response.status);
  }
  return (await response.json()) as ModelInfoResponse;
}

export async function predictImage(
  file: File,
  conf: number,
  signal?: AbortSignal,
): Promise<PredictResponse> {
  const clampedConf = Math.min(0.95, Math.max(0.05, conf));
  const formData = new FormData();
  formData.append("file", file);

  const response = await fetch(
    `/api/predict?conf=${encodeURIComponent(clampedConf.toFixed(2))}`,
    {
      method: "POST",
      body: formData,
      signal,
    },
  );
  if (!response.ok) {
    throw new ApiError(await extractErrorMessage(response), response.status);
  }
  return (await response.json()) as PredictResponse;
}

export async function saveSceneToHistory(
  file: File,
  payload: SceneSavePayload,
): Promise<HistorySummaryItem> {
  const formData = new FormData();
  formData.append("file", file);
  formData.append("payload", JSON.stringify(payload));

  const response = await fetch("/api/history", {
    method: "POST",
    body: formData,
  });
  if (!response.ok) {
    throw new ApiError(await extractErrorMessage(response), response.status);
  }
  return (await response.json()) as HistorySummaryItem;
}

export async function fetchHistoryList(
  signal?: AbortSignal,
): Promise<HistorySummaryItem[]> {
  const response = await fetch("/api/history", {
    method: "GET",
    signal,
    headers: { Accept: "application/json" },
  });
  if (!response.ok) {
    throw new ApiError(await extractErrorMessage(response), response.status);
  }
  const data = (await response.json()) as { items?: HistorySummaryItem[] };
  return Array.isArray(data.items) ? data.items : [];
}

export async function fetchHistoryScene(
  recordId: number,
  signal?: AbortSignal,
): Promise<HistoryFullRecord> {
  const response = await fetch(`/api/history/${recordId}`, {
    method: "GET",
    signal,
    headers: { Accept: "application/json" },
  });
  if (!response.ok) {
    throw new ApiError(await extractErrorMessage(response), response.status);
  }
  return (await response.json()) as HistoryFullRecord;
}

export async function deleteHistoryScene(
  recordId: number,
): Promise<{ deleted: boolean; id: number }> {
  const response = await fetch(`/api/history/${recordId}`, {
    method: "DELETE",
    headers: { Accept: "application/json" },
  });
  if (!response.ok) {
    throw new ApiError(await extractErrorMessage(response), response.status);
  }
  return (await response.json()) as { deleted: boolean; id: number };
}

export async function exportHistoryRecords(
  format: "csv" | "json",
  ids?: number[],
): Promise<void> {
  const params = new URLSearchParams({ format });
  if (ids && ids.length > 0) {
    params.set("ids", ids.join(","));
  }
  const response = await fetch(`/api/history/export?${params.toString()}`, {
    method: "GET",
  });
  if (!response.ok) {
    throw new ApiError(await extractErrorMessage(response), response.status);
  }
  const blob = await response.blob();
  const suffix = ids && ids.length > 0 ? "_selected" : "";
  const downloadName = `fruit_history${suffix}.${format}`;
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = downloadName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export async function fetchUrlAsFile(
  url: string,
  filename: string,
): Promise<File> {
  const response = await fetch(url);
  if (!response.ok) {
    throw new ApiError(
      `Не удалось загрузить изображение (${response.status})`,
      response.status,
    );
  }
  const blob = await response.blob();
  return new File([blob], filename, {
    type: blob.type || "image/jpeg",
  });
}
