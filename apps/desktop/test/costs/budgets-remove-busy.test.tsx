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

/** The panel of a host whose answer to a removal is held until the test lets it go. */
async function holding(language: Lang) {
  const store = new AppStore(memoryPlatform(false, language).platform, { baseDelayMs: 600_000 });
  seedHosts(store, [{ id: "h1", name: "alfa", online: true, features: ["costs"] }]);
  const asked: string[] = [];
  let answer: (value: unknown) => void = () => {};
  store.hostRequest = ((_host: string, type: string) => {
    if (type !== "budget.remove") return Promise.resolve({ ok: true, data: { byProject: [] } });
    asked.push(type);
    return new Promise((resolve) => {
      answer = resolve;
    });
  }) as unknown as typeof store.hostRequest;
  const t = translator(language);
  render(
    <TContext.Provider value={t}>
      <BudgetsSection store={store} hostId="h1" hostName="alfa" budgets={[budget]} fold={null} />
    </TContext.Provider>,
  );
  await settle(() => document.querySelector("form") !== null);
  const removeButton = () =>
    within(document.querySelector("[data-budget='b1']") as HTMLElement)
      .getAllByRole("button")
      .find((b) => b.textContent === t("budgetsUi.removeShort")) as HTMLButtonElement;
  return {
    t,
    asked,
    removeButton,
    release: () => answer({ ok: true, data: { ...budget, id: "b1" } }),
  };
}

const click = (el: Element) =>
  act(async () => {
    fireEvent.click(el);
  });

// #5443: the confirmation closed at once and the row's Remove came back while the host was
// still answering, so a second confirm sent a second removal and showed a refusal for a
// budget the first one had already taken away.
describe("a removal under way blocks a second one (#5443)", () => {
  for (const language of ["en", "pt-BR"] as const) {
    test(`${language}: Remove is off until the host answers, and a second press asks nothing`, async () => {
      const { t, asked, removeButton, release } = await holding(language);
      await click(removeButton());
      await click(screen.getByRole("button", { name: t("budgetsUi.removeConfirm") }));
      await uiIdle();
      expect(asked).toEqual(["budget.remove"]);
      expect(removeButton().disabled).toBe(true);
      await click(removeButton());
      expect(screen.queryByRole("button", { name: t("budgetsUi.removeConfirm") })).toBeNull();
      expect(asked).toEqual(["budget.remove"]);
      await act(async () => release());
      expect(await settleMaybe(() => removeButton().disabled === false)).toBe(true);
    });
  }
});
