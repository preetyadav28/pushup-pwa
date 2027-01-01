import {
  collection,
  doc,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  where,
  type Timestamp,
} from "firebase/firestore";
import { getDb } from "./firebase";

/**
 * Data model:
 *   users/{uid}/sets/{setId}   one saved set (immutable once written)
 *
 * The server-side security rules (firestore.rules) re-check every field:
 * owner only, valid mode/date, reps ≤ what the duration allows, one rep
 * detail per rep, attempts.counted == reps, and no edits after saving.
 */

import type { NewSet } from "./setBuilder";
export type {
  AttemptSummary,
  MotionSensor,
  NewSet,
  RepDetail,
  SetFlags,
  SetMode,
} from "./setBuilder";
export { buildSet, isVerified, summarizeAttempts } from "./setBuilder";

export type SavedSet = NewSet & {
  id: string;
  uid: string;
  createdAt: Timestamp | null;
  /** Written on this device but not yet confirmed by the server. */
  pending: boolean;
};

export type SaveResult =
  | { status: "synced"; id: string }
  /** Saved on this device (e.g. offline); Firestore uploads it automatically. */
  | { status: "queued"; id: string };

/**
 * Save a set. Resolves "synced" once the server confirms, or "queued" after a
 * few seconds without confirmation (offline). Rejects if the server refuses
 * it. `onLateError` reports a refusal that arrives after "queued".
 */
export function saveSet(
  uid: string,
  set: NewSet,
  onLateError?: (err: unknown) => void,
): Promise<SaveResult> {
  const ref = doc(collection(getDb(), "users", uid, "sets"));
  const write = setDoc(ref, { ...set, uid, createdAt: serverTimestamp() });

  let settled = false;
  return new Promise<SaveResult>((resolve, reject) => {
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      resolve({ status: "queued", id: ref.id });
    }, 5000);

    write
      .then(() => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve({ status: "synced", id: ref.id });
      })
      .catch((err) => {
        if (settled) {
          onLateError?.(err);
          return;
        }
        settled = true;
        clearTimeout(timer);
        reject(err);
      });
  });
}

/** Live list of the user's sets for one date (includes unsynced ones). */
export function subscribeSetsForDate(
  uid: string,
  date: string,
  onData: (sets: SavedSet[]) => void,
  onError: (err: unknown) => void,
): () => void {
  const q = query(collection(getDb(), "users", uid, "sets"), where("date", "==", date));
  return onSnapshot(
    q,
    { includeMetadataChanges: true },
    (snap) => {
      const sets = snap.docs.map(
        (d) =>
          ({
            ...(d.data() as Omit<SavedSet, "id" | "pending">),
            id: d.id,
            pending: d.metadata.hasPendingWrites,
          }) as SavedSet,
      );
      sets.sort((a, b) => a.startedAt - b.startedAt);
      onData(sets);
    },
    onError,
  );
}
