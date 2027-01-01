"use client";

import { useEffect, useRef, useState } from "react";
import type { NormalizedLandmark, PoseLandmarker } from "@mediapipe/tasks-vision";
import { useCamera } from "@/hooks/useCamera";
import { useWakeLock } from "@/hooks/useWakeLock";
import {
  CONNECTIONS,
  POINTS,
  POINT_INDICES,
  TOTAL_POINTS,
  countVisible,
  isVisible,
  loadPoseLandmarker,
} from "@/lib/pose";

type ModelStatus = "loading" | "ready" | "error";

const COLOR_OK = "#3ddc84";
const COLOR_LINE = "rgba(61, 220, 132, 0.85)";
const COLOR_WEAK = "rgba(255, 255, 255, 0.35)";

function drawSkeleton(
  ctx: CanvasRenderingContext2D,
  landmarks: NormalizedLandmark[] | undefined,
  width: number,
  height: number,
) {
  ctx.clearRect(0, 0, width, height);
  if (!landmarks) return;

  const px = (lm: NormalizedLandmark) => [lm.x * width, lm.y * height] as const;
  const scale = Math.max(width, height) / 640;

  // Limbs
  ctx.lineCap = "round";
  ctx.lineWidth = 5 * scale;
  ctx.strokeStyle = COLOR_LINE;
  for (const [a, b] of CONNECTIONS) {
    const la = landmarks[a];
    const lb = landmarks[b];
    if (!isVisible(la) || !isVisible(lb)) continue;
    const [ax, ay] = px(la);
    const [bx, by] = px(lb);
    ctx.beginPath();
    ctx.moveTo(ax, ay);
    ctx.lineTo(bx, by);
    ctx.stroke();
  }

  // Neck: head to the midpoint between the shoulders
  const head = landmarks[POINTS.head];
  const ls = landmarks[POINTS.leftShoulder];
  const rs = landmarks[POINTS.rightShoulder];
  if (isVisible(head) && isVisible(ls) && isVisible(rs)) {
    const [hx, hy] = px(head);
    const mx = ((ls.x + rs.x) / 2) * width;
    const my = ((ls.y + rs.y) / 2) * height;
    ctx.beginPath();
    ctx.moveTo(hx, hy);
    ctx.lineTo(mx, my);
    ctx.stroke();
  }

  // Joints
  for (const i of POINT_INDICES) {
    const lm = landmarks[i];
    if (!lm) continue;
    const [x, y] = px(lm);
    const visible = isVisible(lm);
    ctx.beginPath();
    ctx.arc(x, y, (i === POINTS.head ? 9 : 7) * scale, 0, Math.PI * 2);
    ctx.fillStyle = visible ? COLOR_OK : COLOR_WEAK;
    ctx.fill();
    ctx.lineWidth = 2 * scale;
    ctx.strokeStyle = "#0b0f14";
    ctx.stroke();
  }
}

