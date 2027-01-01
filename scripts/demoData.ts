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

export const PREVIEW_DATE = "2027-03-15"; // day 74

export type Ts = { __ts: string };
export type DemoDoc = { path: string; data: Record<string, unknown> };

const ts = (iso: string): Ts => ({ __ts: iso });

function keyOf(dayNo: number): string {
  const d = new Date(Date.UTC(2027, 0, 1) + (dayNo - 1) * 86_400_000);
  return d.toISOString().slice(0, 10);
}
function dayNoOf(key: string): number {
  return Math.round((Date.parse(key + "T00:00:00Z") - Date.UTC(2027, 0, 1)) / 86_400_000) + 1;
}

const single = (t: number) => [t];
const halves = (t: number) => (t < 2 ? [t] : [Math.ceil(t / 2), Math.floor(t / 2)]);
const sixtyForty = (t: number) => (t < 2 ? [t] : [Math.ceil(t * 0.6), t - Math.ceil(t * 0.6)]);
const thirds = (t: number) => {
  if (t < 3) return [t];
  const a = Math.ceil(t / 3);
  const b = Math.ceil((t - a) / 2);
  return [a, b, t - a - b];
};

type Plan = (dayNo: number) => number[];
type Person = { uid: string; displayName: string; customName?: string; startDay: number; plan: Plan };

const TODAY = dayNoOf(PREVIEW_DATE);

export const PEOPLE: Person[] = [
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
      if (t === 20) return [19]; // one short
      if (t === 45) return []; // skipped
      if (t === 62) return [40]; // short
      if (t === TODAY) return [30, 20]; // 50 of 74 so far
      return t <= 50 ? single(t) : halves(t);
    },
  },
  {
    uid: "demo-kabir",
    displayName: "Kabir Singh",
    startDay: dayNoOf("2027-02-20"),
    plan: (t) => {
      if (t < dayNoOf("2027-02-20")) return [];
      if (t === dayNoOf("2027-02-20")) return []; // joining day: free
      if (t === dayNoOf("2027-03-01")) return []; // missed
      if (t === TODAY) return []; // not started yet
      return single(t);
    },
  },
  {
    uid: "demo-meera",
    displayName: "Meera Iyer",
    startDay: 1,
    plan: (t) => {
      if (t === 5) return [];
      if (t === 6) return [3];
      if (t === 33) return [30];
      if (t === 59) return [];
      if (t === 71) return [35, 30];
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
      if (t === TODAY - 1) return []; // missed yesterday
      return t < 30 ? single(t) : halves(t);
    },
  },
];

export function buildDemo(ownerUid: string): DemoDoc[] {
  const docs: DemoDoc[] = [];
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
      if (sets.length === 0) continue;
      const date = keyOf(t);
      let lastSetId = "";
      sets.forEach((reps, i) => {
        const id = `${date}-${i + 1}`;
        lastSetId = id;
        const startedAt = Date.parse(`${date}T01:30:00Z`) + i * 40 * 60_000; // 7:00 IST, then every 40 min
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

  const others = (uid: string) => everyone.filter((u) => u !== uid);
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
