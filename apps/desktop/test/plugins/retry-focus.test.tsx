import { afterEach, describe, expect, test } from "bun:test";
import { liveScreen, registerDom } from "../dom.ts";
import { memoryPlatform, seedHosts } from "../fixtures.ts";
import { settleMaybe } from "../wait.ts";

registerDom();
const { act, cleanup, fireEvent, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { AppStore } = await import("../../src/lib/app-store.ts");
const { PluginsPage } = await import("../../src/features/plugins/page.tsx");
const { TContext } = await import("../../src/i18n/context.tsx");

afterEach(cleanup);

// Issue #4787: Try again removes the button that was pressed, and the read ends with the list or with a
// new error. The keyboard focus fell to the page body; it goes to the first button of the page body.
const WORDS = {
  en: { retry: "Try again", tab: "Installed" },
  "pt-BR": { retry: "Tentar de novo", tab: "Instalados" },
} as const;

const LIST = { installed: [], available: [], marketplaces: [] };

/** The page on a host whose `plugins.list` answers as `answers` says, in order: `null` is a refusal. */
async function openPlugins(lang: "en" | "pt-BR", answers: Array<"refuse" | "list">) {
  const store = new AppStore(memoryPlatform(false, lang).platform, { baseDelayMs: 600_000 });
  await store.i18n.setLang(lang);
  seedHosts(store, [{ id: "h1", name: "pc", online: true, features: ["plugins"] }]);
  const queue = [...answers];
  let lists = 0;
  store.hostCommand = (async (_host: string, type: string) => {
    if (type !== "plugins.list") return null;
    lists += 1;
    return queue.shift() === "refuse" ? null : LIST;
  }) as never;
  render(
    <TContext.Provider value={store.i18n.t}>
      <PluginsPage store={store} />
    </TContext.Provider>,
  );
  await act(async () => {});
  return { lists: () => lists, words: WORDS[lang] };
}

const has = (role: "button" | "tab", name: string) => screen.queryByRole(role, { name }) !== null;
/** Whether the keyboard focus is on the control whose text is `name`. */
const focusOn = (name: string) => document.activeElement?.textContent === name;

async function pressRetry(name: string) {
  await settleMaybe(() => has("button", name), 3000);
  const retry = screen.getByRole("button", { name });
  retry.focus();
  await act(async () => {
    fireEvent.click(retry);
  });
}

describe.each(["en", "pt-BR"] as const)("plugins page: focus after Try again (%s)", (lang) => {
  test("when the list arrives, the focus is on its first control", async () => {
    const page = await openPlugins(lang, ["refuse", "list"]);
    await pressRetry(page.words.retry);
    await settleMaybe(() => page.lists() === 2 && has("tab", page.words.tab), 3000);
    expect({ listed: has("tab", page.words.tab), onFirst: focusOn(page.words.tab) }).toEqual({
      listed: true,
      onFirst: true,
    });
  });
});
