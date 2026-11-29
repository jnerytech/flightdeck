import { afterEach, describe, expect, test } from "bun:test";
import { liveScreen, registerDom } from "../dom.ts";
import { memoryPlatform } from "../fixtures.ts";
import { settle, uiIdle } from "../wait.ts";

registerDom();
const { act, cleanup, fireEvent, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { AppStore } = await import("../../src/lib/app-store.ts");
const { AgentFiles } = await import("../../src/features/agentcfg/agent-files.tsx");
const { TContext } = await import("../../src/i18n/context.tsx");

afterEach(cleanup);

type Lang = "en" | "pt-BR";

const WORDS = {
  en: {
    open: "revisor (From the project)",
    description: "Description",
    save: "Save",
    saved: "Saved.",
    failed: "Could not load this project's configuration.",
    retry: "Try again",
  },
  "pt-BR": {
    open: "revisor (Do projeto)",
    description: "Descrição",
    save: "Salvar",
    saved: "Salvo.",
    failed: "Não foi possível carregar a configuração deste projeto.",
    retry: "Tentar de novo",
  },
} as const;

const ITEM = {
  kind: "agent",
  path: ".claude/agents/revisor.md",
  origin: "project",
  readOnly: false,
  hash: "h1",
  name: "revisor",
};

/** A host that takes the save but refuses the list read that follows it, once. */
async function mount(lang: Lang) {
  const s = new AppStore(memoryPlatform(false, lang).platform, { baseDelayMs: 600_000 });
  await s.i18n.setLang(lang);
  let lists = 0;
  s.hostCommand = (async (_host: string, type: string) => {
    if (type === "agentcfg.list") {
      lists += 1;
      return lists === 2 ? null : { items: [ITEM] };
    }
    if (type === "agentcfg.read")
      return { content: "---\nname: revisor\ndescription: d\n---\nBody.\n", hash: "h1" };
    if (type === "agentcfg.write") return { hash: "h2" };
    return null;
  }) as never;
  render(
    <TContext.Provider value={s.i18n.t}>
      <AgentFiles store={s} hostId="h1" projectId="p1" kind="agent" />
    </TContext.Provider>,
  );
  const w = WORDS[lang];
  await settle(() => screen.queryByRole("button", { name: w.open }) !== null);
  return w;
}

const press = (name: string) =>
  act(async () => {
    fireEvent.click(screen.getByRole("button", { name }));
  });

describe.each(["en", "pt-BR"] as const)("a refused list read after a save (%s)", (lang) => {
  async function saveThenRefuse() {
    const w = await mount(lang);
    await press(w.open);
    await settle(() => screen.queryByLabelText(w.description) !== null);
    await act(async () => {
      fireEvent.change(screen.getByLabelText(w.description), { target: { value: "changed" } });
    });
    await press(w.save);
    await settle(() => screen.queryByText(w.failed) !== null);
    return w;
  }

  test("the editor and its Saved cue stay, with the error shown above them", async () => {
    const w = await saveThenRefuse();
    expect(screen.queryByLabelText(w.description)).not.toBeNull();
    expect(screen.queryByText(w.saved)).not.toBeNull();
  });

  test("Try again reads the list again, the error goes and the editor stays", async () => {
    const w = await saveThenRefuse();
    await press(w.retry);
    await uiIdle();
    await settle(() => screen.queryByText(w.failed) === null);
    expect(screen.queryByLabelText(w.description)).not.toBeNull();
  });
});
