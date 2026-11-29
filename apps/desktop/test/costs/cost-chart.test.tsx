import { afterEach, describe, expect, test } from "bun:test";
import { resolve } from "node:path";
import { readStyles } from "../../../../scripts/lib/styles/styles-source.ts";
import { registerDom } from "../dom.ts";

registerDom();
const { cleanup, render } = await import("@testing-library/react");
const { DayChart } = await import("../../src/features/costs/day-chart.tsx");
const { TContext } = await import("../../src/i18n/context.tsx");
const { translator } = await import("../../src/i18n/index.ts");

afterEach(cleanup);

const css = readStyles(resolve(import.meta.dir, "../../src/styles.css"));
const PROJECTS = ["web", "api", "docs", "cli", "infra", "ops"];

function chart() {
  const byDay = PROJECTS.map((projectKey, i) => ({
    day: "2026-11-01",
    projectKey,
    costUsd: 6 - i,
  }));
  render(
    <TContext.Provider value={translator("en")}>
      <DayChart days={["2026-11-01"]} byDay={byDay} projects={PROJECTS} label={(key) => key} />
    </TContext.Provider>,
  );
}

/** The chart's named series style on an element (chart-series-N), or "" when it has none. */
const series = (el: Element | null) =>
  [...(el?.classList ?? [])].find((name) => name.startsWith("chart-series-")) ?? "";

// Issue #179: the series were three tints of one indigo, and colour was the only key.
describe("cost-chart: each project of the cost chart has its own hue and its own pattern", () => {
  test("the four biggest projects get a series style each, and the rest share a fifth, 'other'", () => {
    chart();
    const of = (key: string) => series(document.querySelector(`[data-project="${key}"]`));
    const styles = PROJECTS.slice(0, 4).map(of);
    expect(new Set(styles).size).toBe(4);
    expect(styles.every((name) => name !== "")).toBe(true);
    expect(of("infra")).toBe(of("ops"));
    expect(of("infra")).not.toBe(of("web"));
  });

  test("each legend swatch has the style of its project's bars", () => {
    chart();
    const swatches = [...document.querySelectorAll("[data-swatch]")].map(series);
    const bars = ["web", "api", "docs", "cli", "infra"].map((key) =>
      series(document.querySelector(`[data-project="${key}"]`)),
    );
    expect(swatches).toEqual(bars);
  });

  test("every series style but the first draws a pattern, so a series reads without its colour", () => {
    for (const n of [2, 3, 4, 5]) {
      const start = css.indexOf(`@utility chart-series-${n} {`);
      const body = start < 0 ? "" : css.slice(start, css.indexOf("\n}", start));
      expect([n, body.includes("background-image")]).toEqual([n, true]);
    }
  });
});

// Issue #4949: 30 bars of 8 px and 4 px gaps are wider than a card at 360 px; the chart scrolls, not the page.
describe("cost-chart: a long period scrolls inside the chart", () => {
  const days = Array.from({ length: 30 }, (_, i) => `2026-11-${String(i + 1).padStart(2, "0")}`);
  const render30 = () =>
    render(
      <TContext.Provider value={translator("en")}>
        <DayChart
          days={days}
          byDay={[{ day: "2026-11-01", projectKey: "web", costUsd: 2 }]}
          projects={["web"]}
          label={(key) => key}
        />
      </TContext.Provider>,
    );

  test("the bars and their day labels sit in one scroll container, so they scroll together", () => {
    render30();
    const scroll = document.querySelector("[data-day]")?.closest("[data-chart-scroll]") ?? null;
    expect(scroll).not.toBeNull();
    expect(scroll?.querySelectorAll("[data-day]")).toHaveLength(30);
    expect(scroll?.querySelectorAll("[data-day-label]")).toHaveLength(30);
  });

  test("the scroll container scrolls sideways and keeps room for a bar's focus ring", () => {
    const start = css.indexOf("@utility chart-scroll {");
    const body = start < 0 ? "" : css.slice(start, css.indexOf("\n}", start));
    expect(body.includes("overflow-x: auto")).toBe(true);
    expect(/padding(-block|-top)?:/.test(body)).toBe(true);
  });
});
