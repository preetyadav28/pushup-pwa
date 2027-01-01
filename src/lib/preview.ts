/**
 * View-only preview: see the app as if it were another date (for demo data).
 * Turn on with ?preview=2027-03-15 on any page, off with ?preview=off.
 * Recording and the app-icon badge are disabled while it's on.
 */
const KEY = "previewDate";

export function previewDate(): string | null {
  if (typeof window === "undefined") return null;
  try {
    const v = sessionStorage.getItem(KEY);
    return v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null;
  } catch {
    return null;
  }
}

export function setPreviewDate(v: string | null): void {
  try {
    if (v) sessionStorage.setItem(KEY, v);
    else sessionStorage.removeItem(KEY);
  } catch {
    /* storage unavailable */
  }
}

/** "Now" for the app: the preview date (at noon) or the real time. */
export function appNow(): Date {
  const p = previewDate();
  if (!p) return new Date();
  const [y, m, d] = p.split("-").map(Number);
  return new Date(y, m - 1, d, 12);
}
