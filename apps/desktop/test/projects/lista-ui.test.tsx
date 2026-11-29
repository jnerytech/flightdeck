import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import type { CostsSummary } from "@flightdeck/protocol";
import { emptySummary } from "../../src/features/clients/domain/client-costs.ts";
import type { ProjectCard } from "../../src/features/projects/domain/project-cards.ts";
import { registerDom } from "../dom.ts";
import { memoryPlatform } from "../fixtures.ts";

registerDom();
const { act, cleanup, fireEvent, render, screen, within, waitFor } = await import(
  "@testing-library/react"
);
const { AppStore } = await import("../../src/lib/app-store.ts");
const { ProjectsOverview } = await import("../../src/features/projects/overview.tsx");
const { TooltipProvider } = await import("../../src/components/ui/tooltip.tsx");

setDefaultTimeout(30_000);
afterEach(cleanup);

type Store = InstanceType<typeof AppStore>;

const host = (id: string, name: string, features: string[] = ["costs"]) => ({
  id,
  name,
  url: "ws://x",
  token: "",
  status: "online",
  info: null,
  hostInfo: { daemonVersion: "x", features },
  latencyMs: null,
  incompatibility: null,
  daemonUpdate: null,
  sessions: [],
});

const project = (id: string, name: string, hostName: string, baseBranch = "main") => ({
  id,
  name,
  path: `/work/${name}`,
  baseBranch,
  projectKey: `host:${hostName}:/work/${name}`,
});

const external = (id: string, cwd: string, status: string, at: string) => ({
  claudeSessionId: id,
  cwd,
  status,
  lastEventAt: at,
  controllable: false,
  projectKey: `host:alfa:${cwd}`,
});

function setup(options: { costs?: Record<string, CostsSummary | null>; language?: string } = {}) {
  const store: Store = new AppStore(memoryPlatform(false, options.language ?? "en").platform, {
    baseDelayMs: 600_000,
  });
  // The app starts its language from the platform; the screen is rendered without the shell.
  store.i18n.start();
  const asked: string[] = [];
  store.palette.load = async () => {};
  store.hostCommand = (async (hostId: string, type: string, payload: unknown) => {
    asked.push(`${hostId}:${type}:${JSON.stringify(payload)}`);
    return options.costs?.[hostId] ?? null;
  }) as never;
  const state = {
    ...store.getState(),
    hosts: [host("h1", "alfa"), host("h2", "beta", [])],
    projects: {
      h1: [project("p-api", "api", "alfa", "develop"), project("p-web", "web", "alfa")],
      h2: [project("p-docs", "docs", "beta")],
    },
    externals: {
      "h1/c1": external("c1", "/work/api", "running", "2026-11-02T10:00:00Z"),
      "h1/c2": external("c2", "/work/api", "awaiting_permission", "2026-11-02T11:00:00Z"),
      "h1/c3": external("c3", "/work/web", "idle", "2026-10-30T09:00:00Z"),
    },
    cards: {
      "h1/k1": {
        id: "k1",
        projectId: "p-api",
        column: "in_progress",
        updatedAt: "2026-11-01T00:00:00Z",
      },
      "h1/k2": {
        id: "k2",
        projectId: "p-api",
        column: "backlog",
        updatedAt: "2026-10-01T00:00:00Z",
      },
    },
  } as never as ReturnType<Store["getState"]>;
  const opened: ProjectCard[] = [];
  const view = (s = state) => (
    <TooltipProvider>
      <ProjectsOverview store={store} state={s} onOpen={(card) => opened.push(card)} />
    </TooltipProvider>
  );
  return { store, state, asked, opened, view };
}

const week = (key: string, costUsd: number): CostsSummary => ({
  ...emptySummary("2026-10-28", "2026-11-03"),
  byProject: [{ projectKey: key, costUsd, tokens: 1 }],
});

/** The names of the cards, top to bottom. */
const names = () =>
  [...document.querySelectorAll("ul[aria-label] > li")].map(
    (li) => li.getAttribute("data-project") ?? "",
  );
const card = (name: string) => document.querySelector(`li[data-project="${name}"]`) as HTMLElement;

