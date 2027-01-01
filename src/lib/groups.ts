import {
  addDoc,
  arrayRemove,
  arrayUnion,
  collection,
  deleteDoc,
  doc,
  getDoc,
  onSnapshot,
  serverTimestamp,
  updateDoc,
  writeBatch,
  type Timestamp,
} from "firebase/firestore";
import { getDb } from "./firebase";
import { cleanGroupName, isValidCode, randomCode } from "./codes";
import { localDateKey } from "./dates";
import type { DinnerClaim } from "./dinners";

/**
 * Private, overlapping friend groups.
 *   groups/{g}                 { name, code, createdBy, createdAt, memberIds }  (members only)
 *   groups/{g}/members/{uid}   { uid, code, joinDate, joinedAt }               (when you joined)
 *   groups/{g}/claims/{id}     { uid, approvers, votes, createdAt }            (dinner claims)
 *   inviteCodes/{code}         { groupId, name, createdAt }                    (code → group, for joining)
 *   users/{uid}.groupIds       your groups (the rules use it: you only see people you share a group with)
 */

export type Group = {
  id: string;
  name: string;
  code: string;
  createdBy: string;
  memberIds: string[];
};

export class GroupError extends Error {}

function offlineCheck() {
  if (typeof navigator !== "undefined" && !navigator.onLine) {
    throw new GroupError("You're offline. Connect to the internet and try again.");
  }
}

/** Batches wait forever offline; give up after a while with a clear message. */
async function commit(p: Promise<void>, fail: string): Promise<void> {
  try {
    await Promise.race([
      p,
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new GroupError("The server didn't respond. Check your connection.")), 12000),
      ),
    ]);
  } catch (err) {
    console.error(fail, err);
    throw err instanceof GroupError ? err : new GroupError(fail);
  }
}

function secureRandom(): number {
  const a = new Uint32Array(1);
  crypto.getRandomValues(a);
  return a[0] / 2 ** 32;
}

export async function createGroup(uid: string, rawName: string): Promise<string> {
  offlineCheck();
  const name = cleanGroupName(rawName);
  if (!name) throw new GroupError("Give your group a name.");
  const db = getDb();
  for (let attempt = 0; attempt < 5; attempt++) {
    const code = randomCode(secureRandom);
    const gRef = doc(collection(db, "groups"));
    const batch = writeBatch(db);
    batch.set(gRef, { name, code, createdBy: uid, createdAt: serverTimestamp(), memberIds: [uid] });
    batch.set(doc(db, "inviteCodes", code), { groupId: gRef.id, name, createdAt: serverTimestamp() });
    batch.set(doc(db, "groups", gRef.id, "members", uid), {
      uid,
      code,
      joinDate: localDateKey(new Date()),
      joinedAt: serverTimestamp(),
    });
    batch.set(doc(db, "users", uid), { groupIds: arrayUnion(gRef.id), lastJoinedGroup: gRef.id }, { merge: true });
    try {
      await commit(batch.commit(), "Couldn't create the group. Try again.");
      return gRef.id;
    } catch (err) {
      // A code clash is refused by the rules; try another code.
      if (attempt === 4) throw err;
    }
  }
  throw new GroupError("Couldn't create the group. Try again.");
}

/** What a code points to, before joining. */
export async function findGroupByCode(code: string): Promise<{ id: string; name: string; code: string } | null> {
  offlineCheck();
  if (!isValidCode(code)) return null;
  const snap = await getDoc(doc(getDb(), "inviteCodes", code));
  if (!snap.exists()) return null;
  return { id: String(snap.data().groupId), name: String(snap.data().name ?? "Group"), code };
}

export async function joinGroup(uid: string, group: { id: string; code: string }): Promise<void> {
  offlineCheck();
  const db = getDb();
  const batch = writeBatch(db);
  batch.set(doc(db, "groups", group.id, "members", uid), {
    uid,
    code: group.code,
    joinDate: localDateKey(new Date()),
    joinedAt: serverTimestamp(),
  });
  batch.update(doc(db, "groups", group.id), { memberIds: arrayUnion(uid) });
  batch.set(doc(db, "users", uid), { groupIds: arrayUnion(group.id), lastJoinedGroup: group.id }, { merge: true });
  await commit(batch.commit(), "Couldn't join the group. Check the code and try again.");
}

export async function leaveGroup(uid: string, groupId: string): Promise<void> {
  offlineCheck();
  const db = getDb();
  const batch = writeBatch(db);
  batch.update(doc(db, "groups", groupId), { memberIds: arrayRemove(uid) });
  batch.delete(doc(db, "groups", groupId, "members", uid));
  batch.set(doc(db, "users", uid), { groupIds: arrayRemove(groupId) }, { merge: true });
  await commit(batch.commit(), "Couldn't leave the group. Try again.");
}

