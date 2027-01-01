"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import type { NormalizedLandmark, PoseLandmarker } from "@mediapipe/tasks-vision";
import { useCamera } from "@/hooks/useCamera";
import { useWakeLock } from "@/hooks/useWakeLock";
import { CONNECTIONS, POINTS, POINT_INDICES, isVisible, loadPoseLandmarker } from "@/lib/pose";
import {
  RepCounter,
  type CounterEvent,
  type CounterPhase,
  type CounterSnapshot,
  type FormIssue,
} from "@/lib/repCounter";
import { sounds, unlockAudio } from "@/lib/sound";

type ModelStatus = "loading" | "ready" | "error";
type Summary = { reps: number; durationMs: number };
type Toast = { id: number; text: string; tone: "ok" | "warn" };

const COLOR_OK = "#3ddc84";
const COLOR_LINE = "rgba(61, 220, 132, 0.85)";
const COLOR_BAD = "rgba(255, 140, 50, 0.95)";

function drawSkeleton(
  ctx: CanvasRenderingContext2D,
  landmarks: NormalizedLandmark[] | undefined,
  width: number,
  height: number,
  formIssue: FormIssue,
) {
  ctx.clearRect(0, 0, width, height);
  if (!landmarks) return;

  const px = (lm: NormalizedLandmark) => [lm.x * width, lm.y * height] as const;
  const scale = Math.max(width, height) / 640;

  ctx.lineCap = "round";
  ctx.lineWidth = 5 * scale;
  for (const seg of CONNECTIONS) {
    const la = landmarks[seg.a];
    const lb = landmarks[seg.b];
    if (!isVisible(la) || !isVisible(lb)) continue;
    const [ax, ay] = px(la);
    const [bx, by] = px(lb);
    ctx.strokeStyle = seg.group === "body" && formIssue ? COLOR_BAD : COLOR_LINE;
    ctx.beginPath();
    ctx.moveTo(ax, ay);
    ctx.lineTo(bx, by);
    ctx.stroke();
  }

  for (const i of POINT_INDICES) {
    const lm = landmarks[i];
    if (!isVisible(lm)) continue;
    const [x, y] = px(lm);
    ctx.beginPath();
    ctx.arc(x, y, (i === POINTS.head ? 8 : 6) * scale, 0, Math.PI * 2);
    ctx.fillStyle = COLOR_OK;
    ctx.fill();
    ctx.lineWidth = 2 * scale;
    ctx.strokeStyle = "#0b0f14";
    ctx.stroke();
  }
}

function phaseTone(phase: CounterPhase): "ok" | "warn" | "info" {
  if (phase === "ready" || phase === "down") return "ok";
  if (phase === "calibrating") return "info";
  return "warn";
}

