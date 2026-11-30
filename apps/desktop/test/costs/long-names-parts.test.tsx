import { afterEach, describe, expect, test } from "bun:test";
import type { CostsSummary, TelemetrySummary } from "@flightdeck/protocol";
import { registerDom } from "../dom.ts";

registerDom();
// Loaded after the DOM exists: react-dom and Testing Library read it on import.
const { act, cleanup, render } = await import("@testing-library/react");
const { TContext } = await import("../../src/i18n/context.tsx");
const { translator } = await import("../../src/i18n/index.ts");
const { CostsTotals } = await import("../../src/features/costs/costs-report.tsx");
const { DayChart } = await import("../../src/features/costs/day-chart.tsx");
const { TimingBreakdown } = await import("../../src/features/costs/TimingBreakdown.tsx");
const { UsageGroupRows } = await import("../../src/features/costs/usage-group.tsx");

afterEach(cleanup);

const LONG = "a-very-long-name-with-no-space-".repeat(4);
const wraps = (el: Element | null | undefined) =>
  (el?.className ?? "").split(" ").includes("wrap-anywhere");
const within = (root: ParentNode, text: string, selector: string) =>
  [...root.querySelectorAll(selector)].find((el) => el.textContent?.includes(text));

// Issue #4686, Costs: a long name with no space ran past its card on a narrow screen. happy-dom has
// no layout: the tests read the class that lets a name wrap, as long-names.test.tsx does.
describe("costs-long-names-parts: a long name wraps inside its card (#4686)", () => {
  test("the legend of the day chart wraps a project's name", () => {
    const { container } = render(
      <TContext.Provider value={translator("en")}>
        <DayChart
          days={["2026-11-01"]}
          byDay={[{ day: "2026-11-01", projectKey: "k", costUsd: 2 }]}
          projects={["k"]}
          label={() => LONG}
        />
      </TContext.Provider>,
    );
    expect(wraps(within(container, LONG, "li"))).toBe(true);
    // The swatch keeps its size next to a long name.
    expect(container.querySelector("[data-swatch]")?.classList.contains("shrink-0")).toBe(true);
  });

  test("the usage table wraps the project name in its group header", () => {
    const group = { projectKey: "k", label: LONG, cwd: null, costUsd: 1, rows: [] };
    const { container } = render(
      <TContext.Provider value={translator("en")}>
        <table>
          <UsageGroupRows
            group={group}
            columns={4}
            total="US$ 1.00"
            format={{ cost: String, number: String }}
          />
        </table>
      </TContext.Provider>,
    );
    expect(wraps(container.querySelector("th"))).toBe(true);
  });

  test("the timing breakdown wraps a project's name and the name of a slow tool", async () => {
    const summary = {
      projects: [
        {
          projectKey: "k",
          waitMs: 0,
          slowest: [{ toolName: LONG, avgMs: 10, maxMs: 20, calls: 3 }],
        },
      ],
    } as unknown as TelemetrySummary;
    const store = { hostCommand: async () => summary } as never;
    const { container } = render(
      <TContext.Provider value={translator("en")}>
        <TimingBreakdown store={store} hostId="h1" label={() => LONG} />
      </TContext.Provider>,
    );
    await act(async () => {
      await Promise.resolve();
    });
    const project = wraps(container.querySelector("h4"));
    const tool = wraps(within(container, LONG, "ul ul li"));
    expect([project, tool]).toEqual([true, true]);
  });
});

// Issue #5155, Costs: the Top model tile and the "no price" line printed a model id with no break rule.
describe("costs-long-names-parts: the totals wrap a model id (#5155)", () => {
  const summary = {
    totals: {
      costUsd: 3,
      cacheSavingsUsd: 1,
      tokens: { input: 1, output: 1, cacheRead: 0, cacheWrite5m: 0, cacheWrite1h: 0 },
    },
    byModel: [{ model: LONG, costUsd: 3 }],
  } as unknown as CostsSummary;

  for (const language of ["en", "pt-BR"] as const) {
    test(`the Top model value and the unpriced line wrap (${language})`, () => {
      const { container } = render(
        <TContext.Provider value={translator(language)}>
          <CostsTotals summary={summary} unpriced={[{ model: LONG }]} />
        </TContext.Provider>,
      );
      expect([wraps(within(container, LONG, "dd")), wraps(within(container, LONG, "p"))]).toEqual([
        true,
        true,
      ]);
    });
  }
});
