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
    label: "Макс. полнота 0.20",
    value: 0.2,
    hint: "Найти максимум плодов в тени и перекрытиях",
  },
  {
    label: "Баланс 0.35",
    value: 0.35,
    hint: "Основной режим контроля выкладки",
  },
  {
    label: "Строгий учёт 0.55",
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
  fill: string;
  text: string;
  badgeClass: string;
}

export const FRUIT_META: Record<FruitClass, FruitMeta> = {
  apple: {
    labelRu: "Яблоко",
    stroke: "#fb7185",
    fill: "rgba(251, 113, 133, 0.18)",
    text: "#4c0519",
    badgeClass: "border-rose-500/30 bg-rose-500/10 text-rose-200",
  },
  banana: {
    labelRu: "Банан",
    stroke: "#facc15",
    fill: "rgba(250, 204, 21, 0.18)",
    text: "#422006",
    badgeClass: "border-yellow-500/30 bg-yellow-500/10 text-yellow-200",
  },
  pear: {
    labelRu: "Груша",
    stroke: "#34d399",
    fill: "rgba(52, 211, 153, 0.18)",
    text: "#022c22",
    badgeClass: "border-emerald-500/30 bg-emerald-500/10 text-emerald-200",
  },
  orange: {
    labelRu: "Апельсин",
    stroke: "#fb923c",
    fill: "rgba(251, 146, 60, 0.18)",
    text: "#431407",
    badgeClass: "border-orange-500/30 bg-orange-500/10 text-orange-200",
  },
};

export const DEFAULT_DISPLAY_TARGETS: DisplayTargets = {
  apple: 5,
  banana: 6,
  pear: 4,
  orange: 4,
};

export const DISPLAY_TARGETS_STORAGE_KEY = "airi_cv_display_targets_v1";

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
