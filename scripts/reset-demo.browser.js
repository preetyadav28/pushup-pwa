// Browser script: wipe all app data, then (optionally) load the demo users.
// Only works while the Firestore rules are temporarily opened for a reset.
// Usage (in a page's console): await resetDemo({ seed: true, dryRun: false })
// Generated from scripts/demoData.ts (checked by tests/demo.test.ts).
/**
 * Demo users and history for testing (as if today were PREVIEW_DATE).
 * Pure: builds Firestore documents; tests/demo.test.ts checks every scenario.
 *
 *   Riya   perfect every day; splits sets from day 41
 *   Arjun  3 missed (one short by a single pushup); 1 dinner hosted + confirmed; today partial
 *   Kabir  joined 20 Feb (joining day free, did nothing); 1 missed; dinner claim waiting on YOU
 *   Meera  5 missed; dinner claim rejected (Arjun said no); best set 52 from before she split
 *   Dev    only did the first 3 days (70 missed); uses a custom display name
 *   Sana   perfect except yesterday; streak 1
 */
const PREVIEW_DATE = "2027-03-15"; // day 74
const ts = (iso) => ({ __ts: iso });
function keyOf(dayNo) {
    const d = new Date(Date.UTC(2027, 0, 1) + (dayNo - 1) * 86400000);
    return d.toISOString().slice(0, 10);
}
function dayNoOf(key) {
    return Math.round((Date.parse(key + "T00:00:00Z") - Date.UTC(2027, 0, 1)) / 86400000) + 1;
}
const single = (t) => [t];
const halves = (t) => (t < 2 ? [t] : [Math.ceil(t / 2), Math.floor(t / 2)]);
const sixtyForty = (t) => (t < 2 ? [t] : [Math.ceil(t * 0.6), t - Math.ceil(t * 0.6)]);
const thirds = (t) => {
    if (t < 3)
        return [t];
    const a = Math.ceil(t / 3);
    const b = Math.ceil((t - a) / 2);
    return [a, b, t - a - b];
};
const TODAY = dayNoOf(PREVIEW_DATE);
const PEOPLE = [
    {
        uid: "demo-riya",
        displayName: "Riya Kapoor",
        startDay: 1,
        plan: (t) => (t <= 40 ? single(t) : sixtyForty(t)),
    },
    {
        uid: "demo-arjun",
        displayName: "Arjun Mehta",
        startDay: 1,
        plan: (t) => {
            if (t === 20)
                return [19]; // one short
            if (t === 45)
                return []; // skipped
            if (t === 62)
                return [40]; // short
            if (t === TODAY)
                return [30, 20]; // 50 of 74 so far
            return t <= 50 ? single(t) : halves(t);
        },
    },
    {
        uid: "demo-kabir",
        displayName: "Kabir Singh",
        startDay: dayNoOf("2027-02-20"),
        plan: (t) => {
            if (t < dayNoOf("2027-02-20"))
                return [];
            if (t === dayNoOf("2027-02-20"))
                return []; // joining day: free
            if (t === dayNoOf("2027-03-01"))
                return []; // missed
            if (t === TODAY)
                return []; // not started yet
            return single(t);
        },
    },
    {
        uid: "demo-meera",
        displayName: "Meera Iyer",
        startDay: 1,
        plan: (t) => {
            if (t === 5)
                return [];
            if (t === 6)
                return [3];
            if (t === 33)
                return [30];
            if (t === 59)
                return [];
            if (t === 71)
                return [35, 30];
            return t <= 52 ? single(t) : thirds(t);
        },
    },
    {
        uid: "demo-dev",
        displayName: "Devansh Patel",
        customName: "Dev",
        startDay: 1,
        plan: (t) => (t <= 3 ? single(t) : []),
    },
    {
        uid: "demo-sana",
        displayName: "Sana Khan",
        startDay: 1,
        plan: (t) => {
            if (t === TODAY - 1)
                return []; // missed yesterday
            return t < 30 ? single(t) : halves(t);
        },
    },
];
function buildDemo(ownerUid) {
    const docs = [];
    const everyone = [ownerUid, ...PEOPLE.map((p) => p.uid)];
    for (const p of PEOPLE) {
        const startKey = keyOf(p.startDay);
        docs.push({
            path: `users/${p.uid}`,
            data: {
                uid: p.uid,
                displayName: p.displayName,
                email: null,
                photoURL: null,
                createdAt: ts(`${startKey}T09:00:00Z`),
                startDate: startKey,
                ...(p.customName ? { customName: p.customName } : {}),
            },
        });
        for (let t = p.startDay; t <= TODAY; t++) {
            const sets = p.plan(t).filter((n) => n > 0);
            if (sets.length === 0)
                continue;
            const date = keyOf(t);
            let lastSetId = "";
            sets.forEach((reps, i) => {
                const id = `${date}-${i + 1}`;
                lastSetId = id;
                const startedAt = Date.parse(`${date}T01:30:00Z`) + i * 40 * 60000; // 7:00 IST, then every 40 min
                docs.push({
                    path: `users/${p.uid}/sets/${id}`,
                    data: {
                        uid: p.uid,
                        mode: "challenge",
                        date,
                        dayOfYear: t,
                        target: t,
                        reps,
                        durationMs: reps * 1400,
                        startedAt,
                        repDetails: [],
                        attempts: { counted: reps, shallow: 0, noLockout: 0, knees: 0, hipsSagging: 0, hipsPiking: 0, handsMoved: 0, lostTracking: 0 },
                        flags: { hiddenMs: 0, trackingLossPct: 2, avgFps: 24, rotatedFrame: false, motionSensor: "ok" },
                        verified: true,
                        appVersion: "demo",
                        createdAt: ts(new Date(startedAt + reps * 1400).toISOString()),
                    },
                });
            });
            const total = sets.reduce((a, b) => a + b, 0);
            docs.push({
                path: `users/${p.uid}/days/${date}`,
                data: {
                    date,
                    dayOfYear: t,
                    target: t,
                    reps: total,
                    verifiedReps: total,
                    sets: sets.length,
                    lastSetId,
                    updatedAt: ts(`${date}T04:00:00Z`),
                },
            });
        }
    }
    const others = (uid) => everyone.filter((u) => u !== uid);
    // Arjun hosted a dinner on 20 Feb; everyone (you included) confirmed it.
    docs.push({
        path: "dinnerClaims/demo-arjun-feb20",
        data: {
            uid: "demo-arjun",
            approvers: others("demo-arjun"),
            votes: Object.fromEntries(others("demo-arjun").map((u) => [u, true])),
            createdAt: ts("2027-02-20T15:00:00Z"),
        },
    });
    // Kabir says he hosted: Riya, Arjun and Sana said yes; waiting on you, Meera and Dev.
    docs.push({
        path: "dinnerClaims/demo-kabir-mar10",
        data: {
            uid: "demo-kabir",
            approvers: others("demo-kabir"),
            votes: { "demo-riya": true, "demo-arjun": true, "demo-sana": true },
            createdAt: ts("2027-03-10T15:00:00Z"),
        },
    });
    // Meera's claim was rejected: Arjun said no.
    docs.push({
        path: "dinnerClaims/demo-meera-mar13",
        data: {
            uid: "demo-meera",
            approvers: others("demo-meera"),
            votes: { "demo-riya": true, "demo-arjun": false },
            createdAt: ts("2027-03-13T15:00:00Z"),
        },
    });
    return docs;
}

