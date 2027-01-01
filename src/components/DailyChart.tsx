"use client";

import { useState } from "react";
import type { ChartDay } from "@/lib/stats";
import { parseKey } from "@/lib/stats";

/**
 * Daily pushups as bars (one series, so no legend) with the day-of-year
 * target as a dashed reference line. Tap or hover a day for its numbers.
 */
const W = 340;
const H = 190;
const PAD = { left: 30, right: 44, top: 14, bottom: 26 };

function niceMax(v: number): number {
  if (v <= 5) return 5;
  const mag = 10 ** Math.floor(Math.log10(v));
  for (const step of [1, 2, 2.5, 5, 10]) {
    const m = Math.ceil(v / (step * mag)) * step * mag;
    if (m >= v) return m;
  }
  return v;
}

function shortDate(key: string): string {
  const { y, m, d } = parseKey(key);
  return new Date(y, m - 1, d).toLocaleDateString(undefined, { day: "numeric", month: "short" });
}

function longDate(key: string): string {
  const { y, m, d } = parseKey(key);
  return new Date(y, m - 1, d).toLocaleDateString(undefined, {
    weekday: "short",
    day: "numeric",
    month: "short",
  });
}

/** Bar with 4px rounded top corners, anchored to the baseline. */
function barPath(x: number, y: number, w: number, h: number): string {
  if (h <= 0) return "";
  const r = Math.min(4, w / 2, h);
  return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`;
}

export default function DailyChart({ data }: { data: ChartDay[] }) {
  const [active, setActive] = useState<number | null>(null);
  const n = data.length;
  const plotW = W - PAD.left - PAD.right;
  const plotH = H - PAD.top - PAD.bottom;
  const max = niceMax(Math.max(1, ...data.map((d) => Math.max(d.reps, d.target))));
  const step = plotW / n;
  const barW = Math.max(2, step - 2); // 2px surface gap between bars
  const yOf = (v: number) => PAD.top + plotH - (v / max) * plotH;
  const xOf = (i: number) => PAD.left + i * step;

  // Target: a step line across the full width (it rises by 1 each day).
  let target = "";
  data.forEach((d, i) => {
    const y = yOf(d.target);
    target += i === 0 ? `M${xOf(0)},${y}` : `V${y}`;
    target += `H${xOf(i + 1)}`;
  });
  const lastTarget = data[n - 1]?.target ?? 0;

  const sel = active !== null ? data[active] : null;
  const tipX = active !== null ? Math.min(Math.max(xOf(active) + step / 2, 70), W - 70) : 0;

  return (
    <div className="chart">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="chart__svg"
        role="img"
        aria-label={`Pushups per day for the last ${n} days`}
        onMouseLeave={() => setActive(null)}
      >
        {/* recessive grid: baseline, midline and top */}
        {[0, max / 2, max].map((v) => (
          <g key={v}>
            <line x1={PAD.left} x2={W - PAD.right} y1={yOf(v)} y2={yOf(v)} className="chart__grid" />
            <text x={PAD.left - 6} y={yOf(v) + 4} className="chart__axis" textAnchor="end">
              {Math.round(v)}
            </text>
          </g>
        ))}

        {data.map((d, i) => (
          <path
            key={d.date}
            d={barPath(xOf(i) + 1, yOf(d.reps), barW, yOf(0) - yOf(d.reps))}
            className={`chart__bar ${active === i ? "chart__bar--active" : ""}`}
          />
        ))}

        {/* reference line over the bars, ending in its name and number */}
        <path d={target} className="chart__target" />
        <text x={W - PAD.right + 4} y={yOf(lastTarget) + 4} className="chart__targetLabel">
          Target {lastTarget}
        </text>

        {/* x labels: first, middle, last */}
        {[0, Math.floor((n - 1) / 2), n - 1].map((i) => (
          <text
            key={i}
            x={xOf(i) + step / 2}
            y={H - 8}
            className="chart__axis"
            textAnchor={i === 0 ? "start" : i === n - 1 ? "end" : "middle"}
          >
            {i === n - 1 ? "Today" : shortDate(data[i].date)}
          </text>
        ))}

        {/* hit targets: the whole column, bigger than the bar */}
        {data.map((d, i) => (
          <rect
            key={`hit-${d.date}`}
            x={xOf(i)}
            y={PAD.top}
            width={step}
            height={plotH}
            fill="transparent"
            onMouseEnter={() => setActive(i)}
            onClick={() => setActive((a) => (a === i ? null : i))}
          >
            <title>{`${longDate(d.date)}: ${d.reps} of ${d.target}`}</title>
          </rect>
        ))}
      </svg>

      {sel && (
        <div className="chart__tip" style={{ left: `${(tipX / W) * 100}%` }} role="status">
          <strong>{longDate(sel.date)}</strong>
          <span>
            {sel.reps} pushup{sel.reps === 1 ? "" : "s"} · target {sel.target}{" "}
            {sel.complete ? "✓" : ""}
          </span>
        </div>
      )}

      {/* table view for screen readers (wrapped: tables ignore the 1px clip box) */}
      <div className="sr-only">
      <table>
        <caption>Pushups per day</caption>
        <thead>
          <tr>
            <th>Date</th>
            <th>Pushups</th>
            <th>Target</th>
          </tr>
        </thead>
        <tbody>
          {data.map((d) => (
            <tr key={d.date}>
              <td>{longDate(d.date)}</td>
              <td>{d.reps}</td>
              <td>{d.target}</td>
            </tr>
          ))}
        </tbody>
      </table>
      </div>
    </div>
  );
}
