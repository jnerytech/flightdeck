import { afterEach, describe, expect, test } from "bun:test";
import { liveScreen, registerDom } from "../dom.ts";
import { memoryPlatform, seedHosts } from "../fixtures.ts";
import { settle } from "../wait.ts";

registerDom();
const { act, cleanup, fireEvent, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { AppStore } = await import("../../src/lib/app-store.ts");
const { AgentFiles } = await import("../../src/features/agentcfg/agent-files.tsx");
const { TContext } = await import("../../src/i18n/context.tsx");

afterEach(cleanup);

type Lang = "en" | "pt-BR";

/** What the person types while a read is out is never replaced without a question (#4984). */
const WORDS = {
  en: {
    a: "alfa (From the project)",
    b: "beta (From the project)",
    model: "Model",
    save: "Save",
    discard: "Discard",
    reload: "Reload",
    cancel: "Cancel",
  },
  "pt-BR": {
    a: "alfa (Do projeto)",
    b: "beta (Do projeto)",
    model: "Modelo",
    save: "Salvar",
    discard: "Descartar",
    reload: "Recarregar",
    cancel: "Cancelar",
  },
} as const;

const file = (name: string) =>
  `---\nname: ${name}\ndescription: Faz ${name}\nmodel: ${name}-model\n---\nCorpo.\n`;
const item = (name: string) => ({
  kind: "agent",
  path: `.claude/agents/${name}.md`,
  origin: "project",
  readOnly: false,
  hash: `h-${name}`,
  name,
});

/** Alfa answers only when the test lets it; beta answers at once. `refuseSaves` makes a save fail and beta change on disk. */
async function mount(lang: Lang, refuseSaves = false) {
  const store = new AppStore(memoryPlatform(false, lang).platform, { baseDelayMs: 600_000 });
  await store.i18n.setLang(lang);
  seedHosts(store, [{ id: "h1", name: "pc", online: true, features: [] }]);
  const release: Record<string, () => void> = {};
  let betaHash = "h-beta";
  store.hostCommand = (async (_host: string, type: string, args: { path?: string }) => {
    if (type === "agentcfg.list") return { items: [item("alfa"), item("beta")] };
    if (type === "agentcfg.read") {
      const name = args.path?.includes("alfa") ? "alfa" : "beta";
      if (name === "alfa") await new Promise<void>((resolve) => (release.alfa = resolve));
      return { content: file(name), hash: name === "beta" ? betaHash : `h-${name}` };
    }
    if (type === "agentcfg.write") {
      if (!refuseSaves) return { hash: "h-written" };
      betaHash = "h-changed";
      return null;
    }
    return null;
  }) as never;
  render(
    <TContext.Provider value={store.i18n.t}>
      <AgentFiles store={store} hostId="h1" projectId="p1" kind="agent" />
    </TContext.Provider>,
  );
  return { release, w: WORDS[lang] };
}

const model = (name: string) =>
  (screen.queryByRole("textbox", { name }) as HTMLInputElement | null)?.value;
const click = (name: string) =>
  act(async () => {
    fireEvent.click(screen.queryByRole("button", { name }) as HTMLElement);
  });
const type = (name: string, value: string) =>
  act(async () => {
    fireEvent.change(screen.queryByRole("textbox", { name }) as HTMLElement, {
      target: { value },
    });
  });

async function openBeta(w: (typeof WORDS)[Lang]) {
  await settle(() => screen.queryByRole("button", { name: w.b }) !== null);
  await click(w.b);
  await settle(() => model(w.model) === "beta-model");
}

describe.each(["en", "pt-BR"] as const)("agent files: edits while a read is out (%s)", (lang) => {
  test("an edit typed in the open file while a read is out is not replaced when the read answers", async () => {
    const { release, w } = await mount(lang);
    await openBeta(w);
    await click(w.a);
    await type(w.model, "opus");
    expect(release.alfa).toBeDefined();
    await act(async () => release.alfa?.());
    await act(async () => {});
    expect(screen.queryByRole("button", { name: w.discard })).not.toBeNull();
    await click(w.cancel);
    expect(model(w.model)).toBe("opus");
  });

  test("what is typed after Discard, while the read is out, is asked about again when it answers", async () => {
    const { release, w } = await mount(lang);
    await openBeta(w);
    await type(w.model, "opus");
    await click(w.a);
    await click(w.discard);
    await type(w.model, "sonnet");
    expect(release.alfa).toBeDefined();
    await act(async () => release.alfa?.());
    await act(async () => {});
    expect(screen.queryByRole("button", { name: w.discard })).not.toBeNull();
    await click(w.cancel);
    expect(model(w.model)).toBe("sonnet");
  });

  test("an edit already discarded does not make the read ask a second time", async () => {
    const { release, w } = await mount(lang);
    await openBeta(w);
    await type(w.model, "opus");
    await click(w.a);
    await click(w.discard);
    expect(release.alfa).toBeDefined();
    await act(async () => release.alfa?.());
    await settle(() => model(w.model) === "alfa-model");
    expect(screen.queryByRole("button", { name: w.discard })).toBeNull();
  });

  test("a Reload cancels a read that is out: the file it reloads stays", async () => {
    const { release, w } = await mount(lang, true);
    await openBeta(w);
    await type(w.model, "opus");
    await click(w.save);
    await settle(() => screen.queryByRole("button", { name: w.reload }) !== null);
    await click(w.a);
    await click(w.discard);
    await click(w.reload);
    await click(w.discard);
    await settle(() => model(w.model) === "beta-model");
    expect(release.alfa).toBeDefined();
    await act(async () => release.alfa?.());
    await act(async () => {});
    expect(model(w.model)).toBe("beta-model");
  });
});
