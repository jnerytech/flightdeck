import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import type { HubRow } from "../../src/features/sessions/domain/hub.ts";
import { shortcutOf } from "../../src/features/shortcuts/domain/shortcuts.ts";
import { formatAgo } from "../../src/i18n/format.ts";
import { ROUTE_NAMES, type Route } from "../../src/lib/router.ts";
import { liveScreen, registerDom } from "../dom.ts";
import { memoryPlatform, seedHosts } from "../fixtures.ts";
import { settle, settleMaybe } from "../wait.ts";
import { activityState, HOUR, MIN, NOW } from "./fixtures.ts";

registerDom();
const { act, cleanup, fireEvent, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { AppStore } = await import("../../src/lib/app-store.ts");
const { ActivityBoard } = await import("../../src/features/activity/board.tsx");
const { Sidebar } = await import("../../src/features/shell/sidebar.tsx");
const { TContext } = await import("../../src/i18n/context.tsx");
const { breadcrumb } = await import("../../src/features/shell/domain/crumbs.ts");

setDefaultTimeout(30_000);
afterEach(cleanup);

type Specs = Parameters<typeof activityState>[0];

/** Puts the fixture's hosts, hub and unread marks in the store, as a daemon's answers would. */
function feed(store: InstanceType<typeof AppStore>, specs: Specs, hostsAre: HostsAre = "online") {
  const { hosts, hub, unread } = activityState(specs, store.getState());
  let shown = hosts;
  if (hostsAre === "unloaded") shown = [];
  else if (hostsAre === "connecting") shown = hosts.map((h) => ({ ...h, status: "connecting" }));
  else if (hostsAre === "one-online") {
    shown = hosts.map((h, i) => ({ ...h, status: i === 0 ? "online" : "connecting" }));
  } else if (hostsAre === "one-offline") {
    shown = hosts.map((h, i) => ({ ...h, status: i === 0 ? "offline" : "connecting" }));
  } else if (hostsAre === "all-offline") {
    shown = hosts.map((h) => ({ ...h, status: "offline" }));
  } else if (hostsAre === "alfa-gone") {
    shown = hosts.map((h, i) => ({ ...h, status: i === 0 ? "offline" : "online" }));
  } else if (hostsAre === "alfa-refused") {
    shown = hosts.map((h, i) => ({ ...h, status: i === 0 ? "unauthorized" : "online" }));
  } else if (hostsAre === "alfa-retrying") {
    shown = hosts.map((h, i) => ({ ...h, status: i === 0 ? "connecting" : "online" }));
  } else if (hostsAre === "all-refused") {
    shown = hosts.map((h, i) => ({ ...h, status: i === 0 ? "unauthorized" : "incompatible" }));
  }
  (store as unknown as { update(patch: object): void }).update({
    hosts: shown,
    hostsLoaded: hostsAre !== "unloaded",
    hub,
    unread,
  });
}

/** What the roster holds: not read yet, hosts being reached, or hosts that answered. */
type HostsAre =
  | "unloaded"
  | "connecting"
  | "one-offline"
  | "one-online"
  | "all-offline"
  | "alfa-gone"
  | "alfa-refused"
  | "alfa-retrying"
  | "all-refused"
  | "online";

function setup(
  _specs: Specs,
  options: { language?: "en" | "pt-BR"; hosts?: HostsAre; platform?: never } = {},
) {
  const mem = memoryPlatform(false, options.language ?? "en");
  const store = new AppStore(mem.platform, { baseDelayMs: 600_000 });
  store.i18n.start();
  store.now = () => NOW;
  const responded: Array<[string, string, string]> = [];
  /** What the store answers to the next Approve or Deny: the host took it, or it failed and says why. */
  const answers: { next: { ok: true } | { ok: false; reason: string } } = { next: { ok: true } };
  const routes: Route[] = [];
  store.respondTo = (async (hostId: string, requestId: string, decision: string) => {
    responded.push([hostId, requestId, decision]);
    return answers.next;
  }) as never;
  const opened: Array<[string, boolean]> = [];
  /** The sessions the board shows are the store's: the fixture's state replaces it. */
  const view = (next: Specs) => {
    feed(store, next, options.hosts ?? "online");
    return (
      <TContext.Provider value={store.i18n.t}>
        <ActivityBoard
          store={store}
          go={(route) => void routes.push(route)}
          onOpen={(row: HubRow, newTab: boolean) => void opened.push([row.title, newTab])}
          holdMs={30}
          tickMs={20}
        />
      </TContext.Provider>
    );
  };
  return { store, mem, responded, answers, routes, opened, view };
}

const SPECS: Specs = [
  {
    id: "ask",
    name: "Fix login",
    status: "awaiting_permission",
    agoMs: 5 * MIN,
    request: "Fix the login bug",
  },
  {
    id: "run",
    name: "Write docs",
    status: "running",
    agoMs: MIN,
    cwd: "/work/web",
    persona: { id: "p", name: "Reviewer" },
  },
  { id: "fin", name: "Tidy up", status: "idle", agoMs: 10 * MIN, unread: true, host: "h2" },
  { id: "seen", name: "Old chat", status: "idle", agoMs: 40 * MIN },
];
/** The names of the columns on the board, left to right (the page itself is a region too). */
const columnNames = () =>
  [...document.querySelectorAll("[data-slot='activity-column']")].map((el) =>
    el.getAttribute("aria-label"),
  );
/** A column of the board, or an empty element when it is not there, so a missing one fails an assertion. */
const column = (name: string): HTMLElement =>
  ([...document.querySelectorAll("[data-slot='activity-column']")].find(
    (el) => el.getAttribute("aria-label") === name,
  ) as HTMLElement | undefined) ?? document.createElement("div");
const cardsOf = (name: string) =>
  [...column(name).querySelectorAll("[data-slot='activity-card']")].map(
    (el) => el.getAttribute("aria-label") ?? "",
  );
const has = (node: unknown) => node !== null && node !== undefined;
const card = (name: string, title: string) => {
  const found = within(column(name)).queryByLabelText(title);
  expect(has(found), `the card "${title}" in ${name}`).toBe(true);
  return found as HTMLElement;
};
const idleSwitch = () => {
  const found = screen.queryByRole("checkbox", { name: "Show idle sessions" });
  expect(has(found), "the idle switch").toBe(true);
  return found as HTMLElement;
};
const field = (role: "searchbox", name: string) => {
  const found = screen.queryByRole(role, { name });
  expect(has(found), `the ${name} field`).toBe(true);
  return found as HTMLElement;
};
const labelled = (label: string) => {
  const found = screen.queryByLabelText(label);
  expect(has(found), `the ${label} control`).toBe(true);
  return found as HTMLElement;
};
/** Presses a control, asserting it is there first. */
const control = (root: HTMLElement, name: string) => {
  const found = within(root).queryByRole("button", { name });
  expect(has(found), `a "${name}" button`).toBe(true);
  return found as HTMLElement;
};

describe("activity-ui: the Activity board (issue #151)", () => {
  test("three columns by default, in order, each with a count; Idle waits for its switch", async () => {
    const w = setup(SPECS);
    render(w.view(SPECS));
    expect(columnNames()).toEqual(["Needs you", "Working", "Done"]);
    expect(cardsOf("Needs you")).toEqual(["Fix login"]);
    expect(cardsOf("Working")).toEqual(["Write docs"]);
    expect(cardsOf("Done")).toEqual(["Tidy up"]);
    expect(has(within(column("Working")).queryByText("1"))).toBe(true);
    await act(async () => {
      fireEvent.click(idleSwitch());
    });
    expect(cardsOf("Idle")).toEqual(["Old chat"]);
  });

  test("the Idle choice is kept across starts", async () => {
    const w = setup(SPECS);
    render(w.view(SPECS));
    await act(async () => {
      fireEvent.click(idleSwitch());
    });
    cleanup();
    const again = new AppStore(w.mem.platform, { baseDelayMs: 600_000 });
    again.i18n.start();
    again.now = () => NOW;
    feed(again, SPECS);
    render(
      <TContext.Provider value={again.i18n.t}>
        <ActivityBoard store={again} go={() => {}} onOpen={() => {}} />
      </TContext.Provider>,
    );
    expect(cardsOf("Idle")).toEqual(["Old chat"]);
  });

  test("a card says the session, its host, project, persona, last request and age; an empty column says None", () => {
    const w = setup(SPECS);
    render(w.view(SPECS));
    const ask = card("Needs you", "Fix login");
    expect(ask.textContent).toContain("alfa");
    expect(ask.textContent).toContain("api");
    expect(ask.textContent).toContain("Fix the login bug");
    expect(ask.textContent).toContain(formatAgo(5 * MIN, w.store.i18n.t));
    const run = card("Working", "Write docs");
    expect(run.textContent).toContain("Reviewer");
    expect(run.textContent).toContain("web");
    cleanup();
    const quiet = setup([{ id: "x", status: "running", agoMs: MIN }]);
    render(quiet.view([{ id: "x", status: "running", agoMs: MIN }]));
    expect(has(within(column("Needs you")).queryByText("None"))).toBe(true);
    expect(has(within(column("Done")).queryByText("None"))).toBe(true);
  });

  test("a click opens the session; Ctrl-click and the middle button open it in a tab", async () => {
    const w = setup(SPECS);
    render(w.view(SPECS));
    const open = () => control(column("Working"), "Write docs");
    await act(async () => {
      fireEvent.click(open());
      fireEvent.click(open(), { ctrlKey: true });
      fireEvent(open(), new window.MouseEvent("auxclick", { button: 1, bubbles: true }));
    });
    expect(w.opened).toEqual([
      ["Write docs", false],
      ["Write docs", true],
      ["Write docs", true],
    ]);
  });

  test("Approve and Deny answer the request from the card", async () => {
    const w = setup(SPECS);
    render(w.view(SPECS));
    await act(async () => {
      fireEvent.click(control(column("Needs you"), "Approve Fix login"));
    });
    await act(async () => {
      fireEvent.click(control(column("Needs you"), "Deny Fix login"));
    });
    expect(w.responded).toEqual([
      ["h1", "r-ask", "allow"],
      ["h1", "r-ask", "deny"],
    ]);
  });

  test("every Approve and Deny names its session and starts with the visible text (#2675)", () => {
    const specs: Specs = [
      { id: "a", name: "Fix login", status: "awaiting_permission", agoMs: MIN },
      { id: "b", name: "Deploy api", status: "awaiting_permission", agoMs: 2 * MIN },
    ];
    const w = setup(specs);
    render(w.view(specs));
    const buttons = [...column("Needs you").querySelectorAll("button")].filter((b) =>
      /^(Approve|Deny)/.test(b.textContent ?? ""),
    );
    const names = buttons.map((b) => b.getAttribute("aria-label") ?? b.textContent ?? "").sort();
    expect(names).toEqual([
      "Approve Deploy api",
      "Approve Fix login",
      "Deny Deploy api",
      "Deny Fix login",
    ]);
    const startsWithVisible = buttons.every((b) =>
      (b.getAttribute("aria-label") ?? "").startsWith(b.textContent ?? "?"),
    );
    expect(startsWithVisible).toBe(true);
  });

  test("a high-risk request's hold button also names its session (#2675)", () => {
    const specs: Specs = [
      { id: "a", name: "Fix login", status: "awaiting_permission", agoMs: MIN, risk: "high" },
    ];
    const w = setup(specs);
    render(w.view(specs));
    expect(
      within(column("Needs you")).queryByRole("button", { name: "Hold to approve Fix login" }),
    ).not.toBeNull();
  });

  const said = () => screen.queryAllByRole("status").map((el) => el.textContent);
  /** The host took the answer: the session runs again, so its card leaves Needs you. */
  const TAKEN: Specs = SPECS.map((s) =>
    s.id === "ask" ? { id: "ask", name: "Fix login", status: "running", agoMs: 0 } : s,
  );

  test("an answer the host took puts the focus on the card's title and says what was answered (#2675)", async () => {
    const w = setup(SPECS);
    const view = render(w.view(SPECS));
    const approve = control(column("Needs you"), "Approve Fix login");
    approve.focus();
    await act(async () => {
      fireEvent.click(approve);
    });
    await act(async () => {
      view.rerender(w.view(TAKEN));
    });
    await settle(() => said().includes("Approved Fix login"));
    expect(said()).toContain("Approved Fix login");
    expect(document.activeElement?.textContent).toBe("Fix login");
    expect(document.activeElement?.className).toContain("activity-card-title");
  });

  test("Deny says it was denied (#2675)", async () => {
    const w = setup(SPECS);
    const view = render(w.view(SPECS));
    await act(async () => {
      fireEvent.click(control(column("Needs you"), "Deny Fix login"));
    });
    await act(async () => {
      view.rerender(w.view(TAKEN));
    });
    await settle(() => said().includes("Denied Fix login"));
    expect(said()).toContain("Denied Fix login");
  });

  test("a request that is still waiting after the click says nothing and keeps the focus on its button (#2675)", async () => {
    const w = setup(SPECS);
    const view = render(w.view(SPECS));
    const approve = control(column("Needs you"), "Approve Fix login");
    approve.focus();
    await act(async () => {
      fireEvent.click(approve);
    });
    await act(async () => {
      view.rerender(w.view(SPECS));
    });
    expect(said().some((text) => text?.includes("Approved"))).toBe(false);
    expect(document.activeElement?.textContent).toBe("Approve");
  });

  const alerts = () => screen.queryAllByRole("alert").map((el) => el.textContent ?? "");
  const SEND_FAILED = { ok: false, reason: "the host is not reachable" } as const;

  test("a failed Approve or Deny says why on the card and keeps the focus on the button (#4240)", async () => {
    const w = setup(SPECS);
    w.answers.next = SEND_FAILED;
    render(w.view(SPECS));
    const approve = control(column("Needs you"), "Approve Fix login");
    approve.focus();
    await act(async () => {
      fireEvent.click(approve);
    });
    expect(await settleMaybe(() => alerts().length === 1)).toBe(true);
    expect(alerts()).toEqual(["Could not send the answer: the host is not reachable"]);
    expect(document.activeElement?.textContent).toBe("Approve");
    await act(async () => {
      fireEvent.click(control(column("Needs you"), "Deny Fix login"));
    });
    expect(await settleMaybe(() => alerts().length === 1)).toBe(true);
    expect(alerts()).toEqual(["Could not send the answer: the host is not reachable"]);
  });

  test("a held high-risk Approve that fails says why too (#4240)", async () => {
    const specs: Specs = [{ id: "ask", status: "awaiting_permission", agoMs: MIN, risk: "high" }];
    const w = setup(specs);
    w.answers.next = SEND_FAILED;
    render(w.view(specs));
    await act(async () => {
      fireEvent.pointerDown(control(column("Needs you"), "Hold to approve ask"));
    });
    expect(await settleMaybe(() => alerts().length === 1)).toBe(true);
    expect(alerts()).toEqual(["Could not send the answer: the host is not reachable"]);
  });

  test("the failure line goes when the next answer works, and when the request leaves (#4240)", async () => {
    const w = setup(SPECS);
    w.answers.next = SEND_FAILED;
    const view = render(w.view(SPECS));
    await act(async () => {
      fireEvent.click(control(column("Needs you"), "Approve Fix login"));
    });
    expect(await settleMaybe(() => alerts().length === 1)).toBe(true);
    w.answers.next = { ok: true };
    await act(async () => {
      fireEvent.click(control(column("Needs you"), "Deny Fix login"));
    });
    expect(await settleMaybe(() => alerts().length === 0)).toBe(true);
    w.answers.next = SEND_FAILED;
    await act(async () => {
      fireEvent.click(control(column("Needs you"), "Approve Fix login"));
    });
    expect(await settleMaybe(() => alerts().length === 1)).toBe(true);
    await act(async () => {
      view.rerender(w.view(TAKEN));
    });
    expect(alerts()).toEqual([]);
  });

  test("a failed answer reads in Portuguese (#4240)", async () => {
    const w = setup(SPECS, { language: "pt-BR" });
    w.answers.next = SEND_FAILED;
    render(w.view(SPECS));
    await act(async () => {
      fireEvent.click(control(column("Precisa de você"), "Aprovar Fix login"));
    });
    expect(await settleMaybe(() => alerts().length === 1)).toBe(true);
    expect(alerts()).toEqual(["Não foi possível enviar a resposta: the host is not reachable"]);
  });

  for (const language of ["en", "pt-BR"] as const) {
    test(`a long word in the failure reason breaks inside the card (${language}, #5167)`, async () => {
      const w = setup(SPECS, { language });
      w.answers.next = {
        ok: false,
        reason: `/home/ubuntu/${"a-very-long-folder-name/".repeat(6)}`,
      };
      render(w.view(SPECS));
      const approve = control(
        column(language === "en" ? "Needs you" : "Precisa de você"),
        language === "en" ? "Approve Fix login" : "Aprovar Fix login",
      );
      await act(async () => {
        fireEvent.click(approve);
      });
      expect(await settleMaybe(() => alerts().length === 1)).toBe(true);
      const line = screen.queryByRole("alert");
      expect(line).not.toBeNull();
      const wraps = line?.classList.contains("wrap-anywhere") === true;
      expect(wraps).toBe(true);
    });
  }

  test("a card that moved column after the answer still gets the focus back on its title (#2675)", async () => {
    const w = setup(SPECS);
    const view = render(w.view(SPECS));
    const approve = control(column("Needs you"), "Approve Fix login");
    approve.focus();
    await act(async () => {
      fireEvent.click(approve);
    });
    await act(async () => {
      view.rerender(w.view(TAKEN));
    });
    await settle(() => cardsOf("Working").includes("Fix login"));
    expect(document.activeElement?.textContent).toBe("Fix login");
  });

  test("in pt-BR the names and the line are in Portuguese (#2675)", async () => {
    const w = setup(SPECS, { language: "pt-BR" });
    const view = render(w.view(SPECS));
    const needs = within(column("Precisa de você"));
    const approve = needs.queryByRole("button", { name: "Aprovar Fix login" });
    expect(needs.queryByRole("button", { name: "Negar Fix login" })).not.toBeNull();
    await act(async () => {
      fireEvent.click(approve as HTMLElement);
    });
    await act(async () => {
      view.rerender(w.view(TAKEN));
    });
    await settle(() => said().includes("Aprovado: Fix login"));
    expect(said()).toContain("Aprovado: Fix login");
  });

  test("a high-risk request is approved only by holding the button", async () => {
    const specs: Specs = [{ id: "ask", status: "awaiting_permission", agoMs: MIN, risk: "high" }];
    const w = setup(specs);
    render(w.view(specs));
    expect(within(column("Needs you")).queryByRole("button", { name: /^Approve/ })).toBeNull();
    const hold = control(column("Needs you"), "Hold to approve ask");
    await act(async () => {
      fireEvent.click(hold);
    });
    expect(w.responded).toEqual([]);
    await act(async () => {
      fireEvent.pointerDown(hold);
    });
    await settle(() => w.responded.length === 1);
    expect(w.responded[0]).toEqual(["h1", "r-ask", "allow"]);
  });

  test("a card that asks shows what it would run, where, and how risky it is, before Approve", () => {
    const specs: Specs = [
      { id: "ask", status: "awaiting_permission", agoMs: MIN, risk: "high", cwd: "/work/api" },
    ];
    const w = setup(specs);
    render(w.view(specs));
    const text = card("Needs you", "ask").textContent ?? "";
    expect(text).toContain("Bash: npm test");
    expect(text).toContain("/work/api");
    expect(text).toContain("High risk");
  });

  test("the board keeps the time: a turn that ages out of Done moves to Idle without any other change", async () => {
    const w = setup(SPECS);
    render(w.view(SPECS));
    expect(cardsOf("Done")).toEqual(["Tidy up"]);
    w.store.now = () => NOW + 3 * HOUR;
    await settle(() => cardsOf("Done").length === 0);
    expect(cardsOf("Done")).toEqual([]);
  });

  test("the store takes the hold as the proof: a held approval of a high-risk request is not refused", async () => {
    const specs: Specs = [{ id: "ask", status: "awaiting_permission", agoMs: MIN, risk: "high" }];
    const w = setup(specs);
    // The store's own respondTo, the one that refuses an allow that was not held (#245).
    const answers: Array<{ held?: boolean }> = [];
    const done: Array<Promise<unknown>> = [];
    w.store.respondTo = ((
      hostId: string,
      requestId: string,
      decision: "allow" | "deny",
      answer?: { held?: boolean },
    ) => {
      answers.push(answer ?? {});
      const result = AppStore.prototype.respondTo.call(
        w.store,
        hostId,
        requestId,
        decision,
        answer,
      );
      done.push(result);
      return result;
    }) as never;
    render(w.view(specs));
    await act(async () => {
      fireEvent.pointerDown(control(column("Needs you"), "Hold to approve ask"));
    });
    await settle(() => done.length === 1);
    await act(async () => {
      await Promise.all(done);
    });
    expect(answers).toEqual([{ held: true }]);
    const refused = w.store
      .getState()
      .notices.some((notice) => notice.text === w.store.i18n.t("approval.holdRequired"));
    expect(refused).toBe(false);
  });

  test("a question for the person has no Approve: only the session to open", () => {
    const specs: Specs = [
      { id: "q", status: "awaiting_permission", agoMs: MIN, tool: "AskUserQuestion" },
    ];
    const w = setup(specs);
    render(w.view(specs));
    expect(within(column("Needs you")).queryByRole("button", { name: /^Approve/ })).toBeNull();
  });

  test("filters combine and the count says n of m shown", async () => {
    const w = setup(SPECS);
    render(w.view(SPECS));
    expect(has(screen.queryByText("3 of 3 shown"))).toBe(true);
    await act(async () => {
      fireEvent.change(field("searchbox", "Search sessions"), {
        target: { value: "fix" },
      });
    });
    expect(has(screen.queryByText("1 of 3 shown"))).toBe(true);
    expect(cardsOf("Working")).toEqual([]);
    await act(async () => {
      fireEvent.change(labelled("Host"), { target: { value: "beta" } });
    });
    expect(has(screen.queryByText("0 of 3 shown"))).toBe(true);
    expect(has(within(column("Needs you")).queryByText("None"))).toBe(true);
  });

  // Issue #3967: filters that match no card said "None" in every column with no way back.
  test("filters that match no card say so and Clear filters brings every card back", async () => {
    const w = setup(SPECS);
    render(w.view(SPECS));
    expect(has(screen.queryByRole("button", { name: "Clear filters" }))).toBe(false);
    await act(async () => {
      fireEvent.change(field("searchbox", "Search sessions"), { target: { value: "zzz" } });
      fireEvent.change(labelled("Host"), { target: { value: "beta" } });
    });
    expect(has(screen.queryByText("No session matches these filters."))).toBe(true);
    expect(
      has(screen.queryByText("Nothing here yet. Start a session and it shows on this board.")),
    ).toBe(false);
    const clear = screen.queryByRole("button", { name: "Clear filters" });
    expect(has(clear)).toBe(true);
    await act(async () => {
      fireEvent.click(clear as HTMLElement);
    });
    expect(has(screen.queryByText("3 of 3 shown"))).toBe(true);
    expect(has(screen.queryByText("No session matches these filters."))).toBe(false);
    expect((field("searchbox", "Search sessions") as HTMLInputElement).value).toBe("");
    expect((labelled("Host") as HTMLSelectElement).value).toBe("");
  });

  test("Clear filters puts the focus on the search field, since the button is gone", async () => {
    const w = setup(SPECS);
    render(w.view(SPECS));
    await act(async () => {
      fireEvent.change(field("searchbox", "Search sessions"), { target: { value: "zzz" } });
    });
    const clear = screen.queryByRole("button", { name: "Clear filters" });
    expect(has(clear)).toBe(true);
    await act(async () => {
      (clear as HTMLElement).focus();
      fireEvent.click(clear as HTMLElement);
    });
    expect(document.activeElement === field("searchbox", "Search sessions")).toBe(true); // NOSONAR: a boolean keeps a DOM node out of the failure diff
  });

  test("Clear filters keeps the idle switch, which is a view choice", async () => {
    const w = setup(SPECS);
    render(w.view(SPECS));
    await act(async () => {
      fireEvent.click(idleSwitch());
      fireEvent.change(field("searchbox", "Search sessions"), { target: { value: "zzz" } });
    });
    const clear = screen.queryByRole("button", { name: "Clear filters" });
    expect(has(clear)).toBe(true);
    await act(async () => {
      fireEvent.click(clear as HTMLElement);
    });
    expect((idleSwitch() as HTMLInputElement).checked).toBe(true);
  });

  test("filters that match no card say so in Portuguese", async () => {
    const w = setup(SPECS, { language: "pt-BR" });
    render(w.view(SPECS));
    await act(async () => {
      fireEvent.change(field("searchbox", "Buscar sessões"), { target: { value: "zzz" } });
    });
    expect(has(screen.queryByText("Nenhuma sessão atende a estes filtros."))).toBe(true);
    expect(has(screen.queryByRole("button", { name: "Limpar filtros" }))).toBe(true);
  });

  test("the Project and Persona lists narrow the cards too", async () => {
    const w = setup(SPECS);
    render(w.view(SPECS));
    await act(async () => {
      fireEvent.change(labelled("Project"), { target: { value: "web" } });
    });
    expect(has(screen.queryByText("1 of 3 shown"))).toBe(true);
    expect(cardsOf("Working")).toEqual(["Write docs"]);
    await act(async () => {
      fireEvent.change(labelled("Project"), { target: { value: "" } });
      fireEvent.change(labelled("Persona"), { target: { value: "p" } });
    });
    expect(has(screen.queryByText("1 of 3 shown"))).toBe(true);
    expect(cardsOf("Needs you")).toEqual([]);
  });

  test("with hosts but no live session it says so, and with sessions it does not", () => {
    const none: Specs = [];
    const w = setup(none);
    render(w.view(none));
    expect(
      has(screen.queryByText("Nothing here yet. Start a session and it shows on this board.")),
    ).toBe(true);
    cleanup();
    render(w.view(SPECS));
    expect(
      has(screen.queryByText("Nothing here yet. Start a session and it shows on this board.")),
    ).toBe(false);
  });

  test("it reads in Portuguese", () => {
    const w = setup(SPECS, { language: "pt-BR" });
    render(w.view(SPECS));
    expect(columnNames()).toEqual(["Precisa de você", "Trabalhando", "Concluídas"]);
  });

  test("the Done column says what Done is (#4241)", () => {
    const w = setup(SPECS);
    render(w.view(SPECS));
    expect(
      has(
        within(column("Done")).queryByText(
          "A finished turn you did not open, for 2 hours. After that it is Idle.",
        ),
      ),
    ).toBe(true);
    expect(has(within(column("Working")).queryByText(/2 hours/))).toBe(false);
  });

  const IDLE_SPECS: Specs = [
    ...SPECS,
    { id: "old1", name: "Old one", status: "idle", agoMs: 3 * HOUR },
    { id: "old2", name: "Old two", status: "idle", agoMs: 4 * HOUR, unread: true },
  ];

  test("with Idle off the board counts the idle sessions it hides, and the count goes with Show idle (#4241)", async () => {
    const w = setup(IDLE_SPECS);
    render(w.view(IDLE_SPECS));
    expect(has(screen.queryByText("3 idle sessions hidden"))).toBe(true);
    await act(async () => {
      fireEvent.click(idleSwitch());
    });
    expect(has(screen.queryByText(/idle sessions? hidden/))).toBe(false);
  });

  test("one hidden idle session reads in the singular, and none says nothing (#4241)", () => {
    const one: Specs = [
      ...SPECS.slice(0, 3),
      { id: "seen", name: "Old chat", status: "idle", agoMs: MIN },
    ];
    const w = setup(one);
    render(w.view(one));
    expect(has(screen.queryByText("1 idle session hidden"))).toBe(true);
    cleanup();
    const none: Specs = SPECS.slice(0, 3);
    render(setup(none).view(none));
    expect(has(screen.queryByText(/idle sessions? hidden/))).toBe(false);
  });

  test("with only idle sessions hidden it does not say there is nothing yet (#4241)", () => {
    const only: Specs = [{ id: "seen", name: "Old chat", status: "idle", agoMs: HOUR * 3 }];
    const w = setup(only);
    render(w.view(only));
    expect(has(screen.queryByText("1 idle session hidden"))).toBe(true);
    expect(
      has(screen.queryByText("Nothing here yet. Start a session and it shows on this board.")),
    ).toBe(false);
  });

  test("the hidden count and the Done hint read in Portuguese (#4241)", () => {
    const w = setup(IDLE_SPECS, { language: "pt-BR" });
    render(w.view(IDLE_SPECS));
    expect(has(screen.queryByText("3 sessões ociosas ocultas"))).toBe(true);
    expect(
      has(
        within(column("Concluídas")).queryByText(
          "Um turno terminado que você não abriu, por 2 horas. Depois disso vai para Ociosas.",
        ),
      ),
    ).toBe(true);
  });

  test("until a host has answered it says it is loading, then the columns show (#4241)", async () => {
    const w = setup(SPECS, { hosts: "connecting" });
    render(w.view([]));
    expect(columnNames()).toEqual([]);
    expect(has(screen.queryByText("Reaching your hosts…"))).toBe(true);
    cleanup();
    render(setup(SPECS).view(SPECS));
    expect(columnNames()).toHaveLength(3);
    expect(has(screen.queryByText("Reaching your hosts…"))).toBe(false);
  });

  test("before the saved hosts are read it is loading (#4241)", () => {
    const w = setup(SPECS, { hosts: "unloaded" });
    render(w.view([]));
    expect(has(screen.queryByText("Reaching your hosts…"))).toBe(true);
  });

  test("one host offline and another still being reached is still loading (#4241)", () => {
    const w = setup(SPECS, { hosts: "one-offline" });
    render(w.view([]));
    expect(has(screen.queryByText("Reaching your hosts…"))).toBe(true);
  });

  test("a host that answered with no session is a quiet day even while another is still being reached (#4241)", () => {
    const w = setup(SPECS, { hosts: "one-online" });
    render(w.view([]));
    expect(has(screen.queryByText("Reaching your hosts…"))).toBe(false);
    expect(columnNames()).toHaveLength(3);
  });

  test("sessions that Idle hides are known sessions: no loading line while a host is still being reached (#4241)", () => {
    const idleOnly: Specs = [{ id: "seen", name: "Old chat", status: "idle", agoMs: 40 * MIN }];
    const w = setup(idleOnly, { hosts: "connecting" });
    render(w.view(idleOnly));
    expect(has(screen.queryByText("Reaching your hosts…"))).toBe(false);
    expect(has(screen.queryByText("1 idle session hidden"))).toBe(true);
  });

  test("a failed answer does not disarm another answer still in flight (#4240)", async () => {
    const two: Specs = [
      ...SPECS,
      { id: "ask2", name: "Second", status: "awaiting_permission", agoMs: 2 * MIN, request: "x" },
    ];
    const w = setup(two);
    const pending: Array<(answer: { ok: boolean; reason?: string }) => void> = [];
    w.store.respondTo = ((hostId: string, requestId: string, decision: string) => {
      w.responded.push([hostId, requestId, decision]);
      return new Promise((resolve) => void pending.push(resolve));
    }) as never;
    const view = render(w.view(two));
    await act(async () => {
      fireEvent.click(control(column("Needs you"), "Approve Fix login"));
      fireEvent.click(control(column("Needs you"), "Approve Second"));
    });
    await act(async () => {
      pending[0]?.({ ok: false, reason: "the host is not reachable" });
    });
    const second: Specs = two.map((s) =>
      s.id === "ask2" ? { id: "ask2", name: "Second", status: "running", agoMs: 0 } : s,
    );
    await act(async () => {
      pending[1]?.({ ok: true });
      view.rerender(w.view(second));
    });
    expect(await settleMaybe(() => said().includes("Approved Second"))).toBe(true);
  });

  test("the focus is not pulled back to the button when the person has moved it to the page (#4240)", async () => {
    const w = setup(SPECS);
    w.answers.next = SEND_FAILED;
    const view = render(w.view(SPECS));
    const approve = control(column("Needs you"), "Approve Fix login");
    approve.focus();
    await act(async () => {
      fireEvent.click(approve);
    });
    expect(await settleMaybe(() => alerts().length === 1)).toBe(true);
    (document.activeElement as HTMLElement | null)?.blur();
    await act(async () => {
      view.rerender(w.view(SPECS));
    });
    expect(document.activeElement).toBe(document.body);
  });

  test("an answer that failed does not announce, or take the focus, when the request later leaves (#4240)", async () => {
    const w = setup(SPECS);
    w.answers.next = SEND_FAILED;
    const view = render(w.view(SPECS));
    await act(async () => {
      fireEvent.click(control(column("Needs you"), "Approve Fix login"));
    });
    expect(await settleMaybe(() => alerts().length === 1)).toBe(true);
    await act(async () => {
      view.rerender(w.view(TAKEN));
    });
    expect(said().some((text) => text?.includes("Approved"))).toBe(false);
  });

  test("when the browser drops the focus of the button that was disabled while sending, a failed answer puts it back (#4240)", async () => {
    const w = setup(SPECS);
    w.answers.next = SEND_FAILED;
    const send = w.store.respondTo;
    w.store.respondTo = (async (...args: Parameters<typeof send>) => {
      // What Chromium does to a focused button that becomes disabled: the focus falls to the page.
      (document.activeElement as HTMLElement | null)?.blur();
      return send(...args);
    }) as never;
    render(w.view(SPECS));
    const deny = control(column("Needs you"), "Deny Fix login");
    deny.focus();
    await act(async () => {
      fireEvent.click(deny);
    });
    expect(await settleMaybe(() => alerts().length === 1)).toBe(true);
    expect(document.activeElement?.textContent).toBe("Deny");
  });

  test("with every host offline and no session known the board says no host is connected, not a quiet day (#4720)", () => {
    const w = setup(SPECS, { hosts: "all-offline" });
    render(w.view([]));
    expect(has(screen.queryByText(/^No host is connected/))).toBe(true);
    expect(has(screen.queryByText(/^Nothing here yet/))).toBe(false);
  });

  test("a host that answered with no session is still a quiet day while another is offline (#4720)", () => {
    const w = setup(SPECS, { hosts: "alfa-gone" });
    render(w.view([]));
    expect(has(screen.queryByText(/^Nothing here yet/))).toBe(true);
    expect(has(screen.queryByText(/^No host is connected/))).toBe(false);
  });

  test("the no-host state reads in Portuguese (#4720)", () => {
    const w = setup(SPECS, { hosts: "all-offline", language: "pt-BR" });
    render(w.view([]));
    expect(has(screen.queryByText(/^Nenhum host está conectado/))).toBe(true);
    expect(has(screen.queryByText(/Abra Hosts para ver o motivo\.$/))).toBe(true);
    expect(has(screen.queryByText(/^Nada por aqui ainda/))).toBe(false);
  });

  test("a host that drops leaves its cards and a notice that names it and says they are its last state (#4721)", () => {
    const w = setup(SPECS, { hosts: "alfa-gone" });
    render(w.view(SPECS));
    expect(
      has(
        screen.queryByText(
          /^Not connected: alfa\. What shows here is the last state read from each/,
        ),
      ),
    ).toBe(true);
    expect(card("Needs you", "Fix login").isConnected).toBe(true);
  });

  test("two hosts offline are both named, and a board with every host online has no notice (#4721)", () => {
    render(setup(SPECS, { hosts: "all-offline" }).view(SPECS));
    expect(has(screen.queryByText(/^Not connected: alfa, beta\./))).toBe(true);
    cleanup();
    render(setup(SPECS).view(SPECS));
    expect(has(screen.queryByText(/^Not connected: /))).toBe(false);
  });

  test("a host still being reached for the first time, with nothing known from it, is not named (#4721)", () => {
    render(setup(SPECS, { hosts: "one-online" }).view([]));
    expect(has(screen.queryByText(/^Not connected: /))).toBe(false);
  });

  test("a host that refuses this app, or is reconnecting with its cards on show, is named too (#4721)", () => {
    render(setup(SPECS, { hosts: "alfa-refused" }).view(SPECS));
    expect(has(screen.queryByText(/^Not connected: alfa\./))).toBe(true);
    cleanup();
    render(setup(SPECS, { hosts: "alfa-retrying" }).view(SPECS));
    expect(has(screen.queryByText(/^Not connected: alfa\./))).toBe(true);
  });

  test("hosts that refuse or need an update leave no one connected: the board says so and points to Hosts (#4720)", () => {
    render(setup(SPECS, { hosts: "all-refused" }).view([]));
    expect(has(screen.queryByText(/Open Hosts to see why\.$/))).toBe(true);
  });

  test("the offline notice reads in Portuguese (#4721)", () => {
    render(setup(SPECS, { hosts: "alfa-gone", language: "pt-BR" }).view(SPECS));
    expect(
      has(
        screen.queryByText(
          /^Sem conexão: alfa\. O que aparece aqui é o último estado lido de cada um/,
        ),
      ),
    ).toBe(true);
  });

  test("the loading state reads in Portuguese (#4241)", () => {
    const loading = setup(SPECS, { hosts: "connecting", language: "pt-BR" });
    render(loading.view([]));
    expect(has(screen.queryByText("Conectando aos seus hosts…"))).toBe(true);
  });
});

describe("activity-ui: cards move with a view transition when the browser has one", () => {
  const fake = () => {
    const calls: number[] = [];
    (document as unknown as { startViewTransition: unknown }).startViewTransition = (
      update: () => void,
    ) => {
      calls.push(1);
      update();
      return { finished: Promise.resolve() };
    };
    return calls;
  };
  const quiet = (reduce: boolean) => {
    (window as unknown as { matchMedia: unknown }).matchMedia = (query: string) => ({
      matches: reduce && query.includes("prefers-reduced-motion"),
      addEventListener() {},
      removeEventListener() {},
    });
  };
  const realMatchMedia = window.matchMedia;
  afterEach(() => {
    delete (document as unknown as { startViewTransition?: unknown }).startViewTransition;
    window.matchMedia = realMatchMedia;
  });

  test("a card that changes column starts one; the first draw and the same state do not", async () => {
    quiet(false);
    const calls = fake();
    const before: Specs = [{ id: "a", status: "running", agoMs: MIN }];
    const after: Specs = [{ id: "a", status: "awaiting_permission", agoMs: MIN }];
    const w = setup(before);
    const view = render(w.view(before));
    expect(calls).toHaveLength(0);
    view.rerender(w.view(before));
    expect(calls).toHaveLength(0);
    view.rerender(w.view(after));
    await settle(() => within(column("Needs you")).queryByLabelText("a") !== null);
    expect(calls).toHaveLength(1);
  });

  test("with reduced motion the card just moves", async () => {
    quiet(true);
    const calls = fake();
    const before: Specs = [{ id: "a", status: "running", agoMs: MIN }];
    const after: Specs = [{ id: "a", status: "awaiting_permission", agoMs: MIN }];
    const w = setup(before);
    const view = render(w.view(before));
    view.rerender(w.view(after));
    await settle(() => within(column("Needs you")).queryByLabelText("a") !== null);
    expect(calls).toHaveLength(0);
  });
});

describe("activity-ui: the screen is reachable (issue #151)", () => {
  test("it is a route with the shortcut g a", () => {
    expect(ROUTE_NAMES.has("activity")).toBe(true);
    expect(shortcutOf("go-activity" as never)?.keys).toEqual(["g", "a"]);
  });

  test("its breadcrumb names it", () => {
    const store = new AppStore(memoryPlatform(false, "en").platform, { baseDelayMs: 600_000 });
    store.i18n.start();
    seedHosts(store, [{ id: "ha", name: "alfa" }]);
    expect(
      breadcrumb({ name: "activity" } as never, store.getState(), store.i18n.t).at(-1)?.label,
    ).toBe("Activity");
  });

  test("the sidebar's Observability group has an Activity item that opens it", async () => {
    const store = new AppStore(memoryPlatform(false, "en").platform, { baseDelayMs: 600_000 });
    store.i18n.start();
    const went: unknown[] = [];
    const state = activityState([{ id: "a", status: "running", agoMs: HOUR }], store.getState());
    render(
      <Sidebar
        store={store}
        state={state}
        collapsed={false}
        t={store.i18n.t}
        go={(route) => void went.push(route)}
        onOpenProjectScreen={() => {}}
        onNewSession={() => {}}
        onRemoveHost={() => {}}
        onRenameHost={() => null}
        onOpenSearch={() => {}}
        onNewTab={() => {}}
        onToggleTheme={() => {}}
      />,
    );
    await act(async () => {
      fireEvent.click(control(document.body, "Activity"));
    });
    expect(went).toEqual([{ name: "activity" }]);
  });
});

/** The board's controls say what the board shows, and the focus stays on a card that moves (#4508, #4509). */
describe("activity-ui: a filter whose value left the sessions, and a card that moves under the focus", () => {
  const withoutPersona: Specs = SPECS.map((spec) => {
    const { persona: _persona, ...rest } = spec;
    return rest;
  });

  test("a persona that no live session has any more is dropped from the filter, not kept hidden", async () => {
    const w = setup(SPECS);
    render(w.view(SPECS));
    await act(async () => {
      fireEvent.change(labelled("Persona"), { target: { value: "p" } });
    });
    expect(has(screen.queryByText("1 of 3 shown"))).toBe(true);
    await act(async () => {
      feed(w.store, withoutPersona);
    });
    const counted = has(screen.queryByText("3 of 3 shown"));
    const saysNoMatch = has(screen.queryByText("No session matches these filters."));
    expect({ counted, saysNoMatch }).toEqual({ counted: true, saysNoMatch: false });
  });

  test("a persona that comes back brings its filter back", async () => {
    const w = setup(SPECS);
    render(w.view(SPECS));
    await act(async () => {
      fireEvent.change(labelled("Persona"), { target: { value: "p" } });
    });
    await act(async () => {
      feed(w.store, withoutPersona);
    });
    await act(async () => {
      feed(w.store, SPECS);
    });
    const counted = has(screen.queryByText("1 of 3 shown"));
    const picked = (labelled("Persona") as HTMLSelectElement).value;
    expect({ counted, picked }).toEqual({ counted: true, picked: "p" });
  });

  test("a project that no live session has any more is dropped from the filter too", async () => {
    const w = setup(SPECS);
    render(w.view(SPECS));
    await act(async () => {
      fireEvent.change(labelled("Project"), { target: { value: "web" } });
    });
    expect(has(screen.queryByText("1 of 3 shown"))).toBe(true);
    const elsewhere: Specs = SPECS.map((spec) => ({ ...spec, cwd: "/work/api" }));
    await act(async () => {
      feed(w.store, elsewhere);
    });
    const picked = (labelled("Project") as HTMLSelectElement).value;
    const counted = has(screen.queryByText("3 of 3 shown"));
    expect({ picked, counted }).toEqual({ picked: "", counted: true });
  });

  test("a card that changes column keeps the keyboard focus on its title", async () => {
    const w = setup(SPECS);
    render(w.view(SPECS));
    const title = within(card("Working", "Write docs")).queryByRole("button", {
      name: "Write docs",
    });
    expect(has(title)).toBe(true);
    (title as HTMLElement).focus();
    expect((document.activeElement as HTMLElement | null)?.textContent).toBe("Write docs");
    const finished: Specs = SPECS.map((spec) =>
      spec.id === "run" ? { ...spec, status: "idle", unread: true } : spec,
    );
    await act(async () => {
      feed(w.store, finished);
    });
    expect(cardsOf("Done")).toContain("Write docs");
    const focused = document.activeElement as HTMLElement | null;
    const onTitle = focused?.tagName === "BUTTON" && focused.textContent === "Write docs";
    const onBody = focused === document.body;
    expect({ onTitle, onBody }).toEqual({ onTitle: true, onBody: false });
  });

  test("a person who moved the focus off the title is not pulled back when the card moves", async () => {
    const w = setup(SPECS);
    render(w.view(SPECS));
    const title = within(card("Working", "Write docs")).queryByRole("button", {
      name: "Write docs",
    });
    expect(has(title)).toBe(true);
    (title as HTMLElement).focus();
    // A separate turn of the event loop, as when the person clicks away.
    await act(async () => {
      (title as HTMLElement).blur();
    });
    const finished: Specs = SPECS.map((spec) =>
      spec.id === "run" ? { ...spec, status: "idle", unread: true } : spec,
    );
    await act(async () => {
      feed(w.store, finished);
    });
    expect(cardsOf("Done")).toContain("Write docs");
    expect(document.activeElement === document.body).toBe(true);
  });
});
