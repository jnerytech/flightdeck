import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { liveScreen, registerDom } from "../dom.ts";
import { memoryPlatform, seedHosts } from "../fixtures.ts";
import { settleMaybe, stays, waiter } from "../wait.ts";

registerDom();
const { act, cleanup, fireEvent, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { AppStore } = await import("../../src/lib/app-store.ts");
const { TContext } = await import("../../src/i18n/context.tsx");
const { SnippetsPage } = await import("../../src/features/snippets/page.tsx");

setDefaultTimeout(20_000);
afterEach(cleanup);
const settle = waiter(1500);

const WORDS = {
  en: {
    newSnippet: "New snippet",
    name: "Name",
    run: "Command",
    place: "Where to keep it",
    save: "Save snippet",
    project: "Project",
    edit: "Edit eco",
    removeEco: "Remove eco",
    removeGlobal: "Remove global-um",
    remove: "Remove",
    saved: (name: string) => `Snippet saved: ${name}.`,
    removed: (name: string) => `Snippet removed: ${name}.`,
  },
  "pt-BR": {
    newSnippet: "Novo snippet",
    name: "Nome",
    run: "Comando",
    place: "Onde guardar",
    save: "Salvar snippet",
    project: "Projeto",
    edit: "Editar eco",
    removeEco: "Remover eco",
    removeGlobal: "Remover global-um",
    remove: "Remover",
    saved: (name: string) => `Snippet salvo: ${name}.`,
    removed: (name: string) => `Snippet removido: ${name}.`,
  },
} as const;

const eco = {
  id: "s1",
  name: "eco",
  type: "command",
  run: "echo eco",
  scope: "host",
  source: "daemon",
  favorite: false,
  tags: [],
  vars: {},
};

/**
 * The Snippets page over a fake host that keeps its list, with `eco` on the host and `global-um` in the
 * app. The success toasts are kept; a type in `refuse` answers the host's refusal.
 */
function mount(language: "en" | "pt-BR", refuse: string[] = []) {
  const store = new AppStore(memoryPlatform(false, language).platform, { baseDelayMs: 600_000 });
  store.i18n.start();
  seedHosts(store, [{ id: "h1", name: "alfa", online: true, features: ["snippets"] }]);
  const toasts: string[] = [];
  store.success = (text: string) => {
    toasts.push(text);
  };
  store.snippets.global.save({ name: "global-um", type: "prompt", text: "Resuma {{file}}" });
  let kept: Array<Record<string, unknown>> = [eco];
  const asked: string[] = [];
  store.hostCommand = (async (_host: string, type: string, payload: { id?: string }) => {
    asked.push(type);
    if (refuse.includes(type)) return null;
    if (type === "snippets.remove") kept = kept.filter((s) => s.id !== payload.id);
    return { snippets: kept, file: null };
  }) as never;
  store.hostRequest = (async (_host: string, type: string, payload: Record<string, unknown>) => {
    asked.push(type);
    if (refuse.includes(type)) return { ok: false, code: "bad_thing", message: "No room left" };
    const saved = { ...eco, ...payload, id: String(payload.id ?? `n${kept.length}`) };
    kept = [...kept.filter((s) => s.id !== saved.id), saved];
    return { ok: true, data: saved };
  }) as never;
  render(
    <TContext.Provider value={store.i18n.t}>
      <SnippetsPage store={store} go={() => {}} />
    </TContext.Provider>,
  );
  return { toasts, asked };
}

const click = async (name: string) => {
  await settle(() => screen.queryByRole("button", { name }) !== null);
  await act(async () => {
    fireEvent.click(screen.queryByRole("button", { name }) as HTMLElement);
  });
};
const fill = async (label: string, value: string) => {
  await settle(() => screen.queryByLabelText(label) !== null);
  await act(async () => {
    fireEvent.change(screen.queryByLabelText(label) as HTMLElement, { target: { value } });
  });
};

// Issue #5425: a Save or a Remove that works says so in a success toast, with the snippet's name.
describe.each(["en", "pt-BR"] as const)(
  "snippets-ui: saved and removed say so (%s)",
  (language) => {
    const w = WORDS[language];

    test("a new snippet kept on the host says it was saved", async () => {
      const { toasts } = mount(language);
      await click(w.newSnippet);
      await fill(w.name, "novo");
      await fill(w.run, "echo oi");
      await click(w.save);
      await settleMaybe(() => toasts.length > 0);
      expect(toasts).toEqual([w.saved("novo")]);
    });

    test("a new snippet kept in the app says it was saved", async () => {
      const { toasts } = mount(language);
      await click(w.newSnippet);
      await fill(w.name, "meu-global");
      await fill(w.run, "echo oi");
      await fill(w.place, "global");
      await click(w.save);
      await settleMaybe(() => toasts.length > 0);
      expect(toasts).toEqual([w.saved("meu-global")]);
    });

    test("an edited snippet says it was saved", async () => {
      const { toasts } = mount(language);
      await click(w.edit);
      await fill(w.run, "echo outra");
      await click(w.save);
      await settleMaybe(() => toasts.length > 0);
      expect(toasts).toEqual([w.saved("eco")]);
    });

    test("a confirmed Remove on the host says it was removed", async () => {
      const { toasts } = mount(language);
      await click(w.removeEco);
      await click(w.remove);
      await settleMaybe(() => toasts.length > 0);
      expect(toasts).toEqual([w.removed("eco")]);
    });

    test("a confirmed Remove of a global snippet says it was removed", async () => {
      const { toasts } = mount(language);
      await fill(w.project, "@global");
      await click(w.removeGlobal);
      await click(w.remove);
      await settleMaybe(() => toasts.length > 0);
      expect(toasts).toEqual([w.removed("global-um")]);
    });

    test("a refused save says nothing of success", async () => {
      const { toasts, asked } = mount(language, ["snippets.save"]);
      await click(w.newSnippet);
      await fill(w.name, "novo");
      await fill(w.run, "echo oi");
      await click(w.save);
      await settle(() => asked.includes("snippets.save"));
      await stays(() => toasts.length === 0, 300, "no success toast after a refused save");
    });

    test("a refused remove says nothing of success", async () => {
      const { toasts, asked } = mount(language, ["snippets.remove"]);
      await click(w.removeEco);
      await click(w.remove);
      await settle(() => asked.includes("snippets.remove"));
      await stays(() => toasts.length === 0, 300, "no success toast after a refused remove");
    });
  },
);
