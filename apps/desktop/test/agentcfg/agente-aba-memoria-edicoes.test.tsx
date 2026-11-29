import { afterEach, describe, expect, test } from "bun:test";
import { liveScreen, registerDom } from "../dom.ts";
import { memoryPlatform, seedHosts } from "../fixtures.ts";
import { settle } from "../wait.ts";

registerDom();
const { act, cleanup, fireEvent, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { AppStore } = await import("../../src/lib/app-store.ts");
const { AgentPage } = await import("../../src/features/agentcfg/page.tsx");
const { TContext } = await import("../../src/i18n/context.tsx");

afterEach(cleanup);

type Lang = "en" | "pt-BR";

/** Unsaved edits of a memory file survive a visit to another tab of the Agent screen. */
const WORDS = {
  en: {
    memory: "Memory",
    mcp: "MCP",
    open: "Open papel.md",
    openNew: "Open novo.md",
    content: "Content of papel.md",
  },
  "pt-BR": {
    memory: "Memória",
    mcp: "MCP",
    open: "Abrir papel.md",
    openNew: "Abrir novo.md",
    content: "Conteúdo de papel.md",
  },
} as const;

const FILE = "---\nname: papel\n---\nÉ engenheiro.\n";

async function mount(lang: Lang) {
  const store = new AppStore(memoryPlatform(false, lang).platform, { baseDelayMs: 600_000 });
  await store.i18n.setLang(lang);
  seedHosts(store, [{ id: "h1", name: "pc", online: true, features: ["memory"] }]);
  const names = ["papel.md"];
  store.hostCommand = (async (_host: string, type: string) => {
    if (type === "mcp.list") return { servers: [] };
    if (type === "memory.list") {
      const files = names.map((name) => ({ name, hash: "h1", bytes: 40, lines: 4, inIndex: true }));
      return { dir: "/memory", exists: true, files };
    }
    if (type === "memory.suggest") return { suggestions: [] };
    if (type === "memory.read") {
      return { name: "papel.md", hash: "h1", bytes: 40, lines: 4, inIndex: true, content: FILE };
    }
    return null;
  }) as never;
  render(
    <TContext.Provider value={store.i18n.t}>
      <AgentPage store={store} hostId="h1" projectId="p1" projectName="repo" />
    </TContext.Provider>,
  );
  return { w: WORDS[lang], names };
}

const goTo = (name: string) =>
  act(async () => {
    const tab = screen.queryByRole("tab", { name }) as HTMLElement;
    fireEvent.mouseDown(tab, { button: 0, ctrlKey: false });
    tab.focus();
  });
const typed = (name: string) =>
  (screen.queryByRole("textbox", { name }) as HTMLTextAreaElement | null)?.value;

describe.each(["en", "pt-BR"] as const)("memory tab and unsaved edits (%s)", (lang) => {
  test("an edit typed in the Memory tab is still there after a visit to MCP", async () => {
    const { w } = await mount(lang);
    await goTo(w.memory);
    await settle(() => screen.queryByRole("button", { name: w.open }) !== null);
    await act(async () => {
      fireEvent.click(screen.queryByRole("button", { name: w.open }) as HTMLElement);
    });
    await settle(() => typed(w.content) === FILE);
    await act(async () => {
      fireEvent.change(screen.queryByLabelText(w.content) as HTMLTextAreaElement, {
        target: { value: "Editado." },
      });
    });
    await goTo(w.mcp);
    await settle(() => screen.queryByRole("tab", { name: w.mcp, selected: true }) !== null);
    // Kept mounted, but out of sight: only the chosen tab's panel shows.
    expect(typed(w.content)).toBeUndefined();
    await goTo(w.memory);
    await settle(() => screen.queryByRole("tab", { name: w.memory, selected: true }) !== null);
    expect(typed(w.content)).toBe("Editado.");
  });

  test("a memory file written while the person was on another tab is listed on return, and the edit stays", async () => {
    const { w, names } = await mount(lang);
    await goTo(w.memory);
    await settle(() => screen.queryByRole("button", { name: w.open }) !== null);
    await act(async () => {
      fireEvent.click(screen.queryByRole("button", { name: w.open }) as HTMLElement);
    });
    await settle(() => typed(w.content) === FILE);
    await act(async () => {
      fireEvent.change(screen.queryByLabelText(w.content) as HTMLTextAreaElement, {
        target: { value: "Editado." },
      });
    });
    await goTo(w.mcp);
    await settle(() => screen.queryByRole("tab", { name: w.mcp, selected: true }) !== null);
    // A Claude session writes a memory file meanwhile.
    names.push("novo.md");
    await goTo(w.memory);
    await settle(() => screen.queryByRole("tab", { name: w.memory, selected: true }) !== null);
    await settle(() => screen.queryByRole("button", { name: w.openNew }) !== null);
    expect(screen.queryByRole("button", { name: w.openNew })).not.toBeNull();
    expect(typed(w.content)).toBe("Editado.");
  });
});
