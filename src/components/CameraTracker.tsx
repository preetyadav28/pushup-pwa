"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import type { NormalizedLandmark, PoseLandmarker } from "@mediapipe/tasks-vision";
import { useCamera } from "@/hooks/useCamera";
import { useWakeLock } from "@/hooks/useWakeLock";
import { CONNECTIONS, POINTS, POINT_INDICES, isVisible, loadPoseLandmarker } from "@/lib/pose";
import {
  RepCounter,
  type Attempt,
  type CounterEvent,
  type CounterPhase,
  type CounterSnapshot,
  type FormIssue,
} from "@/lib/repCounter";
import { say, sounds, stopSpeech, unlockAudio, unlockSpeech } from "@/lib/sound";
import { useAuth } from "@/context/AuthContext";
import { requestMotionAccess, watchPhysicalOrientation } from "@/lib/motion";
import {
  buildSet,
  saveSet,
  type MotionSensor,
  type NewSet,
  type RepDetail,
  type SetFlags,
  type SetMode,
} from "@/lib/sets";
import { APP_VERSION } from "@/lib/version";

type ModelStatus = "loading" | "ready" | "error";
type SaveState =
  | { status: "idle" }
  | { status: "saving" }
  | { status: "synced" }
  | { status: "queued" }
  | { status: "error"; message: string };

type Summary = {
  reps: number;
  durationMs: number;
  attempts: Attempt[];
  straightArm: number | null;
  set: NewSet | null;
  flags: SetFlags;
};

export type ChallengeInfo = { date: string; dayOfYear: number; target: number };

type Props = {
  mode: SetMode;
  /** Today's date/target, captured by the page. */
  challenge: ChallengeInfo;
  /** Reps already saved today (live), for challenge progress. */
  todayReps: number;
  /** False until today's earlier sets have loaded (so the start point is right). */
  todayLoaded: boolean;
};
/** Sticky feedback: stays until a new message replaces it or a rep counts. */
type Feedback = { id: number; text: string; tone: "good" | "bad" | "info" };

const COLOR_OK = "#4ade80";
const COLOR_LINE = "rgba(74, 222, 128, 0.85)";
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
    ctx.strokeStyle = "#120d0b";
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
  knees: "Not counted: knees off the floor",
  "hips-sagging": "Not counted: hips sagging",
  "hips-piking": "Not counted: hips too high",
  "hands-moved": "Not counted: keep hands planted",
  "lost-tracking": "Not counted: lost sight of you",
};

const REJECT_VOICE: Record<string, string> = {
  knees: "Not counted. Knees off the floor.",
  "hips-sagging": "Not counted. Lift your hips.",
  "hips-piking": "Not counted. Lower your hips.",
  "hands-moved": "Not counted. Keep your hands planted.",
  "lost-tracking": "Not counted. I lost sight of you.",
};

function attemptText(a: Attempt): string {
  switch (a.result) {
    case "counted":
      return `Counted · elbows reached ${a.lowestElbow}°`;
    case "shallow":
      return `Not low enough · lowest elbow ${a.lowestElbow}° (needs ≤100°)`;
    case "no-lockout":
      return `Arms not straight at the top · reached ${a.highestElbow ?? "?"}°`;
    case "knees":
      return "Knee pushup (knees bent or on the floor)";
    case "hips-sagging":
      return "Hips sagging";
    case "hips-piking":
      return "Hips too high";
    case "hands-moved":
      return "Hands moved during the rep";
    case "lost-tracking":
      return "Lost sight of you mid-rep";
    case "too-fast":
      return "Glitch (ignored)";
  }
}

