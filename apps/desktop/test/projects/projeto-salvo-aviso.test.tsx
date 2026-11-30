import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { liveScreen, registerDom } from "../dom.ts";
import { memoryPlatform } from "../fixtures.ts";
import { settleMaybe, waiter } from "../wait.ts";

registerDom();
const { act, cleanup, fireEvent, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { AppStore } = await import("../../src/lib/app-store.ts");
const { TContext } = await import("../../src/i18n/context.tsx");
const { ProjectsPage } = await import("../../src/features/projects/page.tsx");

setDefaultTimeout(20_000);
afterEach(cleanup);
const settle = waiter(1500);

const api = { id: "p1", name: "api", path: "/work/api", baseBranch: "main", projectKey: "k:api" };
const web = { id: "p2", name: "web", path: "/work/web", baseBranch: "main", projectKey: "k:web" };

/** The Projects page of a host whose daemon is a fake: `reply` answers each request, and the toasts are kept. */
function mount(language: string, reply: (type: string) => unknown) {
  const store = new AppStore(memoryPlatform(false, language).platform, { baseDelayMs: 600_000 });
  store.i18n.start();
  const toasts: string[] = [];
  store.success = (text: string) => {
    toasts.push(text);
  };
  store.hostCommand = (async (_host: string, type: string) => reply(type)) as never;
  render(
    <TContext.Provider value={store.i18n.t}>
      <ProjectsPage
        store={store}
        hostId="h1"
        hostName="alfa"
        onOpenBoard={() => {}}
        onOpenWorkflows={() => {}}
        automations={false}
        onOpenAutomations={() => {}}
        actions={false}
        onOpenActions={() => {}}
        rules={false}
        agent={false}
        onOpenAgent={() => {}}
      />
    </TContext.Provider>,
  );
  return { toasts };
}

const WORDS = {
  en: {
    path: "Repository path",
    register: "Register project",
    save: "Save project",
    edit: "Edit api",
    registered: "Project registered: web.",
    saved: "Project saved: api.",
  },
  "pt-BR": {
    path: "Caminho do repositório",
    register: "Cadastrar projeto",
    save: "Salvar projeto",
    edit: "Editar api",
    registered: "Projeto cadastrado: web.",
    saved: "Projeto salvo: api.",
  },
} as const;

// Issue #5397: a project registered or saved said nothing. The list changed above the form, the focus
// stayed on the button, and a screen reader heard no answer. The host limit already says it saved.
describe.each(["en", "pt-BR"] as const)(
  "host projects page: a saved project is said (%s)",
  (language) => {
    const w = WORDS[language];

    test("registering a project says it is registered, by name", async () => {
      const { toasts } = mount(language, (type) =>
        type === "project.list" ? { projects: [], maxParallelRuns: 3 } : web,
      );
      await settle(() => screen.queryByLabelText(w.path) !== null);
      await act(async () => {
        fireEvent.change(screen.getByLabelText(w.path), { target: { value: "/work/web" } });
      });
      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: w.register }));
      });
      expect(await settleMaybe(() => toasts.length > 0, 1500)).toBe(true);
      expect(toasts).toEqual([w.registered]);
    });

    test("saving an edited project says it is saved, by name", async () => {
      const { toasts } = mount(language, (type) =>
        type === "project.list" ? { projects: [api], maxParallelRuns: 3 } : api,
      );
      await settle(() => screen.queryByRole("button", { name: w.edit }) !== null);
      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: w.edit }));
      });
      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: w.save }));
      });
      expect(await settleMaybe(() => toasts.length > 0, 1500)).toBe(true);
      expect(toasts).toEqual([w.saved]);
    });

    test("a refused save says nothing of success", async () => {
      const { toasts } = mount(language, (type) =>
        type === "project.list" ? { projects: [], maxParallelRuns: 3 } : null,
      );
      await settle(() => screen.queryByLabelText(w.path) !== null);
      await act(async () => {
        fireEvent.change(screen.getByLabelText(w.path), { target: { value: "/work/web" } });
      });
      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: w.register }));
      });
      await settle(() => screen.queryByRole("button", { name: w.register }) !== null);
      expect(toasts).toEqual([]);
    });
  },
);
