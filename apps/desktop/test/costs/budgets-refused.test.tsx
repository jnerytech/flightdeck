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
const { refusalText } = await import("../../src/i18n/errors.ts");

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

const REFUSAL = { code: "invalid", message: "That limit is not one the host takes" };

/** The panel of one host that refuses every change of a budget, asked the way a screen that explains it asks. */
async function refusing(language: Lang, budgets: Budget[]) {
  const store = new AppStore(memoryPlatform(false, language).platform, { baseDelayMs: 600_000 });
  seedHosts(store, [{ id: "h1", name: "alfa", online: true, features: ["costs"] }]);
  store.hostRequest = (async (_host: string, type: string) =>
    type === "budget.set" || type === "budget.setQuota" || type === "budget.remove"
      ? { ok: false, ...REFUSAL }
      : { ok: true, data: { byProject: [] } }) as unknown as typeof store.hostRequest;
  const t = translator(language);
  render(
    <TContext.Provider value={t}>
      <BudgetsSection store={store} hostId="h1" hostName="alfa" budgets={budgets} fold={null} />
    </TContext.Provider>,
  );
  await settle(() => document.querySelector("form") !== null);
  const panel = () => screen.getByRole("region", { name: t("budgetsUi.title", { host: "alfa" }) });
  /** What the panel says in an alert, apart from the page's own banner. */
  const alerts = () =>
    Array.from(panel().querySelectorAll("[role=alert]")).map((el) => el.textContent);
  return { t, panel, alerts, said: refusalText(REFUSAL.code, REFUSAL.message, t) };
}

const click = (el: Element) =>
  act(async () => {
    fireEvent.click(el);
  });

describe("a budget the host refuses is said in the panel (#5417)", () => {
  for (const language of ["en", "pt-BR"] as const) {
    test(`${language}: a refused save says why beside the form and keeps what was typed and the focus`, async () => {
      const { t, alerts, said } = await refusing(language, []);
      const limit = screen.getByLabelText(t("budgetsUi.limit")) as HTMLInputElement;
      await act(async () => {
        fireEvent.change(limit, { target: { value: "5" } });
      });
      const create = screen.getByRole("button", { name: t("budgetsUi.create") }) as HTMLElement;
      create.focus();
      await click(create);
      await uiIdle();
      expect({
        alerts: alerts(),
        typed: limit.value,
        focusOnSave: document.activeElement === create,
      }).toEqual({ alerts: [said], typed: "5", focusOnSave: true });
    });

    test(`${language}: a refused remove says why, keeps the row and hands the focus back to its Remove`, async () => {
      const { t, panel, alerts, said } = await refusing(language, [budget]);
      const row = () => panel().querySelector<HTMLElement>("[data-budget='b1']");
      const removeButton = () =>
        within(row() as HTMLElement)
          .getAllByRole("button")
          .find((b) => b.textContent === t("budgetsUi.removeShort")) as HTMLElement;
      await click(removeButton());
      await click(screen.getByRole("button", { name: t("budgetsUi.removeConfirm") }));
      await uiIdle();
      expect(
        await settleMaybe(() => alerts().length === 1 && document.activeElement === removeButton()),
      ).toBe(true);
      expect({ alerts: alerts(), rowKept: row() !== null }).toEqual({
        alerts: [said],
        rowKept: true,
      });
    });
  }
});
