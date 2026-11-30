import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { liveScreen, registerDom } from "../dom.ts";
import { fakeHostStore } from "../fake-host.ts";
import { settle } from "../wait.ts";

registerDom();
const { act, cleanup, fireEvent, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { PluginsPage } = await import("../../src/features/plugins/page.tsx");
const { TContext } = await import("../../src/i18n/context.tsx");

setDefaultTimeout(30_000);
afterEach(cleanup);

/** One unbroken word, as a hook command, an MCP target or a skill path a plugin's own files hold (#5096). */
const LONG = `/opt/plugins/${"deploy-tools-".repeat(10)}run.sh`;

const inventory = {
  manifest: null,
  hooks: [
    { event: "PreToolUse", matcher: "Bash", type: "command", command: LONG, sensitive: true },
  ],
  monitors: [],
  skills: [],
  agents: [],
  commands: [],
  mcpServers: [{ name: "api", transport: "stdio", target: LONG }],
  attention: true,
  hash: "a".repeat(64),
  files: 3,
  bytes: 300,
  problems: [LONG],
};
const installed = {
  id: "deploy@acme",
  name: "deploy",
  marketplace: "acme",
  version: "1.0.0",
  scope: "user",
  enabled: true,
  path: "/p",
  pinned: null,
  inventory,
  errors: [],
};
const LIST = {
  installed: [installed],
  available: [{ id: "outro@acme", name: "outro", marketplace: "acme" }],
  marketplaces: [],
};
const delta = { added: [], removed: [] };
const UPDATE = {
  plugin: "deploy@acme",
  from: { version: "1.0.0", hash: "a".repeat(64) },
  to: { version: "1.1.0", hash: "b".repeat(64) },
  inventory,
  diff: {
    hooks: delta,
    monitors: delta,
    skills: { added: [LONG], removed: [] },
    agents: delta,
    commands: delta,
    mcpServers: delta,
  },
  unchanged: false,
};

const WORDS = {
  en: { available: "Available", install: "Install outro", update: "Update deploy" },
  "pt-BR": { available: "Disponíveis", install: "Instalar outro", update: "Atualizar deploy" },
} as const;

/** happy-dom has no layout: the break rule is read from the class names, on the line or the box around it. */
const breaks = (element: Element | undefined) => element?.closest(".wrap-anywhere") != null;
const lines = () =>
  Array.from(screen.queryByRole("dialog")?.querySelectorAll("li, p, code") ?? []).filter(
    (el) => el.children.length === 0 && el.textContent?.includes(LONG),
  );

async function open(language: "en" | "pt-BR") {
  const host = await fakeHostStore(
    {
      "plugins.list": () => LIST,
      "plugins.preview": () => ({
        plugin: "outro@acme",
        inventory,
        hash: "c".repeat(64),
        validation: { success: true, errors: [] },
      }),
      "plugins.previewUpdate": () => UPDATE,
    },
    { hostId: "h1", features: ["plugins"], language, fallback: null },
  );
  host.store.i18n.start();
  render(
    <TContext.Provider value={host.store.i18n.t}>
      <PluginsPage store={host.store} />
    </TContext.Provider>,
  );
  return host;
}

describe.each(["en", "pt-BR"] as const)(
  "the plugin dialogs with long lines (%s, #5096)",
  (lang) => {
    const w = WORDS[lang];

    test("the install preview's hook, MCP target and problem break inside the dialog", async () => {
      await open(lang);
      await settle(() => screen.queryByRole("tab", { name: w.available }) !== null);
      await act(async () => {
        fireEvent.mouseDown(screen.queryByRole("tab", { name: w.available }) as HTMLElement, {
          button: 0,
        });
      });
      await act(async () => {
        fireEvent.click(screen.queryByRole("button", { name: w.install }) as HTMLElement);
      });
      await settle(() => lines().length >= 3);
      expect(lines().map(breaks)).toEqual([true, true, true]);
    });

    test("the update preview's diff line breaks inside the dialog", async () => {
      await open(lang);
      await settle(() => screen.queryByRole("button", { name: w.update }) !== null);
      await act(async () => {
        fireEvent.click(screen.queryByRole("button", { name: w.update }) as HTMLElement);
      });
      await settle(() => lines().length >= 4);
      expect(lines().map(breaks)).toEqual([true, true, true, true]);
    });
  },
);
