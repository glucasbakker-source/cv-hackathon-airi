import { useCallback, useEffect, useId, useRef, useState } from "react";
import { AlertCircle, Camera, Loader2, RefreshCw, X } from "lucide-react";

interface CameraCaptureModalProps {
  isOpen: boolean;
  onClose: () => void;
  onCapture: (file: File) => void;
}

function describeCameraError(err: unknown): string {
  if (err instanceof DOMException) {
    if (err.name === "NotAllowedError" || err.name === "PermissionDeniedError") {
      return "Доступ к камере запрещён. Разрешите доступ в настройках браузера или загрузите готовое фото файлом.";
    }
    if (err.name === "NotFoundError" || err.name === "DevicesNotFoundError") {
      return "Камера не найдена на этом устройстве. Подключите веб-камеру или загрузите фото с диска.";
    }
    if (err.name === "NotReadableError" || err.name === "TrackStartError") {
      return "Камера занята другим приложением. Закройте его и нажмите «Повторить».";
    }
  }
  return "Не удалось запустить веб-камеру. Проверьте подключение и права доступа или загрузите фото файлом.";
}

export function CameraCaptureModal({
  isOpen,
  onClose,
  onCapture,
}: CameraCaptureModalProps) {
  const titleId = useId();
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const [cameraError, setCameraError] = useState<string | null>(null);
  const [isConnecting, setIsConnecting] = useState(false);
  const [videoReady, setVideoReady] = useState(false);
  const [isCapturing, setIsCapturing] = useState(false);
  const [retryNonce, setRetryNonce] = useState(0);

  const stopStream = useCallback(() => {
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setVideoReady(false);
  }, []);

  // Light-dismiss fallback for browsers without native <dialog closedby="any">
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog || "closedBy" in HTMLDialogElement.prototype) return;

    const isOutside = (e: PointerEvent) => {
      const rect = dialog.getBoundingClientRect();
      return (
        e.clientX < rect.left ||
        e.clientX > rect.right ||
        e.clientY < rect.top ||
        e.clientY > rect.bottom
      );
    };

    let pressedOutside = false;
    const handlePointerDown = (e: PointerEvent) => {
      pressedOutside = isOutside(e);
    };
    const handlePointerUp = (e: PointerEvent) => {
      if (pressedOutside && isOutside(e)) {
        dialog.close();
      }
      pressedOutside = false;
    };

    dialog.addEventListener("pointerdown", handlePointerDown);
    dialog.addEventListener("pointerup", handlePointerUp);
    return () => {
      dialog.removeEventListener("pointerdown", handlePointerDown);
      dialog.removeEventListener("pointerup", handlePointerUp);
    };
  }, []);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (!isOpen) {
      stopStream();
      if (dialog.open) {
        dialog.close();
      }
      return;
    }

    if (!dialog.open) {
      dialog.showModal();
    }

    let cancelled = false;

    const startCamera = async () => {
      stopStream();
      setCameraError(null);
      setIsConnecting(true);
      setVideoReady(false);

      if (!navigator.mediaDevices?.getUserMedia) {
        setIsConnecting(false);
        setCameraError(
          "Доступ к веб-камере недоступен в текущем браузере или окружении. Загрузите готовое фото файлом.",
        );
        return;
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: "environment" },
            width: { ideal: 1280 },
            height: { ideal: 720 },
          },
          audio: false,
        });

        if (cancelled) {
          for (const track of stream.getTracks()) {
            track.stop();
          }
          return;
        }

        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {
            // Autoplay with muted+playsInline may settle on loadedmetadata.
          });
        }
      } catch (err) {
        if (!cancelled) {
          setCameraError(describeCameraError(err));
        }
      } finally {
        if (!cancelled) {
          setIsConnecting(false);
        }
      }
    };

    void startCamera();

    return () => {
      cancelled = true;
      stopStream();
    };
  }, [isOpen, retryNonce, stopStream]);

  const handleDialogClose = () => {
    stopStream();
    setIsCapturing(false);
    onClose();
  };

  const handleCaptureFrame = () => {
    const video = videoRef.current;
    if (!video || !videoReady || isCapturing) return;

    const width = video.videoWidth || 1280;
    const height = video.videoHeight || 720;
    if (width <= 0 || height <= 0) {
      setCameraError("Камера ещё не передаёт изображение. Попробуйте снова.");
      return;
    }

    setIsCapturing(true);
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      setIsCapturing(false);
      setCameraError("Браузер не поддерживает захват кадра через Canvas.");
      return;
    }

    ctx.drawImage(video, 0, 0, width, height);
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          setIsCapturing(false);
          setCameraError("Не удалось сформировать JPEG-снимок с камеры.");
          return;
        }
        const file = new File([blob], "camera-capture.jpg", {
          type: "image/jpeg",
        });
        stopStream();
        if (dialogRef.current?.open) {
          dialogRef.current.close();
        }
        setIsCapturing(false);
        onCapture(file);
      },
      "image/jpeg",
      0.92,
    );
  };

  return (
    <dialog
      ref={dialogRef}
      {...({ closedby: "any" } as Record<string, string>)}
      aria-labelledby={titleId}
      onClose={handleDialogClose}
      className="m-auto w-[min(92vw,520px)] rounded-xl border border-stone-200 bg-white p-0 text-stone-900 shadow-sm dark:border-stone-800 dark:bg-[#171A21] dark:text-stone-100"
    >
      <div className="flex items-center justify-between border-b border-stone-200 px-4 py-3 dark:border-stone-800">
        <div className="flex items-center gap-2">
          <Camera className="h-4 w-4 text-stone-700 dark:text-stone-300" />
          <h1
            id={titleId}
            className="text-sm font-semibold text-stone-900 dark:text-stone-100"
          >
            Снимок с веб-камеры
          </h1>
        </div>
        <button
          type="button"
          onClick={() => dialogRef.current?.close()}
          aria-label="Закрыть окно камеры"
          className="rounded-md p-1 text-stone-500 transition hover:bg-stone-100 hover:text-stone-900 focus-visible:outline-2 focus-visible:outline-stone-900 dark:text-stone-400 dark:hover:bg-[#222733] dark:hover:text-stone-100 dark:focus-visible:outline-stone-200"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="p-4">
        <div className="relative aspect-video w-full overflow-hidden rounded-lg border border-stone-200 bg-[#F0EFEA] dark:border-stone-800 dark:bg-[#111318]">
          <video
            ref={videoRef}
            muted
            playsInline
            onLoadedMetadata={() => setVideoReady(true)}
            onCanPlay={() => setVideoReady(true)}
            className={`h-full w-full object-cover ${
              cameraError ? "hidden" : "block"
            }`}
          />

          {isConnecting && !cameraError && (
            <div className="absolute inset-0 flex items-center justify-center bg-[#F0EFEA]/90 text-xs font-medium text-stone-700 dark:bg-[#111318]/90 dark:text-stone-200">
              <Loader2 className="mr-2 h-4 w-4 animate-spin text-stone-700 dark:text-stone-300" />
              Подключение камеры...
            </div>
          )}

          {cameraError && (
            <div className="flex h-full flex-col items-center justify-center px-5 text-center">
              <AlertCircle className="mb-2 h-5 w-5 text-rose-600 dark:text-rose-400" />
              <p className="text-xs leading-relaxed text-stone-700 dark:text-stone-300">
                {cameraError}
              </p>
              <button
                type="button"
                onClick={() => setRetryNonce((n) => n + 1)}
                className="mt-3 inline-flex items-center gap-1.5 rounded-lg border border-stone-200 bg-white px-3 py-1.5 text-xs font-medium text-stone-800 transition hover:bg-stone-100 dark:border-stone-700 dark:bg-[#171A21] dark:text-stone-200 dark:hover:bg-[#222733]"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Повторить
              </button>
            </div>
          )}
        </div>

        <p className="mt-2.5 text-[11px] text-stone-500 dark:text-stone-400">
          Наведите камеру на выкладку или порцию фруктов — кадр будет сохранён в
          JPEG и сразу отправлен на распознавание.
        </p>

        <div className="mt-3.5 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={() => dialogRef.current?.close()}
            className="rounded-lg border border-stone-200 bg-white px-3 py-1.5 text-xs font-medium text-stone-700 transition hover:bg-stone-100 dark:border-stone-800 dark:bg-[#12151B] dark:text-stone-300 dark:hover:bg-[#1E222B]"
          >
            Отмена
          </button>
          <button
            type="button"
            autoFocus
            disabled={!videoReady || Boolean(cameraError) || isCapturing}
            onClick={handleCaptureFrame}
            className="inline-flex items-center gap-1.5 rounded-lg bg-stone-900 px-3.5 py-1.5 text-xs font-medium text-white transition hover:bg-stone-800 disabled:cursor-not-allowed disabled:opacity-45 dark:bg-stone-100 dark:text-stone-950 dark:hover:bg-white"
          >
            {isCapturing ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Camera className="h-3.5 w-3.5" />
            )}
            Снять и распознать
          </button>
        </div>
      </div>
    </dialog>
  );
}
