import { afterEach, describe, expect, test } from "bun:test";
import { liveScreen, registerDom } from "../dom.ts";
import { memoryPlatform } from "../fixtures.ts";
import { settle } from "../wait.ts";

registerDom();
const { act, cleanup, fireEvent, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { AppStore } = await import("../../src/lib/app-store.ts");
const { AgentFiles } = await import("../../src/features/agentcfg/agent-files.tsx");
const { AgentContext } = await import("../../src/features/agentcfg/agent-context.tsx");
const { AgentMemory } = await import("../../src/features/memory/ui.ts");
const { TContext } = await import("../../src/i18n/context.tsx");

afterEach(cleanup);

// Issues #5210, #5211 and #5212: a list the host refuses shows the panel's own message and Try again. The
// toast's Retry would send the command again and drop the answer, so these reads ask with `retry: false`.
type Lang = "en" | "pt-BR";
const RETRY = { en: "Try again", "pt-BR": "Tentar de novo" } as const;
const NO_RETRY = '{"retry":false}';

type Asked = Array<{ type: string; options: unknown }>;

/** A store whose commands are refused until `heal()`, then answer with `answers`; `asked` lists every command with its options. */
async function store(lang: Lang, answers: Record<string, unknown>) {
  const s = new AppStore(memoryPlatform(false, lang).platform, { baseDelayMs: 600_000 });
  await s.i18n.setLang(lang);
  const asked: Asked = [];
  let healthy = false;
  s.hostCommand = (async (_host: string, type: string, _payload: unknown, options?: unknown) => {
    asked.push({ type, options });
    return healthy ? (answers[type] ?? null) : null;
  }) as never;
  return { s, asked, heal: () => (healthy = true) };
}

const optionsOf = (asked: Asked, type: string) =>
  asked.filter((a) => a.type === type).map((a) => JSON.stringify(a.options));
const button = (name: string) => screen.queryByRole("button", { name });

async function tryAgain(lang: Lang) {
  await settle(() => button(RETRY[lang]) !== null);
  await act(async () => {
    fireEvent.click(button(RETRY[lang]) as HTMLElement);
  });
}

describe.each(["en", "pt-BR"] as const)("a refused list asks with no toast retry (%s)", (lang) => {
  test("the CLAUDE.md, Agents and Skills lists (#5210)", async () => {
    const { s, asked, heal } = await store(lang, { "agentcfg.list": { items: [] } });
    render(
      <TContext.Provider value={s.i18n.t}>
        <AgentFiles store={s} hostId="h1" projectId="p1" kind="claudemd" />
      </TContext.Provider>,
    );
    await tryAgain(lang);
    heal();
    await tryAgain(lang);
    await settle(() => button(RETRY[lang]) === null);
    expect(optionsOf(asked, "agentcfg.list")).toEqual([NO_RETRY, NO_RETRY, NO_RETRY]);
  });

  test("the Memory list (#5211)", async () => {
    const { s, asked } = await store(lang, {});
    render(
      <TContext.Provider value={s.i18n.t}>
        <AgentMemory store={s} hostId="h1" projectId="p1" active />
      </TContext.Provider>,
    );
    await settle(() => button(RETRY[lang]) !== null);
    expect(optionsOf(asked, "memory.list")).toEqual([NO_RETRY]);
  });

  test("the Context budget (#5212)", async () => {
    const { s, asked } = await store(lang, {});
    render(
      <TContext.Provider value={s.i18n.t}>
        <AgentContext store={s} hostId="h1" projectId="p1" />
      </TContext.Provider>,
    );
    await settle(() => button(RETRY[lang]) !== null);
    expect(optionsOf(asked, "memory.budget")).toEqual([NO_RETRY]);
  });
});
