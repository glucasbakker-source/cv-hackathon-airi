from pathlib import Path

import numpy as np
from ultralytics import YOLO


def main() -> None:
    weights_path = Path("models/best.pt")
    if not weights_path.exists():
        raise FileNotFoundError("Файл models/best.pt не найден. Положи сюда веса от напарника.")

    model = YOLO(str(weights_path))
    metrics = model.val(data="data/data.yaml", split="val", conf=0.001, verbose=False)

    f1_curve = metrics.box.f1_curve.mean(axis=0)
    p_curve = metrics.box.p_curve.mean(axis=0)
    r_curve = metrics.box.r_curve.mean(axis=0)
    conf_axis = np.linspace(0.0, 1.0, len(f1_curve))

    best_idx = int(f1_curve.argmax())
    best_conf = float(conf_axis[best_idx])

    print("=== Подбор порога conf* на val ===")
    print(f"mAP@0.50: {metrics.box.map50:.3f} | mAP@0.50:0.95: {metrics.box.map:.3f}")
    print(
        f"Оптимальный conf* = {best_conf:.2f} | "
        f"Precision = {p_curve[best_idx]:.3f} | "
        f"Recall = {r_curve[best_idx]:.3f} | "
        f"F1 = {f1_curve[best_idx]:.3f}"
    )


if __name__ == "__main__":
    main()
