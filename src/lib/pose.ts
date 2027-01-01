import type { PoseLandmarker, NormalizedLandmark } from "@mediapipe/tasks-vision";

// Keep the wasm version in lockstep with the installed npm package.
const MEDIAPIPE_VERSION = "1.5.0";
const WASM_BASE = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MEDIAPIPE_VERSION}/wasm`;
// "Full" is more accurate (especially when the head hides the shoulders at the
// bottom of a rep); "lite" is the fallback if it can't be loaded.
const MODEL_URLS = [
  "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_full/float16/1/pose_landmarker_full.task",
  "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task",
];

/** The 7 points we track, using MediaPipe's pose landmark indices. */
export const POINTS = {
  head: 0, // nose
  leftShoulder: 11,
  rightShoulder: 12,
  leftElbow: 13,
  rightElbow: 14,
  leftWrist: 15,
  rightWrist: 16,
} as const;

export type PointName = keyof typeof POINTS;
export const POINT_INDICES: number[] = Object.values(POINTS);
export const TOTAL_POINTS = POINT_INDICES.length;

/** Skeleton lines between tracked points (head→neck is drawn separately). */
export const CONNECTIONS: [number, number][] = [
  [POINTS.leftShoulder, POINTS.rightShoulder],
  [POINTS.leftShoulder, POINTS.leftElbow],
  [POINTS.leftElbow, POINTS.leftWrist],
  [POINTS.rightShoulder, POINTS.rightElbow],
  [POINTS.rightElbow, POINTS.rightWrist],
];

/** A landmark counts as "seen" when the model is reasonably sure it's visible. */
export const VISIBILITY_THRESHOLD = 0.5;

export function isVisible(lm: NormalizedLandmark | undefined): lm is NormalizedLandmark {
  return !!lm && (lm.visibility ?? 0) >= VISIBILITY_THRESHOLD;
}

export function countVisible(landmarks: NormalizedLandmark[] | undefined): number {
  if (!landmarks) return 0;
  return POINT_INDICES.reduce((n, i) => (isVisible(landmarks[i]) ? n + 1 : n), 0);
}

let landmarkerPromise: Promise<PoseLandmarker> | null = null;

/**
 * Loads the pose model once and reuses it. Browser-only: the package is
 * imported dynamically so it never runs during the server render.
 * Tries the GPU first and falls back to CPU on devices without WebGL support.
 */
export function loadPoseLandmarker(): Promise<PoseLandmarker> {
  if (!landmarkerPromise) {
    landmarkerPromise = (async () => {
      const { FilesetResolver, PoseLandmarker } = await import("@mediapipe/tasks-vision");
      const fileset = await FilesetResolver.forVisionTasks(WASM_BASE);

      const create = (modelAssetPath: string, delegate: "GPU" | "CPU") =>
        PoseLandmarker.createFromOptions(fileset, {
          baseOptions: { modelAssetPath, delegate },
          runningMode: "VIDEO",
          numPoses: 1,
          minPoseDetectionConfidence: 0.5,
          minPosePresenceConfidence: 0.5,
          minTrackingConfidence: 0.5,
        });

      let lastError: unknown;
      for (const url of MODEL_URLS) {
        for (const delegate of ["GPU", "CPU"] as const) {
          try {
            return await create(url, delegate);
          } catch (err) {
            console.warn(`Pose model failed (${delegate}, ${url.split("/").pop()})`, err);
            lastError = err;
          }
        }
      }
      throw lastError;
    })();

    // Allow a retry if loading failed (e.g. flaky network).
    landmarkerPromise.catch(() => {
      landmarkerPromise = null;
    });
  }
  return landmarkerPromise;
}
