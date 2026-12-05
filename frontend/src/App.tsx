import {
  type KeyboardEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import {
  deleteHistoryScene,
  exportHistoryRecords,
  fetchHealth,
  fetchHistoryList,
  fetchHistoryScene,
  fetchModelInfo,
  fetchUrlAsFile,
  predictImage,
  saveSceneToHistory,
} from "./api";
import { CameraCaptureModal } from "./components/CameraCaptureModal";
import { DetectionViewport } from "./components/DetectionViewport";
import { Header, type ThemeMode } from "./components/Header";
import { HistoryPanel } from "./components/HistoryPanel";
import { ModelInfoPanel } from "./components/ModelInfoPanel";
import { NutritionPanel } from "./components/NutritionPanel";
import { StatsAndDisplayPlan } from "./components/StatsAndDisplayPlan";
import { ThresholdControls } from "./components/ThresholdControls";
import {
  UploadAndDemos,
  extractClipboardImageFile,
  validateImageFile,
} from "./components/UploadAndDemos";
import {
  DEFAULT_CONF,
  DEFAULT_DISPLAY_TARGETS,
  DISPLAY_TARGETS_STORAGE_KEY,
  FALLBACK_NUTRITION_REFERENCE,
  THEME_STORAGE_KEY,
} from "./constants";
import type {
  DemoSample,
  DisplayTargets,
  FruitClass,
  HealthResponse,
  HistorySummaryItem,
  ModelInfoResponse,
  NutritionReference,
  PortionGrams,
  PredictResponse,
} from "./types";
import {
  computeDefaultPortionGrams,
  type DetectionLabelMode,
} from "./utils/export";

type RightPanelTab = "summary" | "nutrition" | "history" | "model";

const RIGHT_TABS: Array<{ id: RightPanelTab; label: string }> = [
  { id: "summary", label: "Счёт и витрина" },
  { id: "nutrition", label: "КБЖУ" },
  { id: "history", label: "История" },
  { id: "model", label: "О модели" },
];

function loadDisplayTargets(): DisplayTargets {
  try {
    const raw = window.localStorage.getItem(DISPLAY_TARGETS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_DISPLAY_TARGETS };
    const parsed = JSON.parse(raw) as Partial<DisplayTargets>;
    return {
      apple:
        typeof parsed.apple === "number" && parsed.apple >= 0
          ? parsed.apple
          : DEFAULT_DISPLAY_TARGETS.apple,
      banana:
        typeof parsed.banana === "number" && parsed.banana >= 0
          ? parsed.banana
          : DEFAULT_DISPLAY_TARGETS.banana,
      pear:
        typeof parsed.pear === "number" && parsed.pear >= 0
          ? parsed.pear
          : DEFAULT_DISPLAY_TARGETS.pear,
      orange:
        typeof parsed.orange === "number" && parsed.orange >= 0
          ? parsed.orange
          : DEFAULT_DISPLAY_TARGETS.orange,
    };
  } catch {
    return { ...DEFAULT_DISPLAY_TARGETS };
  }
}

const ZERO_PORTIONS: PortionGrams = {
  apple: 0,
  banana: 0,
  pear: 0,
  orange: 0,
};

function loadInitialTheme(): ThemeMode {
  try {
    return window.localStorage.getItem(THEME_STORAGE_KEY) === "dark"
      ? "dark"
      : "light";
  } catch {
    return "light";
  }
}

export function App() {
  const [theme, setTheme] = useState<ThemeMode>(loadInitialTheme);
  const [rightTab, setRightTab] = useState<RightPanelTab>("summary");
  const tabRefs = useRef<Record<RightPanelTab, HTMLButtonElement | null>>({
    summary: null,
    nutrition: null,
    history: null,
    model: null,
  });
  const viewportSectionRef = useRef<HTMLDivElement | null>(null);

  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [healthLoading, setHealthLoading] = useState(true);
  const [healthError, setHealthError] = useState<string | null>(null);

  const [modelInfo, setModelInfo] = useState<ModelInfoResponse | null>(null);
  const [modelInfoLoading, setModelInfoLoading] = useState(true);
  const [modelInfoError, setModelInfoError] = useState<string | null>(null);

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [currentFilename, setCurrentFilename] = useState<string | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [activeDemoId, setActiveDemoId] = useState<string | null>(null);

  const [conf, setConf] = useState<number>(DEFAULT_CONF);
  const userAdjustedConfRef = useRef(false);

  const [result, setResult] = useState<PredictResponse | null>(null);
  const [isPredicting, setIsPredicting] = useState(false);
  const [predictError, setPredictError] = useState<string | null>(null);

  const [portionGrams, setPortionGrams] = useState<PortionGrams>({
    ...ZERO_PORTIONS,
  });
  const [displayTargets, setDisplayTargets] =
    useState<DisplayTargets>(loadDisplayTargets);

  const [note, setNote] = useState("");
  const [isSavingHistory, setIsSavingHistory] = useState(false);
  const [saveStatus, setSaveStatus] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  const [activeHistoryId, setActiveHistoryId] = useState<number | null>(null);
  const [activeHistoryImageUrl, setActiveHistoryImageUrl] = useState<
    string | null
  >(null);
  const [activeHistoryCreatedAt, setActiveHistoryCreatedAt] = useState<
    string | null
  >(null);

  const [historyItems, setHistoryItems] = useState<HistorySummaryItem[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [openingRecordId, setOpeningRecordId] = useState<number | null>(null);
  const [deletingRecordId, setDeletingRecordId] = useState<number | null>(null);

  const [hoveredDetIndex, setHoveredDetIndex] = useState<number | null>(null);
  const [pinnedDetIndex, setPinnedDetIndex] = useState<number | null>(null);
  const [labelMode, setLabelMode] = useState<DetectionLabelMode>("full");
  const [selectedClass, setSelectedClass] = useState<FruitClass | null>(null);
  const [showBoxes, setShowBoxes] = useState(true);
  const [isCameraOpen, setIsCameraOpen] = useState(false);

  const predictAbortRef = useRef<AbortController | null>(null);
  const sliderTimerRef = useRef<number | null>(null);
  const objectPreviewUrlRef = useRef<string | null>(null);

  const clearObjectPreviewUrl = useCallback(() => {
    if (objectPreviewUrlRef.current) {
      URL.revokeObjectURL(objectPreviewUrlRef.current);
      objectPreviewUrlRef.current = null;
    }
  }, []);

  const setObjectPreviewFromFile = useCallback(
    (file: File) => {
      clearObjectPreviewUrl();
      const nextUrl = URL.createObjectURL(file);
      objectPreviewUrlRef.current = nextUrl;
      setPreviewUrl(nextUrl);
    },
    [clearObjectPreviewUrl],
  );

  const loadHealth = useCallback(async (signal?: AbortSignal) => {
    setHealthLoading(true);
    setHealthError(null);
    try {
      const data = await fetchHealth(signal);
      setHealth(data);
      if (
        !userAdjustedConfRef.current &&
        typeof data.default_conf === "number" &&
        data.default_conf >= 0.05 &&
        data.default_conf <= 0.95
      ) {
        setConf(Number(data.default_conf.toFixed(2)));
      }
    } catch (err) {
      if ((err as Error).name === "AbortError") return;
      setHealth(null);
      setHealthError(
        err instanceof Error
          ? err.message
          : "Не удалось подключиться к /api/health",
      );
    } finally {
      setHealthLoading(false);
    }
  }, []);

  const loadModelInfo = useCallback(async (signal?: AbortSignal) => {
    setModelInfoLoading(true);
    setModelInfoError(null);
    try {
      const data = await fetchModelInfo(signal);
      setModelInfo(data);
    } catch (err) {
      if ((err as Error).name === "AbortError") return;
      setModelInfo(null);
      setModelInfoError(
        err instanceof Error
          ? err.message
          : "Не удалось загрузить /api/model-info",
      );
    } finally {
      setModelInfoLoading(false);
    }
  }, []);

  const loadHistory = useCallback(async (signal?: AbortSignal) => {
    setHistoryLoading(true);
    setHistoryError(null);
    try {
      const items = await fetchHistoryList(signal);
      setHistoryItems(items);
    } catch (err) {
      if ((err as Error).name === "AbortError") return;
      setHistoryError(
        err instanceof Error ? err.message : "Не удалось загрузить историю",
      );
    } finally {
      setHistoryLoading(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void loadHealth(controller.signal);
    void loadModelInfo(controller.signal);
    void loadHistory(controller.signal);
    return () => {
      controller.abort();
      if (sliderTimerRef.current !== null) {
        window.clearTimeout(sliderTimerRef.current);
      }
      predictAbortRef.current?.abort();
      clearObjectPreviewUrl();
    };
  }, [clearObjectPreviewUrl, loadHealth, loadHistory, loadModelInfo]);

  useEffect(() => {
    try {
      window.localStorage.setItem(
        DISPLAY_TARGETS_STORAGE_KEY,
        JSON.stringify(displayTargets),
      );
    } catch {
      // Ignore storage quota errors in restricted browsing modes.
    }
  }, [displayTargets]);

  useEffect(() => {
    const isDark = theme === "dark";
    document.documentElement.classList.toggle("dark", isDark);
    const meta = document.querySelector('meta[name="color-scheme"]');
    if (meta) {
      meta.setAttribute("content", isDark ? "dark" : "light");
    }
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // Ignore storage quota errors in restricted browsing modes.
    }
  }, [theme]);

  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key === THEME_STORAGE_KEY) {
        setTheme(e.newValue === "dark" ? "dark" : "light");
      }
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  const runInference = useCallback(async (file: File, targetConf: number) => {
    predictAbortRef.current?.abort();
    const controller = new AbortController();
    predictAbortRef.current = controller;

    setIsPredicting(true);
    setPredictError(null);
    setSaveStatus(null);
    setHoveredDetIndex(null);
    setPinnedDetIndex(null);

    try {
      const response = await predictImage(file, targetConf, controller.signal);
      setResult(response);
      setPortionGrams(
        computeDefaultPortionGrams(
          response.counts,
          response.nutrition_reference,
        ),
      );
    } catch (err) {
      if ((err as Error).name === "AbortError") return;
      setPredictError(
        err instanceof Error
          ? err.message
          : "Ошибка при обращении к /api/predict",
      );
    } finally {
      if (predictAbortRef.current === controller) {
        setIsPredicting(false);
      }
    }
  }, []);

  const ensureCurrentFile = useCallback(async (): Promise<File | null> => {
    if (selectedFile) return selectedFile;
    if (activeHistoryImageUrl) {
      const file = await fetchUrlAsFile(
        activeHistoryImageUrl,
        currentFilename ?? `scene-${activeHistoryId ?? "saved"}.jpg`,
      );
      setSelectedFile(file);
      return file;
    }
    return null;
  }, [activeHistoryId, activeHistoryImageUrl, currentFilename, selectedFile]);

  const handleSelectFile = useCallback(
    (file: File) => {
      if (sliderTimerRef.current !== null) {
        window.clearTimeout(sliderTimerRef.current);
        sliderTimerRef.current = null;
      }
      setActiveDemoId(null);
      setActiveHistoryId(null);
      setActiveHistoryImageUrl(null);
      setActiveHistoryCreatedAt(null);
      setSelectedClass(null);
      setHoveredDetIndex(null);
      setPinnedDetIndex(null);
      setSelectedFile(file);
      setCurrentFilename(file.name);
      setObjectPreviewFromFile(file);
      setResult(null);
      setSaveStatus(null);
      void runInference(file, conf);
    },
    [conf, runInference, setObjectPreviewFromFile],
  );

  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      if (isCameraOpen) return;
      const data = e.clipboardData;
      if (!data) return;

      const target = e.target as HTMLElement | null;
      const isEditable =
        target !== null &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable);
      if (isEditable && data.getData("text/plain").trim().length > 0) {
        return;
      }

      const pastedFile = extractClipboardImageFile(data);
      if (!pastedFile) return;

      e.preventDefault();
      const validationError = validateImageFile(pastedFile);
      if (validationError) {
        setPredictError(validationError);
        return;
      }
      handleSelectFile(pastedFile);
    };

    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [handleSelectFile, isCameraOpen]);

  const handleSelectDemo = useCallback(
    async (demo: DemoSample) => {
      if (sliderTimerRef.current !== null) {
        window.clearTimeout(sliderTimerRef.current);
        sliderTimerRef.current = null;
      }
      setActiveDemoId(demo.id);
      setActiveHistoryId(null);
      setActiveHistoryImageUrl(null);
      setActiveHistoryCreatedAt(null);
      setSelectedClass(null);
      setHoveredDetIndex(null);
      setPinnedDetIndex(null);
      setPredictError(null);
      setSaveStatus(null);
      setResult(null);

      try {
        const file = await fetchUrlAsFile(demo.path, demo.filename);
        setSelectedFile(file);
        setCurrentFilename(demo.filename);
        setObjectPreviewFromFile(file);
        await runInference(file, conf);
      } catch (err) {
        setPredictError(
          err instanceof Error
            ? err.message
            : "Ошибка при загрузке демо-примера",
        );
      }
    },
    [conf, runInference, setObjectPreviewFromFile],
  );

  const rerunWithCurrentSource = useCallback(
    async (targetConf: number) => {
      try {
        const file = await ensureCurrentFile();
        if (!file) return;
        await runInference(file, targetConf);
      } catch (err) {
        setPredictError(
          err instanceof Error
            ? err.message
            : "Не удалось подготовить изображение для повторного анализа",
        );
      }
    },
    [ensureCurrentFile, runInference],
  );

  const handleChangeConf = useCallback(
    (nextConf: number, immediate: boolean) => {
      userAdjustedConfRef.current = true;
      const clamped = Number(
        Math.min(0.95, Math.max(0.05, nextConf)).toFixed(2),
      );
      setConf(clamped);

      if (sliderTimerRef.current !== null) {
        window.clearTimeout(sliderTimerRef.current);
        sliderTimerRef.current = null;
      }

      if (!selectedFile && !activeHistoryImageUrl) return;

      if (immediate) {
        void rerunWithCurrentSource(clamped);
      } else {
        sliderTimerRef.current = window.setTimeout(() => {
          sliderTimerRef.current = null;
          void rerunWithCurrentSource(clamped);
        }, 220);
      }
    },
    [activeHistoryImageUrl, rerunWithCurrentSource, selectedFile],
  );

  const handleRerun = useCallback(() => {
    void rerunWithCurrentSource(conf);
  }, [conf, rerunWithCurrentSource]);

  const handleSaveToHistory = useCallback(async () => {
    if (!result) return;
    setIsSavingHistory(true);
    setSaveStatus(null);
    try {
      const file = await ensureCurrentFile();
      if (!file) {
        throw new Error("Отсутствует исходное изображение для сохранения.");
      }
      const saved = await saveSceneToHistory(file, {
        conf_used: result.conf_used,
        image_width: result.image_width,
        image_height: result.image_height,
        latency_ms: result.latency_ms,
        counts: result.counts,
        detections: result.detections,
        warnings: result.warnings,
        portion_grams: portionGrams,
        note: note.trim(),
      });
      setActiveHistoryId(saved.id);
      setActiveHistoryCreatedAt(saved.created_at);
      setActiveHistoryImageUrl(saved.image_url);
      setSaveStatus({
        type: "success",
        text: `Сцена #${saved.id} сохранена в базу SQLite.`,
      });
      await loadHistory();
    } catch (err) {
      setSaveStatus({
        type: "error",
        text:
          err instanceof Error
            ? err.message
            : "Не удалось сохранить сцену в историю",
      });
    } finally {
      setIsSavingHistory(false);
    }
  }, [ensureCurrentFile, loadHistory, note, portionGrams, result]);

  const handleOpenHistoryRecord = useCallback(
    async (recordId: number) => {
      setOpeningRecordId(recordId);
      setHistoryError(null);
      setPredictError(null);
      setSaveStatus(null);
      try {
        const record = await fetchHistoryScene(recordId);
        clearObjectPreviewUrl();
        setSelectedFile(null);
        setActiveDemoId(null);
        setSelectedClass(null);
        setHoveredDetIndex(null);
        setPinnedDetIndex(null);
        setActiveHistoryId(record.id);
        setActiveHistoryImageUrl(record.image_url);
        setActiveHistoryCreatedAt(record.created_at);
        setCurrentFilename(`history-scene-${record.id}.jpg`);
        setPreviewUrl(record.image_url);
        setConf(Number(record.conf_used.toFixed(2)));
        setNote(record.note ?? "");
        setPortionGrams({ ...ZERO_PORTIONS, ...record.portion_grams });
        setResult({
          image_width: record.image_width,
          image_height: record.image_height,
          conf_used: record.conf_used,
          latency_ms: record.latency_ms,
          total_objects: record.total_objects,
          counts: record.counts,
          detections: record.detections,
          nutrition_reference: FALLBACK_NUTRITION_REFERENCE,
          warnings: record.warnings ?? [],
        });
        if (window.innerWidth < 1024) {
          viewportSectionRef.current?.scrollIntoView({
            behavior: "smooth",
            block: "start",
          });
        }
      } catch (err) {
        setHistoryError(
          err instanceof Error
            ? err.message
            : "Не удалось открыть сохранённую сцену",
        );
      } finally {
        setOpeningRecordId(null);
      }
    },
    [clearObjectPreviewUrl],
  );

  const handleDeleteHistoryRecord = useCallback(
    async (recordId: number) => {
      setDeletingRecordId(recordId);
      setHistoryError(null);
      try {
        await deleteHistoryScene(recordId);
        setHistoryItems((prev) => prev.filter((item) => item.id !== recordId));
        if (activeHistoryId === recordId) {
          setActiveHistoryId(null);
          setActiveHistoryImageUrl(null);
          setActiveHistoryCreatedAt(null);
        }
      } catch (err) {
        setHistoryError(
          err instanceof Error ? err.message : "Не удалось удалить запись",
        );
      } finally {
        setDeletingRecordId(null);
      }
    },
    [activeHistoryId],
  );

  const activeNutritionRef: NutritionReference =
    result?.nutrition_reference ?? FALLBACK_NUTRITION_REFERENCE;

  const handleChangeDisplayTarget = (cls: FruitClass, value: number) => {
    setDisplayTargets((prev) => ({ ...prev, [cls]: value }));
  };

  const handleChangePortionGrams = (cls: FruitClass, grams: number) => {
    setPortionGrams((prev) => ({ ...prev, [cls]: grams }));
  };

  const handleToggleClassFilter = (cls: FruitClass) => {
    setSelectedClass((prev) => (prev === cls ? null : cls));
  };

  const handleSelectRightTab = (tab: RightPanelTab) => {
    setRightTab(tab);
    if (tab === "history") {
      void loadHistory();
    }
  };

  const handleTabKeyDown = (
    e: KeyboardEvent<HTMLButtonElement>,
    idx: number,
  ) => {
    let nextIdx: number | null = null;
    if (e.key === "ArrowRight") nextIdx = (idx + 1) % RIGHT_TABS.length;
    else if (e.key === "ArrowLeft")
      nextIdx = (idx - 1 + RIGHT_TABS.length) % RIGHT_TABS.length;
    else if (e.key === "Home") nextIdx = 0;
    else if (e.key === "End") nextIdx = RIGHT_TABS.length - 1;

    if (nextIdx === null) return;
    e.preventDefault();
    const targetTab = RIGHT_TABS[nextIdx].id;
    handleSelectRightTab(targetTab);
    const btn = tabRefs.current[targetTab];
    btn?.focus();
    btn?.scrollIntoView({ block: "nearest", inline: "nearest" });
  };

  return (
    <div className="min-h-screen bg-[#F7F7F5] text-stone-900 dark:bg-[#0F1115] dark:text-stone-100">
      <Header
        health={health}
        healthLoading={healthLoading}
        healthError={healthError}
        onRetryHealth={() => void loadHealth()}
        theme={theme}
        onChangeTheme={setTheme}
      />

      <main className="mx-auto max-w-[1440px] px-3.5 py-3 sm:px-5">
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,62fr)_minmax(0,38fr)] lg:items-start">
          <div ref={viewportSectionRef} className="space-y-3">
            <section className="divide-y divide-stone-200/80 overflow-hidden rounded-xl border border-stone-200 bg-white dark:divide-stone-800/80 dark:border-stone-800 dark:bg-[#171A21]">
              <UploadAndDemos
                activeDemoId={activeDemoId}
                isPredicting={isPredicting}
                onSelectFile={handleSelectFile}
                onSelectDemo={(demo) => void handleSelectDemo(demo)}
                onOpenCamera={() => setIsCameraOpen(true)}
                onValidationError={(msg) => setPredictError(msg)}
              />
              <ThresholdControls
                conf={conf}
                hasImage={Boolean(selectedFile || activeHistoryImageUrl)}
                isPredicting={isPredicting}
                onChangeConf={handleChangeConf}
                onRerun={handleRerun}
              />
            </section>

            <DetectionViewport
              previewUrl={previewUrl}
              filename={currentFilename}
              result={result}
              isPredicting={isPredicting}
              error={predictError}
              hoveredIndex={hoveredDetIndex}
              pinnedIndex={pinnedDetIndex}
              labelMode={labelMode}
              selectedClass={selectedClass}
              showBoxes={showBoxes}
              onToggleBoxes={() => setShowBoxes((prev) => !prev)}
              onHoverIndex={setHoveredDetIndex}
              onPinIndex={setPinnedDetIndex}
              onChangeLabelMode={setLabelMode}
              onClearClassFilter={() => setSelectedClass(null)}
              onSelectFile={handleSelectFile}
              onValidationError={(msg) => setPredictError(msg)}
              onOpenCamera={() => setIsCameraOpen(true)}
              activeHistoryId={activeHistoryId}
              activeHistoryCreatedAt={activeHistoryCreatedAt}
              note={note}
              onChangeNote={setNote}
              isSavingHistory={isSavingHistory}
              saveStatus={saveStatus}
              onSaveToHistory={() => void handleSaveToHistory()}
              onOpenHistoryTab={() => handleSelectRightTab("history")}
            />
          </div>

          <aside className="flex flex-col overflow-hidden rounded-xl border border-stone-200 bg-white dark:border-stone-800 dark:bg-[#171A21] lg:h-[calc(100dvh-4.75rem)] lg:min-h-[560px]">
            <div
              role="tablist"
              aria-label="Панель инспектора"
              className="flex shrink-0 overflow-x-auto border-b border-stone-200 px-2 dark:border-stone-800"
            >
              {RIGHT_TABS.map((tab, idx) => {
                const isSelected = rightTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    ref={(el) => {
                      tabRefs.current[tab.id] = el;
                    }}
                    type="button"
                    role="tab"
                    id={`tab-${tab.id}`}
                    aria-selected={isSelected}
                    tabIndex={isSelected ? 0 : -1}
                    onClick={() => handleSelectRightTab(tab.id)}
                    onKeyDown={(e) => handleTabKeyDown(e, idx)}
                    className={`inline-flex h-10 shrink-0 items-center gap-1.5 px-3 text-xs font-medium transition focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-stone-900 dark:focus-visible:outline-stone-200 ${
                      isSelected
                        ? "text-stone-900 dark:text-stone-100"
                        : "text-stone-500 hover:text-stone-800 dark:text-stone-400 dark:hover:text-stone-200"
                    }`}
                  >
                    <span>{tab.label}</span>
                    {tab.id === "history" && (
                      <span className="rounded bg-stone-100 px-1.5 py-0.5 font-mono text-[10px] tabular-nums text-stone-600 dark:bg-[#12151B] dark:text-stone-300">
                        {historyItems.length}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            <div className="flex-1 overflow-y-auto p-3.5">
              <div
                role="tabpanel"
                aria-labelledby="tab-summary"
                hidden={rightTab !== "summary"}
              >
                <StatsAndDisplayPlan
                  result={result}
                  previewUrl={previewUrl}
                  filename={currentFilename}
                  portionGrams={portionGrams}
                  nutritionRef={activeNutritionRef}
                  displayTargets={displayTargets}
                  onChangeDisplayTarget={handleChangeDisplayTarget}
                  onResetDisplayTargets={() =>
                    setDisplayTargets({ ...DEFAULT_DISPLAY_TARGETS })
                  }
                  hoveredIndex={hoveredDetIndex}
                  onHoverIndex={setHoveredDetIndex}
                  pinnedIndex={pinnedDetIndex}
                  onPinIndex={setPinnedDetIndex}
                  labelMode={labelMode}
                  selectedClass={selectedClass}
                  onToggleClassFilter={handleToggleClassFilter}
                />
              </div>

              <div
                role="tabpanel"
                aria-labelledby="tab-nutrition"
                hidden={rightTab !== "nutrition"}
              >
                <NutritionPanel
                  counts={result?.counts ?? null}
                  portionGrams={portionGrams}
                  nutritionRef={activeNutritionRef}
                  onChangePortionGrams={handleChangePortionGrams}
                  onResetPortionsByCount={() => {
                    if (!result) return;
                    setPortionGrams(
                      computeDefaultPortionGrams(
                        result.counts,
                        activeNutritionRef,
                      ),
                    );
                  }}
                />
              </div>

              <div
                role="tabpanel"
                aria-labelledby="tab-history"
                hidden={rightTab !== "history"}
              >
                <HistoryPanel
                  items={historyItems}
                  loading={historyLoading}
                  error={historyError}
                  activeRecordId={activeHistoryId}
                  openingRecordId={openingRecordId}
                  deletingRecordId={deletingRecordId}
                  onRefresh={() => void loadHistory()}
                  onOpenRecord={(id) => void handleOpenHistoryRecord(id)}
                  onDeleteRecord={(id) => void handleDeleteHistoryRecord(id)}
                  onExport={exportHistoryRecords}
                />
              </div>

              <div
                role="tabpanel"
                aria-labelledby="tab-model"
                hidden={rightTab !== "model"}
              >
                <ModelInfoPanel
                  modelInfo={modelInfo}
                  loading={modelInfoLoading}
                  error={modelInfoError}
                  onRetry={() => void loadModelInfo()}
                />
              </div>
            </div>
          </aside>
        </div>
      </main>

      <CameraCaptureModal
        isOpen={isCameraOpen}
        onClose={() => setIsCameraOpen(false)}
        onCapture={handleSelectFile}
      />
    </div>
  );
}

export default App;
