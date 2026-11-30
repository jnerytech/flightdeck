import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { liveScreen, registerDom } from "../dom.ts";
import { daemon as makeDaemon, memoryPlatform, TOKEN } from "../fixtures.ts";
import { waiter } from "../wait.ts";

registerDom();
// Loaded after the DOM exists: react-dom and Testing Library read it on import.
const { act, cleanup, fireEvent, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { AppStore } = await import("../../src/lib/app-store.ts");
const { App } = await import("../../src/app/App.tsx");
const { translator } = await import("../../src/i18n/index.ts");
const { usd } = await import("../../src/features/costs/domain/costs.ts");

setDefaultTimeout(20_000);

const cleanups: Array<() => unknown> = [];
afterEach(async () => {
  cleanup();
  for (const fn of cleanups.splice(0).reverse()) await fn();
});

const settle = waiter(4000);

/** 2026-10-15 12:00 UTC; days counted in UTC so the test does not depend on the machine. */
const START = Date.UTC(2026, 9, 15, 12);
const utcDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);

type Lang = "en" | "pt-BR";
let seq = 0;

/** A daemon with costs and the app on the Costs screen; `days` are the days that have spend. */
async function costsPage(lang: Lang, days: Array<{ day: string; cost: number }>, refuse = false) {
  const d = makeDaemon(cleanups, { costs: true });
  for (const { day, cost } of days) {
    d.eventStore.db
      .query(
        `INSERT INTO usage_entries (message_id, claude_session_id, at, day, project_key, model, origin,
           speed, input, output, cache_read, cache_write_5m, cache_write_1h, cost_usd)
         VALUES (?, 's-term', ?, ?, 'kA', 'claude-opus-5-5', 'terminal', 'standard', 10, 5, 0, 0, 0, ?)`,
      )
      .run(`m${++seq}`, `${day}T12:00:00.000Z`, day, cost);
  }
  const server = d.listen(0);
  const store = new AppStore(memoryPlatform(false, lang).platform, {
    baseDelayMs: 60_000,
    now: () => START,
    day: utcDay,
  });
  cleanups.push(() => store.dispose());
  if (refuse) {
    const ask = store.hostCommand.bind(store);
    (store as unknown as { hostCommand: unknown }).hostCommand = async (
      hostId: string,
      type: string,
      payload: unknown,
    ) =>
      type === "costs.summary"
        ? null
        : (ask as (...a: unknown[]) => unknown)(hostId, type, payload);
  }
  render(<App store={store} />);
  await act(async () => {
    await store.roster.add({ name: "alfa", url: server.url, token: TOKEN });
  });
  await settle(() => store.getState().hosts[0]?.hostInfo !== null);
  const t = translator(lang);
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: t("sidebar.costs") }));
  });
  const live = () => document.querySelector<HTMLElement>('[data-slot="costs-live"]');
  return { t, live, said: () => live()?.textContent ?? "" };
}

// #5444: a period switch and an empty period changed the page with no announcement, so a screen
// reader person heard nothing. One always-present live region says what each read found.
describe("the Costs page says what a read found (#5444)", () => {
  for (const lang of ["en", "pt-BR"] as const) {
    test(`${lang}: a period with no cost is announced, by a region that was on the page first`, async () => {
      const { t, live, said } = await costsPage(lang, []);
      await settle(() => live() !== null);
      const region = live();
      await settle(() => said() === t("costsUi.liveEmpty"));
      expect(live() === region).toBe(true);
      expect(said()).toBe(t("costsUi.liveEmpty"));
    });

    test(`${lang}: a host that refuses the read is not announced as a period with no cost`, async () => {
      const { t, live, said } = await costsPage(lang, [], true);
      await settle(() => screen.queryByText(t("costsUi.failed")) !== null);
      expect(live() !== null).toBe(true);
      expect(said()).toBe("");
    });

    test(`${lang}: switching to a period with more spend announces its total`, async () => {
      const { t, live, said } = await costsPage(lang, [
        { day: "2026-10-15", cost: 1.5 },
        { day: "2026-10-01", cost: 4 },
      ]);
      const total = (amount: number) => t("costsUi.live", { total: usd(amount, lang) });
      await settle(() => said() === total(1.5));
      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: t("periods.30d") }));
      });
      await settle(() => said() === total(5.5));
      expect(live() !== null).toBe(true);
      expect(said()).toBe(total(5.5));
    });
  }
});