export default function CameraTracker() {
  const [enabled, setEnabled] = useState(false);
  const { stream, error: cameraError } = useCamera(enabled);
  useWakeLock(enabled);

  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const landmarkerRef = useRef<PoseLandmarker | null>(null);

  const [modelStatus, setModelStatus] = useState<ModelStatus>("loading");
  const [visibleCount, setVisibleCount] = useState(0);
  const [fps, setFps] = useState(0);

  // Start downloading the model immediately so it's ready by the time the
  // user grants camera access.
  useEffect(() => {
    let cancelled = false;
    loadPoseLandmarker()
      .then((lm) => {
        if (cancelled) return;
        landmarkerRef.current = lm;
        setModelStatus("ready");
      })
      .catch((err) => {
        console.error("Failed to load pose model:", err);
        if (!cancelled) setModelStatus("error");
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Attach the camera stream to the <video>.
  useEffect(() => {
    const video = videoRef.current;
    if (!video || !stream) return;
    video.srcObject = stream;
    video.play().catch(() => {
      /* autoplay is allowed for muted inline video; ignore transient errors */
    });
    return () => {
      video.srcObject = null;
    };
  }, [stream]);

  // Detection + drawing loop.
  useEffect(() => {
    if (!stream || modelStatus !== "ready") return;
    const video = videoRef.current;
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!video || !canvas || !ctx) return;

    let rafId = 0;
    let lastVideoTime = -1;
    let lastTimestamp = 0;
    let frames = 0;
    let fpsWindowStart = performance.now();
    let lastUiUpdate = 0;
    let latestVisible = 0;

    const loop = () => {
      rafId = requestAnimationFrame(loop);
      const landmarker = landmarkerRef.current;
      if (!landmarker || video.readyState < 2) return;

      // Match the canvas to the camera resolution so points line up.
      if (canvas.width !== video.videoWidth || canvas.height !== video.videoHeight) {
        canvas.width = video.videoWidth;
        canvas.height = video.videoHeight;
      }

      // Only run inference when there's a new frame.
      if (video.currentTime === lastVideoTime) return;
      lastVideoTime = video.currentTime;

      // MediaPipe requires strictly increasing timestamps.
      const now = performance.now();
      const timestamp = now > lastTimestamp ? now : lastTimestamp + 1;
      lastTimestamp = timestamp;

      let landmarks: NormalizedLandmark[] | undefined;
      try {
        const result = landmarker.detectForVideo(video, timestamp);
        landmarks = result.landmarks[0];
      } catch (err) {
        console.error("Pose detection error:", err);
        return;
      }

      drawSkeleton(ctx, landmarks, canvas.width, canvas.height);
      latestVisible = countVisible(landmarks);
      frames += 1;

      // Throttle React state updates to ~4/sec to keep the loop smooth.
      if (now - lastUiUpdate > 250) {
        lastUiUpdate = now;
        setVisibleCount(latestVisible);
        const elapsed = now - fpsWindowStart;
        if (elapsed >= 1000) {
          setFps(Math.round((frames * 1000) / elapsed));
          frames = 0;
          fpsWindowStart = now;
        }
      }
    };

    rafId = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(rafId);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
    };
  }, [stream, modelStatus]);

  const allVisible = visibleCount === TOTAL_POINTS;

  // ----- Pre-start screen -----
  if (!enabled) {
    return (
      <div className="tracker-intro">
        <div className="tracker-intro__art" aria-hidden="true">
          <span>📷</span>
        </div>
        <h2>Set up your camera</h2>
        <ol className="tracker-intro__steps">
          <li>Place your phone on the floor, about 1–1.5 m in front of you.</li>
          <li>Prop it up so the front camera faces you.</li>
          <li>Get into pushup position — head, shoulders and arms in view.</li>
        </ol>
        <button type="button" className="btn btn--primary" onClick={() => setEnabled(true)}>
          Start camera
        </button>
        {modelStatus === "error" && (
          <p className="tracker__error">
            The pose model failed to download. Check your connection and reload.
          </p>
        )}
      </div>
    );
  }

  // ----- Camera errors -----
  if (cameraError) {
    return (
      <div className="tracker-intro">
        <h2>Camera unavailable</h2>
        <p className="tracker__error">{cameraError}</p>
        <button type="button" className="btn btn--ghost" onClick={() => setEnabled(false)}>
          Back
        </button>
      </div>
    );
  }

  // ----- Live view -----
  return (
    <div className="tracker">
      <div className="tracker__stage">
        <video ref={videoRef} className="tracker__video" playsInline muted autoPlay />
        <canvas ref={canvasRef} className="tracker__overlay" />

        {(modelStatus === "loading" || !stream) && (
          <div className="tracker__loading">
            <div className="spinner" />
            <span>{!stream ? "Starting camera…" : "Loading pose model…"}</span>
          </div>
        )}

        {modelStatus === "error" && (
          <div className="tracker__loading">
            <span className="tracker__error">
              The pose model failed to download. Check your connection and reload.
            </span>
          </div>
        )}

        {modelStatus === "ready" && stream && (
          <div className="tracker__hud">
            <span className={`pill ${allVisible ? "pill--ok" : "pill--warn"}`}>
              {allVisible
                ? "All 7 points tracked"
                : `${visibleCount}/${TOTAL_POINTS} points · move so head, shoulders & arms are in view`}
            </span>
            <span className="pill pill--dim">{fps} fps</span>
          </div>
        )}
      </div>

      <div className="tracker__footer">
        <p className="tracker__note">
          Tracking preview — rep counting arrives in the next build.
        </p>
        <button type="button" className="btn btn--ghost" onClick={() => setEnabled(false)}>
          Stop camera
        </button>
      </div>
    </div>
  );
}
