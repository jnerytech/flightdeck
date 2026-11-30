import { afterEach, describe, expect, test } from "bun:test";
import { liveScreen, registerDom } from "../dom.ts";
import { memoryPlatform, seedHosts } from "../fixtures.ts";
import { settle } from "../wait.ts";

registerDom();
const { act, cleanup, fireEvent, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { AppStore } = await import("../../src/lib/app-store.ts");
const { PluginsPage } = await import("../../src/features/plugins/page.tsx");
const { TContext } = await import("../../src/i18n/context.tsx");

afterEach(cleanup);

// Issues #5172 and #5173: the Install and Update dialogs, when the host refuses the preview (a Try again
// that asks once more, with no toast retry that drops the answer) and when it refuses the change (the
// button that was pressed has the keyboard focus again).
const WORDS = {
  en: {
    available: "Available",
    install: "Install outro",
    update: "Update deploy-tools",
    confirmInstall: "Install",
    confirmUpdate: "Update",
    retry: "Try again",
    cancel: "Cancel",
    noUpdate: "The content of the new version could not be shown.",
    noInstall: "The content of outro could not be read from the host.",
  },
  "pt-BR": {
    available: "Disponíveis",
    install: "Instalar outro",
    update: "Atualizar deploy-tools",
    confirmInstall: "Instalar",
    confirmUpdate: "Atualizar",
    retry: "Tentar de novo",
    cancel: "Cancelar",
    noUpdate: "O conteúdo da nova versão não pôde ser mostrado.",
    noInstall: "Não foi possível ler do host o conteúdo de outro.",
  },
} as const;

const INVENTORY = {
  manifest: null,
  hooks: [],
  monitors: [],
  skills: [],
  agents: [],
  commands: [],
  mcpServers: [],
  attention: false,
  hash: "a".repeat(64),
  files: 1,
  bytes: 10,
  problems: [],
};
const PLUGIN = {
  id: "deploy-tools@acme",
  name: "deploy-tools",
  marketplace: "acme",
  version: "1.0.0",
  scope: "user",
  enabled: true,
  path: "/p/deploy-tools",
  pinned: null,
  inventory: null,
  errors: [],
};
const LIST = {
  installed: [PLUGIN],
  available: [{ id: "outro@acme", name: "outro", marketplace: "acme" }],
  marketplaces: [],
};
const delta = { added: [], removed: [] };
const UPDATE = {
  plugin: "deploy-tools@acme",
  from: { version: "1.0.0", hash: "a".repeat(64) },
  to: { version: "1.1.0", hash: "b".repeat(64) },
  inventory: INVENTORY,
  diff: {
    hooks: delta,
    monitors: delta,
    skills: delta,
    agents: delta,
    commands: delta,
    mcpServers: delta,
  },
  unchanged: false,
};
const PREVIEW = {
  plugin: "outro@acme",
  inventory: INVENTORY,
  hash: "c".repeat(64),
  validation: { success: true, errors: [] },
};
/** What the CLI answers when a change fails: the dialog says why and keeps its button. */
const FAILED = { command: "change", outcome: "failed", message: "the CLI said no" };

type Asked = Array<{ type: string; options: unknown }>;

/** The Plugins page on a store whose commands answer as `answer` says: a value, a promise of one, or `null` for a refusal. */
async function page(lang: "en" | "pt-BR", answer: (type: string, nth: number) => unknown) {
  const store = new AppStore(memoryPlatform(false, lang).platform, { baseDelayMs: 600_000 });
  await store.i18n.setLang(lang);
  seedHosts(store, [{ id: "h1", name: "pc", online: true, features: ["plugins"] }]);
  const asked: Asked = [];
  store.hostCommand = (async (
    _host: string,
    type: string,
    _payload: unknown,
    options?: unknown,
  ) => {
    asked.push({ type, options });
    return answer(type, asked.filter((a) => a.type === type).length);
  }) as never;
  render(
    <TContext.Provider value={store.i18n.t}>
      <PluginsPage store={store} />
    </TContext.Provider>,
  );
  await act(async () => {});
  await settle(() => screen.queryByText("deploy-tools") !== null);
  return { asked };
}

const button = (name: string) => screen.queryByRole("button", { name }) as HTMLButtonElement | null;
const click = (name: string) =>
  act(async () => {
    fireEvent.click(button(name) as HTMLElement);
  });
const has = (name: string) => button(name) !== null;
const said = (text: string) =>
  screen.queryAllByRole("alert").some((node) => node.textContent?.includes(text));
const onButton = (name: string) => document.activeElement === button(name);
const optionsOf = (asked: Asked, type: string) =>
  asked.filter((a) => a.type === type).map((a) => JSON.stringify(a.options));

async function openInstall(w: (typeof WORDS)["en" | "pt-BR"]) {
  await act(async () => {
    fireEvent.mouseDown(screen.queryByRole("tab", { name: w.available }) as HTMLElement, {
      button: 0,
    });
  });
  await click(w.install);
}

describe.each(["en", "pt-BR"] as const)("the plugin dialogs' states (%s)", (lang) => {
  const w = WORDS[lang];

  test("a refused update preview offers Try again, which asks again with no toast retry (#5172)", async () => {
    const { asked } = await page(lang, (type, nth) => {
      if (type === "plugins.previewUpdate") return nth === 1 ? null : UPDATE;
      return LIST;
    });
    await click(w.update);
    await settle(() => said(w.noUpdate));
    expect(has(w.retry)).toBe(true);
    // The dialog says the refusal itself: a toast's retry would run the preview and drop its answer.
    expect(optionsOf(asked, "plugins.previewUpdate")).toEqual(['{"retry":false}']);
    await click(w.retry);
    await settle(() => has(w.confirmUpdate));
    expect({
      said: said(w.noUpdate),
      diff: screen.queryByText(/1\.0\.0 → 1\.1\.0/) !== null,
    }).toEqual({
      said: false,
      diff: true,
    });
    expect(optionsOf(asked, "plugins.previewUpdate")).toEqual([
      '{"retry":false}',
      '{"retry":false}',
    ]);
  });

  test("a refused install preview offers Try again, which asks again (#5172)", async () => {
    const { asked } = await page(lang, (type, nth) => {
      if (type === "plugins.preview") return nth === 1 ? null : PREVIEW;
      return LIST;
    });
    await openInstall(w);
    await settle(() => said(w.noInstall));
    expect(has(w.retry)).toBe(true);
    await click(w.retry);
    await settle(() => has(w.confirmInstall));
    expect({
      said: said(w.noInstall),
      asked: asked.filter((a) => a.type === "plugins.preview").length,
    }).toEqual({
      said: false,
      asked: 2,
    });
  });

  test("after a refused install the Install button has the keyboard focus again (#5173)", async () => {
    const running = Promise.withResolvers<unknown>();
    const { asked } = await page(lang, (type) => {
      if (type === "plugins.preview") return PREVIEW;
      if (type === "plugins.install") return running.promise;
      return LIST;
    });
    await openInstall(w);
    await settle(() => has(w.confirmInstall));
    (button(w.confirmInstall) as HTMLElement).focus();
    await click(w.confirmInstall);
    // Chrome takes the focus from the button it just disabled; happy-dom does not.
    (button(w.cancel) as HTMLElement).focus();
    (button(w.cancel) as HTMLElement).blur();
    await act(async () => {
      running.resolve(FAILED);
    });
    await settle(() => screen.queryByText(FAILED.message) !== null);
    expect({
      sent: asked.filter((a) => a.type === "plugins.install").length,
      focused: onButton(w.confirmInstall),
    }).toEqual({
      sent: 1,
      focused: true,
    });
  });

  test("after a refused update the Update button has the keyboard focus again (#5173)", async () => {
    const running = Promise.withResolvers<unknown>();
    const { asked } = await page(lang, (type) => {
      if (type === "plugins.previewUpdate") return UPDATE;
      if (type === "plugins.update") return running.promise;
      return LIST;
    });
    await click(w.update);
    await settle(() => has(w.confirmUpdate));
    (button(w.confirmUpdate) as HTMLElement).focus();
    await click(w.confirmUpdate);
    (button(w.cancel) as HTMLElement).focus();
    (button(w.cancel) as HTMLElement).blur();
    await act(async () => {
      running.resolve(FAILED);
    });
    await settle(() => screen.queryByText(FAILED.message) !== null);
    expect({
      sent: asked.filter((a) => a.type === "plugins.update").length,
      focused: onButton(w.confirmUpdate),
    }).toEqual({
      sent: 1,
      focused: true,
    });
  });
});
