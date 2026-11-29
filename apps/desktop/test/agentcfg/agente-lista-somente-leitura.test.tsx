import { afterEach, describe, expect, test } from "bun:test";
import { liveScreen, registerDom } from "../dom.ts";
import { memoryPlatform } from "../fixtures.ts";
import { settle } from "../wait.ts";

registerDom();
const { cleanup, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { AppStore } = await import("../../src/lib/app-store.ts");
const { AgentFiles } = await import("../../src/features/agentcfg/agent-files.tsx");
const { TContext } = await import("../../src/i18n/context.tsx");

afterEach(cleanup);

type Lang = "en" | "pt-BR";

const WORDS = {
  en: {
    mine: "revisor (From the project)",
    theirs: "global (From the user (~/.claude), read-only)",
  },
  "pt-BR": {
    mine: "revisor (Do projeto)",
    theirs: "global (Do usuário (~/.claude), só leitura)",
  },
} as const;

const item = (name: string, origin: "project" | "user", readOnly: boolean) => ({
  kind: "agent",
  path: `.claude/agents/${name}.md`,
  origin,
  readOnly,
  hash: "h",
  name,
});

describe.each(["en", "pt-BR"] as const)("the Agents list names a file's access (%s)", (lang) => {
  async function mount(lang: Lang) {
    const s = new AppStore(memoryPlatform(false, lang).platform, { baseDelayMs: 600_000 });
    await s.i18n.setLang(lang);
    s.hostCommand = (async (_host: string, type: string) =>
      type === "agentcfg.list"
        ? { items: [item("revisor", "project", false), item("global", "user", true)] }
        : null) as never;
    render(
      <TContext.Provider value={s.i18n.t}>
        <AgentFiles store={s} hostId="h1" projectId="p1" kind="agent" />
      </TContext.Provider>,
    );
    await settle(() => screen.queryByRole("button", { name: WORDS[lang].mine }) !== null);
  }

  test("a read-only agent's button says it is read-only, as its badge does", async () => {
    await mount(lang);
    expect(screen.queryByRole("button", { name: WORDS[lang].theirs })).not.toBeNull();
  });

  test("an editable agent's button does not say read-only", async () => {
    await mount(lang);
    expect(screen.queryByRole("button", { name: WORDS[lang].mine })).not.toBeNull();
  });
});
