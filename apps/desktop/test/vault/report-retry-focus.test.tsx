import { afterEach, describe, expect, test } from "bun:test";
import { liveScreen, registerDom } from "../dom.ts";
import { memoryPlatform, seedHosts } from "../fixtures.ts";
import { settleMaybe } from "../wait.ts";

registerDom();
const { act, cleanup, fireEvent, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { AppStore } = await import("../../src/lib/app-store.ts");
const { VaultReport } = await import("../../src/features/vault/vault-report.tsx");
const { TContext } = await import("../../src/i18n/context.tsx");

afterEach(cleanup);

// Issue #4788: Try again removes the button that was pressed, and the read ends with the report or with a
// new error. The keyboard focus fell to the page body; it goes to the first button of the tab, Export CSV.
const WORDS = {
  en: { retry: "Try again", export: "Export CSV", table: "Vault uses by secret" },
  "pt-BR": { retry: "Tentar de novo", export: "Exportar CSV", table: "Usos do cofre por segredo" },
} as const;

/** The tab on a host whose `vault.report` answers as `answers` says, in order: `null` is a refusal. */
async function openReport(lang: "en" | "pt-BR", answers: Array<"refuse" | "report">) {
  const store = new AppStore(memoryPlatform(false, lang).platform, { baseDelayMs: 600_000 });
  await store.i18n.setLang(lang);
  seedHosts(store, [{ id: "h1", name: "pc", online: true, features: ["actions"] }]);
  const queue = [...answers];
  let reads = 0;
  store.hostCommand = (async (_host: string, type: string) => {
    if (type === "vault.decisions") return { decisions: [] };
    reads += 1;
    return queue.shift() === "refuse"
      ? null
      : { rows: [{ secretId: "s1", requester: "claude", outcome: "allowed", count: 4 }] };
  }) as never;
  render(
    <TContext.Provider value={store.i18n.t}>
      <VaultReport store={store} />
    </TContext.Provider>,
  );
  await act(async () => {});
  return { reads: () => reads, words: WORDS[lang] };
}

const has = (name: string) => screen.queryByRole("button", { name }) !== null;
/** Whether the keyboard focus is on the button whose text is `name`. */
const focusOn = (name: string) => document.activeElement?.textContent === name;

async function pressRetry(name: string) {
  await settleMaybe(() => has(name), 3000);
  const retry = screen.getByRole("button", { name });
  retry.focus();
  await act(async () => {
    fireEvent.click(retry);
  });
}

describe.each(["en", "pt-BR"] as const)("vault Report tab: focus after Try again (%s)", (lang) => {
  test("when the report arrives, the focus is on the tab's first button", async () => {
    const page = await openReport(lang, ["refuse", "report"]);
    await pressRetry(page.words.retry);
    await settleMaybe(
      () => page.reads() === 2 && screen.queryByRole("table", { name: page.words.table }) !== null,
      3000,
    );
    expect({
      shown: screen.queryByRole("table", { name: page.words.table }) !== null,
      onExport: focusOn(page.words.export),
    }).toEqual({ shown: true, onExport: true });
  });

  // A guard, not a red: the Try again button stays mounted while the read runs, so the focus is on it
  // already. Moving the focus to the tab's first button must not take it off the new error's button.
  test("when the read fails again, the focus stays on Try again", async () => {
    const page = await openReport(lang, ["refuse", "refuse"]);
    await pressRetry(page.words.retry);
    await settleMaybe(() => page.reads() === 2 && has(page.words.retry), 3000);
    expect({ again: has(page.words.retry), onRetry: focusOn(page.words.retry) }).toEqual({
      again: true,
      onRetry: true,
    });
  });
});