export default function CameraTracker({ mode, challenge, todayReps, todayLoaded }: Props) {
  const { user } = useAuth();
  const [enabled, setEnabled] = useState(false);
  const { stream, error: cameraError } = useCamera(enabled);
  useWakeLock(enabled);

  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const landmarkerRef = useRef<PoseLandmarker | null>(null);
  const counterRef = useRef<RepCounter>(new RepCounter());
  const soundOnRef = useRef(true);
  const sessionStartRef = useRef<number | null>(null);
  const feedbackIdRef = useRef(0);
  /** Tracks how long the current setup/problem guidance has been showing. */
  const guidanceRef = useRef<{ text: string; since: number; announced: boolean }>({
    text: "",
    since: 0,
    announced: false,
  });

  const [modelStatus, setModelStatus] = useState<ModelStatus>("loading");
  const [snap, setSnap] = useState<CounterSnapshot>(counterRef.current.snapshot);
  const [fps, setFps] = useState(0);
  const [soundOn, setSoundOn] = useState(true);
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const [repFlash, setRepFlash] = useState(0);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [showDebug, setShowDebug] = useState(false);
  const [saveState, setSaveState] = useState<SaveState>({ status: "idle" });

  // Per-set records for saving / verification.
  const repDetailsRef = useRef<RepDetail[]>([]);
  const startedAtRef = useRef<number>(0); // wall clock when counting started
  const hiddenMsRef = useRef(0);
  const hiddenSinceRef = useRef<number | null>(null);
  const rotatedFrameRef = useRef(false);
  const motionRef = useRef<MotionSensor>("unavailable");
  const fpsStatsRef = useRef({ frames: 0, since: 0 });
  /** Today's reps before this set, captured at Start (for challenge progress). */
  const baselineRef = useRef(0);
  const goalAnnouncedRef = useRef(false);
  /** Today's target reached: the set ends and saves by itself (no extra reps). */
  const autoDoneRef = useRef(false);
  const [autoDone, setAutoDone] = useState(false);
  const router = useRouter();
  const challengeRef = useRef(challenge);
  challengeRef.current = challenge;
  const modeRef = useRef(mode);
  modeRef.current = mode;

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

  const showFeedback = useCallback((text: string, tone: Feedback["tone"]) => {
    feedbackIdRef.current += 1;
    setFeedback({ id: feedbackIdRef.current, text, tone });
  }, []);

  /** Speak (or beep if the device can't speak), respecting the mute button. */
  const speak = useCallback((text: string, fallback: () => void, dedupeMs?: number) => {
    if (!soundOnRef.current) return;
    if (!say(text, dedupeMs)) fallback();
  }, []);

  const handleEvents = useCallback(
    (events: CounterEvent[], now: number) => {
      for (const ev of events) {
        if (ev.type === "rep") {
          const start = sessionStartRef.current ?? now;
          repDetailsRef.current.push({
            t: Math.round(now - start),
            ms: Math.round(ev.durationMs),
            elbow: Math.round(ev.bottomElbow),
          });
          setRepFlash((n) => n + 1);
          setFeedback(null); // a full rep clears the last error

          const ch = challengeRef.current;
          const total = baselineRef.current + ev.count;
          // Challenge mode counts on from today's earlier sets (31 → 32, 33…).
          const spoken = modeRef.current === "challenge" ? total : ev.count;
          if (modeRef.current === "challenge" && !goalAnnouncedRef.current && total >= ch.target) {
            goalAnnouncedRef.current = true;
            speak(`${spoken}. Day ${ch.dayOfYear} complete!`, sounds.ready, 0);
            showFeedback(`Day ${ch.dayOfYear} done!`, "good");
            if (!autoDoneRef.current) {
              autoDoneRef.current = true;
              setAutoDone(true); // an effect ends and saves the set
            }
          } else {
            speak(String(spoken), sounds.rep, 0);
          }
        } else if (ev.type === "calibrated") {
          speak("Ready. Go!", sounds.ready);
          if (sessionStartRef.current === null) {
            sessionStartRef.current = now;
            startedAtRef.current = Date.now();
          }
          showFeedback("Counting — go!", "good");
        } else if (ev.type === "shallow") {
          speak("Go lower.", sounds.miss, 0);
          showFeedback(`Go lower: elbows reached ${Math.round(ev.lowestElbow)}°, need 100°`, "bad");
        } else if (ev.type === "no-lockout") {
          speak("Straighten your arms at the top.", sounds.miss, 0);
          showFeedback("Straighten your arms fully at the top", "bad");
        } else if (ev.type === "rejected" && ev.reason !== "too-fast") {
          speak(REJECT_VOICE[ev.reason] ?? "Not counted.", sounds.miss, 0);
          showFeedback(REJECT_TEXT[ev.reason] ?? "Not counted", "bad");
        }
      }
    },
    [showFeedback, speak],
  );

  /**
   * Setup / form problems: once the same message has shown for ~1.2 s, pin it
   * as sticky feedback and say it out loud, so it can be read or heard from
   * across the room (it stays after you walk up to the phone).
   */
  const handleGuidance = useCallback(
    (snapNow: CounterSnapshot, now: number) => {
      const g = guidanceRef.current;
      const problem =
        snapNow.phase === "searching" ||
        snapNow.phase === "positioning" ||
        snapNow.formIssue !== null ||
        /Lost you|Push back up/.test(snapNow.guidance);
      if (snapNow.guidance !== g.text) {
        guidanceRef.current = { text: snapNow.guidance, since: now, announced: false };
        if (snapNow.phase === "calibrating") speak("Hold still.", () => {}, 8000);
        return;
      }
      if (problem && !g.announced && now - g.since > 1200) {
        g.announced = true;
        showFeedback(snapNow.guidance, "bad");
        speak(snapNow.guidance, () => {}, 6000);
      }
    },
    [showFeedback, speak],
  );

  // Time spent in the background while counting (a tamper signal).
  useEffect(() => {
    if (!enabled) return;
    const onVisibility = () => {
      const counting = sessionStartRef.current !== null;
      if (document.visibilityState === "hidden") {
        if (counting && hiddenSinceRef.current === null) hiddenSinceRef.current = Date.now();
      } else if (hiddenSinceRef.current !== null) {
        hiddenMsRef.current += Date.now() - hiddenSinceRef.current;
        hiddenSinceRef.current = null;
      }
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, [enabled]);

  // Physical phone orientation from the motion sensor (see lib/motion.ts).
  useEffect(() => {
    if (!enabled || motionRef.current === "denied" || motionRef.current === "unavailable") return;
    const stop = watchPhysicalOrientation(
      (o) => counterRef.current.setDeviceOrientation(o),
      () => {
        motionRef.current = "ok";
      },
    );
    return () => {
      stop();
      counterRef.current.setDeviceOrientation(null);
    };
  }, [enabled]);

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
      const snapNow = counter.snapshot;
      drawSkeleton(ctx, landmarks, canvas.width, canvas.height, snapNow.formIssue);
      frames += 1;

      if (sessionStartRef.current !== null) {
        const st = fpsStatsRef.current;
        if (st.since === 0) st.since = now;
        st.frames += 1;
        const d = snapNow.debug;
        if (d && d.portraitFrame && d.tilt > 50 && (snapNow.phase === "ready" || snapNow.phase === "down")) {
          rotatedFrameRef.current = true;
        }
      }

      if (events.length > 0) handleEvents(events, now);
      handleGuidance(counter.snapshot, now);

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
  }, [stream, modelStatus, handleEvents, handleGuidance]);

  const resetSetRecords = () => {
    counterRef.current.reset();
    sessionStartRef.current = null;
    startedAtRef.current = 0;
    repDetailsRef.current = [];
    hiddenMsRef.current = 0;
    hiddenSinceRef.current = null;
    rotatedFrameRef.current = false;
    fpsStatsRef.current = { frames: 0, since: 0 };
    baselineRef.current = todayReps;
    goalAnnouncedRef.current = todayReps >= challenge.target;
    guidanceRef.current = { text: "", since: 0, announced: false };
    setSnap(counterRef.current.snapshot);
    setFeedback(null);
  };

  const start = () => {
    // All of these must happen inside the tap.
    unlockAudio();
    unlockSpeech();
    motionRef.current = "no-data";
    void requestMotionAccess().then((access) => {
      if (access === "denied") motionRef.current = "denied";
      else if (access === "unavailable") motionRef.current = "unavailable";
    });
    resetSetRecords();
    autoDoneRef.current = false;
    setAutoDone(false);
    setSummary(null);
    setSaveState({ status: "idle" });
    setEnabled(true);
  };

  const resetCount = () => resetSetRecords();

  const persist = useCallback(
    (set: NewSet) => {
      if (!user) {
        setSaveState({ status: "error", message: "You're signed out." });
        return;
      }
      setSaveState({ status: "saving" });
      saveSet(user.uid, set, (err) => {
        console.error("Set was refused after queueing:", err);
        setSaveState({ status: "error", message: "The server refused this set." });
      })
        .then((r) => setSaveState({ status: r.status }))
        .catch((err) => {
          console.error("Saving set failed:", err);
          setSaveState({ status: "error", message: "Couldn't save this set." });
        });
    },
    [user],
  );

  const finish = () => {
    const started = sessionStartRef.current;
    const counter = counterRef.current;
    // Let "Day N complete!" finish speaking when the target ended the set.
    if (!autoDoneRef.current) stopSpeech();

    const now = performance.now();
    if (hiddenSinceRef.current !== null) {
      hiddenMsRef.current += Date.now() - hiddenSinceRef.current;
      hiddenSinceRef.current = null;
    }
    const durationMs = started === null ? 0 : Math.round(now - started);
    // Never more than today's target (the server refuses extra reps too).
    const reps = Math.min(counter.snapshot.count, Math.max(0, challengeRef.current.target - baselineRef.current));
    const attempts = counter.attempts;
    const stats = counter.trackingStats;
    const fpsSt = fpsStatsRef.current;
    const flags: SetFlags = {
      hiddenMs: Math.round(hiddenMsRef.current),
      trackingLossPct: stats.frames ? Math.round((stats.lost / stats.frames) * 1000) / 10 : 0,
      avgFps: fpsSt.since ? Math.round((fpsSt.frames / ((now - fpsSt.since) / 1000)) * 10) / 10 : 0,
      rotatedFrame: rotatedFrameRef.current,
      motionSensor: motionRef.current,
    };

    const ch = challengeRef.current;
    const set = buildSet({
      mode,
      date: ch.date,
      dayOfYear: ch.dayOfYear,
      target: ch.target,
      reps,
      durationMs,
      startedAt: startedAtRef.current || Date.now(),
      repDetails: repDetailsRef.current,
      attempts,
      flags,
      appVersion: APP_VERSION,
    });

    setSummary({ reps, durationMs, attempts, straightArm: counter.straightArmAngle, set, flags });
    setEnabled(false);
    if (set) persist(set);
  };

  // Today turned out to be done already (e.g. the server's numbers arrived
  // late, or it was finished on another phone): stop recording.
  useEffect(() => {
    if (enabled && !autoDoneRef.current && todayLoaded && todayReps >= challenge.target) {
      stopSpeech();
      setEnabled(false);
    }
  }, [enabled, todayLoaded, todayReps, challenge.target]);

  // Target reached: end and save the set straight away.
  const finishRef = useRef(finish);
  finishRef.current = finish;
  useEffect(() => {
    if (autoDone && !summary) finishRef.current();
  }, [autoDone, summary]);

  // Once it's saved, go back home.
  useEffect(() => {
    if (!autoDone || (saveState.status !== "synced" && saveState.status !== "queued")) return;
    const id = setTimeout(() => router.replace("/"), 2500);
    return () => clearTimeout(id);
  }, [autoDone, saveState.status, router]);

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
        {summary.attempts.length > 0 ? (
          <div className="attempts">
            <p className="attempts__title">Every attempt</p>
            <ol className="attempts__list">
              {summary.attempts.map((a, i) => (
                <li
                  key={i}
                  className={a.result === "counted" ? "attempts__item--ok" : "attempts__item--bad"}
                >
                  <span className="attempts__icon">{a.result === "counted" ? "✓" : "✗"}</span>
                  {attemptText(a)}
                </li>
              ))}
            </ol>
            {summary.straightArm !== null && (
              <p className="attempts__meta">Your straight-arm reading: {summary.straightArm}°</p>
            )}
          </div>
        ) : (
          <p className="tracker__note">
            {summary.straightArm === null
              ? "Counting never started: hold the top of a pushup still for a second, side-on."
              : "No rep attempts detected."}
          </p>
        )}
        {summary.set && (
          <div className="savebox">
            <p className={`savebox__status savebox__status--${saveState.status}`}>
              {saveState.status === "saving" && "Saving…"}
              {saveState.status === "synced" && "✓ Saved"}
              {saveState.status === "queued" && "✓ Saved on this phone. It will sync when you're online."}
              {saveState.status === "error" && `✗ ${saveState.message}`}
            </p>
            {saveState.status === "error" && (
              <button type="button" className="btn btn--ghost" onClick={() => summary.set && persist(summary.set)}>
                Retry saving
              </button>
            )}
            <p className="savebox__verify">
              {summary.set.verified
                ? "✓ Camera-verified set"
                : summary.flags.hiddenMs > 0
                  ? `Not verified: the app was in the background for ${Math.round(summary.flags.hiddenMs / 1000)}s`
                  : `Not verified: tracking dropped out ${summary.flags.trackingLossPct}% of the time`}
            </p>
            {mode === "challenge" && (
              <p className="savebox__challenge">
                {baselineRef.current + summary.reps >= challenge.target
                  ? `Day ${challenge.dayOfYear} challenge complete: ${baselineRef.current + summary.reps} / ${challenge.target} 🎉`
                  : `Day ${challenge.dayOfYear}: ${baselineRef.current + summary.reps} / ${challenge.target}, ${challenge.target - baselineRef.current - summary.reps} to go`}
              </p>
            )}
          </div>
        )}
        {baselineRef.current + summary.reps < challenge.target && (
          <button type="button" className="btn btn--primary" onClick={start}>
            Start another set
          </button>
        )}
        {autoDone && (saveState.status === "synced" || saveState.status === "queued") && (
          <p className="tracker__note">Going back home…</p>
        )}
        <Link href="/" className={`btn ${baselineRef.current + summary.reps < challenge.target ? "btn--ghost" : "btn--primary"}`}>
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
        <p className="tracker-intro__mode">
          {mode === "challenge"
            ? `Day ${challenge.dayOfYear} challenge · ${challenge.target} pushup${challenge.target === 1 ? "" : "s"}${
                todayReps > 0 ? ` · continuing from ${todayReps}` : ""
              }`
            : "Free train · as many as you like"}
        </p>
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
        {todayLoaded && todayReps >= challenge.target ? (
          <>
            <p className="tracker__note">
              Day {challenge.dayOfYear} is already done ({todayReps} / {challenge.target}). See you tomorrow!
            </p>
            <Link href="/" className="btn btn--primary">
              Back home
            </Link>
          </>
        ) : (
          <button type="button" className="btn btn--primary" onClick={start} disabled={!todayLoaded}>
            {todayLoaded ? "Start" : "Loading today's sets…"}
          </button>
        )}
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

            {mode === "challenge" && (
              <div className="tracker__goal">
                This set {snap.count} · Goal {challenge.target}
                {baselineRef.current + snap.count >= challenge.target ? " ✓" : ""}
              </div>
            )}

            <div className={`tracker__count ${counting ? "" : "tracker__count--idle"}`}>
              <span key={repFlash} className="tracker__countNum">
                {mode === "challenge" ? baselineRef.current + snap.count : snap.count}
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

            {feedback && (
              <div key={feedback.id} className={`feedback feedback--${feedback.tone}`}>
                {feedback.text}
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
