import { afterEach, describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { RoiSummaryResult } from "@flightdeck/protocol";
import { EMPTY_PERIOD } from "../../src/features/roi/domain/roi.ts";
import { registerDom } from "../dom.ts";
import { settleMaybe } from "../wait.ts";

registerDom();
const { cleanup, render, screen } = await import("@testing-library/react");
const { RoiTable } = await import("../../src/features/roi/roi-table.tsx");
const { TContext } = await import("../../src/i18n/context.tsx");
const { translator } = await import("../../src/i18n/index.ts");

afterEach(cleanup);

const TODAY = "2026-10-14";
const MONEY = {
  rate: null,
  billed: null,
  planShareUsd: null,
  countReview: false,
  reviewCapSeconds: 900,
};
/** A project name with no space in it: nothing lets it break but the cell's own rule. */
const LONG = `${"a-very-long-project-name-".repeat(3)}with-no-space`;
const result = (names: string[]): RoiSummaryResult => ({
  from: "2026-10-01",
  to: TODAY,
  previousFrom: "2026-09-17",
  previousTo: "2026-09-30",
  projects: names.map((name) => ({
    projectKey: name,
    name,
    current: { ...EMPTY_PERIOD, costUsd: 12, cards: 3, prsMerged: 3, hours: 6 },
    previous: EMPTY_PERIOD,
  })),
});

/** The part of the store the table reads; `answer.now` is what each read of `summaries` gets. */
function roiStore(answer: { now: RoiSummaryResult }) {
  return {
    subscribe: () => () => {},
    getState: () => ({ roiRevision: 0, hosts: [{ id: "h1", name: "alfa" }] }),
    today: () => TODAY,
    clientScope: { get: () => ({ includes: () => true }) },
    system: { saveFile: async () => {} },
    roiFigures: {
      today: () => TODAY,
      moneyOf: () => MONEY,
      summaries: async () => [{ hostId: "h1", result: answer.now }],
    },
  } as never;
}

const table = (store: never, from: string) => (
  <RoiTable
    store={store}
    hostIds={["h1"]}
    from={from}
    to={TODAY}
    selection="all"
    projectName={(key) => key}
  />
);

/** The line the table keeps in the page for the empty sentence (#5362). */
const status = () => document.querySelector<HTMLElement>('output[data-slot="roi-table-status"]');

test("a table's row head that holds a name wraps and stays inside a bounded cell in the stylesheet (#5361)", () => {
  const css = readFileSync(resolve(import.meta.dir, "../../src/styles/layout.css"), "utf8");
  const rule = /th\[data-name-cell\]\s*\{([^}]*)\}/.exec(css)?.[1] ?? "";
  expect({
    wraps: /white-space:\s*normal/.test(rule),
    breaks: /overflow-wrap:\s*anywhere/.test(rule),
    bounded: /max-width:\s*\d/.test(rule),
  }).toEqual({ wraps: true, breaks: true, bounded: true });
});

test("a name cell keeps a floor of at least 8rem, so an ordinary name wraps at its spaces and not inside a word (#5387)", () => {
  const css = readFileSync(resolve(import.meta.dir, "../../src/styles/layout.css"), "utf8");
  const rule = /th\[data-name-cell\]\s*\{([^}]*)\}/.exec(css)?.[1] ?? "";
  // `overflow-wrap: anywhere` drops the cell's minimum content width to one character, so without a floor the
  // pinned column shrinks to the width of its header.
  const floor = Number(/min-width:\s*([\d.]+)rem/.exec(rule)?.[1] ?? 0);
  expect(floor >= 8).toBe(true);
});

for (const lang of ["en", "pt-BR"] as const) {
  const t = translator(lang);
  const wrap = (node: React.ReactNode) => (
    <TContext.Provider value={translator(lang)}>{node}</TContext.Provider>
  );

  describe(`the ROI project table, long names and an empty period (${lang})`, () => {
    test("a project's row head is marked as a name cell, the total's is not (#5361)", async () => {
      const store = roiStore({ now: result([LONG]) });
      render(wrap(table(store, "2026-10-01")));
      expect(await settleMaybe(() => screen.queryByText(LONG) !== null, 1500)).toBe(true);
      const head = screen.queryByText(LONG)?.closest("th");
      const total = screen.queryByText(t("roiUi.table.total"))?.closest("th");
      expect({
        project: head?.hasAttribute("data-name-cell"),
        total: total?.hasAttribute("data-name-cell"),
      }).toEqual({ project: true, total: false });
    });

    test("the empty sentence sits in a line that was in the page before it applied (#5362)", async () => {
      const answer = { now: result(["shop"]) };
      const store = roiStore(answer);
      const view = render(wrap(table(store, "2026-10-01")));
      expect(await settleMaybe(() => screen.queryByText("shop") !== null, 1500)).toBe(true);
      const line = status();
      expect({
        there: line !== null,
        empty: line?.textContent,
        hidden: line?.className.includes("empty:sr-only"),
        sentence: screen.queryByText(t("roiUi.table.empty")) === null,
      }).toEqual({ there: true, empty: "", hidden: true, sentence: true });
      // Another period answers with no project: the same line says it, once.
      answer.now = result([]);
      view.rerender(wrap(table(store, "2026-09-01")));
      expect(await settleMaybe(() => status()?.textContent === t("roiUi.table.empty"), 1500)).toBe(
        true,
      );
      expect(status() === line).toBe(true);
      expect(screen.queryAllByText(t("roiUi.table.empty")).length).toBe(1);
      // A period with projects again empties it.
      answer.now = result(["shop"]);
      view.rerender(wrap(table(store, "2026-10-01")));
      expect(await settleMaybe(() => status()?.textContent === "", 1500)).toBe(true);
    });
  });
}
