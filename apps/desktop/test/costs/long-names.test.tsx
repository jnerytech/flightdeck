import { afterEach, describe, expect, test } from "bun:test";
import type { CostsSummary } from "@flightdeck/protocol";
import { translator } from "../../src/i18n/index.ts";
import { liveScreen, registerDom } from "../dom.ts";

registerDom();
// Loaded after the DOM exists: react-dom and Testing Library read it on import.
const { cleanup, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { TContext } = await import("../../src/i18n/context.tsx");
const { CostsBreakdowns, CostsTopSessions } = await import(
  "../../src/features/costs/costs-report.tsx"
);

afterEach(cleanup);

const LONG = "a-very-long-name-with-no-space-".repeat(4);
const classes = (el: Element | null | undefined) => (el?.className ?? "").split(" ");

// Issue #4682, Costs: a long name with no space kept its width, so the cost and the chevron of its
// row were pushed off a narrow screen. happy-dom has no layout: the test reads the classes that let
// a name wrap, as test/sidebar/host-name-wrap.test.tsx does.
describe("costs-long-names: a long name wraps and the cost stays on the screen (#4682)", () => {
  test("the name cell of a breakdown wraps", () => {
    const summary = {
      byProject: [{ projectKey: "k", costUsd: 3.5, tokens: 1 }],
      byModel: [],
      byOrigin: [],
      byPersona: [],
    } as unknown as CostsSummary;
    render(
      <TContext.Provider value={translator("en")}>
        <CostsBreakdowns
          summary={summary}
          projectName={() => LONG}
          byClient={[]}
          withPersonas={false}
          personaName={(id) => id ?? ""}
        />
      </TContext.Provider>,
    );
    const cell = screen.getByRole("cell", { name: LONG });
    expect(classes(cell).includes("wrap-anywhere")).toBe(true);
  });

  test("the text of a Top sessions row wraps, so the chevron stays on the screen", () => {
    const session = {
      claudeSessionId: "s1",
      projectKey: "k",
      title: LONG,
      cwd: null,
      costUsd: 9,
    } as unknown as CostsSummary["topSessions"][number];
    render(
      <TContext.Provider value={translator("en")}>
        <CostsTopSessions sessions={[session]} projectName={() => "shop"} onOpen={() => {}} />
      </TContext.Provider>,
    );
    const row = screen.getByRole("button", { name: new RegExp(LONG) });
    const text = [...row.querySelectorAll("span")].find((s) => s.textContent?.includes(LONG));
    expect(classes(text).includes("wrap-anywhere")).toBe(true);
  });
});
