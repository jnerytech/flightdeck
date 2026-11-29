import { type KeyboardEvent, useState } from "react";
import { useT } from "@/i18n/context";
import { cn } from "@/lib/utils";
import { IconTip } from "@/shared/feedback/index.ts";
import { Inline } from "@/shared/layout/index.ts";
import { formatDay } from "../../i18n/format.ts";
import { usd } from "./domain/costs.ts";

/**
 * A series style per project in a day's bar (issue #179): its own hue and, from the second on, a
 * pattern, so the stack reads without colour. The last one is "other projects".
 */
const SEGMENTS = [
  "chart-series-1",
  "chart-series-2",
  "chart-series-3",
  "chart-series-4",
  "chart-series-5",
];

/** Days that fit a label each; over it only every few-th day gets one. */
const LABELLED = 7;

/**
 * The cost per day as bars stacked by project: the day under each bar, the total of a day as
 * the bar's text, the highest day and a legend of the projects. A project keeps its series style
 * on every day and in the legend; with more projects than styles the biggest spenders get one
 * each and the rest share the last, which the legend calls "other projects".
 */
export function DayChart(
  props: Readonly<{
    days: string[];
    byDay: Array<{ day: string; projectKey: string; costUsd: number }>;
    /** The projects of the period, the biggest spender first. */
    projects: string[];
    /** How a project is named on screen. */
    label: (projectKey: string) => string;
  }>,
) {
  const t = useT();
  const [at, setAt] = useState(0);
  const { days, byDay, projects, label: projectLabel } = props;
  const totals = new Map<string, number>();
  for (const row of byDay) totals.set(row.day, (totals.get(row.day) ?? 0) + row.costUsd);
  const highest = Math.max(0, ...totals.values());
  const tinted = projects.length <= SEGMENTS.length ? projects.length : SEGMENTS.length - 1;
  const tintOf = (projectKey: string) =>
    Math.min(Math.max(projects.indexOf(projectKey), 0), tinted);
  const legend = projects.length > tinted ? [...projects.slice(0, tinted), null] : projects;
  const labelEvery = Math.ceil(days.length / LABELLED);
  const dayText = (day: string) => `${day}: ${usd(totals.get(day) ?? 0, t.lang)}`;
  // One tab stop for the whole chart: the arrows walk the days, and the day in focus says its total.
  const current = Math.min(at, Math.max(days.length - 1, 0));
  const walk = (e: KeyboardEvent<HTMLElement>) => {
    const last = days.length - 1;
    const targets: Record<string, number> = {
      ArrowRight: Math.min(current + 1, last),
      ArrowLeft: Math.max(current - 1, 0),
      Home: 0,
      End: last,
    };
    const to = targets[e.key];
    if (to === undefined) return;
    e.preventDefault();
    setAt(to);
    (e.currentTarget.parentElement?.children[to] as HTMLElement | undefined)?.focus();
  };
  return (
    <>
      {/* The bars and their labels scroll together: 30 days of 8 px bars do not fit a card at 360 px (#4949). */}
      <div data-chart-scroll className="chart-scroll">
        <div className="flex h-40 items-end gap-1">
          {days.map((day, index) => (
            <IconTip key={day} label={dayText(day)}>
              <fieldset // NOSONAR: a group the arrow keys walk, one day at a time (roving tabindex); a native control would not hold the bars
                data-day={day}
                aria-label={dayText(day)}
                tabIndex={index === current ? 0 : -1}
                onKeyDown={walk}
                onFocus={() => setAt(index)}
                className="m-0 flex h-full min-w-2 flex-1 flex-col justify-end rounded-sm border-0 p-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {byDay
                  .filter((row) => row.day === day)
                  .map((row) => (
                    <svg
                      key={row.projectKey}
                      data-project={row.projectKey}
                      role="img"
                      aria-label={`${day} · ${projectLabel(row.projectKey)}: ${usd(row.costUsd, t.lang)}`}
                      className={cn(
                        "w-full border-card border-t first:rounded-t-sm",
                        SEGMENTS[tintOf(row.projectKey)],
                      )}
                      style={{ height: `${highest > 0 ? (row.costUsd / highest) * 100 : 0}%` }}
                    />
                  ))}
              </fieldset>
            </IconTip>
          ))}
        </div>
        <div className="mt-1 flex gap-1 text-muted-foreground text-xs tabular-nums" aria-hidden>
          {days.map((day, i) => (
            <span key={day} data-day-label className="min-w-2 flex-1 text-center">
              {i % labelEvery === 0 ? formatDay(day, t.lang) : ""}
            </span>
          ))}
        </div>
      </div>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs">
        <Inline as="ul" label={t("costsUi.legend")} gap={4}>
          {legend.map((projectKey) => (
            <li
              key={projectKey ?? "other"}
              className="flex min-w-0 items-center gap-1.5 wrap-anywhere"
            >
              <span
                data-swatch
                className={cn(
                  "size-2.5 shrink-0 rounded-sm",
                  SEGMENTS[projectKey === null ? tinted : tintOf(projectKey)],
                )}
              />
              {projectKey === null ? t("costsUi.otherProjects") : projectLabel(projectKey)}
            </li>
          ))}
        </Inline>
        <span className="text-muted-foreground tabular-nums">
          {t("costsUi.highestDay", { value: usd(highest, t.lang) })}
        </span>
      </div>
    </>
  );
}
