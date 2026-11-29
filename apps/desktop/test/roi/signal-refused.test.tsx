import { afterEach, describe, expect, test } from "bun:test";
import type { RoiSummaryResult } from "@flightdeck/protocol";
import { registerDom } from "../dom.ts";
import { settleMaybe } from "../wait.ts";

registerDom();
const { act, cleanup, fireEvent, render, screen } = await import("@testing-library/react");
const { RoiCard } = await import("../../src/features/roi/roi-card.tsx");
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
const project = {
  id: "p1",
  path: "/work/shop",
  projectKey: "shop",
  roiSignals: { commits: false, issues: false },
  defaultHours: null,
};

/** The part of the store the card reads; `saved` is what the host answers to `project.update` (null is a refusal). */
function cardStore(saved: object | null) {
  const store = {
    subscribe: () => () => {},
    getState: () => ({ roiRevision: 0, hosts: [{ id: "h1", name: "alfa" }] }),
    today: () => TODAY,
    viewPrefs: { roiOpen: () => true, saveRoiOpen: () => {} },
    roi: { data: () => ({ projectRates: {}, people: [] }), setProjectRate: () => {} },
    roiFigures: {
      today: () => TODAY,
      moneyOf: () => MONEY,
      summaries: async () => [
        { hostId: "h1", result: { projects: [] } as never as RoiSummaryResult },
      ],
    },
    hostCommand: async () => saved,
  };
  return store as never;
}

for (const lang of ["en", "pt-BR"] as const) {
  const t = translator(lang);

  async function card(saved: object | null, signals = { commits: false, issues: false }) {
    render(
      <TContext.Provider value={translator(lang)}>
        <RoiCard
          store={cardStore(saved)}
          hostId="h1"
          project={{ ...project, roiSignals: signals } as never}
        />
      </TContext.Provider>,
    );
    const name = t("roiUi.signals.commits");
    await settleMaybe(() => screen.queryByRole("switch", { name }) !== null, 1500);
    return screen.getByRole("switch", { name });
  }
  const press = async (el: HTMLElement) => {
    await act(async () => {
      fireEvent.click(el);
    });
  };

  describe(`roi-signal-refused (${lang}): a signal switch shows what the host holds (#5021)`, () => {
    test("a refused turn on leaves the switch off", async () => {
      const commits = await card(null);
      await press(commits);
      expect(commits.getAttribute("aria-checked")).toBe("false");
    });

    test("an accepted turn on shows the switch on", async () => {
      const commits = await card({});
      await press(commits);
      expect(commits.getAttribute("aria-checked")).toBe("true");
    });

    test("a refused turn off leaves the switch on", async () => {
      const commits = await card(null, { commits: true, issues: false });
      await press(commits);
      expect(commits.getAttribute("aria-checked")).toBe("true");
    });
  });
}
