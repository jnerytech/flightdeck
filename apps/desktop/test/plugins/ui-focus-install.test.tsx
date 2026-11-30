import { afterEach, describe, expect, test } from "bun:test";
import { liveScreen, registerDom } from "../dom.ts";
import { memoryPlatform, seedHosts } from "../fixtures.ts";
import { settle, settleMaybe, uiIdle } from "../wait.ts";

registerDom();
const { act, cleanup, fireEvent, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { AppStore } = await import("../../src/lib/app-store.ts");
const { PluginsPage } = await import("../../src/features/plugins/page.tsx");
const { TContext } = await import("../../src/i18n/context.tsx");

afterEach(cleanup);

// Issue #5423: an install from the Available tab takes its plugin out of that list, and the Install button the
// person pressed goes with it. The focus fell to the page body; it goes to the Install button of the row now at
// that place, or to the tab when the list is empty, and a focus the person moved meanwhile stays.
const WORDS = {
  en: { install: "Install", tab: "Available", other: "Installed" },
  "pt-BR": { install: "Instalar", tab: "Disponíveis", other: "Instalados" },
} as const;

const EMPTY_INVENTORY = {
  manifest: null,
  hooks: [],
  monitors: [],
  skills: [],
  agents: [],
  commands: [],
  mcpServers: [],
  attention: false,
  hash: "h1",
  files: 0,
  bytes: 0,
  problems: [],
};

const plugin = (name: string) => ({ id: `${name}@acme`, name, marketplace: "acme" });

/** The page on a host whose list holds `names`; the install answers ok and the next list holds `after`. */
async function openAvailable(lang: "en" | "pt-BR", names: string[], after: string[]) {
  const store = new AppStore(memoryPlatform(false, lang).platform, { baseDelayMs: 600_000 });
  await store.i18n.setLang(lang);
  seedHosts(store, [{ id: "h1", name: "pc", online: true, features: ["plugins"] }]);
  let installed = false;
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  let hold = false;
  let afterInstall = 0;
  store.approval.pluginInstallPayload = (async (_host: string, body: unknown) => ({
    kind: "payload",
    payload: body,
  })) as never;
  store.hostCommand = (async (_host: string, type: string, payload: { plugin?: string }) => {
    if (type === "plugins.list") {
      if (installed && hold) await held;
      if (installed) afterInstall += 1;
      return {
        installed: [],
        available: (installed ? after : names).map(plugin),
        marketplaces: [],
      };
    }
    if (type === "plugins.preview") {
      return { plugin: payload.plugin ?? "", inventory: EMPTY_INVENTORY, hash: "h1" };
    }
    if (type === "plugins.install") {
      installed = true;
      return { command: "install", outcome: "ok", message: "ok" };
    }
    return null;
  }) as never;
  render(
    <TContext.Provider value={store.i18n.t}>
      <PluginsPage store={store} />
    </TContext.Provider>,
  );
  await act(async () => {});
  const words = WORDS[lang];
  await settleMaybe(() => screen.queryByRole("tab", { name: words.tab }) !== null, 3000);
  await act(async () => {
    fireEvent.mouseDown(screen.getByRole("tab", { name: words.tab }), { button: 0 });
  });
  return {
    words,
    holdList: () => (hold = true),
    releaseList: release,
    listsAfterInstall: () => afterInstall,
  };
}

const button = (name: string) => screen.queryByRole("button", { name });

/** Installs `name` from its row: the button takes the focus, the dialog shows the preview, Install confirms. */
async function install(words: (typeof WORDS)[keyof typeof WORDS], name: string) {
  await settleMaybe(() => button(`${words.install} ${name}`) !== null, 3000);
  const row = screen.getByRole("button", { name: `${words.install} ${name}` });
  row.focus();
  await act(async () => {
    fireEvent.click(row);
  });
  await settleMaybe(
    () =>
      within(screen.getByRole("dialog")).queryByRole("button", { name: words.install }) !== null,
    3000,
  );
  await act(async () => {
    fireEvent.click(
      within(screen.getByRole("dialog")).getByRole("button", { name: words.install }),
    );
  });
  await settleMaybe(() => screen.queryByRole("dialog") === null, 3000);
}

/** What the focus is on: the accessible name of a button, the text of a tab, or "body" when it is lost. */
const focused = () => {
  const on = document.activeElement;
  if (!on || on === document.body) return "body";
  return on.getAttribute("aria-label") ?? on.textContent;
};

describe.each(["en", "pt-BR"] as const)("plugins page: focus after an install (%s)", (lang) => {
  test("the focus goes to the Install button of the row now at that place", async () => {
    const page = await openAvailable(lang, ["alpha", "beta", "gamma"], ["alpha", "gamma"]);
    await install(page.words, "beta");
    await settleMaybe(() => button(`${page.words.install} beta`) === null, 3000);
    expect(focused()).toBe(`${page.words.install} gamma`);
  });

  test("the last row sends the focus to the one before it", async () => {
    const page = await openAvailable(lang, ["alpha", "beta"], ["alpha"]);
    await install(page.words, "beta");
    await settleMaybe(() => button(`${page.words.install} beta`) === null, 3000);
    expect(focused()).toBe(`${page.words.install} alpha`);
  });

  test("an empty list sends the focus to the Available tab", async () => {
    const page = await openAvailable(lang, ["alpha"], []);
    await install(page.words, "alpha");
    await settleMaybe(() => button(`${page.words.install} alpha`) === null, 3000);
    expect(focused()).toBe(page.words.tab);
  });

  test("a focus the person moved while the list loaded stays", async () => {
    const page = await openAvailable(lang, ["alpha", "beta"], ["alpha"]);
    page.holdList();
    await install(page.words, "beta");
    screen.getByRole("tab", { name: page.words.other }).focus();
    await act(async () => {
      page.releaseList();
    });
    await settle(() => page.listsAfterInstall() === 1, 3000, "the list after the install");
    await uiIdle();
    expect(focused()).toBe(page.words.other);
  });
});
