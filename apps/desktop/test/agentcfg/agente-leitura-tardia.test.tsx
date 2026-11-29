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

/** A slow read of one file must not replace the file the person opened after it. */
const WORDS = {
  en: { a: "alfa (From the project)", b: "beta (From the project)", model: "Model" },
  "pt-BR": { a: "alfa (Do projeto)", b: "beta (Do projeto)", model: "Modelo" },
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

async function mount(lang: Lang) {
  const store = new AppStore(memoryPlatform(false, lang).platform, { baseDelayMs: 600_000 });
  await store.i18n.setLang(lang);
  seedHosts(store, [{ id: "h1", name: "pc", online: true, features: [] }]);
  const release: Record<string, () => void> = {};
  store.hostCommand = (async (_host: string, type: string, args: { path?: string }) => {
    if (type === "agentcfg.list") return { items: [item("alfa"), item("beta")] };
    if (type === "agentcfg.read") {
      const name = args.path?.includes("alfa") ? "alfa" : "beta";
      // alfa answers only when the test lets it; beta answers at once.
      if (name === "alfa") await new Promise<void>((resolve) => (release.alfa = resolve));
      return { content: file(name), hash: `h-${name}` };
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

describe.each(["en", "pt-BR"] as const)("agent files: a late read (%s)", (lang) => {
  test("the file opened last stays when an earlier read answers after it", async () => {
    const { release, w } = await mount(lang);
    await settle(() => screen.queryByRole("button", { name: w.a }) !== null);
    await act(async () => {
      fireEvent.click(screen.queryByRole("button", { name: w.a }) as HTMLElement);
    });
    await act(async () => {
      fireEvent.click(screen.queryByRole("button", { name: w.b }) as HTMLElement);
    });
    await settle(() => model(w.model) === "beta-model");
    await act(async () => release.alfa?.());
    await act(async () => {});
    expect(model(w.model)).toBe("beta-model");
  });
});
