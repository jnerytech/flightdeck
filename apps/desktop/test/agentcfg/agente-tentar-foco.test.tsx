import { afterEach, describe, expect, test } from "bun:test";
import { liveScreen, registerDom } from "../dom.ts";
import { memoryPlatform } from "../fixtures.ts";
import { settle, settleMaybe, uiIdle } from "../wait.ts";

registerDom();
const { act, cleanup, fireEvent, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { AppStore } = await import("../../src/lib/app-store.ts");
const { AgentMcp } = await import("../../src/features/agentcfg/agent-mcp.tsx");
const { AgentFiles } = await import("../../src/features/agentcfg/agent-files.tsx");
const { TContext } = await import("../../src/i18n/context.tsx");

afterEach(cleanup);

type Lang = "en" | "pt-BR";

/** The MCP and Skills lists that did not load: Try again keeps the keyboard focus in the panel. */
const WORDS = {
  en: { retry: "Try again", addServer: "Add server", newSkill: "New skill" },
  "pt-BR": { retry: "Tentar de novo", addServer: "Adicionar servidor", newSkill: "Nova skill" },
} as const;

/** A host that refuses the first `refusals` listings and then lists nothing. */
async function mount(lang: Lang, screenOf: "mcp" | "skill", refusals: number) {
  const s = new AppStore(memoryPlatform(false, lang).platform, { baseDelayMs: 600_000 });
  await s.i18n.setLang(lang);
  let asked = 0;
  s.hostCommand = (async (_host: string, type: string) => {
    if (type !== "mcp.list" && type !== "agentcfg.list") return null;
    asked += 1;
    if (asked <= refusals) return null;
    return type === "mcp.list" ? { servers: [] } : { items: [] };
  }) as never;
  render(
    <TContext.Provider value={s.i18n.t}>
      {screenOf === "mcp" ? (
        <AgentMcp store={s} hostId="h1" projectId="p1" />
      ) : (
        <AgentFiles store={s} hostId="h1" projectId="p1" kind="skill" />
      )}
    </TContext.Provider>,
  );
  const w = WORDS[lang];
  await settle(() => screen.queryByRole("button", { name: w.retry }) !== null);
  return w;
}

describe.each(["en", "pt-BR"] as const)("agent config: Try again and the focus (%s)", (lang) => {
  const focused = () => document.activeElement as HTMLElement | null;
  const button = (name: string) => screen.queryByRole("button", { name });
  async function press(name: string) {
    const element = button(name);
    expect(element).not.toBeNull();
    await act(async () => {
      (element as HTMLElement).focus();
      fireEvent.click(element as HTMLElement);
    });
    await uiIdle();
  }
  const onButton = (name: string) => () => {
    const element = button(name);
    return element !== null && element.isSameNode(focused());
  };

  test("MCP: when the list comes in, the focus is on Add server", async () => {
    const w = await mount(lang, "mcp", 1);
    await press(w.retry);
    await settle(() => button(w.addServer) !== null);
    expect(await settleMaybe(onButton(w.addServer), 400)).toBe(true);
  });

  test("MCP: when the host refuses again, the focus is on Try again", async () => {
    const w = await mount(lang, "mcp", 2);
    await press(w.retry);
    await uiIdle();
    expect(await settleMaybe(onButton(w.retry), 400)).toBe(true);
  });

  test("Skills: when the list comes in, the focus is on New skill", async () => {
    const w = await mount(lang, "skill", 1);
    await press(w.retry);
    await settle(() => button(w.newSkill) !== null);
    expect(await settleMaybe(onButton(w.newSkill), 400)).toBe(true);
  });

  test("Skills: when the host refuses again, the focus is on Try again", async () => {
    const w = await mount(lang, "skill", 2);
    await press(w.retry);
    await uiIdle();
    expect(await settleMaybe(onButton(w.retry), 400)).toBe(true);
  });
});
