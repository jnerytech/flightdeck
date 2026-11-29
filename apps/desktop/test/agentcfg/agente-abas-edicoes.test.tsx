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

/** Unsaved edits of an agent file survive a visit to another tab of the Agent screen. */
const WORDS = {
  en: { agents: "Agents", skills: "Skills", model: "Model", open: "revisor (From the project)" },
  "pt-BR": {
    agents: "Agentes",
    skills: "Skills",
    model: "Modelo",
    open: "revisor (Do projeto)",
  },
} as const;

const FILE = "---\nname: revisor\ndescription: Faz revisor\nmodel: sonnet\n---\nCorpo.\n";

async function mount(lang: Lang) {
  const store = new AppStore(memoryPlatform(false, lang).platform, { baseDelayMs: 600_000 });
  await store.i18n.setLang(lang);
  seedHosts(store, [{ id: "h1", name: "pc", online: true, features: [] }]);
  const asked: string[] = [];
  store.hostCommand = (async (_host: string, type: string, args: { kind?: string }) => {
    asked.push(`${type}:${args.kind ?? ""}`);
    if (type === "mcp.list") return { servers: [] };
    if (type === "agentcfg.list") {
      if (args.kind !== "agent") return { items: [] };
      return {
        items: [
          {
            kind: "agent",
            path: ".claude/agents/revisor.md",
            origin: "project",
            readOnly: false,
            hash: "h1",
            name: "revisor",
          },
        ],
      };
    }
    if (type === "agentcfg.read") return { content: FILE, hash: "h1" };
    return null;
  }) as never;
  render(
    <TContext.Provider value={store.i18n.t}>
      <AgentPage store={store} hostId="h1" projectId="p1" projectName="repo" />
    </TContext.Provider>,
  );
  return { asked, w: WORDS[lang] };
}

const goTo = (name: string) =>
  act(async () => {
    const tab = screen.queryByRole("tab", { name }) as HTMLElement;
    fireEvent.mouseDown(tab, { button: 0, ctrlKey: false });
    tab.focus();
  });
const model = (name: string) =>
  (screen.queryByRole("textbox", { name }) as HTMLInputElement | null)?.value;

describe.each(["en", "pt-BR"] as const)("agent tabs and unsaved edits (%s)", (lang) => {
  test("an edit typed in the Agents tab is still there after a visit to Skills", async () => {
    const { w } = await mount(lang);
    await goTo(w.agents);
    await settle(() => screen.queryByRole("button", { name: w.open }) !== null);
    await act(async () => {
      fireEvent.click(screen.queryByRole("button", { name: w.open }) as HTMLElement);
    });
    await settle(() => model(w.model) === "sonnet");
    await act(async () => {
      fireEvent.change(screen.queryByLabelText(w.model) as HTMLInputElement, {
        target: { value: "opus" },
      });
    });
    await goTo(w.skills);
    await settle(() => screen.queryByRole("tab", { name: w.skills, selected: true }) !== null);
    // Kept mounted, but out of sight: only the chosen tab's panel shows.
    expect(model(w.model)).toBeUndefined();
    await goTo(w.agents);
    await settle(() => screen.queryByRole("tab", { name: w.agents, selected: true }) !== null);
    expect(model(w.model)).toBe("opus");
  });
});
