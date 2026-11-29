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
  en: {
    a: "alfa (From the project)",
    b: "beta (From the project)",
    model: "Model",
    save: "Save",
    discard: "Discard",
    newAgent: "New agent",
    agentName: "Agent name",
    create: "Create",
  },
  "pt-BR": {
    a: "alfa (Do projeto)",
    b: "beta (Do projeto)",
    model: "Modelo",
    save: "Salvar",
    discard: "Descartar",
    newAgent: "Novo agente",
    agentName: "Nome do agente",
    create: "Criar",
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

async function mount(lang: Lang, quickAlfa = false) {
  const store = new AppStore(memoryPlatform(false, lang).platform, { baseDelayMs: 600_000 });
  await store.i18n.setLang(lang);
  seedHosts(store, [{ id: "h1", name: "pc", online: true, features: [] }]);
  const release: Record<string, () => void> = {};
  store.hostCommand = (async (_host: string, type: string, args: { path?: string }) => {
    if (type === "agentcfg.list") return { items: [item("alfa"), item("beta")] };
    if (type === "agentcfg.read") {
      const name = args.path?.includes("alfa") ? "alfa" : "beta";
      // alfa answers only when the test lets it; beta answers at once.
      if (name === "alfa" && !quickAlfa)
        await new Promise<void>((resolve) => (release.alfa = resolve));
      return { content: file(name), hash: `h-${name}` };
    }
    if (type === "agentcfg.write") {
      // The write of alfa answers only when the test lets it.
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
    expect(release.alfa).toBeDefined();
    await act(async () => release.alfa?.());
    await act(async () => {});
    expect(model(w.model)).toBe("beta-model");
  });

  test("a save that answers after another file was opened leaves that file as it is", async () => {
    const { release, w } = await mount(lang, true);
    await settle(() => screen.queryByRole("button", { name: w.a }) !== null);
    await act(async () => {
      fireEvent.click(screen.queryByRole("button", { name: w.a }) as HTMLElement);
    });
    await settle(() => model(w.model) === "alfa-model");
    await act(async () => {
      fireEvent.change(screen.queryByRole("textbox", { name: w.model }) as HTMLElement, {
        target: { value: "opus" },
      });
    });
    await act(async () => {
      fireEvent.click(screen.queryByRole("button", { name: w.save }) as HTMLElement);
    });
    await act(async () => {
      fireEvent.click(screen.queryByRole("button", { name: w.b }) as HTMLElement);
    });
    await act(async () => {
      fireEvent.click(screen.queryByRole("button", { name: w.discard }) as HTMLElement);
    });
    await settle(() => model(w.model) === "beta-model");
    expect(release.write).toBeDefined();
    await act(async () => release.write?.());
    await act(async () => {});
    // Beta is as it was read: the save of alfa does not touch its text, hash or Save button.
    expect(model(w.model)).toBe("beta-model");
    const save = screen.queryByRole("button", { name: w.save }) as HTMLButtonElement | null;
    expect(save?.disabled).toBe(true);
  });

  test("a new file stays when a read that started before it answers after it", async () => {
    const { release, w } = await mount(lang);
    await settle(() => screen.queryByRole("button", { name: w.a }) !== null);
    await act(async () => {
      fireEvent.click(screen.queryByRole("button", { name: w.a }) as HTMLElement);
    });
    await act(async () => {
      fireEvent.click(screen.queryByRole("button", { name: w.newAgent }) as HTMLElement);
    });
    await act(async () => {
      fireEvent.change(screen.queryByLabelText(w.agentName) as HTMLInputElement, {
        target: { value: "novo" },
      });
    });
    await act(async () => {
      fireEvent.click(screen.queryByRole("button", { name: w.create }) as HTMLElement);
    });
    await settle(() => model(w.model) === "");
    expect(release.alfa).toBeDefined();
    await act(async () => release.alfa?.());
    await act(async () => {});
    expect(model(w.model)).toBe("");
  });

  test("a save started while a read is out does not mark the file that read opens as edited", async () => {
    const { release, w } = await mount(lang);
    await settle(() => screen.queryByRole("button", { name: w.b }) !== null);
    await act(async () => {
      fireEvent.click(screen.queryByRole("button", { name: w.b }) as HTMLElement);
    });
    await settle(() => model(w.model) === "beta-model");
    await act(async () => {
      fireEvent.change(screen.queryByRole("textbox", { name: w.model }) as HTMLElement, {
        target: { value: "opus" },
      });
    });
    // Discard the edits of beta: the read of alfa starts, and beta stays on screen until it answers.
    await act(async () => {
      fireEvent.click(screen.queryByRole("button", { name: w.a }) as HTMLElement);
    });
    await act(async () => {
      fireEvent.click(screen.queryByRole("button", { name: w.discard }) as HTMLElement);
    });
    await act(async () => {
      fireEvent.click(screen.queryByRole("button", { name: w.save }) as HTMLElement);
    });
    expect(release.alfa).toBeDefined();
    await act(async () => release.alfa?.());
    await settle(() => model(w.model) === "alfa-model");
    expect(release.write).toBeDefined();
    await act(async () => release.write?.());
    await act(async () => {});
    // Alfa is as it was read: the save of beta does not mark it as edited.
    expect(model(w.model)).toBe("alfa-model");
    const save = screen.queryByRole("button", { name: w.save }) as HTMLButtonElement | null;
    expect(save?.disabled).toBe(true);
  });
});
