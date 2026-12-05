import { FRUIT_CLASSES, FRUIT_META } from "../constants";
import type {
  ClassCounts,
  Detection,
  FruitClass,
  NutritionReference,
  PortionGrams,
  PredictResponse,
} from "../types";

export interface NutritionTotals {
  grams: number;
  kcal: number;
  protein: number;
  fat: number;
  carbs: number;
}

function getBaseName(filename: string): string {
  const cleaned = filename
    .replace(/\.[^/.]+$/, "")
    .replace(/[^a-zA-Z0-9_-]+/g, "_");
  return cleaned || "scene";
}

function triggerDownload(blob: Blob, downloadName: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = downloadName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

function escapeCsvCell(value: string | number): string {
  const str = String(value);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function computeDefaultPortionGrams(
  counts: ClassCounts,
  nutritionRef: NutritionReference,
): PortionGrams {
  const result = {} as PortionGrams;
  for (const cls of FRUIT_CLASSES) {
    const count = counts[cls] ?? 0;
    const unitGrams = nutritionRef.per_100g[cls]?.typical_unit_g ?? 0;
    result[cls] = Math.round(count * unitGrams);
  }
  return result;
}

export function computeClassNutrition(
  cls: FruitClass,
  grams: number,
  nutritionRef: NutritionReference,
): NutritionTotals {
  const safeGrams = Number.isFinite(grams) && grams > 0 ? grams : 0;
  const factor = safeGrams / 100;
  const ref = nutritionRef.per_100g[cls];
  return {
    grams: safeGrams,
    kcal: ref.kcal * factor,
    protein: ref.protein * factor,
    fat: ref.fat * factor,
    carbs: ref.carbs * factor,
  };
}

export function computeNutritionTotals(
  portionGrams: PortionGrams,
  nutritionRef: NutritionReference,
): NutritionTotals {
  return FRUIT_CLASSES.reduce<NutritionTotals>(
    (acc, cls) => {
      const row = computeClassNutrition(cls, portionGrams[cls] ?? 0, nutritionRef);
      return {
        grams: acc.grams + row.grams,
        kcal: acc.kcal + row.kcal,
        protein: acc.protein + row.protein,
        fat: acc.fat + row.fat,
        carbs: acc.carbs + row.carbs,
      };
    },
    { grams: 0, kcal: 0, protein: 0, fat: 0, carbs: 0 },
  );
}

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () =>
      reject(new Error("Не удалось загрузить изображение для экспорта PNG"));
    img.src = src;
  });
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

let labelMeasureCtx: CanvasRenderingContext2D | null = null;

export function measureLabelWidth(text: string, fontSize: number): number {
  if (typeof document !== "undefined") {
    if (!labelMeasureCtx) {
      labelMeasureCtx = document.createElement("canvas").getContext("2d");
    }
    if (labelMeasureCtx) {
      labelMeasureCtx.font = `600 ${fontSize}px ui-sans-serif, system-ui, -apple-system, sans-serif`;
      return labelMeasureCtx.measureText(text).width;
    }
  }
  return text.length * fontSize * 0.6;
}

export async function downloadAnnotatedPng(
  imageSrc: string,
  detections: Detection[],
  imageWidth: number,
  imageHeight: number,
  filename: string,
): Promise<void> {
  const img = await loadImageElement(imageSrc);
  const width = imageWidth > 0 ? imageWidth : img.naturalWidth;
  const height = imageHeight > 0 ? imageHeight : img.naturalHeight;

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("Браузер не поддерживает 2D Canvas для экспорта PNG");
  }

  ctx.drawImage(img, 0, 0, width, height);

  const baseScale = Math.max(1, Math.min(width, height) / 640);
  const lineWidth = Math.max(2, 2.25 * baseScale);
  const fontSize = Math.round(13 * baseScale);
  const labelHeight = Math.round(21 * baseScale);
  const padX = Math.round(6 * baseScale);

  ctx.font = `600 ${fontSize}px ui-sans-serif, system-ui, -apple-system, sans-serif`;
  ctx.textBaseline = "middle";

  for (const det of detections) {
    const [rawX1, rawY1, rawX2, rawY2] = det.bbox_xyxy;
    const x1 = Math.max(0, Math.min(rawX1, rawX2));
    const y1 = Math.max(0, Math.min(rawY1, rawY2));
    const x2 = Math.min(width, Math.max(rawX1, rawX2));
    const y2 = Math.min(height, Math.max(rawY1, rawY2));
    const boxW = Math.max(1, x2 - x1);
    const boxH = Math.max(1, y2 - y1);

    const meta = FRUIT_META[det.class_name] ?? FRUIT_META.apple;
    const labelText = `${meta.labelRu} ${(det.confidence * 100).toFixed(0)}%`;
    const textWidth = ctx.measureText(labelText).width;
    const pillW = Math.max(48 * baseScale, textWidth + padX * 2);
    const touchesTop = y1 < labelHeight + 3 * baseScale;
    const pillX = touchesTop
      ? Math.max(0, Math.min(x1 + 3 * baseScale, width - pillW))
      : Math.max(0, Math.min(x1, width - pillW));
    const pillY = touchesTop
      ? Math.min(height - labelHeight, y1 + 3 * baseScale)
      : y1 - labelHeight - 2 * baseScale;

    ctx.lineWidth = lineWidth;
    ctx.strokeStyle = meta.stroke;
    drawRoundedRect(ctx, x1, y1, boxW, boxH, 3 * baseScale);
    ctx.stroke();

    ctx.fillStyle = meta.labelBg;
    drawRoundedRect(ctx, pillX, pillY, pillW, labelHeight, 3 * baseScale);
    ctx.fill();

    ctx.fillStyle = meta.text;
    ctx.fillText(labelText, pillX + padX, pillY + labelHeight / 2);
  }

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((out) => {
      if (out) {
        resolve(out);
      } else {
        reject(new Error("Не удалось сформировать PNG-файл"));
      }
    }, "image/png");
  });

  triggerDownload(blob, `annotated_${getBaseName(filename)}.png`);
}

