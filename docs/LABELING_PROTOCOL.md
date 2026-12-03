# Labeling Protocol

1. Every visible target object gets its own tight bounding box.
2. Occluded objects: label ONLY the visible part (do not guess hidden contours).
3. Objects touching the image edge: clip the bounding box strictly to the image boundary.
4. Background frames: include 5-10% negative images with zero target objects to suppress false positives.
5. Cross-check: second teammate reviews labels before dataset export.
6. Split rule: group-aware split strictly by `scene_id` / video source (`0% Data Leakage`).
