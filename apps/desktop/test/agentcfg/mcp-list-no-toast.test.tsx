import { afterEach, describe, expect, test } from "bun:test";
import { liveScreen, registerDom } from "../dom.ts";
import { memoryPlatform } from "../fixtures.ts";
import { settle } from "../wait.ts";

registerDom();
const { cleanup, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { AppStore } = await import("../../src/lib/app-store.ts");
const { AgentMcp } = await import("../../src/features/agentcfg/agent-mcp.tsx");
const { TContext } = await import("../../src/i18n/context.tsx");

afterEach(cleanup);

// Issue #5230: a refused server list shows the tab's own message and Try again. The toast's Retry would send
// the command again and drop the answer, so the list is asked with `retry: false`.
const RETRY = { en: "Try again", "pt-BR": "Tentar de novo" } as const;

describe.each(["en", "pt-BR"] as const)("the MCP tab, a refused server list (%s)", (lang) => {
  test("the list is asked with no toast retry", async () => {
    const s = new AppStore(memoryPlatform(false, lang).platform, { baseDelayMs: 600_000 });
    await s.i18n.setLang(lang);
    const asked: Array<{ type: string; options: string }> = [];
    s.hostCommand = (async (_host: string, type: string, _payload: unknown, options?: unknown) => {
      asked.push({ type, options: JSON.stringify(options) });
      return null;
    }) as never;
    render(
      <TContext.Provider value={s.i18n.t}>
        <AgentMcp store={s} hostId="h1" projectId="p1" />
      </TContext.Provider>,
    );
    await settle(() => screen.queryByRole("button", { name: RETRY[lang] }) !== null);
    expect(asked.filter((a) => a.type === "mcp.list").map((a) => a.options)).toEqual([
      '{"retry":false}',
    ]);
  });
});
