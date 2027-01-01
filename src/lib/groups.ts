import {
  arrayRemove,
  arrayUnion,
  collection,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  serverTimestamp,
  where,
  writeBatch,
  type Timestamp,
} from "firebase/firestore";
import { FirebaseError } from "firebase/app";
import { getDb } from "./firebase";
import { HISTORY_WINDOW_DAYS, isValidCode, randomCode, type MemberData } from "./leaderboard";
import { addDays, type DaySummary } from "./stats";

/**
 * Friend groups.
 *   groups/{groupId}                 { name, code, ownerUid, createdAt }
 *   groups/{groupId}/members/{uid}   { uid, displayName, photoURL, code, joinedAt }
 *   inviteCodes/{code}               { groupId, name, createdAt }   (unique code → group)
 *   users/{uid}.groupIds             groups you're in (the rules use this to let
 *                                    group-mates read each other's daily totals)
 *
 * Rules: joining needs the group's real code; codes can't be reused; only
 * group-mates can read your days/totals; your individual sets stay private.
 */

export type Group = {
  id: string;
  name: string;
  code: string;
  ownerUid: string;
  createdAt: Timestamp | null;
};

export type Member = {
  uid: string;
  displayName: string;
  photoURL: string | null;
  joinedAt: Timestamp | null;
};

export type Me = { uid: string; displayName: string | null; photoURL: string | null };

export class GroupError extends Error {}

function offlineCheck() {
  if (typeof navigator !== "undefined" && !navigator.onLine) {
    throw new GroupError("You're offline. Connect to the internet and try again.");
  }
}

/** Commit, but give up after a while (a batch waits forever when offline). */
async function commitWithTimeout(commit: Promise<void>, ms = 12000): Promise<void> {
  await Promise.race([
    commit,
    new Promise<never>((_, reject) =>
      setTimeout(() => reject(new GroupError("The server didn't respond. Check your connection.")), ms),
    ),
  ]);
}

export async function createGroup(me: Me, rawName: string): Promise<{ groupId: string; code: string }> {
  offlineCheck();
  const name = rawName.trim().slice(0, 40);
  if (!name) throw new GroupError("Give your group a name.");
  const db = getDb();

  // A clash with an existing code is refused by the rules; just try another.
  for (let attempt = 0; attempt < 5; attempt++) {
    const code = randomCode(() => {
      const a = new Uint32Array(1);
      crypto.getRandomValues(a);
      return a[0] / 2 ** 32;
    });
    const gRef = doc(collection(db, "groups"));
    const batch = writeBatch(db);
    batch.set(gRef, { name, code, ownerUid: me.uid, createdAt: serverTimestamp() });
    batch.set(doc(db, "inviteCodes", code), { groupId: gRef.id, name, createdAt: serverTimestamp() });
    batch.set(doc(db, "groups", gRef.id, "members", me.uid), {
      uid: me.uid,
      displayName: me.displayName ?? "Friend",
      photoURL: me.photoURL ?? null,
      code,
      joinedAt: serverTimestamp(),
    });
    batch.set(
      doc(db, "users", me.uid),
      { groupIds: arrayUnion(gRef.id), lastJoinedGroup: gRef.id },
      { merge: true },
    );
    try {
      await commitWithTimeout(batch.commit());
      return { groupId: gRef.id, code };
    } catch (err) {
      if (err instanceof FirebaseError && err.code === "permission-denied" && attempt < 4) continue;
      throw err instanceof GroupError ? err : new GroupError("Couldn't create the group. Try again.");
    }
  }
  throw new GroupError("Couldn't create the group. Try again.");
}

/** Look up a group by invite code (without joining). */
export async function findGroupByCode(code: string): Promise<Group | null> {
  offlineCheck();
  if (!isValidCode(code)) return null;
  const db = getDb();
  const invite = await getDoc(doc(db, "inviteCodes", code));
  if (!invite.exists()) return null;
  const v = invite.data();
  // Group docs are members-only; the invite carries what a joiner needs.
  return { id: String(v.groupId), name: String(v.name ?? "Group"), code, ownerUid: "", createdAt: null };
}

