"use client";

import { useEffect, useRef, useState } from "react";
import { parseKey, type YearCell } from "@/lib/stats";

/**
 * The year as a grid of days (weeks as columns, Mon→Sun rows).
 * Status is shown by SHAPE as well as colour, so it reads without colour:
 * done = full square, partial = half-filled, missed = empty, upcoming = outline.
 */
const STATUS_TEXT: Record<string, string> = {
  done: "complete",
  partial: "partly done · missed",
  missed: "missed",
  today: "today, not started",
  "today-partial": "today, in progress",
  none: "not counted",
  future: "upcoming",
};

function longDate(key: string): string {
  const { y, m, d } = parseKey(key);
  return new Date(y, m - 1, d).toLocaleDateString(undefined, {
    weekday: "short",
    day: "numeric",
    month: "short",
  });
}

export default function YearCalendar({ weeks, today }: { weeks: YearCell[][]; today: string }) {
  const [selected, setSelected] = useState<YearCell | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  // Month labels at the first week containing the 1st of each month.
  const monthAt = new Map<number, string>();
  weeks.forEach((week, wi) => {
    for (const c of week) {
      if (c.date && c.date.endsWith("-01")) {
        const { y, m } = parseKey(c.date);
        monthAt.set(wi, new Date(y, m - 1, 1).toLocaleDateString(undefined, { month: "short" }));
      }
    }
  });

  // Start scrolled so the current week is in view.
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const wi = weeks.findIndex((w) => w.some((c) => c.date === today));
    if (wi > 0) el.scrollLeft = Math.max(0, wi * 13 - el.clientWidth / 2);
  }, [weeks, today]);

  return (
    <div className="cal">
      <div className="cal__scroll" ref={scrollRef}>
        <div className="cal__months" aria-hidden="true">
          {weeks.map((_, wi) => (
            <span key={wi} className="cal__month">
              {monthAt.get(wi) ?? ""}
            </span>
          ))}
        </div>
        <div className="cal__grid" role="grid" aria-label="Challenge calendar">
          {weeks.map((week, wi) => (
            <div key={wi} className="cal__week" role="row">
              {week.map((c, di) =>
                c.date ? (
                  <button
                    key={di}
                    type="button"
                    role="gridcell"
                    className={`cal__cell cal__cell--${c.status} ${c.date === today ? "cal__cell--is-today" : ""} ${
                      selected?.date === c.date ? "cal__cell--selected" : ""
                    }`}
                    aria-label={`${longDate(c.date)}: ${c.reps} of ${c.target}, ${STATUS_TEXT[c.status]}`}
                    onClick={() => setSelected((s) => (s?.date === c.date ? null : c))}
                  />
                ) : (
                  <span key={di} className="cal__cell cal__cell--pad" aria-hidden="true" />
                ),
              )}
            </div>
          ))}
        </div>
      </div>

      <p className="cal__caption" role="status">
        {selected && selected.date
          ? `${longDate(selected.date)}: ${selected.reps} of ${selected.target} · ${STATUS_TEXT[selected.status]}`
          : "Tap a day to see its pushups."}
      </p>

      <div className="cal__legend" aria-hidden="true">
        <span>
          <i className="cal__cell cal__cell--done" /> Done
        </span>
        <span>
          <i className="cal__cell cal__cell--partial" /> Partly done
        </span>
        <span>
          <i className="cal__cell cal__cell--missed" /> Missed
        </span>
        <span>
          <i className="cal__cell cal__cell--today" /> Today
        </span>
        <span>
          <i className="cal__cell cal__cell--future" /> Upcoming
        </span>
      </div>
    </div>
  );
}
