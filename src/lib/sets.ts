import {
  collection,
  doc,
  getDocs,
  increment,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  startAfter,
  where,
  writeBatch,
  type QueryDocumentSnapshot,
  type Timestamp,
} from "firebase/firestore";
import { getDb } from "./firebase";

/**
 * Data model:
 *   users/{uid}/sets/{setId}   one saved set (immutable once written)
 *   users/{uid}/days/{date}    daily summary: reps, verifiedReps, sets, target
 *   users/{uid}/totals/{year}  yearly total: reps, verifiedReps, sets
 *
 * Each set and its day summary are written in ONE atomic batch, using
 * server-side increments (so it also works offline). The security rules
 * (firestore.rules) re-check every set field and require the day summary to
 * go up by exactly that set's reps, so daily totals can't be inflated.
 */
import type { DaySummary } from "./stats";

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
  const db = getDb();
  const ref = doc(collection(db, "users", uid, "sets"));
  const dayRef = doc(db, "users", uid, "days", set.date);
  const batch = writeBatch(db);
  batch.set(ref, { ...set, uid, createdAt: serverTimestamp() });
  batch.set(
    dayRef,
    {
      date: set.date,
      dayOfYear: set.dayOfYear,
      target: set.dayOfYear,
      reps: increment(set.reps),
      verifiedReps: increment(set.verified ? set.reps : 0),
      sets: increment(1),
      lastSetId: ref.id,
      updatedAt: serverTimestamp(),
    },
    { merge: true },
  );
  // Validated yearly total (cheap "Year" leaderboard).
  const year = set.date.slice(0, 4);
  batch.set(
    doc(db, "users", uid, "totals", year),
    {
      year: Number(year),
      reps: increment(set.reps),
      verifiedReps: increment(set.verified ? set.reps : 0),
      sets: increment(1),
      lastSetId: ref.id,
      updatedAt: serverTimestamp(),
    },
    { merge: true },
  );
  const write = batch.commit();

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

/** Live list of all daily summaries (≤ 366 small docs a year). */
export function subscribeDays(
  uid: string,
  onData: (days: DaySummary[]) => void,
  onError: (err: unknown) => void,
): () => void {
  return onSnapshot(
    collection(getDb(), "users", uid, "days"),
    (snap) => {
      const days = snap.docs.map((d) => {
        const v = d.data();
        return {
          date: String(v.date ?? d.id),
          dayOfYear: Number(v.dayOfYear ?? 0),
          target: Number(v.target ?? v.dayOfYear ?? 0),
          reps: Number(v.reps ?? 0),
          verifiedReps: Number(v.verifiedReps ?? 0),
          sets: Number(v.sets ?? 0),
        } satisfies DaySummary;
      });
      days.sort((a, b) => (a.date < b.date ? -1 : 1));
      onData(days);
    },
    onError,
  );
}

export type SetsPage = { sets: SavedSet[]; cursor: QueryDocumentSnapshot | null; done: boolean };

/** One page of the set log, newest first. Pass the previous cursor for more. */
export async function fetchSetsPage(
  uid: string,
  cursor: QueryDocumentSnapshot | null,
  pageSize = 25,
): Promise<SetsPage> {
  const base = collection(getDb(), "users", uid, "sets");
  const q = cursor
    ? query(base, orderBy("startedAt", "desc"), startAfter(cursor), limit(pageSize))
    : query(base, orderBy("startedAt", "desc"), limit(pageSize));
  const snap = await getDocs(q);
  const sets = snap.docs.map(
    (d) =>
      ({
        ...(d.data() as Omit<SavedSet, "id" | "pending">),
        id: d.id,
        pending: d.metadata.hasPendingWrites,
      }) as SavedSet,
  );
  return {
    sets,
    cursor: snap.docs.length ? snap.docs[snap.docs.length - 1] : cursor,
    done: snap.docs.length < pageSize,
  };
}

/** The single biggest set ever (1 read). */
export async function fetchBestSet(uid: string): Promise<SavedSet | null> {
  const snap = await getDocs(
    query(collection(getDb(), "users", uid, "sets"), orderBy("reps", "desc"), limit(1)),
  );
  const d = snap.docs[0];
  return d ? ({ ...(d.data() as Omit<SavedSet, "id" | "pending">), id: d.id, pending: false } as SavedSet) : null;
}
