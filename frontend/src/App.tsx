import { useCallback, useEffect, useRef, useState } from "react";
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
import { DetectionViewport } from "./components/DetectionViewport";
import { type AppTab, Header } from "./components/Header";
import { HistoryPanel } from "./components/HistoryPanel";
import { ModelInfoPanel } from "./components/ModelInfoPanel";
import { NutritionPanel } from "./components/NutritionPanel";
import { StatsAndDisplayPlan } from "./components/StatsAndDisplayPlan";
import { ThresholdControls } from "./components/ThresholdControls";
import { UploadAndDemos } from "./components/UploadAndDemos";
import {
  DEFAULT_CONF,
  DEFAULT_DISPLAY_TARGETS,
  DISPLAY_TARGETS_STORAGE_KEY,
  FALLBACK_NUTRITION_REFERENCE,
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
import { computeDefaultPortionGrams } from "./utils/export";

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

export function App() {
  const [activeTab, setActiveTab] = useState<AppTab>("inspector");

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
  const [showBoxes, setShowBoxes] = useState(true);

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

  const runInference = useCallback(async (file: File, targetConf: number) => {
    predictAbortRef.current?.abort();
    const controller = new AbortController();
    predictAbortRef.current = controller;

    setIsPredicting(true);
    setPredictError(null);
    setSaveStatus(null);
    setHoveredDetIndex(null);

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
      setSelectedFile(file);
      setCurrentFilename(file.name);
      setObjectPreviewFromFile(file);
      setResult(null);
      setSaveStatus(null);
      void runInference(file, conf);
    },
    [conf, runInference, setObjectPreviewFromFile],
  );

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
        setActiveTab("inspector");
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

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <Header
        health={health}
        healthLoading={healthLoading}
        healthError={healthError}
        onRetryHealth={() => void loadHealth()}
        activeTab={activeTab}
        onSelectTab={(tab) => {
          setActiveTab(tab);
          if (tab === "history") {
            void loadHistory();
          }
        }}
        historyCount={historyItems.length}
      />

      <main className="mx-auto max-w-7xl px-4 py-5 sm:px-6">
        <div
          role="tabpanel"
          aria-labelledby="tab-inspector"
          hidden={activeTab !== "inspector"}
        >
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            <div className="space-y-5 lg:col-span-8">
              <UploadAndDemos
                activeDemoId={activeDemoId}
                currentFilename={currentFilename}
                isPredicting={isPredicting}
                onSelectFile={handleSelectFile}
                onSelectDemo={(demo) => void handleSelectDemo(demo)}
                onValidationError={(msg) => setPredictError(msg)}
              />

              <ThresholdControls
                conf={conf}
                defaultConf={health?.default_conf ?? DEFAULT_CONF}
                hasImage={Boolean(selectedFile || activeHistoryImageUrl)}
                isPredicting={isPredicting}
                onChangeConf={handleChangeConf}
                onRerun={handleRerun}
              />

              <DetectionViewport
                previewUrl={previewUrl}
                filename={currentFilename}
                result={result}
                isPredicting={isPredicting}
                error={predictError}
                hoveredIndex={hoveredDetIndex}
                showBoxes={showBoxes}
                onToggleBoxes={() => setShowBoxes((prev) => !prev)}
                onHoverIndex={setHoveredDetIndex}
                activeHistoryId={activeHistoryId}
                activeHistoryCreatedAt={activeHistoryCreatedAt}
                note={note}
                onChangeNote={setNote}
                isSavingHistory={isSavingHistory}
                saveStatus={saveStatus}
                onSaveToHistory={() => void handleSaveToHistory()}
                onOpenHistoryTab={() => {
                  setActiveTab("history");
                  void loadHistory();
                }}
              />
            </div>

            <aside className="space-y-5 lg:col-span-4">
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
              />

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

              <ModelInfoPanel
                modelInfo={modelInfo}
                loading={modelInfoLoading}
                error={modelInfoError}
                onRetry={() => void loadModelInfo()}
              />
            </aside>
          </div>
        </div>

        <div
          role="tabpanel"
          aria-labelledby="tab-history"
          hidden={activeTab !== "history"}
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
            onGoToInspector={() => setActiveTab("inspector")}
          />
        </div>
      </main>
    </div>
  );
}

export default App;
