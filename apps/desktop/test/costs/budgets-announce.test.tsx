import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import type { Budget } from "@flightdeck/protocol";
import { liveScreen, registerDom } from "../dom.ts";
import { memoryPlatform, seedHosts } from "../fixtures.ts";
import { settle, settleMaybe, uiIdle } from "../wait.ts";

registerDom();
// Loaded after the DOM exists: react-dom and Testing Library read it on import.
const { act, cleanup, fireEvent, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { AppStore } = await import("../../src/lib/app-store.ts");
const { BudgetsSection } = await import("../../src/features/costs/ui.ts");
const { TContext } = await import("../../src/i18n/context.tsx");
const { translator } = await import("../../src/i18n/index.ts");

setDefaultTimeout(30_000);
afterEach(cleanup);

type Lang = "en" | "pt-BR";

const budget: Budget = {
  id: "b1",
  scope: "host",
  projectKey: null,
  period: "day",
  limitUsd: 10,
  limitPct: null,
  action: "notify",
  createdAt: "2026-10-15T12:00:00.000Z",
  periodKey: "2026-10-15",
  spentUsd: 2,
  spentPct: null,
  estimated: false,
  fraction: 0.2,
  crossed: [],
};

/** The panel of one host with `budgets`, whose host takes every save. */
async function opened(language: Lang, budgets: Budget[] = [budget]) {
  const store = new AppStore(memoryPlatform(false, language).platform, { baseDelayMs: 600_000 });
  seedHosts(store, [{ id: "h1", name: "alfa", online: true, features: ["costs"] }]);
  store.hostRequest = (() =>
    Promise.resolve({ ok: true, data: { byProject: [] } })) as typeof store.hostRequest;
  store.budgets.set = (async () => null) as typeof store.budgets.set;
  const t = translator(language);
  render(
    <TContext.Provider value={t}>
      <BudgetsSection store={store} hostId="h1" hostName="alfa" budgets={budgets} fold={null} />
    </TContext.Provider>,
  );
  await settle(() => document.querySelector("form") !== null);
  return {
    t,
    panel: () => screen.queryByRole("region", { name: t("budgetsUi.title", { host: "alfa" }) }),
  };
}

const click = (el: Element) =>
  act(async () => {
    fireEvent.click(el);
  });
const editButton = () => document.querySelector<HTMLElement>("[data-action='edit']");

describe("the budgets form keeps the focus and says what it did", () => {
  for (const language of ["en", "pt-BR"] as const) {
    test(`${language}: Cancel edit hands the focus to the Edit button of the row (#5390)`, async () => {
      const { t } = await opened(language);
      expect(editButton()).not.toBeNull();
      await click(editButton() as Element);
      await uiIdle();
      const cancel = screen.queryByRole("button", { name: t("budgetsUi.cancelEdit") });
      expect(cancel).not.toBeNull();
      (cancel as HTMLElement).focus();
      await click(cancel as Element);
      await uiIdle();
      expect(await settleMaybe(() => document.activeElement === editButton())).toBe(true);
    });

    test(`${language}: the line about a save is written into a region that was already in the page (#5391)`, async () => {
      const { t, panel } = await opened(language, []);
      const region = panel()?.querySelector("output") ?? null;
      const before = region?.textContent;
      await act(async () => {
        fireEvent.change(screen.getByLabelText(t("budgetsUi.limit")), { target: { value: "5" } });
      });
      await click(screen.getByRole("button", { name: t("budgetsUi.create") }));
      await uiIdle();
      const label = t("budgetsUi.done.created", {
        label: t("budgets.label", {
          scope: t("budgets.scopeHost"),
          period: t("budgets.day"),
        }),
      });
      expect({
        mounted: region?.isConnected ?? false,
        before,
        after: region?.textContent,
        // One live region, not a second one inside it: a screen reader would say the line twice.
        nested: region?.querySelector("[role=status], [role=alert], output") !== null,
      }).toEqual({ mounted: true, before: "", after: label, nested: false });
    });

    test(`${language}: a limit the host would refuse is marked on its field, with the reason tied to it (#5392)`, async () => {
      const { t } = await opened(language, []);
      const input = () => screen.getByLabelText(t("budgetsUi.limit")) as HTMLInputElement;
      const reasonOf = () =>
        (input().getAttribute("aria-describedby") ?? "")
          .split(" ")
          .map((id) => document.getElementById(id)?.textContent ?? "")
          .filter((text) => text === t("budgetsUi.limitNeeded"));
      const empty = { invalid: input().getAttribute("aria-invalid"), reason: reasonOf() };
      // "0" is the first key of 0.5: more typing can still make it valid, so it is not accused.
      await act(async () => {
        fireEvent.change(input(), { target: { value: "0" } });
      });
      const halfTyped = { invalid: input().getAttribute("aria-invalid"), reason: reasonOf() };
      await act(async () => {
        fireEvent.change(input(), { target: { value: "-5" } });
      });
      expect({
        empty,
        halfTyped,
        typed: { invalid: input().getAttribute("aria-invalid"), reason: reasonOf() },
      }).toEqual({
        // Nothing typed yet: the button's own reason says what is missing, the field is not accused.
        empty: { invalid: null, reason: [] },
        halfTyped: { invalid: null, reason: [] },
        typed: { invalid: "true", reason: [t("budgetsUi.limitNeeded")] },
      });
    });
  }
});

describe("limitErrorOf accuses only a limit that more typing cannot fix (#5392)", () => {
  test("a quota share: above 100 and negative are flagged, an empty or a half-typed one is not", async () => {
    const { EMPTY, limitErrorOf } = await import("../../src/features/costs/domain/budget-draft.ts");
    const t = translator("en");
    const share = (limitPct: string) => limitErrorOf({ ...EMPTY, unit: "five_hour", limitPct }, t);
    expect({
      empty: share(""),
      halfTyped: share("0"),
      inRange: share("50"),
      above: share("120"),
      negative: share("-1"),
    }).toEqual({
      empty: null,
      halfTyped: null,
      inRange: null,
      above: t("budgetsUi.pctNeeded"),
      negative: t("budgetsUi.pctNeeded"),
    });
  });
});
