export type FruitClass = "apple" | "banana" | "pear" | "orange";

export type ClassCounts = Record<FruitClass, number>;
export type PortionGrams = Record<FruitClass, number>;
export type DisplayTargets = Record<FruitClass, number>;

export interface HealthResponse {
  status: string;
  mode: "onnx" | "mock" | string;
  model_name: string;
  device: string;
  default_conf: number;
  iou_threshold: number;
  classes: FruitClass[];
}

export interface Detection {
  class_id: number;
  class_name: FruitClass;
  confidence: number;
  bbox_xyxy: [number, number, number, number];
}

export interface NutritionPer100gItem {
  kcal: number;
  protein: number;
  fat: number;
  carbs: number;
  typical_unit_g: number;
}

export interface NutritionReference {
  source: string;
  per_100g: Record<FruitClass, NutritionPer100gItem>;
}

export interface PredictResponse {
  image_width: number;
  image_height: number;
  conf_used: number;
  latency_ms: number;
  total_objects: number;
  counts: ClassCounts;
  detections: Detection[];
  nutrition_reference: NutritionReference;
  warnings: string[];
}

export interface SceneSavePayload {
  conf_used: number;
  image_width: number;
  image_height: number;
  latency_ms: number;
  counts: ClassCounts;
  detections: Detection[];
  warnings: string[];
  portion_grams: PortionGrams;
  note: string;
}

export interface HistorySummaryItem {
  id: number;
  created_at: string;
  image_url: string;
  conf_used: number;
  total_objects: number;
  counts: ClassCounts;
  note: string;
}

export interface HistoryFullRecord extends HistorySummaryItem {
  image_width: number;
  image_height: number;
  latency_ms: number;
  detections: Detection[];
  warnings: string[];
  portion_grams: PortionGrams;
}

export interface ClassMetrics {
  precision: number;
  recall: number;
  f1: number;
}

export interface DatasetMetrics {
  sample_count: number;
  mAP50: number;
  mAP50_95: number;
  macro_f1: number;
  count_mae: number;
  per_class: Record<FruitClass, ClassMetrics>;
}

export interface ModelInfoResponse {
  architecture: string;
  classes: FruitClass[];
  conf_threshold: number;
  iou_threshold: number;
  hardware_specs: string;
  avg_cpu_latency_ms: number;
  metrics_own_val: DatasetMetrics;
  metrics_organizer_test: DatasetMetrics | null;
  limitations: string[];
}

export interface DemoSample {
  id: string;
  title: string;
  subtitle: string;
  path: string;
  filename: string;
}

export interface ConfPreset {
  label: string;
  value: number;
  hint: string;
}