describe("projetos-lista-ui: the Projects overview", () => {
  test("every project is a card with its host, branch, live sessions, cards, last activity and cost", async () => {
    const { view, asked } = setup({ costs: { h1: week("host:alfa:/work/api", 4.25) } });
    render(view());
    await waitFor(() => expect(names().length).toBeGreaterThan(0));
    expect(names().sort()).toEqual(["api", "docs", "web"]);
    const api = within(card("api"));
    expect(api.getByText("alfa")).not.toBeNull();
    expect(api.getByText("develop")).not.toBeNull();
    expect(api.getByText("US$ 4.25")).not.toBeNull();
    expect(card("api").textContent).toContain("2 live sessions");
    expect(card("api").textContent).toContain("1 in progress");
    expect(card("api").textContent).toContain("1 needs you");
    expect(card("web").textContent).toContain("0 live sessions");
    // The host without the costs feature is never asked; its card says so with a dash.
    expect(asked.filter((a) => a.startsWith("h2:"))).toEqual([]);
    expect(within(card("docs")).getByText("—")).not.toBeNull();
    // The week: seven days ending today.
    const asking = asked.find((a) => a.startsWith("h1:costs.summary"));
    const { from, to } = JSON.parse(asking?.split("costs.summary:")[1] ?? "{}") as {
      from: string;
      to: string;
    };
    expect((Date.parse(to) - Date.parse(from)) / 86_400_000).toBe(6);
  });

  test("search narrows the cards, and says so when none match", async () => {
    const { view } = setup();
    render(view());
    await waitFor(() => expect(names().length).toBeGreaterThan(0));
    fireEvent.change(screen.getByRole("searchbox", { name: "Search projects" }), {
      target: { value: "beta" },
    });
    expect(names()).toEqual(["docs"]);
    fireEvent.change(screen.getByRole("searchbox", { name: "Search projects" }), {
      target: { value: "zzz" },
    });
    expect(names()).toEqual([]);
    expect(screen.queryByText("No project matches your search.")).not.toBeNull();
  });

  test("sort changes the order: name, then needs attention first", async () => {
    const { view } = setup();
    render(view());
    await waitFor(() => expect(names().length).toBeGreaterThan(0));
    fireEvent.change(screen.getByLabelText("Sort by"), { target: { value: "name" } });
    expect(names()).toEqual(["api", "docs", "web"]);
    fireEvent.change(screen.getByLabelText("Sort by"), { target: { value: "attention" } });
    expect(names()[0]).toBe("api");
  });

  test("a card opens its project", async () => {
    const { view, opened } = setup();
    render(view());
    await waitFor(() => expect(names().length).toBeGreaterThan(0));
    fireEvent.click(screen.getByRole("button", { name: "Open project api (alfa)" }));
    expect(opened.map((c) => [c.hostId, c.projectId])).toEqual([["h1", "p-api"]]);
  });

  test("a card's name carries its full text as a tooltip, since a long name is cut on the card", async () => {
    const { view } = setup();
    render(view());
    await waitFor(() => expect(names().length).toBeGreaterThan(0));
    const nameSpan = within(card("api")).getByText("api");
    expect(nameSpan.getAttribute("title")).toBe("api");
  });

  test("with no projects it says so", async () => {
    const { view, state } = setup();
    render(view({ ...state, projects: {} } as never));
    await waitFor(() => expect(screen.queryByText("No projects yet.")).not.toBeNull());
    expect(screen.queryByText("No projects yet.")).not.toBeNull();
  });

  // #4397: a refused project.list left the host with no projects, so the screen said "No projects" and offered to add one.
  test.each([
    ["en", "Could not read this host's projects.", "Try again", "No projects yet."],
    [
      "pt-BR",
      "Não foi possível ler os projetos deste host.",
      "Tentar de novo",
      "Nenhum projeto cadastrado.",
    ],
  ])(
    "a host whose project list was refused says so and offers a retry, not an empty list (%s)",
    async (language, failedText, retry, empty) => {
      const { store, view, state } = setup({ language });
      const loads: string[] = [];
      store.palette.load = async () => void loads.push("load");
      render(view({ ...state, projects: {}, projectsFailed: { h1: true } } as never));
      await waitFor(() => expect(screen.queryByText(failedText)).not.toBeNull());
      expect(screen.queryByText(empty)).toBeNull();
      const before = loads.length;
      fireEvent.click(screen.getByRole("button", { name: retry }));
      await waitFor(() => expect(loads.length).toBeGreaterThan(before));
    },
  );

  // #4825: Try again leaves the focus on the page title once the notice is gone, and on Try again while it stays.
  test("after Try again the focus is on the page title once the hosts answer", async () => {
    const { store, view, state } = setup();
    let loaded = false;
    store.palette.load = async () => {
      loaded = true;
    };
    const { rerender } = render(
      view({ ...state, projects: {}, projectsFailed: { h1: true } } as never),
    );
    await waitFor(() => expect(screen.queryByRole("button", { name: "Try again" })).not.toBeNull());
    const retry = screen.getByRole("button", { name: "Try again" });
    retry.focus();
    fireEvent.click(retry);
    await waitFor(() => expect(loaded).toBe(true));
    await act(async () => rerender(view(state)));
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
    const title = document.querySelector("[data-slot=page-title]");
    expect(title).not.toBeNull();
    expect(document.activeElement === title).toBe(true);
  });

  test("after a Try again that leaves a host failed the focus stays on Try again", async () => {
    const { store, view, state } = setup();
    let loads = 0;
    store.palette.load = async () => {
      loads++;
      // A browser drops the focus of a button that turns disabled while it reads.
      (document.activeElement as HTMLElement | null)?.blur();
    };
    render(view({ ...state, projects: {}, projectsFailed: { h1: true } } as never));
    await waitFor(() => expect(screen.queryByRole("button", { name: "Try again" })).not.toBeNull());
    const retry = screen.getByRole("button", { name: "Try again" });
    const before = loads;
    retry.focus();
    fireEvent.click(retry);
    await waitFor(() => expect(loads).toBeGreaterThan(before));
    await act(async () => {});
    expect(document.activeElement === screen.getByRole("button", { name: "Try again" })).toBe(true);
  });

  test("a failed Try again does not take the focus from a control the person moved to", async () => {
    const { store, view, state } = setup();
    let loads = 0;
    store.palette.load = async () => {
      loads++;
      screen.getByRole("searchbox").focus();
    };
    render(view({ ...state, projects: {}, projectsFailed: { h1: true } } as never));
    await waitFor(() => expect(screen.queryByRole("button", { name: "Try again" })).not.toBeNull());
    const retry = screen.getByRole("button", { name: "Try again" });
    const before = loads;
    retry.focus();
    fireEvent.click(retry);
    await waitFor(() => expect(loads).toBeGreaterThan(before));
    await act(async () => {});
    expect(document.activeElement === screen.getByRole("searchbox")).toBe(true);
  });

  test("a failed host that is offline says it is offline, not that its read failed, and its projects that loaded still show", async () => {
    const { view, state } = setup();
    const offline = { ...host("h1", "alfa"), status: "offline" };
    const { rerender } = render(
      view({ ...state, projects: {}, hosts: [offline], projectsFailed: { h1: true } } as never),
    );
    await waitFor(() =>
      expect(
        screen.queryByText("alfa is offline. Its projects show again when it reconnects."),
      ).not.toBeNull(),
    );
    expect(screen.queryByText("Could not read this host's projects.")).toBeNull();
    rerender(view({ ...state, projectsFailed: { h1: true } } as never));
    await waitFor(() => expect(names().length).toBeGreaterThan(0));
    // Online again with its mark still set: the cards show and the notice stays above them.
    expect(screen.queryByText("Could not read this host's projects.")).not.toBeNull();
  });

  test("the store's own wiring marks a host with no answer failed and clears it when its list is remembered", async () => {
    const { store } = setup();
    // No connection answers project.list, as with a host that refused it.
    expect(await store.projectList.load("h9")).toBeNull();
    expect(store.getState().projectsFailed).toEqual({ h9: true });
    store.projectList.remember("h9", []);
    expect(store.getState().projectsFailed).toEqual({});
  });

  test("one host refused its list while another has projects: the cards show and the notice says some are missing", async () => {
    const { view, state } = setup();
    render(view({ ...state, projectsFailed: { h2: true } } as never));
    await waitFor(() => expect(names().length).toBeGreaterThan(0));
    expect(screen.queryByText("Could not read this host's projects.")).not.toBeNull();
    expect(screen.queryByRole("button", { name: "Try again" })).not.toBeNull();
  });

  test("before the project lists are read it shows the loading state, not the empty one", async () => {
    const { store, view, state } = setup();
    // The palette's load has not answered yet: the lists are unknown, not empty.
    let settle = () => {};
    store.palette.load = () => new Promise<void>((resolve) => (settle = resolve));
    render(view({ ...state, projects: {} } as never));
    expect(screen.queryByRole("status", { name: "Loading projects" })).not.toBeNull();
    expect(screen.queryByText("No projects yet.")).toBeNull();
    await act(async () => settle());
    await waitFor(() => expect(screen.queryByText("No projects yet.")).not.toBeNull());
    expect(screen.queryByRole("status", { name: "Loading projects" })).toBeNull();
  });

  test("a slow earlier load that settles after a newer one does not bring the loading state back", async () => {
    const { store, view, state } = setup();
    const settles: Array<() => void> = [];
    store.palette.load = () => new Promise<void>((resolve) => settles.push(resolve));
    const empty = { ...state, projects: {} };
    const { rerender } = render(view(empty as never));
    // The first load is still out when a host changes: a second load starts for the new set.
    const changed = empty.hosts.map((h) => (h.id === "h2" ? { ...h, status: "offline" } : h));
    rerender(view({ ...empty, hosts: changed } as never));
    expect(settles).toHaveLength(2);
    await act(async () => settles[1]?.());
    await waitFor(() => expect(screen.queryByText("No projects yet.")).not.toBeNull());
    await act(async () => settles[0]?.());
    expect(screen.queryByText("No projects yet.")).not.toBeNull();
    expect(screen.queryByRole("status", { name: "Loading projects" })).toBeNull();
  });

  test("a host still connecting shows the loading state, an offline one says so", async () => {
    const { view, state } = setup();
    const only = (status: string) =>
      ({ ...state, projects: {}, hosts: [{ ...host("h1", "alfa"), status }] }) as never;
    const { rerender } = render(view(only("connecting")));
    await waitFor(() =>
      expect(screen.queryByRole("status", { name: "Loading projects" })).not.toBeNull(),
    );
    expect(screen.queryByText("No projects yet.")).toBeNull();
    rerender(view(only("offline")));
    await waitFor(() =>
      expect(screen.queryByRole("status", { name: "Loading projects" })).toBeNull(),
    );
    expect(
      screen.queryByText("alfa is offline. Its projects show again when it reconnects."),
    ).not.toBeNull();
  });

  test("a host that answered with no projects ends the wait even while another one connects", async () => {
    const { store, view, state } = setup();
    store.palette.load = async () => {};
    const hosts = [host("h1", "alfa"), { ...host("h2", "beta"), status: "connecting" }];
    render(view({ ...state, projects: {}, hosts } as never));
    await waitFor(() => expect(screen.queryByText("No projects yet.")).not.toBeNull());
    expect(screen.queryByRole("status", { name: "Loading projects" })).toBeNull();
  });

  test("once the cards are there a host that reconnects never brings the loading state back", async () => {
    const { store, view, state } = setup();
    const { rerender } = render(view());
    await waitFor(() => expect(names().length).toBeGreaterThan(0));
    // The next load never answers: the cards on screen stay, with no loading state over them.
    store.palette.load = () => new Promise<void>(() => {});
    const beta = state.hosts.map((h) => (h.id === "h2" ? { ...h, status: "connecting" } : h));
    rerender(view({ ...state, hosts: beta } as never));
    expect(screen.queryByRole("status", { name: "Loading projects" })).toBeNull();
    expect(names().sort()).toEqual(["api", "web"]);
  });

  test("in Portuguese the labels and the plural follow the dictionary", async () => {
    const { view } = setup({ language: "pt-BR" });
    render(view());
    await waitFor(() => expect(names().length).toBeGreaterThan(0));
    expect(screen.queryByRole("searchbox", { name: "Buscar projetos" })).not.toBeNull();
    expect(screen.queryByLabelText("Ordenar por")).not.toBeNull();
    expect(card("api").textContent).toContain("2 sessões ativas");
    expect(card("api").textContent).toContain("1 em andamento");
    expect(card("api").textContent).toContain("1 precisa de você");
    fireEvent.change(screen.getByRole("searchbox", { name: "Buscar projetos" }), {
      target: { value: "zzz" },
    });
    expect(screen.queryByText("Nenhum projeto corresponde à busca.")).not.toBeNull();
  });
});

