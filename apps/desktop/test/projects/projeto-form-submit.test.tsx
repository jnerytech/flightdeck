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

/** The Projects page of a host whose daemon is a fake: `reply` answers each request. */
function mount(language: string, reply: (type: string) => unknown | Promise<unknown>) {
  const store = new AppStore(memoryPlatform(false, language).platform, { baseDelayMs: 600_000 });
  store.i18n.start();
  const sent: string[] = [];
  store.hostCommand = (async (_host: string, type: string) => {
    sent.push(type);
    return await reply(type);
  }) as never;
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
  return { count: (type: string) => sent.filter((s) => s === type).length };
}

const WORDS = {
  en: {
    name: "Name",
    path: "Repository path",
    register: "Register project",
    save: "Save project",
    edit: "Edit api",
  },
  "pt-BR": {
    name: "Nome",
    path: "Caminho do repositório",
    register: "Cadastrar projeto",
    save: "Salvar projeto",
    edit: "Editar api",
  },
} as const;

describe.each(["en", "pt-BR"] as const)("host projects page: the project form (%s)", (language) => {
  const w = WORDS[language];
  const listed = () => screen.queryByRole("button", { name: w.edit }) !== null;

  test("a second press while the host registers the project sends nothing", async () => {
    let release: (value: unknown) => void = () => {};
    const { count } = mount(language, (type) =>
      type === "project.list"
        ? { projects: [], maxParallelRuns: 3 }
        : new Promise((resolve) => (release = resolve)),
    );
    await settle(() => screen.queryByLabelText(w.path) !== null);
    await act(async () => {
      fireEvent.change(screen.getByLabelText(w.path), { target: { value: "/work/web" } });
    });
    const button = screen.getByRole("button", { name: w.register });
    await act(async () => {
      fireEvent.click(button);
    });
    await act(async () => {
      fireEvent.click(button);
    });
    expect(button.getAttribute("aria-busy")).toBe("true");
    expect(count("project.add")).toBe(1);
    await act(async () => release({ id: "p2" }));
  });

  test("the fields are one form: a submit from the path field registers the project", async () => {
    const { count } = mount(language, (type) =>
      type === "project.list" ? { projects: [], maxParallelRuns: 3 } : { id: "p2" },
    );
    await settle(() => screen.queryByLabelText(w.path) !== null);
    const path = screen.getByLabelText(w.path);
    await act(async () => {
      fireEvent.change(path, { target: { value: "/work/web" } });
    });
    const form = path.closest("form");
    expect(form).not.toBeNull();
    if (form) {
      await act(async () => {
        fireEvent.submit(form);
      });
    }
    expect(count("project.add")).toBe(1);
  });

  test("a second press while the host saves an edited project sends nothing", async () => {
    let release: (value: unknown) => void = () => {};
    const { count } = mount(language, (type) =>
      type === "project.list"
        ? { projects: [api], maxParallelRuns: 3 }
        : new Promise((resolve) => (release = resolve)),
    );
    await settle(() => listed());
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: w.edit }));
    });
    const button = screen.getByRole("button", { name: w.save });
    await act(async () => {
      fireEvent.click(button);
    });
    await act(async () => {
      fireEvent.click(button);
    });
    expect(count("project.update")).toBe(1);
    await act(async () => release({ id: "p1" }));
  });
  test("Edit moves the keyboard focus to the Name field of the form", async () => {
    mount(language, (type) =>
      type === "project.list" ? { projects: [api], maxParallelRuns: 3 } : {},
    );
    await settle(() => listed());
    const edit = screen.getByRole("button", { name: w.edit });
    await act(async () => {
      edit.focus();
      fireEvent.click(edit);
    });
    await settleMaybe(() => document.activeElement === screen.queryByLabelText(w.name), 500);
    expect(document.activeElement === screen.queryByLabelText(w.name)).toBe(true);
  });

  test("a save does not move the focus off the Save button", async () => {
    mount(language, (type) =>
      type === "project.list" ? { projects: [api], maxParallelRuns: 3 } : { id: "p1" },
    );
    await settle(() => listed());
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: w.edit }));
    });
    const save = screen.getByRole("button", { name: w.save });
    await act(async () => {
      save.focus();
      fireEvent.click(save);
    });
    await settle(() => screen.queryByRole("button", { name: w.register }) !== null);
    expect(document.activeElement === screen.queryByRole("button", { name: w.register })).toBe(
      true,
    );
  });
  test("two submits in one event register the project once", async () => {
    let release: (value: unknown) => void = () => {};
    const { count } = mount(language, (type) =>
      type === "project.list"
        ? { projects: [], maxParallelRuns: 3 }
        : new Promise((resolve) => (release = resolve)),
    );
    await settle(() => screen.queryByLabelText(w.path) !== null);
    const path = screen.getByLabelText(w.path);
    await act(async () => {
      fireEvent.change(path, { target: { value: "/work/web" } });
    });
    const form = path.closest("form");
    expect(form).not.toBeNull();
    if (form) {
      await act(async () => {
        fireEvent.submit(form);
        fireEvent.submit(form);
      });
    }
    expect(count("project.add")).toBe(1);
    await act(async () => release({ id: "p2" }));
  });
});
