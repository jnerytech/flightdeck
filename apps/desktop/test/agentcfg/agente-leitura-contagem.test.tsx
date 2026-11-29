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

/** A read that fails does not cancel an earlier one, and a Reload does not lose a save's answer (#5012, #5013). */
const WORDS = {
  en: {
    a: "alfa (From the project)",
    b: "beta (From the project)",
    model: "Model",
    save: "Save",
    discard: "Discard",
    reload: "Reload",
    c: "gama (From the project)",
    unsaved: "Unsaved changes",
  },
  "pt-BR": {
    a: "alfa (Do projeto)",
    b: "beta (Do projeto)",
    model: "Modelo",
    save: "Salvar",
    discard: "Descartar",
    reload: "Recarregar",
    c: "gama (Do projeto)",
    unsaved: "Alterações não salvas",
  },
} as const;

const file = (name: string, model = `${name}-model`) =>
  `---\nname: ${name}\ndescription: Faz ${name}\nmodel: ${model}\n---\nCorpo.\n`;
const item = (name: string) => ({
  kind: "agent",
  path: `.claude/agents/${name}.md`,
  origin: "project",
  readOnly: false,
  hash: `h-${name}`,
  name,
});

/**
 * Alfa answers only when the test lets it; beta fails to read when `betaFails`.
 * The first save of beta is refused and the disk changes; the second waits for `release.write`.
 */
async function mount(lang: Lang, betaFails = false) {
  const store = new AppStore(memoryPlatform(false, lang).platform, { baseDelayMs: 600_000 });
  await store.i18n.setLang(lang);
  seedHosts(store, [{ id: "h1", name: "pc", online: true, features: [] }]);
  const release: Record<string, () => void> = {};
  const expected: string[] = [];
  let disk = { content: file("beta"), hash: "h-beta" };
  store.hostCommand = (async (_host: string, type: string, args: Record<string, string>) => {
    if (type === "agentcfg.list") return { items: [item("alfa"), item("beta")] };
    if (type === "agentcfg.read") {
      if (args.path?.includes("alfa")) {
        await new Promise<void>((resolve) => (release.alfa = resolve));
        return { content: file("alfa"), hash: "h-alfa" };
      }
      return betaFails ? null : disk;
    }
    if (type === "agentcfg.write") {
      expected.push(args.expectedHash ?? "");
      if (expected.length === 1) {
        disk = { content: file("beta", "disk-model"), hash: "h-disk" };
        return null;
      }
      if (expected.length === 2) await new Promise<void>((resolve) => (release.write = resolve));
      return { hash: `h-written-${expected.length}` };
    }
    return null;
  }) as never;
  render(
    <TContext.Provider value={store.i18n.t}>
      <AgentFiles store={store} hostId="h1" projectId="p1" kind="agent" />
    </TContext.Provider>,
  );
  return { release, expected, w: WORDS[lang] };
}

/** Alfa and beta answer a read only when the test lets them; gama answers at once. The first save waits for `release.write`. */
async function mountThree(lang: Lang) {
  const store = new AppStore(memoryPlatform(false, lang).platform, { baseDelayMs: 600_000 });
  await store.i18n.setLang(lang);
  seedHosts(store, [{ id: "h1", name: "pc", online: true, features: [] }]);
  const release: Record<string, () => void> = {};
  const slow = new Set(["alfa"]);
  store.hostCommand = (async (_host: string, type: string, args: Record<string, string>) => {
    if (type === "agentcfg.list") return { items: [item("alfa"), item("beta"), item("gama")] };
    if (type === "agentcfg.read") {
      const name = ["alfa", "beta", "gama"].find((n) => args.path?.includes(n)) ?? "gama";
      if (slow.has(name)) await new Promise<void>((resolve) => (release[name] = resolve));
      return { content: file(name), hash: `h-${name}` };
    }
    if (type === "agentcfg.write") {
      await new Promise<void>((resolve) => (release.write = resolve));
      return { hash: "h-written" };
    }
    return null;
  }) as never;
  render(
    <TContext.Provider value={store.i18n.t}>
      <AgentFiles store={store} hostId="h1" projectId="p1" kind="agent" />
    </TContext.Provider>,
  );
  return { release, slow, w: WORDS[lang] };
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

describe.each(["en", "pt-BR"] as const)("agent files: the open counters (%s)", (lang) => {
  test("a read that fails does not drop an earlier read that was still out", async () => {
    const { release, w } = await mount(lang, true);
    await settle(() => screen.queryByRole("button", { name: w.a }) !== null);
    await click(w.a);
    await click(w.b);
    expect(release.alfa).toBeDefined();
    await act(async () => release.alfa?.());
    await act(async () => {});
    expect(model(w.model)).toBe("alfa-model");
  });

  test("a Reload while a save of the same file is out keeps the hash that save wrote", async () => {
    const { release, expected, w } = await mount(lang);
    await settle(() => screen.queryByRole("button", { name: w.b }) !== null);
    await click(w.b);
    await settle(() => model(w.model) === "beta-model");
    await type(w.model, "opus");
    await click(w.save);
    await settle(() => screen.queryByRole("button", { name: w.reload }) !== null);
    await type(w.model, "sonnet");
    await click(w.save);
    expect(release.write).toBeDefined();
    await click(w.reload);
    await click(w.discard);
    await settle(() => model(w.model) === "disk-model");
    await act(async () => release.write?.());
    await act(async () => {});
    await type(w.model, "haiku");
    await click(w.save);
    await settle(() => expected.length === 3);
    expect(expected[2]).toBe("h-written-2");
  });

  test("an older read does not replace the discard question of a newer one", async () => {
    const { release, slow, w } = await mountThree(lang);
    await settle(() => screen.queryByRole("button", { name: w.c }) !== null);
    await click(w.c);
    await settle(() => model(w.model) === "gama-model");
    await type(w.model, "one");
    await click(w.a);
    await click(w.discard);
    await type(w.model, "two");
    slow.add("beta");
    await click(w.b);
    await click(w.discard);
    await type(w.model, "three");
    expect(release.alfa).toBeDefined();
    expect(release.beta).toBeDefined();
    await act(async () => release.beta?.());
    await act(async () => release.alfa?.());
    await click(w.discard);
    await act(async () => {});
    expect(model(w.model)).toBe("beta-model");
  });

  test("a save answer that comes after the file was opened again does not mark it as edited", async () => {
    const { release, w } = await mountThree(lang);
    await settle(() => screen.queryByRole("button", { name: w.b }) !== null);
    await click(w.b);
    await settle(() => model(w.model) === "beta-model");
    await type(w.model, "opus");
    await click(w.save);
    expect(release.write).toBeDefined();
    await click(w.c);
    await click(w.discard);
    await settle(() => model(w.model) === "gama-model");
    await click(w.b);
    await settle(() => model(w.model) === "beta-model");
    await act(async () => release.write?.());
    await act(async () => {});
    expect(screen.queryByText(w.unsaved) === null).toBe(true);
  });
});