export async function joinGroup(me: Me, group: Group): Promise<void> {
  offlineCheck();
  const db = getDb();
  const batch = writeBatch(db);
  batch.set(doc(db, "groups", group.id, "members", me.uid), {
    uid: me.uid,
    displayName: me.displayName ?? "Friend",
    photoURL: me.photoURL ?? null,
    code: group.code,
    joinedAt: serverTimestamp(),
  });
  batch.set(
    doc(db, "users", me.uid),
    { groupIds: arrayUnion(group.id), lastJoinedGroup: group.id },
    { merge: true },
  );
  try {
    await commitWithTimeout(batch.commit());
  } catch (err) {
    throw err instanceof GroupError ? err : new GroupError("Couldn't join the group. Check the code and try again.");
  }
}

export async function leaveGroup(uid: string, groupId: string): Promise<void> {
  offlineCheck();
  const db = getDb();
  const batch = writeBatch(db);
  batch.delete(doc(db, "groups", groupId, "members", uid));
  batch.set(doc(db, "users", uid), { groupIds: arrayRemove(groupId) }, { merge: true });
  try {
    await commitWithTimeout(batch.commit());
  } catch (err) {
    throw err instanceof GroupError ? err : new GroupError("Couldn't leave the group. Try again.");
  }
}

/** Live list of the group ids you belong to (from your profile doc). */
export function subscribeMyGroupIds(
  uid: string,
  onData: (ids: string[]) => void,
  onError: (err: unknown) => void,
): () => void {
  return onSnapshot(
    doc(getDb(), "users", uid),
    (snap) => {
      const ids = snap.exists() ? (snap.data().groupIds as string[] | undefined) ?? [] : [];
      onData(ids);
    },
    onError,
  );
}

export async function fetchGroup(groupId: string): Promise<Group | null> {
  const g = await getDoc(doc(getDb(), "groups", groupId));
  return g.exists() ? ({ id: g.id, ...(g.data() as Omit<Group, "id">) }) : null;
}

export function subscribeMembers(
  groupId: string,
  onData: (members: Member[]) => void,
  onError: (err: unknown) => void,
): () => void {
  return onSnapshot(
    collection(getDb(), "groups", groupId, "members"),
    (snap) => {
      onData(
        snap.docs.map((d) => {
          const v = d.data();
          return {
            uid: String(v.uid ?? d.id),
            displayName: String(v.displayName ?? "Friend"),
            photoURL: (v.photoURL as string | null) ?? null,
            joinedAt: (v.joinedAt as Timestamp | null) ?? null,
          };
        }),
      );
    },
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

/** A member's recent days + this year's verified total, for the leaderboard. */
export async function fetchMemberData(member: Member, today: string): Promise<MemberData> {
  const db = getDb();
  const since = addDays(today, -(HISTORY_WINDOW_DAYS - 1));
  const [daysSnap, totalSnap] = await Promise.all([
    getDocs(query(collection(db, "users", member.uid, "days"), where("date", ">=", since))),
    getDoc(doc(db, "users", member.uid, "totals", today.slice(0, 4))),
  ]);
  return {
    uid: member.uid,
    name: member.displayName,
    photoURL: member.photoURL,
    days: daysSnap.docs.map((d) => toDay(d.data(), d.id)),
    yearVerified: totalSnap.exists() ? Number(totalSnap.data().verifiedReps ?? 0) : 0,
  };
}

/** All of a friend's daily summaries (for their stats page). */
export async function fetchAllDays(uid: string): Promise<DaySummary[]> {
  const snap = await getDocs(collection(getDb(), "users", uid, "days"));
  return snap.docs.map((d) => toDay(d.data(), d.id)).sort((a, b) => (a.date < b.date ? -1 : 1));
}
