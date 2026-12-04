# Labeling Protocol — AtomAI Hack (Fruit Detection)

## 1. Target Classes (YOLO IDs `0..3`)
- `0: apple` — whole apple of any color or variety (red, green, yellow).
- `1: banana` — **individual whole banana**. In a bunch, EVERY distinguishable banana gets its own separate bounding box (NEVER one box for a whole bunch).
- `2: pear` — whole pear of any color or variety.
- `3: orange` — whole orange with peel. **Mandarins, tangerines, clementines, and lemons are NOT `orange` (leave unlabelled / background).**

## 2. Bounding Box Rules
1. Every distinguishable visible fruit gets its own tight bounding box around its visible pixels.
2. **Occluded objects:** label ONLY the visible part (do NOT guess hidden parts). Minor box overlap between adjacent fruits is expected and normal.
3. **Truncated objects at frame edge:** clip the bounding box strictly to the image boundary.
4. **Non-targets (DO NOT label):** fruit pictures on phone/laptop screens, juice cartons, packaging, stickers, posters, sliced/peeled pieces, or citrus lookalikes (mandarin/lemon/grapefruit).

## 3. Own Shooting & Anti-Leakage Quotas
- **Minimum own photos:** `>= 200` total (`>= 160` positive, `>= 40` empty/hard-negative frames), `>= 60` boxes per class.
- **Split quotas:**
  - `own_train`: `>= 150` own photos (`>= 30` empty, `>= 40` boxes per class).
  - `own_val`: `>= 50` own photos (`>= 10` empty, `>= 15` boxes per class).
- **Scene Grouping (0% Data Leakage):** Organize raw photos into folders by shooting scene/setup (`scene_u1_01`, `scene_u1_02`, ..., `scene_u2_01`, ...). All photos from the same scene/series stay strictly in ONE split (either `own_train` OR `own_val`).
- **Cross-Check:** Teammate reviews labels (especially banana bunches and empty frames) before finalizing `configs/splits.csv`.
