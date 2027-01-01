import {
  addDoc,
  arrayUnion,
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type FieldValue,
  type Timestamp,
} from "firebase/firestore";
import { getDb } from "./firebase";
import type { UserProfile } from "./types";
import type { DaySummary } from "./stats";
import type { DinnerClaim } from "./dinners";

/**
 * Everyone who signs in is in the one challenge.
 *   users/{uid}            profile (name/photo/startDate), readable by all members
 *   users/{uid}/days/{d}   daily summaries, readable by all members
 *   meta/members           { uids } — who's in (the rules use it to check that a
 *                          dinner claim asks every other member)
 *   dinnerClaims/{id}      { uid, approvers, votes, createdAt }
 */

const membersRef = () => doc(getDb(), "meta", "members");

/** Add me to the member list (no-op if I'm already on it). */
export async function ensureMember(uid: string): Promise<void> {
  await setDoc(membersRef(), { uids: arrayUnion(uid) }, { merge: true });
}

export function subscribePeople(
  onData: (people: UserProfile[]) => void,
  onError: (err: unknown) => void,
): () => void {
  return onSnapshot(
    collection(getDb(), "users"),
    (snap) => onData(snap.docs.map((d) => ({ ...(d.data() as UserProfile), uid: d.id }))),
    onError,
  );
}

function toDay(v: Record<string, unknown>, id: string): DaySummary {
  return {
    date: String(v.date ?? id),
    dayOfYear: Number(v.dayOfYear ?? 0),
    target: Number(v.target ?? v.dayOfYear ?? 0),
    reps: Number(v.reps ?? 0),
    verifiedReps: Number(v.verifiedReps ?? 0),
    sets: Number(v.sets ?? 0),
  };
}

/** One person's daily summaries for this year, live. */
export function subscribeYearDays(
  uid: string,
  year: string,
  onData: (days: DaySummary[]) => void,
  onError: (err: unknown) => void,
): () => void {
  return onSnapshot(
    query(collection(getDb(), "users", uid, "days"), where("date", ">=", `${year}-01-01`)),
    (snap) => onData(snap.docs.map((d) => toDay(d.data(), d.id))),
    onError,
  );
}

export function subscribeClaims(
  onData: (claims: DinnerClaim[]) => void,
  onError: (err: unknown) => void,
): () => void {
  return onSnapshot(
    collection(getDb(), "dinnerClaims"),
    (snap) =>
      onData(
        snap.docs.map((d) => {
          const v = d.data();
          return {
            id: d.id,
            uid: String(v.uid),
            approvers: (v.approvers as string[]) ?? [],
            votes: (v.votes as Record<string, boolean>) ?? {},
            createdAtMs: (v.createdAt as Timestamp | null)?.toMillis() ?? Date.now(),
          };
        }),
      ),
    onError,
  );
}

export class ClaimError extends Error {}

/** "My dinner is done": every other member has to confirm it. */
export async function createClaim(uid: string): Promise<void> {
  const snap = await getDoc(membersRef());
  const uids = ((snap.data()?.uids as string[]) ?? []).filter((u) => u !== uid);
  if (uids.length === 0) throw new ClaimError("There's nobody else to confirm it yet.");
  await addDoc(collection(getDb(), "dinnerClaims"), {
    uid,
    approvers: uids,
    votes: {},
    createdAt: serverTimestamp(),
  });
}

export async function voteOnClaim(claimId: string, me: string, yes: boolean): Promise<void> {
  await updateDoc(doc(getDb(), "dinnerClaims", claimId), { [`votes.${me}`]: yes });
}

/** Withdraw my own claim before anyone has voted. */
export async function cancelClaim(claimId: string): Promise<void> {
  await deleteDoc(doc(getDb(), "dinnerClaims", claimId));
}

export async function updateMyProfile(
  uid: string,
  change: { customName?: string | null; customPhoto?: string | null },
): Promise<void> {
  const data: Record<string, string | FieldValue> = {};
  if (change.customName !== undefined) data.customName = change.customName ? change.customName : deleteField();
  if (change.customPhoto !== undefined) data.customPhoto = change.customPhoto ? change.customPhoto : deleteField();
  await updateDoc(doc(getDb(), "users", uid), data);
}

/** Shrink a picked image to a small square JPEG data URL (centre crop). */
export async function imageToDataUrl(file: File, size = 256): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("That file isn't an image we can read."));
      el.src = url;
    });
    const side = Math.min(img.naturalWidth, img.naturalHeight);
    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Couldn't process the image.");
    ctx.drawImage(
      img,
      (img.naturalWidth - side) / 2,
      (img.naturalHeight - side) / 2,
      side,
      side,
      0,
      0,
      size,
      size,
    );
    return canvas.toDataURL("image/jpeg", 0.82);
  } finally {
    URL.revokeObjectURL(url);
  }
}
