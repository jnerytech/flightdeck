import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import type { TreeProject } from "../../src/features/projects/domain/project-tree-model.ts";
import { liveScreen, registerDom } from "../dom.ts";
import { memoryPlatform } from "../fixtures.ts";

registerDom();
const { act, cleanup, fireEvent, render, within, waitFor } = await import("@testing-library/react");
const screen = liveScreen(within);
const { AppStore } = await import("../../src/lib/app-store.ts");
const { ProjectsOverview } = await import("../../src/features/projects/overview.tsx");
const { ProjectTree } = await import("../../src/features/projects/project-tree.tsx");
const { TContext } = await import("../../src/i18n/context.tsx");
const { TooltipProvider } = await import("../../src/components/ui/tooltip.tsx");

setDefaultTimeout(30_000);
afterEach(cleanup);

// Issue #5067: the "no project matches" text of the Projects overview search and of the sidebar
// project filter arrived inside a region that was not in the page before, so a screen reader may
// not announce it. The text has to land in a status region that was already mounted.
const LANGUAGES = {
  en: {
    search: "Search projects",
    overview: "No project matches your search.",
    filter: "Filter projects",
    tree: "No project matches",
  },
  "pt-BR": {
    search: "Buscar projetos",
    overview: "Nenhum projeto corresponde à busca.",
    filter: "Filtrar projetos",
    tree: "Nenhum projeto combina",
  },
} as const;

const statuses = () => screen.queryAllByRole("status");
/** The status regions in the page now, whatever they say. */
const regions = () => new Set<Element>(statuses());
/** Whether a status region that was already mounted before the typing now says `text`. */
const announces = (before: Set<Element>, text: string) =>
  statuses().some((region) => before.has(region) && region.textContent === text);

const host = (id: string, name: string) => ({
  id,
  name,
  url: "ws://x",
  token: "",
  status: "online",
  info: null,
  hostInfo: { daemonVersion: "x", features: [] },
  latencyMs: null,
  incompatibility: null,
  daemonUpdate: null,
  sessions: [],
});

function overview(language: string) {
  const store = new AppStore(memoryPlatform(false, language).platform, { baseDelayMs: 600_000 });
  store.i18n.start();
  store.palette.load = async () => {};
  store.hostCommand = (async () => null) as never;
  const state = {
    ...store.getState(),
    hosts: [host("h1", "alfa")],
    projects: {
      h1: [
        { id: "p-api", name: "api", path: "/work/api", baseBranch: "main", projectKey: "k:api" },
        { id: "p-web", name: "web", path: "/work/web", baseBranch: "main", projectKey: "k:web" },
      ],
    },
  } as never as ReturnType<InstanceType<typeof AppStore>["getState"]>;
  return (
    <TooltipProvider>
      <ProjectsOverview store={store} state={state} onOpen={() => {}} />
    </TooltipProvider>
  );
}

const project = (name: string): TreeProject => ({
  hostId: "h1",
  projectId: `p-${name}`,
  name,
  path: `/work/${name}`,
  nodes: [
    {
      key: `h1/p-${name}/primary`,
      kind: "primary",
      branch: "main",
      base: "main",
      path: `/work/${name}`,
      tone: "idle",
      cardId: null,
    },
  ],
});

function tree(language: string) {
  const store = new AppStore(memoryPlatform(false, language).platform, { baseDelayMs: 600_000 });
  store.i18n.start();
  return (
    <TContext.Provider value={store.i18n.t}>
      <ProjectTree
        store={store}
        tree={["api", "apps", "web", "docs", "tools", "zeta"].map(project)}
        filter={null}
        t={store.i18n.t}
        go={() => {}}
      />
    </TContext.Provider>
  );
}

const type = (name: string, value: string) =>
  act(async () => {
    fireEvent.change(screen.getByRole("searchbox", { name }), { target: { value } });
  });

describe("filter-status: a filter that matches no project says so in a mounted status region (#5067)", () => {
  for (const language of ["en", "pt-BR"] as const) {
    const words = LANGUAGES[language];

    test(`the Projects overview search announces no match, then clears (${language})`, async () => {
      render(overview(language));
      await waitFor(() => expect(screen.queryAllByRole("listitem").length).toBeGreaterThan(0));
      const before = regions();
      await type(words.search, "zzz");
      expect(announces(before, words.overview)).toBe(true);
      await type(words.search, "api");
      expect(statuses().some((region) => region.textContent === words.overview)).toBe(false);
    });

    test(`the sidebar project filter announces no match, then clears (${language})`, async () => {
      render(tree(language));
      const before = regions();
      await type(words.filter, "zzz");
      expect(announces(before, words.tree)).toBe(true);
      await type(words.filter, "api");
      expect(statuses().some((region) => region.textContent === words.tree)).toBe(false);
    });
  }
});
