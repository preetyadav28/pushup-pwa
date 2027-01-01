"use client";

import { useEffect, useState } from "react";

function describeCameraError(err: unknown): string {
  const name = err instanceof DOMException ? err.name : "";
  switch (name) {
    case "NotAllowedError":
    case "SecurityError":
      return "Camera access was blocked. Allow camera permission for this site in your browser settings, then try again.";
    case "NotFoundError":
    case "OverconstrainedError":
      return "No front camera was found on this device.";
    case "NotReadableError":
      return "The camera is being used by another app. Close it and try again.";
    default:
      return "Couldn't start the camera. Please try again.";
  }
}

/** Opens the front (selfie) camera while `enabled` is true; stops it otherwise. */
export function useCamera(enabled: boolean) {
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!enabled) return;

    let cancelled = false;
    let active: MediaStream | null = null;
    setError(null);

    (async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setError("This browser doesn't support camera access. Try Chrome or Safari.");
        return;
      }
      try {
        active = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: "user",
            width: { ideal: 640 },
            height: { ideal: 480 },
            frameRate: { ideal: 30 },
          },
          audio: false,
        });
        if (cancelled) {
          active.getTracks().forEach((t) => t.stop());
          return;
        }
        setStream(active);
      } catch (err) {
        if (!cancelled) setError(describeCameraError(err));
      }
    })();

    return () => {
      cancelled = true;
      active?.getTracks().forEach((t) => t.stop());
      setStream(null);
    };
  }, [enabled]);

  return { stream, error };
}
