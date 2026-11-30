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

// #5460: Save hours and Save rate worked and said nothing, so a screen reader person heard no result.
for (const lang of ["en", "pt-BR"] as const) {
  const t = translator(lang);

  async function card(saved: object | null) {
    render(
      <TContext.Provider value={translator(lang)}>
        <RoiCard store={cardStore(saved)} hostId="h1" project={project as never} />
      </TContext.Provider>,
    );
    await settleMaybe(() => screen.queryByLabelText(t("roiUi.defaultHours")) !== null, 1500);
  }
  const said = () =>
    document.querySelector<HTMLElement>('[data-slot="roi-card-said"]')?.textContent ?? null;
  const type = (label: string, value: string) =>
    fireEvent.change(screen.getByLabelText(label), { target: { value } });
  const press = async (name: string) => {
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name, hidden: true }));
    });
  };

  describe(`roi-card-saved (${lang}): the card says what a save did (#5460)`, () => {
    test("an accepted Save hours is said", async () => {
      await card({});
      type(t("roiUi.defaultHours"), "3");
      await press(t("roiUi.saveHours"));
      expect(said()).toBe(t("roiUi.hoursSaved"));
      expect(said()?.includes("roiUi.")).toBe(false);
    });

    test("a refused Save hours says nothing, in a region that was already there", async () => {
      await card(null);
      type(t("roiUi.defaultHours"), "3");
      await press(t("roiUi.saveHours"));
      expect(said()).toBe("");
    });

    test("a valid Save rate is said", async () => {
      await card({});
      type(t("roiUi.projectRate"), "40");
      await press(t("roiUi.saveRate"));
      expect(said()).toBe(t("roiUi.rateSaved"));
      expect(said()?.includes("roiUi.")).toBe(false);
    });

    test("a second Save rate with the same result is said again, the line empties in between", async () => {
      await card({});
      const region = document.querySelector<HTMLElement>('[data-slot="roi-card-said"]');
      const seen: string[] = [];
      const watch = new MutationObserver(() => seen.push(region?.textContent ?? ""));
      watch.observe(region as HTMLElement, { childList: true, characterData: true, subtree: true });
      type(t("roiUi.projectRate"), "40");
      await press(t("roiUi.saveRate"));
      seen.length = 0;
      type(t("roiUi.projectRate"), "50");
      await press(t("roiUi.saveRate"));
      await Promise.resolve();
      watch.disconnect();
      expect(seen.includes("")).toBe(true);
      expect(said()).toBe(t("roiUi.rateSaved"));
    });

    test("changing a field after a save clears the line, since the value is not saved", async () => {
      await card({});
      type(t("roiUi.defaultHours"), "3");
      await press(t("roiUi.saveHours"));
      type(t("roiUi.defaultHours"), "9");
      expect(said()).toBe("");
    });

    test("a new press clears the earlier line", async () => {
      await card({});
      type(t("roiUi.projectRate"), "40");
      await press(t("roiUi.saveRate"));
      type(t("roiUi.projectRate"), "abc");
      await press(t("roiUi.saveRate"));
      expect(said()).toBe("");
    });
  });
}
