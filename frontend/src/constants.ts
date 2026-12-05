import type {
  ConfPreset,
  DemoSample,
  DisplayTargets,
  FruitClass,
  NutritionReference,
} from "./types";

export const FRUIT_CLASSES: FruitClass[] = [
  "apple",
  "banana",
  "pear",
  "orange",
];

export const DEFAULT_CONF = 0.35;
export const MIN_CONF = 0.05;
export const MAX_CONF = 0.95;
export const CONF_STEP = 0.01;
export const MAX_FILE_SIZE_BYTES = 15 * 1024 * 1024;

export const ALLOWED_MIME_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
] as const;

export const ALLOWED_EXTENSIONS = [".jpg", ".jpeg", ".png", ".webp"] as const;

export const CONF_PRESETS: ConfPreset[] = [
  {
    label: "Полнота 0.20",
    value: 0.2,
    hint: "Найти максимум плодов в тени и перекрытиях",
  },
  {
    label: "Баланс 0.35",
    value: 0.35,
    hint: "Основной режим контроля выкладки",
  },
  {
    label: "Строгий 0.55",
    value: 0.55,
    hint: "Минимум ложных срабатываний",
  },
];

export const DEMO_SAMPLES: DemoSample[] = [
  {
    id: "mix",
    title: "Микс фруктов",
    subtitle: "Все 4 класса на полке",
    path: "/samples/mix.jpg",
    filename: "mix.jpg",
  },
  {
    id: "bananas",
    title: "Связка бананов",
    subtitle: "Подсчёт в плотной грозди",
    path: "/samples/bananas.jpg",
    filename: "bananas.jpg",
  },
  {
    id: "low-light",
    title: "Сложный свет",
    subtitle: "Тень + предупреждение",
    path: "/samples/low-light.jpg",
    filename: "low-light.jpg",
  },
  {
    id: "empty",
    title: "Пустой кадр",
    subtitle: "Проверка ложных тревог",
    path: "/samples/empty.jpg",
    filename: "empty.jpg",
  },
];

export interface FruitMeta {
  labelRu: string;
  stroke: string;
  labelBg: string;
  fill: string;
  text: string;
  badgeClass: string;
  activeCardClass: string;
}

export const FRUIT_META: Record<FruitClass, FruitMeta> = {
  apple: {
    labelRu: "Яблоко",
    stroke: "#E11D48",
    labelBg: "#BE123C",
    fill: "rgba(225, 29, 72, 0.16)",
    text: "#FFFFFF",
    badgeClass:
      "border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/50 dark:text-rose-200",
    activeCardClass:
      "border-rose-600 bg-rose-50/70 ring-1 ring-rose-600/20 dark:border-rose-500/80 dark:bg-rose-950/35 dark:ring-rose-500/20",
  },
  banana: {
    labelRu: "Банан",
    stroke: "#F59E0B",
    labelBg: "#F59E0B",
    fill: "rgba(245, 158, 11, 0.18)",
    text: "#1C1917",
    badgeClass:
      "border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/50 dark:text-amber-200",
    activeCardClass:
      "border-amber-500 bg-amber-50/70 ring-1 ring-amber-500/25 dark:border-amber-500/80 dark:bg-amber-950/35 dark:ring-amber-500/20",
  },
  pear: {
    labelRu: "Груша",
    stroke: "#059669",
    labelBg: "#047857",
    fill: "rgba(5, 150, 105, 0.16)",
    text: "#FFFFFF",
    badgeClass:
      "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/50 dark:text-emerald-200",
    activeCardClass:
      "border-emerald-600 bg-emerald-50/70 ring-1 ring-emerald-600/20 dark:border-emerald-500/80 dark:bg-emerald-950/35 dark:ring-emerald-500/20",
  },
  orange: {
    labelRu: "Апельсин",
    stroke: "#EA580C",
    labelBg: "#C2410C",
    fill: "rgba(234, 88, 12, 0.16)",
    text: "#FFFFFF",
    badgeClass:
      "border-orange-200 bg-orange-50 text-orange-800 dark:border-orange-900/60 dark:bg-orange-950/50 dark:text-orange-200",
    activeCardClass:
      "border-orange-600 bg-orange-50/70 ring-1 ring-orange-600/20 dark:border-orange-500/80 dark:bg-orange-950/35 dark:ring-orange-500/20",
  },
};

export const DEFAULT_DISPLAY_TARGETS: DisplayTargets = {
  apple: 5,
  banana: 6,
  pear: 4,
  orange: 4,
};

export const DISPLAY_TARGETS_STORAGE_KEY = "airi_cv_display_targets_v1";
export const THEME_STORAGE_KEY = "airi_cv_theme";

export const FALLBACK_NUTRITION_REFERENCE: NutritionReference = {
  source: "USDA FoodData Central",
  per_100g: {
    apple: {
      kcal: 52,
      protein: 0.3,
      fat: 0.2,
      carbs: 13.8,
      typical_unit_g: 180,
    },
    banana: {
      kcal: 89,
      protein: 1.1,
      fat: 0.3,
      carbs: 22.8,
      typical_unit_g: 120,
    },
    pear: {
      kcal: 57,
      protein: 0.4,
      fat: 0.1,
      carbs: 15.2,
      typical_unit_g: 175,
    },
    orange: {
      kcal: 47,
      protein: 0.9,
      fat: 0.1,
      carbs: 11.8,
      typical_unit_g: 150,
    },
  },
};
