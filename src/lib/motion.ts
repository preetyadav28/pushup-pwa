/**
 * Physical phone orientation from the motion sensor (gravity).
 *
 * Why: when the screen's rotation is locked, a sideways phone delivers a
 * camera image that's turned 90°, so a floor pushup looks "upright" in the
 * image, exactly like a wall pushup filmed with the phone upright. Gravity
 * tells the two apart: if the phone is physically sideways, the image is
 * rotated and an upright-looking body is really horizontal.
 *
 * Only |x| vs |y| of gravity is used (device axes are fixed to the phone), so
 * it doesn't matter which way round the phone is or which platform reports
 * which sign.
 */
export type PhysicalOrientation = "portrait" | "landscape";
export type MotionAccess = "granted" | "denied" | "unavailable";

type PermissionAPI = { requestPermission?: () => Promise<"granted" | "denied"> };

/** Must be called from a tap (iOS asks the user). */
export function requestMotionAccess(): Promise<MotionAccess> {
  if (typeof window === "undefined" || !("DeviceMotionEvent" in window)) {
    return Promise.resolve("unavailable");
  }
  const api = DeviceMotionEvent as unknown as PermissionAPI;
  if (typeof api.requestPermission === "function") {
    return api
      .requestPermission()
      .then((r) => (r === "granted" ? "granted" : "denied") as MotionAccess)
      .catch(() => "denied" as MotionAccess);
  }
  return Promise.resolve("granted");
}

/**
 * Calls back with the phone's physical orientation whenever it changes, or
 * null while it's unclear (e.g. lying almost flat). Returns an unsubscribe.
 * `onData` fires once the first real sensor reading arrives.
 */
export function watchPhysicalOrientation(
  onChange: (o: PhysicalOrientation | null) => void,
  onData?: () => void,
): () => void {
  let last: PhysicalOrientation | null = null;
  let gotData = false;

  const handler = (e: DeviceMotionEvent) => {
    const g = e.accelerationIncludingGravity;
    if (!g || g.x == null || g.y == null) return;
    if (!gotData) {
      gotData = true;
      onData?.();
    }
    const ax = Math.abs(g.x);
    const ay = Math.abs(g.y);
    let next = last;
    if (ax > ay * 1.3 && ax > 3) next = "landscape";
    else if (ay > ax * 1.3 && ay > 3) next = "portrait";
    if (next !== last) {
      last = next;
      onChange(next);
    }
  };

  window.addEventListener("devicemotion", handler);
  return () => window.removeEventListener("devicemotion", handler);
}