function formatDuration(ms: number): string {
  const total = Math.max(0, Math.round(ms / 1000));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${s.toString().padStart(2, "0")}`;
}

const REJECT_TEXT: Record<string, string> = {
  knees: "Not counted: full pushups only, knees off the floor",
  "hips-sagging": "Not counted: hips sagged, keep your body straight",
  "hips-piking": "Not counted: hips too high, keep your body straight",
  "hands-moved": "Not counted: keep your hands planted",
  "too-fast": "Not counted: that was a glitch",
  "lost-tracking": "Not counted: lost sight of you mid-rep",
};

export default function CameraTracker() {
  const [enabled, setEnabled] = useState(false);
  const { stream, error: cameraError } = useCamera(enabled);
  useWakeLock(enabled);

  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const landmarkerRef = useRef<PoseLandmarker | null>(null);
  const counterRef = useRef<RepCounter>(new RepCounter());
  const soundOnRef = useRef(true);
  const sessionStartRef = useRef<number | null>(null);
  const toastIdRef = useRef(0);

  const [modelStatus, setModelStatus] = useState<ModelStatus>("loading");
  const [snap, setSnap] = useState<CounterSnapshot>(counterRef.current.snapshot);
  const [fps, setFps] = useState(0);
  const [soundOn, setSoundOn] = useState(true);
  const [toast, setToast] = useState<Toast | null>(null);
  const [repFlash, setRepFlash] = useState(0);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [showDebug, setShowDebug] = useState(false);

  useEffect(() => {
    soundOnRef.current = soundOn;
  }, [soundOn]);

  // Download the model straight away so it's ready when the camera is.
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

  // Clear a toast after a moment.
  useEffect(() => {
    if (!toast) return;
    const id = setTimeout(() => setToast((t) => (t?.id === toast.id ? null : t)), 1800);
    return () => clearTimeout(id);
  }, [toast]);

  // Attach the stream to the <video>.
  useEffect(() => {
    const video = videoRef.current;
    if (!video || !stream) return;
    video.srcObject = stream;
    video.play().catch(() => {});
    return () => {
      video.srcObject = null;
    };
  }, [stream]);

  const showToast = useCallback((text: string, tone: "ok" | "warn") => {
    toastIdRef.current += 1;
    setToast({ id: toastIdRef.current, text, tone });
  }, []);

  const handleEvents = useCallback(
    (events: CounterEvent[], now: number) => {
      for (const ev of events) {
        if (ev.type === "rep") {
          if (soundOnRef.current) sounds.rep();
          setRepFlash((n) => n + 1);
        } else if (ev.type === "calibrated") {
          if (soundOnRef.current) sounds.ready();
          if (sessionStartRef.current === null) sessionStartRef.current = now;
          showToast("Counting! Go", "ok");
        } else if (ev.type === "shallow") {
          if (soundOnRef.current) sounds.miss();
          showToast("Go lower: elbows to 90°", "warn");
        } else if (ev.type === "rejected") {
          if (soundOnRef.current) sounds.miss();
          showToast(REJECT_TEXT[ev.reason] ?? "Not counted", "warn");
        }
      }
    },
    [showToast],
  );

  // Detection → counting → drawing loop.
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

    const loop = () => {
      rafId = requestAnimationFrame(loop);
      const landmarker = landmarkerRef.current;
      if (!landmarker || video.readyState < 2) return;

      if (canvas.width !== video.videoWidth || canvas.height !== video.videoHeight) {
        canvas.width = video.videoWidth;
        canvas.height = video.videoHeight;
      }
      if (video.currentTime === lastVideoTime) return;
      lastVideoTime = video.currentTime;

      const now = performance.now();
      const timestamp = now > lastTimestamp ? now : lastTimestamp + 1;
      lastTimestamp = timestamp;

      let landmarks: NormalizedLandmark[] | undefined;
      try {
        landmarks = landmarker.detectForVideo(video, timestamp).landmarks[0];
      } catch (err) {
        console.error("Pose detection error:", err);
        return;
      }

      const counter = counterRef.current;
      const events = counter.update(landmarks, video.videoWidth, video.videoHeight, now);
      drawSkeleton(ctx, landmarks, canvas.width, canvas.height, counter.snapshot.formIssue);
      frames += 1;

      if (events.length > 0) handleEvents(events, now);

      // Update the UI immediately on events, otherwise ~10×/sec.
      if (events.length > 0 || now - lastUiUpdate > 100) {
        lastUiUpdate = now;
        setSnap(counter.snapshot);
      }
      const elapsed = now - fpsWindowStart;
      if (elapsed >= 1000) {
        setFps(Math.round((frames * 1000) / elapsed));
        frames = 0;
        fpsWindowStart = now;
      }
    };

    rafId = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(rafId);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
    };
  }, [stream, modelStatus, handleEvents]);

  const start = () => {
    unlockAudio(); // must happen inside a tap
    counterRef.current.reset();
    sessionStartRef.current = null;
    setSnap(counterRef.current.snapshot);
    setSummary(null);
    setEnabled(true);
  };

  const resetCount = () => {
    counterRef.current.reset();
    sessionStartRef.current = null;
    setSnap(counterRef.current.snapshot);
  };

  const finish = () => {
    const started = sessionStartRef.current;
    setSummary({
      reps: counterRef.current.snapshot.count,
      durationMs: started === null ? 0 : performance.now() - started,
    });
    setEnabled(false);
  };

  // ----- Summary -----
  if (summary) {
    const pace = summary.reps > 0 ? summary.durationMs / 1000 / summary.reps : 0;
    return (
      <div className="summary">
        <p className="summary__label">Set complete</p>
        <p className="summary__count">{summary.reps}</p>
        <p className="summary__unit">{summary.reps === 1 ? "pushup" : "pushups"}</p>
        <div className="summary__stats">
          <div>
            <span className="summary__stat">{formatDuration(summary.durationMs)}</span>
            <span className="summary__statLabel">time</span>
          </div>
          <div>
            <span className="summary__stat">{pace ? `${pace.toFixed(1)}s` : "—"}</span>
            <span className="summary__statLabel">per rep</span>
          </div>
        </div>
        <p className="tracker__note">Saving sets to your history arrives with workout modes.</p>
        <button type="button" className="btn btn--primary" onClick={start}>
          Start another set
        </button>
        <Link href="/" className="btn btn--ghost">
          Done
        </Link>
      </div>
    );
  }

  // ----- Pre-start -----
  if (!enabled) {
    return (
      <div className="tracker-intro">
        <div className="tracker-intro__art" aria-hidden="true">
          <span>📱</span>
        </div>
        <h2>Quick setup</h2>
        <ol className="tracker-intro__steps">
          <li>
            Turn your phone sideways and lean it on the floor about 1.5–2 m to your side, screen
            facing you, so it sees you side-on from head to feet.
          </li>
          <li>Tap Start, get into the top of a pushup and hold still for a second.</li>
          <li>
            Go! Only full pushups count: elbows to 90°, body straight, knees off the floor. Each
            one beeps.
          </li>
        </ol>
        <button type="button" className="btn btn--primary" onClick={start}>
          Start
        </button>
        {modelStatus === "error" && (
          <p className="tracker__error">
            The pose model failed to download. Check your connection and reload.
          </p>
        )}
      </div>
    );
  }

  // ----- Camera error -----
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

  // ----- Live -----
  const live = modelStatus === "ready" && !!stream;
  const counting = snap.phase === "ready" || snap.phase === "down";
  const meter = Math.min(snap.depth, 1.15) / 1.15;
  const target = 1 / 1.15;

  return (
    <div className="tracker">
      <div className="tracker__stage">
        <video ref={videoRef} className="tracker__video" playsInline muted autoPlay />
        <canvas ref={canvasRef} className="tracker__overlay" />

        {!live && modelStatus !== "error" && (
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

        {live && (
          <>
            <div className="tracker__hud">
              <span className={`pill pill--${phaseTone(snap.phase)}`}>{snap.guidance}</span>
              <button
                type="button"
                className="pill pill--dim tracker__sound"
                onClick={() => setSoundOn((v) => !v)}
                aria-label={soundOn ? "Mute beeps" : "Unmute beeps"}
              >
                {soundOn ? "🔊" : "🔇"}
              </button>
            </div>

            <div className={`tracker__count ${counting ? "" : "tracker__count--idle"}`}>
              <span key={repFlash} className="tracker__countNum">
                {snap.count}
              </span>
            </div>

            {snap.phase === "calibrating" && (
              <div className="tracker__calib">
                <div
                  className="tracker__calibFill"
                  style={{ width: `${Math.round(snap.calibrationProgress * 100)}%` }}
                />
              </div>
            )}

            {counting && (
              <div className="meter" aria-hidden="true">
                <div
                  className={`meter__fill ${snap.depth >= 1 ? "meter__fill--ok" : ""}`}
                  style={{ height: `${meter * 100}%` }}
                />
                <div className="meter__target" style={{ top: `${target * 100}%` }} />
              </div>
            )}

            {toast && (
              <div key={toast.id} className={`tracker__toast tracker__toast--${toast.tone}`}>
                {toast.text}
              </div>
            )}

            {showDebug && snap.debug && (
              <div className="tracker__debug">
                <div>side: {snap.debug.side}</div>
                <div>elbow: {snap.debug.elbow}°</div>
                <div>knee: {snap.debug.kneeAngle}°</div>
                <div>knee height: {snap.debug.kneeHeight}</div>
                <div>hip offset: {snap.debug.hipOffset}</div>
                <div>knee offset: {snap.debug.kneeOffset}</div>
                <div>body↔floor: {snap.debug.bodyToFloor}°</div>
                <div>tilt: {snap.debug.tilt}°</div>
                <div>frame: {snap.debug.portraitFrame ? "portrait" : "landscape"}</div>
                <div>form: {snap.formIssue ?? "ok"}</div>
              </div>
            )}

            <button
              type="button"
              className="tracker__fps"
              onClick={() => setShowDebug((v) => !v)}
              aria-label="Show measurements"
            >
              {fps} fps {showDebug ? "▾" : "▸"}
            </button>
          </>
        )}
      </div>

      <div className="tracker__actions">
        <button type="button" className="btn btn--ghost" onClick={resetCount}>
          Reset
        </button>
        <button type="button" className="btn btn--primary" onClick={finish}>
          Finish
        </button>
      </div>
    </div>
  );
}