const FS_BASE = "https://firestore.googleapis.com/v1/projects/pushup-pwa/databases/(default)/documents";
const DOC_PREFIX = "projects/pushup-pwa/databases/(default)/documents/";

async function fsList(path, opts = "") {
  const names = [];
  let token = "";
  do {
    const url = `${FS_BASE}/${path}?pageSize=300&showMissing=true&mask.fieldPaths=__none__${opts}${token ? `&pageToken=${token}` : ""}`;
    const res = await fetch(url);
    if (!res.ok) throw new Error(`list ${path}: ${res.status} ${await res.text()}`);
    const body = await res.json();
    for (const d of body.documents || []) names.push(d.name);
    token = body.nextPageToken || "";
  } while (token);
  return names;
}

function fsEnc(v) {
  if (v === null || v === undefined) return { nullValue: null };
  if (v && typeof v === "object" && "__ts" in v) return { timestampValue: v.__ts };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(fsEnc) } };
  if (typeof v === "string") return { stringValue: v };
  if (typeof v === "boolean") return { booleanValue: v };
  if (typeof v === "number") return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  return { mapValue: { fields: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, fsEnc(x)])) } };
}

async function fsCommit(writes) {
  for (let i = 0; i < writes.length; i += 400) {
    const res = await fetch(`${FS_BASE}:commit`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ writes: writes.slice(i, i + 400) }),
    });
    if (!res.ok) throw new Error(`commit: ${res.status} ${await res.text()}`);
  }
}

async function resetDemo({ seed = true, dryRun = true } = {}) {
  const users = await fsList("users");
  const userIds = users.map((n) => n.split("/").pop());
  const owners = userIds.filter((id) => !id.startsWith("demo-"));
  const toDelete = [];
  for (const id of userIds) {
    toDelete.push(...(await fsList(`users/${id}/sets`)), ...(await fsList(`users/${id}/days`)), ...(await fsList(`users/${id}/totals`)));
    toDelete.push(`${DOC_PREFIX}users/${id}`);
  }
  for (const col of ["dinnerClaims", "meta", "inviteCodes"]) toDelete.push(...(await fsList(col)));
  for (const g of await fsList("groups")) {
    const gid = g.split("/").pop();
    toDelete.push(...(await fsList(`groups/${gid}/members`)), g);
  }
  const report = { users: userIds.length, owners, deleting: toDelete.length };
  if (seed && owners.length !== 1) throw new Error(`Expected exactly one real user to own the demo, found ${owners.length}`);
  const docs = seed ? buildDemo(owners[0]) : [];
  report.seeding = docs.length;
  if (dryRun) return report;
  await fsCommit(toDelete.map((name) => ({ delete: name })));
  await fsCommit(docs.map((d) => ({ update: { name: DOC_PREFIX + d.path, fields: fsEnc(d.data).mapValue.fields } })));
  return { ...report, done: true };
}
