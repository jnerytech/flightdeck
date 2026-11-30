import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { liveScreen, registerDom } from "../dom.ts";
import { memoryPlatform } from "../fixtures.ts";

registerDom();
const { act, cleanup, fireEvent, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { AppStore } = await import("../../src/lib/app-store.ts");
const { GlobalSearch } = await import("../../src/features/palette/ui.ts");

setDefaultTimeout(30_000);
afterEach(cleanup);

const WORDS = {
  en: {
    input: "Search the history",
    none: "Nothing matches “zzzz”. Press Enter to search the history.",
    found: (n: number) => (n === 1 ? "1 result" : `${n} results`),
    searching: "alfa: searching…",
    hint: "Enter searches the history.",
    placeholder: "Sessions, cards, projects, actions…",
    historyNone: "Nothing in the history matches “x”.",
    noAnswer: "No host answered the history search for “zzzz”.",
    allRefused: "Every host refused the history search for “zzzz”.",
    partial: "Nothing in the history of the hosts that answered matches “zzzz”.",
    results: "Search results",
    unread: "Could not read the projects and cards of beta: they may be missing from this list.",
    notConnected:
      "Not connected: beta. Their sessions, cards and projects may be missing from this list.",
    needsYou: "needs you",
    running: "running",
    silentLine: (host: string) => `${host}: no answer`,
    refusedLine: (host: string) => `${host}: refused the search`,
  },
  "pt-BR": {
    input: "Buscar no histórico",
    none: "Nada corresponde a “zzzz”. Pressione Enter para buscar no histórico.",
    found: (n: number) => (n === 1 ? "1 resultado" : `${n} resultados`),
    searching: "alfa: buscando…",
    hint: "Enter busca no histórico.",
    placeholder: "Sessões, cards, projetos, ações…",
    historyNone: "Nada no histórico corresponde a “x”.",
    noAnswer: "Nenhum host respondeu à busca no histórico por “zzzz”.",
    allRefused: "Todos os hosts recusaram a busca no histórico por “zzzz”.",
    partial: "Nada no histórico dos hosts que responderam corresponde a “zzzz”.",
    results: "Resultados da busca",
    unread: "Não foi possível ler os projetos e cards de beta: podem faltar nesta lista.",
    notConnected:
      "Sem conexão: beta. As sessões, os cards e os projetos deles podem faltar nesta lista.",
    needsYou: "precisa de você",
    running: "rodando",
    silentLine: (host: string) => `${host}: sem resposta`,
    refusedLine: (host: string) => `${host}: recusou a busca`,
  },
} as const;

/** The palette with one online host that has one session; `history` puts a history search in the state. */
type Search = {
  query: string;
  hits: unknown[];
  waiting: string[];
  silent: string[];
  refused?: string[];
};
const SEARCHING: Search = { query: "x", hits: [], waiting: ["h1"], silent: [] };
const NO_HIT: Search = { query: "x", hits: [], waiting: [], silent: [] };

type Options = {
  /** The statuses of the sessions of host alfa; one idle session `api` when absent. */
  sessions?: string[];
  /** A second host, beta, with no session: online, or with the status given in `betaStatus`. */
  beta?: boolean;
  betaStatus?: string;
  /** What the palette's read of the hosts' projects and boards reports as not read; `"pending"` while it is on its way. */
  unread?: string[] | "pending";
};

function open(lang: "en" | "pt-BR", history?: Search, options: Options = {}) {
  const store = new AppStore(memoryPlatform(false, lang).platform, { baseDelayMs: 600_000 });
  store.i18n.start();
  store.palette.load = (async () => {}) as never;
  store.palette.loadAndReport = (async () =>
    options.unread === "pending"
      ? new Promise<never>(() => {})
      : { unread: options.unread ?? [] }) as never;
  store.palette.recents = () => [];
  const base = store.getState();
  const host = (id: string, name: string, sessions: unknown[], status = "online") => ({
    id,
    name,
    url: "ws://x",
    token: "",
    status,
    info: null,
    hostInfo: { daemonVersion: "x", features: ["issues"] },
    incompatibility: null,
    daemonUpdate: null,
    sessions,
  });
  const sessions = (options.sessions ?? ["idle"]).map((status, i) => ({
    id: `s${i}`,
    name: options.sessions ? `api${i}` : "api",
    cwd: options.sessions ? `/work/api${i}` : "/work/api",
    status,
    pendingPermissions: [],
    updatedAt: "2026-11-04T10:00:00Z",
  }));
  const state = {
    ...base,
    hosts: [
      host("h1", "alfa", sessions),
      ...(options.beta ? [host("h2", "beta", [], options.betaStatus)] : []),
    ],
    projects: {},
    search: history ?? base.search,
  } as never as ReturnType<typeof store.getState>;
  render(
    <GlobalSearch
      state={state}
      store={store}
      costs={true}
      onSearch={() => {}}
      onClose={() => {}}
      onOpenHit={() => {}}
      onGo={() => {}}
    />,
  );
}

const status = () =>
  screen.queryByRole("dialog")?.querySelector<HTMLElement>('[data-slot="palette-status"]') ?? null;
const type = async (lang: "en" | "pt-BR", text: string) => {
  const field = screen.queryByLabelText(WORDS[lang].input) as HTMLInputElement;
  expect(field).not.toBeNull();
  await act(async () => {
    fireEvent.change(field, { target: { value: text } });
  });
};

describe.each(["en", "pt-BR"] as const)("palette status (%s)", (lang) => {
  test("a query that matches nothing says so, in sight, and where to go next", async () => {
    open(lang);
    await type(lang, "zzzz");
    expect({
      says: status()?.textContent === WORDS[lang].none,
      seen: status() !== null && !status()?.classList.contains("sr-only"),
    }).toEqual({ says: true, seen: true });
  });

  test("a query with one row announces it in the singular, and none or many in the plural", async () => {
    open(lang);
    await type(lang, "api");
    const one = screen.queryByRole("dialog")?.querySelectorAll('[role="option"]').length ?? 0;
    const first = status()?.textContent;
    await type(lang, "alfa");
    const many = screen.queryByRole("dialog")?.querySelectorAll('[role="option"]').length ?? 0;
    expect({ one, first, many: many > 1, second: status()?.textContent }).toEqual({
      one: 1,
      first: WORDS[lang].found(1),
      many: true,
      second: WORDS[lang].found(many),
    });
  });

  test("a query with matches announces how many rows it left, out of sight", async () => {
    open(lang);
    await type(lang, "alfa");
    const rows = screen.queryByRole("dialog")?.querySelectorAll('[role="option"]').length ?? 0;
    expect({
      rows: rows > 0,
      says: status()?.textContent === WORDS[lang].found(rows),
      hidden: status()?.classList.contains("sr-only") ?? false,
    }).toEqual({ rows: true, says: true, hidden: true });
  });

  test("an empty field announces nothing", () => {
    open(lang);
    expect({ there: status() !== null, text: status()?.textContent }).toEqual({
      there: true,
      text: "",
    });
  });

  test("the hint that Enter searches the history stays under the field, and the field names it", async () => {
    open(lang);
    const field = screen.queryByLabelText(WORDS[lang].input) as HTMLInputElement;
    const hintOf = () => {
      const id = field?.getAttribute("aria-describedby") ?? "";
      return id ? (document.getElementById(id)?.textContent ?? "") : "";
    };
    const empty = hintOf();
    await type(lang, "alfa");
    expect({
      empty: empty === WORDS[lang].hint,
      typed: hintOf() === WORDS[lang].hint,
      placeholder: field.placeholder === WORDS[lang].placeholder,
    }).toEqual({ empty: true, typed: true, placeholder: true });
  });

  test("a finished history search with no hit says so in the status region", () => {
    open(lang, NO_HIT);
    expect(status()?.textContent).toBe(WORDS[lang].historyNone);
  });

  test("text typed after a history search is judged on its own: no stale history line, and its no-match line shows", async () => {
    open(lang, NO_HIT);
    await type(lang, "zzzz");
    expect({
      says: status()?.textContent === WORDS[lang].none,
      seen: status() !== null && !status()?.classList.contains("sr-only"),
    }).toEqual({ says: true, seen: true });
  });

  test("a history search that found nothing says it in sight, and not while a host stayed silent", async () => {
    const said = WORDS[lang].historyNone.replace("“x”", "“alfa”");
    open(lang, { ...NO_HIT, query: "alfa" });
    await type(lang, "alfa");
    const first = {
      says: status()?.textContent === said,
      seen: status() !== null && !status()?.classList.contains("sr-only"),
    };
    cleanup();
    open(lang, { ...NO_HIT, query: "alfa", silent: ["h1"] });
    await type(lang, "alfa");
    expect({ ...first, notWhenSilent: status()?.textContent !== said }).toEqual({
      says: true,
      seen: true,
      notWhenSilent: true,
    });
  });

  test("the host still searching the history is said in a status region of its own", () => {
    open(lang, SEARCHING);
    expect(screen.queryByText(WORDS[lang].searching)?.closest("output") != null).toBe(true);
  });

  test("the count of results includes the rows behind a more button, and a press of it keeps it (#4525)", async () => {
    open(lang, undefined, { sessions: Array.from({ length: 12 }, () => "idle") });
    await type(lang, "api");
    const shown = () => screen.queryByRole("dialog")?.querySelectorAll('[role="option"]').length;
    const before = { rows: shown(), says: status()?.textContent === WORDS[lang].found(12) };
    const more = screen.queryByRole("button", { name: lang === "en" ? "4 more" : "mais 4" });
    expect(more).not.toBeNull();
    await act(async () => {
      fireEvent.click(more as HTMLElement);
    });
    expect({ before, after: status()?.textContent === WORDS[lang].found(12) }).toEqual({
      before: { rows: 8, says: true },
      after: true,
    });
  });

  test("a session row's description says its state before its host and folder (#4526)", async () => {
    open(lang, undefined, { sessions: ["awaiting_permission", "running", "idle"] });
    await type(lang, "api");
    const described = (label: string) => {
      const row = screen.queryByRole("option", { name: label });
      const ids = (row?.getAttribute("aria-describedby") ?? "").split(" ").filter(Boolean);
      return ids.map((id) => document.getElementById(id)?.textContent ?? "").join(" ");
    };
    expect({
      needs: described("api0").startsWith(`${WORDS[lang].needsYou} alfa`),
      running: described("api1").startsWith(`${WORDS[lang].running} alfa`),
      idle: described("api2").includes("alfa"),
    }).toEqual({ needs: true, running: true, idle: true });
  });

  test("a row with no state is described by its detail alone (#4526)", async () => {
    open(lang);
    await type(lang, "alfa");
    const host = screen.queryByRole("option", { name: "alfa" });
    const ids = (host?.getAttribute("aria-describedby") ?? "").split(" ").filter(Boolean);
    expect({ row: host !== null, ids: ids.map((id) => id.endsWith("-detail")) }).toEqual({
      row: true,
      ids: [true],
    });
  });

  test("a history search that no host answered says so in sight, not Results: 0 (#4527)", async () => {
    open(lang, { ...NO_HIT, query: "zzzz", silent: ["h1"] });
    await type(lang, "zzzz");
    expect({
      says: status()?.textContent === WORDS[lang].noAnswer,
      seen: status() !== null && !status()?.classList.contains("sr-only"),
    }).toEqual({ says: true, seen: true });
  });

  test("a history search that every host refused says the hosts refused it, not that none answered (#4683)", async () => {
    open(lang, { ...NO_HIT, query: "zzzz", silent: ["h1"], refused: ["h1"] });
    await type(lang, "zzzz");
    expect({
      refused: status()?.textContent === WORDS[lang].allRefused,
      seen: status() !== null && !status()?.classList.contains("sr-only"),
    }).toEqual({ refused: true, seen: true });
  });

  test("a refusal next to a host that stayed silent is still no answer (#4683)", async () => {
    open(lang, { ...NO_HIT, query: "zzzz", silent: ["h1", "h2"], refused: ["h1"] }, { beta: true });
    await type(lang, "zzzz");
    expect(status()?.textContent === WORDS[lang].noAnswer).toBe(true);
  });

  test("a silent host next to one that answered does not make the search a failure, and the empty answer shows (#4527, #4591)", async () => {
    open(lang, { ...NO_HIT, query: "zzzz", silent: ["h1"] }, { beta: true });
    await type(lang, "zzzz");
    expect({
      says: status()?.textContent === WORDS[lang].partial,
      seen: status() !== null && !status()?.classList.contains("sr-only"),
    }).toEqual({ says: true, seen: true });
  });

  test("the empty answer of the hosts that answered waits for the hosts still searching, and for no hit (#4591)", async () => {
    open(lang, { ...NO_HIT, query: "zzzz", silent: ["h1"] }, { beta: true });
    await type(lang, "zzzz");
    const done = status()?.textContent === WORDS[lang].partial;
    cleanup();
    open(lang, { ...NO_HIT, query: "zzzz", silent: ["h1"], waiting: ["h2"] }, { beta: true });
    await type(lang, "zzzz");
    const waiting = status()?.textContent === WORDS[lang].partial;
    cleanup();
    const hit = {
      hostId: "h2",
      hostName: "beta",
      claudeSessionId: "c",
      uuid: "u",
      cwd: "/w",
      snippet: "«zzzz»",
    };
    open(lang, { ...NO_HIT, query: "zzzz", silent: ["h1"], hits: [hit] }, { beta: true });
    await type(lang, "zzzz");
    expect({ done, waiting, withHit: status()?.textContent === WORDS[lang].partial }).toEqual({
      done: true,
      waiting: false,
      withHit: false,
    });
  });

  test("a history search with no hit leaves no empty listbox, and the field controls only lists that exist (#4592)", async () => {
    open(lang, { ...NO_HIT, query: "zzzz" });
    await type(lang, "zzzz");
    const field = screen.queryByLabelText(WORDS[lang].input) as HTMLInputElement;
    const controlled = (field.getAttribute("aria-controls") ?? "").split(" ").filter(Boolean);
    expect({
      listbox: screen.queryByRole("listbox", { name: WORDS[lang].results }) !== null,
      missing: controlled.filter((id) => document.getElementById(id) === null),
    }).toEqual({ listbox: false, missing: [] });
  });

  test("a history search with one hit lists it in the results listbox the field controls (#4592)", async () => {
    const hit = {
      hostId: "h1",
      hostName: "alfa",
      claudeSessionId: "c",
      uuid: "u",
      cwd: "/w",
      snippet: "«zzzz»",
    };
    open(lang, { ...NO_HIT, query: "zzzz", hits: [hit] });
    await type(lang, "zzzz");
    const list = screen.queryByRole("listbox", { name: WORDS[lang].results });
    const field = screen.queryByLabelText(WORDS[lang].input) as HTMLInputElement;
    expect({
      listbox: list !== null,
      options: list?.querySelectorAll('[role="option"]').length,
      controlled: list !== null && (field.getAttribute("aria-controls") ?? "").includes(list.id),
    }).toEqual({ listbox: true, options: 1, controlled: true });
  });

  test("a host whose projects or boards could not be read is named once the person has typed (#4604)", async () => {
    open(lang, undefined, { beta: true, unread: ["h2"] });
    await type(lang, "zzzz");
    expect(screen.queryByText(WORDS[lang].unread)).not.toBeNull();
  });

  test("the line about unread hosts shows only for an unread host, once the read is done and the person has typed (#4604)", async () => {
    const seen: Record<string, boolean> = {};
    for (const [label, unread, typed] of [
      ["unread", ["h2"], true],
      ["answered", [], true],
      ["pending", "pending", true],
      ["untyped", ["h2"], false],
    ] as const) {
      open(lang, undefined, { beta: true, unread: unread as string[] | "pending" });
      if (typed) await type(lang, "zzzz");
      seen[label] = screen.queryByText(WORDS[lang].unread) !== null;
      cleanup();
    }
    expect(seen).toEqual({ unread: true, answered: false, pending: false, untyped: false });
  });

  test("a host that is not connected is named once the person has typed, and an online one is not (#5179)", async () => {
    const seen: Record<string, boolean> = {};
    for (const [label, betaStatus, typed] of [
      ["offline", "offline", true],
      ["connecting", "connecting", true],
      ["online", "online", true],
      ["untyped", "offline", false],
    ] as const) {
      open(lang, undefined, { beta: true, betaStatus });
      if (typed) await type(lang, "zzzz");
      seen[label] = screen.queryByText(WORDS[lang].notConnected) !== null;
      cleanup();
    }
    expect(seen).toEqual({ offline: true, connecting: true, online: false, untyped: false });
  });

  test("the lines about unread and not connected hosts are in the page before they have text, and the same elements fill (#5341)", async () => {
    open(lang, undefined, { beta: true, betaStatus: "offline", unread: ["h2"] });
    const lines = () => [...document.querySelectorAll<HTMLElement>("output:not([data-slot])")];
    const before = lines();
    const emptyBefore = before.length === 2 && before.every((line) => line.textContent === "");
    // Empty, they stay in the page for a screen reader but take no room; filled, they are in sight.
    const unseenBefore =
      before.length === 2 && before.every((l) => l.classList.contains("sr-only"));
    await type(lang, "zzzz");
    const after = lines();
    expect({
      emptyBefore,
      unseenBefore,
      seenAfter: after.length === 2 && after.every((line) => !line.classList.contains("sr-only")),
      sameElements: after.length === 2 && after.every((line, i) => line === before[i]),
      texts: after.map((line) => line.textContent),
    }).toEqual({
      emptyBefore: true,
      unseenBefore: true,
      seenAfter: true,
      sameElements: true,
      texts: [WORDS[lang].unread, WORDS[lang].notConnected],
    });
  });

  test("rows that match locally do not hide that no host answered the search (#4527)", async () => {
    open(lang, { ...NO_HIT, query: "alfa", silent: ["h1"] });
    await type(lang, "alfa");
    expect({
      says: status()?.textContent === WORDS[lang].noAnswer.replace("zzzz", "alfa"),
      seen: status() !== null && !status()?.classList.contains("sr-only"),
    }).toEqual({ says: true, seen: true });
  });
  test("a host that refused the search reads so, and one that gave no answer keeps reading no answer (#4649)", async () => {
    open(lang, { ...NO_HIT, query: "zzzz", silent: ["h1", "h2"], refused: ["h1"] }, { beta: true });
    await type(lang, "zzzz");
    expect({
      refused: screen.queryByText(WORDS[lang].refusedLine("alfa")) !== null,
      refusedAsSilent: screen.queryByText(WORDS[lang].silentLine("alfa")) !== null,
      silent: screen.queryByText(WORDS[lang].silentLine("beta")) !== null,
    }).toEqual({ refused: true, refusedAsSilent: false, silent: true });
  });
});