export function downloadJsonReport(
  scene: Pick<
    PredictResponse,
    | "image_width"
    | "image_height"
    | "conf_used"
    | "latency_ms"
    | "total_objects"
    | "counts"
    | "detections"
    | "warnings"
  >,
  portionGrams: PortionGrams,
  nutritionRef: NutritionReference,
  filename: string,
): void {
  const nutritionTotals = computeNutritionTotals(portionGrams, nutritionRef);
  const report = {
    filename,
    exported_at: new Date().toISOString(),
    image_width: scene.image_width,
    image_height: scene.image_height,
    conf_used: scene.conf_used,
    latency_ms: scene.latency_ms,
    total_objects: scene.total_objects,
    counts: scene.counts,
    detections: scene.detections,
    portion_grams: portionGrams,
    nutrition_source: nutritionRef.source,
    nutrition_totals: {
      grams: Math.round(nutritionTotals.grams),
      kcal: Number(nutritionTotals.kcal.toFixed(1)),
      protein: Number(nutritionTotals.protein.toFixed(1)),
      fat: Number(nutritionTotals.fat.toFixed(1)),
      carbs: Number(nutritionTotals.carbs.toFixed(1)),
    },
    warnings: scene.warnings,
  };

  const blob = new Blob([JSON.stringify(report, null, 2)], {
    type: "application/json;charset=utf-8",
  });
  triggerDownload(blob, `report_${getBaseName(filename)}.json`);
}

export function downloadCsvReport(
  scene: Pick<
    PredictResponse,
    | "image_width"
    | "image_height"
    | "conf_used"
    | "latency_ms"
    | "counts"
    | "detections"
  >,
  portionGrams: PortionGrams,
  filename: string,
): void {
  const header = [
    "index",
    "class_id",
    "class_name",
    "confidence",
    "confidence_pct",
    "x1",
    "y1",
    "x2",
    "y2",
    "image_width",
    "image_height",
    "conf_used",
    "latency_ms",
    "class_portion_grams",
    "filename",
  ];

  const rows =
    scene.detections.length > 0
      ? scene.detections.map((det, idx) => [
          idx + 1,
          det.class_id,
          det.class_name,
          det.confidence.toFixed(4),
          `${(det.confidence * 100).toFixed(1)}%`,
          det.bbox_xyxy[0].toFixed(1),
          det.bbox_xyxy[1].toFixed(1),
          det.bbox_xyxy[2].toFixed(1),
          det.bbox_xyxy[3].toFixed(1),
          scene.image_width,
          scene.image_height,
          scene.conf_used.toFixed(2),
          scene.latency_ms.toFixed(1),
          portionGrams[det.class_name] ?? 0,
          filename,
        ])
      : [
          [
            0,
            "",
            "empty",
            "",
            "",
            "",
            "",
            "",
            "",
            scene.image_width,
            scene.image_height,
            scene.conf_used.toFixed(2),
            scene.latency_ms.toFixed(1),
            0,
            filename,
          ],
        ];

  const csvLines = [header, ...rows]
    .map((row) => row.map(escapeCsvCell).join(","))
    .join("\r\n");

  const blob = new Blob(["\uFEFF" + csvLines], {
    type: "text/csv;charset=utf-8",
  });
  triggerDownload(blob, `report_${getBaseName(filename)}.csv`);
}