export async function renameGroup(group: Group, rawName: string): Promise<void> {
  offlineCheck();
  const name = cleanGroupName(rawName);
  if (!name) throw new GroupError("The name can't be empty.");
  const db = getDb();
  const batch = writeBatch(db);
  batch.update(doc(db, "groups", group.id), { name });
  batch.update(doc(db, "inviteCodes", group.code), { name });
  await commit(batch.commit(), "Couldn't rename the group. Try again.");
}

export function subscribeMyGroupIds(uid: string, onData: (ids: string[]) => void, onError: (e: unknown) => void) {
  return onSnapshot(
    doc(getDb(), "users", uid),
    (s) => onData(((s.exists() ? s.data().groupIds : null) as string[] | null) ?? []),
    onError,
  );
}

export function subscribeGroup(groupId: string, onData: (g: Group | null) => void, onError: (e: unknown) => void) {
  return onSnapshot(
    doc(getDb(), "groups", groupId),
    (s) => {
      if (!s.exists()) return onData(null);
      const v = s.data();
      onData({
        id: s.id,
        name: String(v.name ?? "Group"),
        code: String(v.code ?? ""),
        createdBy: String(v.createdBy ?? ""),
        memberIds: (v.memberIds as string[]) ?? [],
      });
    },
    onError,
  );
}

/** uid → the date they joined this group. */
export function subscribeJoinDates(
  groupId: string,
  onData: (m: Record<string, string>) => void,
  onError: (e: unknown) => void,
) {
  return onSnapshot(
    collection(getDb(), "groups", groupId, "members"),
    (snap) => onData(Object.fromEntries(snap.docs.map((d) => [d.id, String(d.data().joinDate ?? "")]))),
    onError,
  );
}

export function subscribeGroupClaims(
  groupId: string,
  onData: (claims: DinnerClaim[]) => void,
  onError: (e: unknown) => void,
) {
  return onSnapshot(
    collection(getDb(), "groups", groupId, "claims"),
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

/** "My dinner is done": every other member of this group has to confirm. */
export async function createClaim(uid: string, group: Group): Promise<void> {
  const approvers = group.memberIds.filter((m) => m !== uid);
  if (approvers.length === 0) throw new GroupError("There's nobody else in this group to confirm it yet.");
  await addDoc(collection(getDb(), "groups", group.id, "claims"), {
    uid,
    approvers,
    votes: {},
    createdAt: serverTimestamp(),
  });
}

export async function voteOnClaim(groupId: string, claimId: string, me: string, yes: boolean): Promise<void> {
  await updateDoc(doc(getDb(), "groups", groupId, "claims", claimId), { [`votes.${me}`]: yes });
}

export async function cancelClaim(groupId: string, claimId: string): Promise<void> {
  await deleteDoc(doc(getDb(), "groups", groupId, "claims", claimId));
}

export const ORIGINAL_GROUP = "original";

/**
 * The first group: everyone who was in the app before groups existed
 * (meta/members) is put in it, without an invite code. The first of them to
 * open the app creates it; each of them adds it to their own list on next open.
 */
export async function ensureOriginalGroup(uid: string, myGroupIds: string[]): Promise<void> {
  if (myGroupIds.includes(ORIGINAL_GROUP)) return;
  const db = getDb();
  const meta = await getDoc(doc(db, "meta", "members"));
  const uids = (meta.data()?.uids as string[] | undefined) ?? [];
  if (!uids.includes(uid)) return;

  const gRef = doc(db, "groups", ORIGINAL_GROUP);
  const existing = await getDoc(gRef);
  if (!existing.exists()) {
    const code = randomCode(secureRandom);
    const name = "Pushup Crew";
    const batch = writeBatch(db);
    batch.set(gRef, { name, code, createdBy: uid, createdAt: serverTimestamp(), memberIds: uids });
    batch.set(doc(db, "inviteCodes", code), { groupId: ORIGINAL_GROUP, name, createdAt: serverTimestamp() });
    try {
      await batch.commit();
    } catch (err) {
      // Someone else created it at the same moment: fine.
      console.warn("Creating the first group:", err);
    }
  } else if (!((existing.data().memberIds as string[]) ?? []).includes(uid)) {
    return; // left it
  }
  await updateDoc(doc(db, "users", uid), { groupIds: arrayUnion(ORIGINAL_GROUP), lastJoinedGroup: ORIGINAL_GROUP });
}
