import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { liveScreen, registerDom } from "../dom.ts";
import { fakeHostStore } from "../fake-host.ts";
import { settleMaybe, stays } from "../wait.ts";

registerDom();
const { act, cleanup, fireEvent, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { AddProject } = await import("../../src/features/projects/add-project.tsx");
const { FindProjects } = await import("../../src/features/projects/find-projects.tsx");
const { TContext } = await import("../../src/i18n/context.tsx");

setDefaultTimeout(30_000);
afterEach(cleanup);

const REPOS = ["/work/api", "/work/web", "/work/docs"] as const;
/** The host names a project after the last folder of its path. */
const named = (payload: { path: string }) => ({
  id: `id:${payload.path}`,
  name: payload.path.split("/").pop() ?? "",
  path: payload.path,
  baseBranch: "main",
  projectKey: `k:${payload.path}`,
});

const WORDS = {
  en: {
    open: "Find my projects",
    scan: "Scan allowed folders",
    addSelected: (n: number) => `Add selected (${n})`,
    url: "Repository address",
    clone: "Clone",
    folder: "Project folder",
    add: "Add",
    one: (name: string) => `Project registered: ${name}.`,
    many: (n: number) => `${n} projects registered.`,
  },
  "pt-BR": {
    open: "Achar meus projetos",
    scan: "Procurar nas pastas permitidas",
    addSelected: (n: number) => `Adicionar selecionados (${n})`,
    url: "Endereço do repositório",
    clone: "Clonar",
    folder: "Pasta do projeto",
    add: "Adicionar",
    one: (name: string) => `Projeto cadastrado: ${name}.`,
    many: (n: number) => `${n} projetos cadastrados.`,
  },
} as const;

/** A host whose daemon is a fake: `refuse` makes `project.add` answer nothing. The toasts are kept. */
async function hostOf(language: "en" | "pt-BR", refuse = false) {
  const host = await fakeHostStore(
    {
      "project.add": (payload: { path: string }) => (refuse ? null : named(payload)),
      "projects.scan": () => ({
        repos: REPOS.map((path) => ({ name: path.split("/").pop(), path, root: "/work" })),
        truncated: false,
      }),
      "projects.clone": () => ({ path: "/work/cloned" }),
      "project.list": () => ({ projects: [], maxParallelRuns: 3 }),
    },
    { hostId: "h1", language, fallback: {} },
  );
  host.store.i18n.start();
  (host.store.getState().hosts[0] as { info?: unknown }).info = { allowedRoots: ["/work"] };
  const toasts: string[] = [];
  host.store.success = (text: string) => {
    toasts.push(text);
  };
  return { host, toasts };
}

async function press(name: string) {
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name }));
  });
}

/** The Find my projects dialog, open and scanned. */
async function scanned(language: "en" | "pt-BR", refuse = false) {
  const { host, toasts } = await hostOf(language, refuse);
  render(
    <TContext.Provider value={host.store.i18n.t}>
      <FindProjects store={host.store} hostId="h1" onAdded={() => {}} />
    </TContext.Provider>,
  );
  await press(WORDS[language].open);
  await press(WORDS[language].scan);
  await settleMaybe(() => screen.queryByLabelText(REPOS[0]) !== null, 1500);
  return { toasts, host };
}
const pick = async (path: string) => {
  await act(async () => {
    fireEvent.click(screen.getByLabelText(path));
  });
};

// Issue #5409: a project added from the Add project dialog or from Find my projects said nothing,
// like the form of the host Projects page before #5397.
describe.each(["en", "pt-BR"] as const)("a project added says so, by name (%s)", (language) => {
  const w = WORDS[language];

  test("Add project says the project is registered, by name", async () => {
    const { host, toasts } = await hostOf(language);
    render(
      <TContext.Provider value={host.store.i18n.t}>
        <AddProject store={host.store} hostId="h1" bare onAdded={() => {}} />
      </TContext.Provider>,
    );
    await act(async () => {
      fireEvent.change(screen.getByLabelText(w.folder), { target: { value: "/work/api" } });
    });
    await press(w.add);
    expect(await settleMaybe(() => toasts.length > 0, 1500)).toBe(true);
    expect(toasts).toEqual([w.one("api")]);
  });

  test("Find my projects says one picked repository is registered, by name", async () => {
    const { toasts } = await scanned(language);
    await pick("/work/web");
    await press(w.addSelected(1));
    expect(await settleMaybe(() => toasts.length > 0, 1500)).toBe(true);
    expect(toasts).toEqual([w.one("web")]);
  });

  test("Find my projects says how many repositories it registered, once", async () => {
    const { toasts } = await scanned(language);
    for (const path of REPOS) await pick(path);
    await press(w.addSelected(3));
    expect(await settleMaybe(() => toasts.length > 0, 1500)).toBe(true);
    expect(toasts).toEqual([w.many(3)]);
  });

  test("a clone says the cloned project is registered, by name", async () => {
    const { host, toasts } = await hostOf(language);
    render(
      <TContext.Provider value={host.store.i18n.t}>
        <FindProjects store={host.store} hostId="h1" onAdded={() => {}} />
      </TContext.Provider>,
    );
    await press(w.open);
    await act(async () => {
      fireEvent.change(screen.getByLabelText(w.url), {
        target: { value: "https://github.com/o/cloned.git" },
      });
    });
    await press(w.clone);
    expect(await settleMaybe(() => toasts.length > 0, 1500)).toBe(true);
    expect(toasts).toEqual([w.one("cloned")]);
  });

  test("a refused add says nothing of success", async () => {
    const { toasts, host } = await scanned(language, true);
    await pick("/work/api");
    await press(w.addSelected(1));
    expect(await settleMaybe(() => host.calls.some((c) => c.type === "project.add"), 1500)).toBe(
      true,
    );
    await stays(() => toasts.length === 0, 300, "no success toast after a refusal");
  });
});
