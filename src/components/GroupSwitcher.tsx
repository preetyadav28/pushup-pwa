"use client";

import type { GroupData } from "@/hooks/useCircle";

/** Pick which group Home / Dinners shows (only when you're in more than one). */
export default function GroupSwitcher({
  groups,
  current,
  onChoose,
}: {
  groups: GroupData[];
  current: GroupData | null;
  onChoose: (id: string) => void;
}) {
  if (groups.length < 2) return null;
  return (
    <div className="gswitch" role="tablist" aria-label="Group">
      {groups.map((g) => (
        <button
          key={g.id}
          role="tab"
          aria-selected={current?.id === g.id}
          className={`gswitch__chip ${current?.id === g.id ? "gswitch__chip--on" : ""}`}
          onClick={() => onChoose(g.id)}
        >
          {g.name}
        </button>
      ))}
    </div>
  );
}
