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

const LABEL_FONT_FAMILY =
  "ui-sans-serif, system-ui, -apple-system, sans-serif";

export type DetectionLabelMode = "full" | "compact";

export interface NormalizedBox {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  width: number;
  height: number;
  area: number;
  cx: number;
  cy: number;
}

export interface DetectionRenderMetrics {
  baseScale: number;
  strokeWidth: number;
  outerHaloExtra: number;
  innerHaloExtra: number;
  fontSize: number;
  compactFontSize: number;
  labelHeight: number;
  compactSize: number;
  padX: number;
  compactPadX: number;
  gap: number;
  cornerRadius: number;
}

export interface LabelLeaderLine {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export interface PositionedDetectionLabel {
  idx: number;
  number: number;
  det: Detection;
  box: NormalizedBox;
  fullText: string;
  compactText: string;
  displayText: string;
  isCompactPill: boolean;
  pillX: number;
  pillY: number;
  pillW: number;
  pillH: number;
  leader: LabelLeaderLine | null;
}

export interface LayoutDetectionLabelsResult {
  metrics: DetectionRenderMetrics;
  items: PositionedDetectionLabel[];
}

export function getDetectionRenderMetrics(
  imgWidth: number,
  imgHeight: number,
): DetectionRenderMetrics {
  const baseScale =
    imgWidth > 0 && imgHeight > 0
      ? Math.max(1, Math.min(imgWidth, imgHeight) / 640)
      : 1;
  return {
    baseScale,
    strokeWidth: 2.15 * baseScale,
    outerHaloExtra: 2.2 * baseScale,
    innerHaloExtra: 1.0 * baseScale,
    fontSize: Math.round(13 * baseScale),
    compactFontSize: Math.round(11.5 * baseScale),
    labelHeight: Math.round(21 * baseScale),
    compactSize: Math.round(20 * baseScale),
    padX: Math.round(6 * baseScale),
    compactPadX: Math.round(5 * baseScale),
    gap: Math.max(2, Math.round(3 * baseScale)),
    cornerRadius: 3 * baseScale,
  };
}

export function measureLabelWidth(
  text: string,
  fontSize: number,
  fontWeight: number | string = 600,
): number {
  if (typeof document !== "undefined") {
    if (!labelMeasureCtx) {
      labelMeasureCtx = document.createElement("canvas").getContext("2d");
    }
    if (labelMeasureCtx) {
      labelMeasureCtx.font = `${fontWeight} ${fontSize}px ${LABEL_FONT_FAMILY}`;
      return labelMeasureCtx.measureText(text).width;
    }
  }
  return text.length * fontSize * 0.6;
}

interface Rect2D {
  x: number;
  y: number;
  w: number;
  h: number;
}

function clampCoord(value: number, min: number, max: number): number {
  if (max <= min) return min;
  return Math.max(min, Math.min(value, max));
}

function rectsOverlap(a: Rect2D, b: Rect2D, pad: number): boolean {
  return (
    a.x < b.x + b.w + pad &&
    a.x + a.w + pad > b.x &&
    a.y < b.y + b.h + pad &&
    a.y + a.h + pad > b.y
  );
}

function overlapArea(a: Rect2D, b: Rect2D, pad: number): number {
  const xOverlap =
    Math.min(a.x + a.w + pad, b.x + b.w + pad) - Math.max(a.x, b.x);
  if (xOverlap <= 0) return 0;
  const yOverlap =
    Math.min(a.y + a.h + pad, b.y + b.h + pad) - Math.max(a.y, b.y);
  if (yOverlap <= 0) return 0;
  return xOverlap * yOverlap;
}

function normalizeBox(
  det: Detection,
  imgWidth: number,
  imgHeight: number,
): NormalizedBox {
  const [rawX1, rawY1, rawX2, rawY2] = det.bbox_xyxy;
  const x1 = clampCoord(Math.min(rawX1, rawX2), 0, imgWidth);
  const y1 = clampCoord(Math.min(rawY1, rawY2), 0, imgHeight);
  const x2 = clampCoord(Math.max(rawX1, rawX2), 0, imgWidth);
  const y2 = clampCoord(Math.max(rawY1, rawY2), 0, imgHeight);
  const width = Math.max(1, x2 - x1);
  const height = Math.max(1, y2 - y1);
  return {
    x1,
    y1,
    x2,
    y2,
    width,
    height,
    area: width * height,
    cx: x1 + width / 2,
    cy: y1 + height / 2,
  };
}

function computeLeaderLine(
  pill: Rect2D,
  box: NormalizedBox,
  gap: number,
  baseScale: number,
  wasShifted: boolean,
): LabelLeaderLine | null {
  const dx = Math.max(0, box.x1 - (pill.x + pill.w), pill.x - box.x2);
  const dy = Math.max(0, box.y1 - (pill.y + pill.h), pill.y - box.y2);
  const distToBox = Math.hypot(dx, dy);

  const pillCx = pill.x + pill.w / 2;
  const pillCy = pill.y + pill.h / 2;
  const corners: Array<[number, number]> = [
    [box.x1, box.y1],
    [box.x2, box.y1],
    [box.x1, box.y2],
    [box.x2, box.y2],
  ];

  let bestCorner = corners[0];
  let bestCornerDist = Infinity;
  for (const corner of corners) {
    const d = Math.hypot(corner[0] - pillCx, corner[1] - pillCy);
    if (d < bestCornerDist) {
      bestCornerDist = d;
      bestCorner = corner;
    }
  }

  const [cornerX, cornerY] = bestCorner;
  const anchorX = clampCoord(cornerX, pill.x, pill.x + pill.w);
  const anchorY = clampCoord(cornerY, pill.y, pill.y + pill.h);
  const lineLen = Math.hypot(cornerX - anchorX, cornerY - anchorY);

  const displacedThreshold = gap + 2.5 * baseScale;
  if (
    distToBox > displacedThreshold ||
    (wasShifted && lineLen > gap + 4 * baseScale)
  ) {
    return {
      x1: anchorX,
      y1: anchorY,
      x2: cornerX,
      y2: cornerY,
    };
  }
  return null;
}

export function layoutDetectionLabels(
  detections: Detection[],
  imgWidth: number,
  imgHeight: number,
  options?: {
    labelMode?: DetectionLabelMode;
    measureText?: (
      text: string,
      fontSize: number,
      fontWeight?: number | string,
    ) => number;
  },
): LayoutDetectionLabelsResult {
  const labelMode: DetectionLabelMode = options?.labelMode ?? "full";
  const measure = options?.measureText ?? measureLabelWidth;
  const metrics = getDetectionRenderMetrics(imgWidth, imgHeight);
  const {
    baseScale,
    fontSize,
    compactFontSize,
    labelHeight,
    compactSize,
    padX,
    compactPadX,
    gap,
  } = metrics;

  const collisionPad = Math.max(2, Math.round(2 * baseScale));
  const innerPad = Math.max(3, Math.round(4 * baseScale));
  const placed: Rect2D[] = [];
  const items: PositionedDetectionLabel[] = [];

  for (let idx = 0; idx < detections.length; idx += 1) {
    const det = detections[idx];
    const number = idx + 1;
    const box = normalizeBox(det, imgWidth, imgHeight);
    const meta = FRUIT_META[det.class_name] ?? FRUIT_META.apple;
    const fullText = `#${number} ${meta.labelRu} ${(det.confidence * 100).toFixed(0)}%`;
    const compactText = `#${number}`;
    const isCompactPill = labelMode === "compact";
    const displayText = isCompactPill ? compactText : fullText;

    const pillH = isCompactPill ? compactSize : labelHeight;
    const rawPillW = isCompactPill
      ? Math.max(
          compactSize,
          Math.ceil(measure(compactText, compactFontSize, 700)) +
            compactPadX * 2,
        )
      : Math.max(
          Math.round(52 * baseScale),
          Math.ceil(measure(fullText, fontSize, 600)) + padX * 2,
        );
    const pillW = imgWidth > 0 ? Math.min(rawPillW, imgWidth) : rawPillW;
    const maxX = Math.max(0, imgWidth - pillW);
    const maxY = Math.max(0, imgHeight - pillH);

    interface Candidate {
      rect: Rect2D;
      wasShifted: boolean;
    }

    const candidates: Candidate[] = [];
    const pushCandidate = (
      x: number,
      y: number,
      wasShifted: boolean,
    ): void => {
      const clampedX = clampCoord(x, 0, maxX);
      const clampedY = clampCoord(y, 0, maxY);
      const alreadyQueued = candidates.some(
        (c) =>
          Math.abs(c.rect.x - clampedX) < 1 &&
          Math.abs(c.rect.y - clampedY) < 1,
      );
      if (!alreadyQueued) {
        candidates.push({
          rect: { x: clampedX, y: clampedY, w: pillW, h: pillH },
          wasShifted,
        });
      }
    };

    const topOutY = box.y1 - pillH - gap;
    const topInY = box.y1 + innerPad;
    const bottomOutY = box.y2 + gap;
    const bottomInY = box.y2 - pillH - innerPad;

    // 1. Top-left outside
    if (topOutY >= 0) {
      pushCandidate(box.x1, topOutY, false);
    }
    // 2. Top-left inside
    pushCandidate(box.x1 + innerPad, topInY, false);

    // 3. Top-right (outside, then inside)
    if (topOutY >= 0) {
      pushCandidate(box.x2 - pillW, topOutY, false);
    }
    pushCandidate(box.x2 - pillW - innerPad, topInY, false);

    // 4. Bottom-left (outside, then inside)
    if (bottomOutY + pillH <= imgHeight) {
      pushCandidate(box.x1, bottomOutY, false);
    }
    pushCandidate(box.x1 + innerPad, bottomInY, false);

    // 5. Bottom-right (outside, then inside)
    if (bottomOutY + pillH <= imgHeight) {
      pushCandidate(box.x2 - pillW, bottomOutY, false);
    }
    pushCandidate(box.x2 - pillW - innerPad, bottomInY, false);

    // 6. Vertical shift along left edge, then right edge, keeping inside frame
    const stepY = pillH + collisionPad;
    const anchorBaseY = topOutY >= 0 ? topOutY : clampCoord(topInY, 0, maxY);
    const shiftColumns = [
      clampCoord(box.x1, 0, maxX),
      clampCoord(box.x2 - pillW, 0, maxX),
    ];

    for (const colX of shiftColumns) {
      for (let step = 1; step <= 14; step += 1) {
        const upY = anchorBaseY - step * stepY;
        if (upY >= 0 && upY <= maxY) {
          pushCandidate(colX, upY, true);
        }
        const downY = anchorBaseY + step * stepY;
        if (downY >= 0 && downY <= maxY) {
          pushCandidate(colX, downY, true);
        }
      }
    }

    let chosen: Candidate | null = null;
    for (const cand of candidates) {
      const collides = placed.some((p) =>
        rectsOverlap(cand.rect, p, collisionPad),
      );
      if (!collides) {
        chosen = cand;
        break;
      }
    }

    if (!chosen) {
      // Fallback: minimum overlap area, breaking ties by proximity to box top-left
      let bestScore = Infinity;
      for (const cand of candidates) {
        let totalOverlap = 0;
        for (const p of placed) {
          totalOverlap += overlapArea(cand.rect, p, collisionPad);
        }
        const distPenalty =
          Math.hypot(cand.rect.x - box.x1, cand.rect.y - anchorBaseY) * 0.25;
        const score = totalOverlap * 10 + distPenalty;
        if (score < bestScore) {
          bestScore = score;
          chosen = cand;
        }
      }
    }

    const finalRect = chosen?.rect ?? {
      x: clampCoord(box.x1, 0, maxX),
      y: clampCoord(topInY, 0, maxY),
      w: pillW,
      h: pillH,
    };
    const wasShifted = chosen?.wasShifted ?? false;
    placed.push(finalRect);

    const leader = computeLeaderLine(
      finalRect,
      box,
      gap,
      baseScale,
      wasShifted,
    );

    items.push({
      idx,
      number,
      det,
      box,
      fullText,
      compactText,
      displayText,
      isCompactPill,
      pillX: finalRect.x,
      pillY: finalRect.y,
      pillW: finalRect.w,
      pillH: finalRect.h,
      leader,
    });
  }

  return { metrics, items };
}

export function getExpandedActivePillRect(
  item: PositionedDetectionLabel,
  metrics: DetectionRenderMetrics,
  imgWidth: number,
  imgHeight: number,
): { x: number; y: number; w: number; h: number } {
  const { baseScale, fontSize, labelHeight, padX } = metrics;
  const rawW = Math.max(
    Math.round(52 * baseScale),
    Math.ceil(measureLabelWidth(item.fullText, fontSize, 600)) + padX * 2,
  );
  const w = imgWidth > 0 ? Math.min(rawW, imgWidth) : rawW;
  const h = labelHeight;
  const x = clampCoord(item.pillX, 0, Math.max(0, imgWidth - w));
  const y = clampCoord(item.pillY, 0, Math.max(0, imgHeight - h));
  return { x, y, w, h };
}

export async function downloadAnnotatedPng(
  imageSrc: string,
  detections: Detection[],
  imageWidth: number,
  imageHeight: number,
  filename: string,
  options?: {
    labelMode?: DetectionLabelMode;
  },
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

  const labelMode = options?.labelMode ?? "full";
  const { metrics, items } = layoutDetectionLabels(detections, width, height, {
    labelMode,
    measureText: (text, fontSize, fontWeight = 600) => {
      ctx.font = `${fontWeight} ${fontSize}px ${LABEL_FONT_FAMILY}`;
      return ctx.measureText(text).width;
    },
  });

  const {
    baseScale,
    strokeWidth,
    outerHaloExtra,
    innerHaloExtra,
    fontSize,
    compactFontSize,
    padX,
    cornerRadius,
  } = metrics;

  // Layer 1: all bounding boxes (largest area first so small boxes stay clear on top)
  const boxesByAreaDesc = [...items].sort((a, b) => b.box.area - a.box.area);
  for (const item of boxesByAreaDesc) {
    const meta = FRUIT_META[item.det.class_name] ?? FRUIT_META.apple;
    const { x1, y1, width: boxW, height: boxH } = item.box;

    // Outer dark halo
    ctx.lineWidth = strokeWidth + outerHaloExtra;
    ctx.strokeStyle = "rgba(15, 17, 21, 0.52)";
    drawRoundedRect(ctx, x1, y1, boxW, boxH, cornerRadius);
    ctx.stroke();

    // Inner light halo
    ctx.lineWidth = strokeWidth + innerHaloExtra;
    ctx.strokeStyle = "rgba(255, 255, 255, 0.78)";
    drawRoundedRect(ctx, x1, y1, boxW, boxH, cornerRadius);
    ctx.stroke();

    // Primary colored box border
    ctx.lineWidth = strokeWidth;
    ctx.strokeStyle = meta.stroke;
    drawRoundedRect(ctx, x1, y1, boxW, boxH, cornerRadius);
    ctx.stroke();
  }

  // Layer 2a: leader lines for displaced labels
  ctx.lineCap = "round";
  for (const item of items) {
    if (!item.leader) continue;
    const meta = FRUIT_META[item.det.class_name] ?? FRUIT_META.apple;
    const { x1, y1, x2, y2 } = item.leader;

    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.lineWidth = 2.8 * baseScale;
    ctx.strokeStyle = "rgba(15, 17, 21, 0.52)";
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.lineWidth = 1.4 * baseScale;
    ctx.strokeStyle = meta.stroke;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(x2, y2, 2.3 * baseScale, 0, Math.PI * 2);
    ctx.fillStyle = "#FFFFFF";
    ctx.fill();
    ctx.beginPath();
    ctx.arc(x2, y2, 1.5 * baseScale, 0, Math.PI * 2);
    ctx.fillStyle = meta.stroke;
    ctx.fill();
  }

  // Layer 2b: all label pills / compact badges on top of boxes
  ctx.textBaseline = "middle";
  for (const item of items) {
    const meta = FRUIT_META[item.det.class_name] ?? FRUIT_META.apple;
    const pillRadius = item.isCompactPill ? item.pillH / 2 : cornerRadius;

    ctx.fillStyle = meta.labelBg;
    drawRoundedRect(
      ctx,
      item.pillX,
      item.pillY,
      item.pillW,
      item.pillH,
      pillRadius,
    );
    ctx.fill();

    ctx.lineWidth = (item.isCompactPill ? 1.25 : 0.9) * baseScale;
    ctx.strokeStyle = item.isCompactPill
      ? "rgba(255, 255, 255, 0.92)"
      : "rgba(15, 17, 21, 0.35)";
    ctx.stroke();

    ctx.fillStyle = meta.text;
    if (item.isCompactPill) {
      ctx.font = `700 ${compactFontSize}px ${LABEL_FONT_FAMILY}`;
      ctx.textAlign = "center";
      ctx.fillText(
        item.displayText,
        item.pillX + item.pillW / 2,
        item.pillY + item.pillH / 2 + 0.5 * baseScale,
      );
    } else {
      ctx.font = `600 ${fontSize}px ${LABEL_FONT_FAMILY}`;
      ctx.textAlign = "left";
      ctx.fillText(
        item.displayText,
        item.pillX + padX,
        item.pillY + item.pillH / 2,
      );
    }
  }
  ctx.textAlign = "left";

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
