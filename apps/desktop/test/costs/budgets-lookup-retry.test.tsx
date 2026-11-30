import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { liveScreen, registerDom } from "../dom.ts";
import { memoryPlatform, seedHosts } from "../fixtures.ts";
import { settle, uiIdle } from "../wait.ts";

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

const WORDS = {
  en: { failed: "Could not list the projects", retry: "Try again" },
  "pt-BR": { failed: "Não foi possível listar os projetos", retry: "Tentar de novo" },
} as const;

/** The panel of one host whose project list is refused `refusals` times, then answered. */
async function refused(language: keyof typeof WORDS, refusals: number) {
  const store = new AppStore(memoryPlatform(false, language).platform, { baseDelayMs: 600_000 });
  seedHosts(store, [{ id: "h1", name: "alfa", online: true, features: ["costs"] }]);
  let asked = 0;
  store.hostRequest = ((_host: string, type: string) => {
    if (type !== "costs.summary")
      return Promise.resolve({ ok: false, code: "internal", message: "" });
    asked += 1;
    return Promise.resolve(
      asked <= refusals
        ? { ok: false, code: "internal", message: "o host não respondeu" }
        : { ok: true, data: { byProject: [] } },
    );
  }) as typeof store.hostRequest;
  render(
    <TContext.Provider value={translator(language)}>
      <BudgetsSection store={store} hostId="h1" hostName="alfa" budgets={[]} fold={null} />
    </TContext.Provider>,
  );
  const alert = () => document.querySelector("[role=alert]");
  await settle(() => alert() !== null);
  return { alert, asked: () => asked, panel: alert()?.closest("section") ?? null };
}

describe("budgets-lookup-retry: a refused project list offers Try again (#5164)", () => {
  for (const language of ["en", "pt-BR"] as const) {
    const words = WORDS[language];
    const retry = () => screen.queryByRole("button", { name: words.retry });

    test(`the notice carries Try again and an answer takes the notice and keeps the focus in the panel (${language})`, async () => {
      const { alert, panel } = await refused(language, 1);
      expect((alert()?.textContent ?? "").startsWith(words.failed)).toBe(true);
      const button = retry();
      expect(button).not.toBeNull();
      await act(async () => {
        (button as HTMLElement).focus();
        fireEvent.click(button as HTMLElement);
      });
      await settle(() => alert() === null);
      await uiIdle();
      const onBody = document.activeElement === document.body;
      const inPanel = panel?.contains(document.activeElement) === true;
      expect(onBody).toBe(false);
      expect(inPanel).toBe(true);
    });

    test(`a second refusal keeps the notice and the focus on its Try again (${language})`, async () => {
      const { alert, asked } = await refused(language, 2);
      const button = retry();
      expect(button).not.toBeNull();
      await act(async () => {
        (button as HTMLElement).focus();
        fireEvent.click(button as HTMLElement);
      });
      await settle(() => asked() === 2);
      await uiIdle();
      const shown = alert() !== null;
      const onRetry = document.activeElement === retry();
      expect(shown).toBe(true);
      expect(onRetry).toBe(true);
    });
  }
});