describe("projetos-lista-ui: the week's cost on the cards (issue #207)", () => {
  test("the week ends on the store's today, not on the machine's clock", async () => {
    const { store, view, asked } = setup({ costs: { h1: week("host:alfa:/work/api", 1) } });
    store.today = () => "2026-01-10";
    render(view());
    await waitFor(() => expect(asked.some((a) => a.startsWith("h1:costs.summary"))).toBe(true));
    const asking = asked.find((a) => a.startsWith("h1:costs.summary"));
    expect(JSON.parse(asking?.split("costs.summary:")[1] ?? "{}")).toEqual({
      from: "2026-01-04",
      to: "2026-01-10",
    });
  });

  test("a host that went offline and came back does not show its old cost while the new one is asked", async () => {
    const { store, state, view } = setup({ costs: { h1: week("host:alfa:/work/api", 4.25) } });
    const view2 = render(view());
    await waitFor(() => expect(card("api").textContent).toContain("US$ 4.25"));
    const offline = {
      ...state,
      hosts: state.hosts.map((h) => (h.id === "h1" ? { ...h, status: "offline" } : h)),
    } as never as typeof state;
    view2.rerender(view(offline));
    // The next answer never arrives: the old figure must not stand in for it.
    store.hostCommand = (() => new Promise(() => {})) as never;
    view2.rerender(view(state));
    await waitFor(() => expect(names().length).toBeGreaterThan(0));
    expect(card("api").textContent).not.toContain("US$ 4.25");
  });
});
