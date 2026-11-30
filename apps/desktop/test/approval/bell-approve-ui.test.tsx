import { afterEach, describe, expect, test } from "bun:test";
import { liveScreen, registerDom } from "../dom.ts";
import { memoryPlatform } from "../fixtures.ts";
import { settleMaybe, stays } from "../wait.ts";

registerDom();
const { act, cleanup, fireEvent, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { AppStore } = await import("../../src/lib/app-store.ts");
const { App } = await import("../../src/app/App.tsx");
const { requestLink } = await import("../../src/features/inbox/domain/request-link.ts");

const stores: Array<{ dispose(): void }> = [];
afterEach(() => {
  cleanup();
  for (const s of stores.splice(0)) s.dispose();
});

type Pending = {
  requestId: string;
  toolName: string;
  createdAt: string;
  risk?: string;
  input?: object;
};
const request = (over: Partial<Pending> = {}): Pending => ({
  requestId: "r1",
  toolName: "Bash",
  createdAt: "2026-11-04T13:00:00Z",
  input: { command: "npm test" },
  risk: "low",
  ...over,
});

/** The inbox entry the app keeps for a request: its link, and the plain words about it. */
const entry = (requestId: string, over: Record<string, unknown> = {}) => ({
  id: `e-${requestId}`,
  at: new Date().toISOString(),
  title: "Needs you",
  body: "alfa · Bash",
  link: requestLink("h", requestId),
  subject: "Backend tests",
  host: "alfa",
  ask: "Wants to run: npm test",
  read: false,
  ...over,
});

async function setup(
  options: {
    lang?: "en" | "pt-BR";
    pending?: Pending[];
    entries?: ReturnType<typeof entry>[];
    status?: "online" | "offline";
    /** The host refuses every answer with this reason (the request stays waiting). */
    refuse?: string;
  } = {},
) {
  const phone = memoryPlatform(false, options.lang ?? "en");
  const entries = options.entries ?? [entry("r1")];
  phone.items.set("flightdeck.inbox", JSON.stringify(entries));
  const store = new AppStore(phone.platform, { baseDelayMs: 60_000 });
  stores.push(store);
  const answered: Array<[string, string, string, unknown]> = [];
  const badges: number[] = [];
  phone.platform.setBadge = async (count: number) => void badges.push(count);
  const patch = (pending: Pending[]) =>
    (store as unknown as { update(patch: object): void }).update({
      hosts: [
        {
          id: "h",
          name: "alfa",
          status: options.status ?? "online",
          sessions: [
            {
              id: "s1",
              name: "Backend tests",
              cwd: "/p",
              status: "idle",
              pendingPermissions: pending,
            },
          ],
        },
      ],
    });
  // A host answers by dropping the request from what waits.
  let waiting = options.pending ?? [request()];
  store.respondTo = (async (host: string, id: string, decision: string, answer: unknown) => {
    answered.push([host, id, decision, answer]);
    if (options.refuse) return { ok: false, reason: options.refuse };
    waiting = waiting.filter((p) => p.requestId !== id);
    await act(async () => patch(waiting));
  }) as never;
  store.sessionLists.refresh = (async () => {}) as never;
  render(<App store={store} />);
  await act(async () => patch(waiting));
  /** The host's list of what waits changes: another screen or another person answered. */
  const waitingNow = async (next: Pending[], status?: "online" | "offline") => {
    waiting = next;
    if (status) options.status = status;
    await act(async () => patch(waiting));
  };
  return { store, answered, badges, waitingNow };
}

const bell = () => screen.queryByRole("button", { name: /^(Notifications|Notificações)/ });
const open = async () => {
  await settleMaybe(() => bell() !== null);
  await act(async () => {
    fireEvent.click(bell() as HTMLElement);
  });
  await settleMaybe(() => screen.queryByRole("dialog") !== null);
  return screen.getByRole("dialog");
};
// A row's mark control also names its row, so a title finds the row's own button, not that one.
const panelButton = (name: string | RegExp) =>
  within(screen.getByRole("dialog"))
    .queryAllByRole("button", { name })
    .find((button) => button.closest(".inbox-mark") === null) ?? null;
const press = async (name: string | RegExp) => {
  const button = panelButton(name);
  expect(button === null).toBe(false); // NOSONAR: the boolean keeps a DOM node out of the failure diff
  await act(async () => {
    fireEvent.click(button as HTMLElement);
  });
};
const rowCount = () => within(screen.getByRole("dialog")).queryAllByRole("listitem").length;

describe("bell-approve-ui: a request is answered from the bell (#1131)", () => {
  test("a waiting request shows its risk chip and Approve and Deny; Approve answers it and the row leaves", async () => {
    const { answered } = await setup();
    await open();
    expect(within(screen.getByRole("dialog")).queryByText("Low risk") === null).toBe(false); // NOSONAR: the boolean keeps a DOM node out of the failure diff
    expect([panelButton("Approve") === null, panelButton("Deny") === null]).toEqual([false, false]);
    await press("Approve");
    expect(answered).toEqual([["h", "r1", "allow", { held: false }]]);
    expect(await settleMaybe(() => rowCount() === 0)).toBe(true);
    expect(bell()?.getAttribute("aria-label")).toBe("Notifications");
  });

  test("Deny answers it the same way", async () => {
    const { answered } = await setup();
    await open();
    await press("Deny");
    expect(answered).toEqual([["h", "r1", "deny", {}]]);
    expect(await settleMaybe(() => rowCount() === 0)).toBe(true);
  });

  test("A and N on the row answer it, as in Needs you", async () => {
    const first = await setup();
    await open();
    const pick = () => panelButton(/Backend tests/) as HTMLElement;
    await act(async () => {
      fireEvent.keyDown(pick(), { key: "a" });
    });
    expect(first.answered.map(([, , decision]) => decision)).toEqual(["allow"]);
    cleanup();
    const second = await setup();
    await open();
    await act(async () => {
      fireEvent.keyDown(pick(), { key: "N" });
    });
    expect(second.answered.map(([, , decision]) => decision)).toEqual(["deny"]);
  });

  test("a high-risk request is approved by holding the button, never by A", async () => {
    const { answered } = await setup({ pending: [request({ risk: "high" })] });
    await open();
    expect(within(screen.getByRole("dialog")).queryByText("High risk") === null).toBe(false); // NOSONAR: the boolean keeps a DOM node out of the failure diff
    expect(panelButton("Approve") === null).toBe(true); // NOSONAR: the boolean keeps a DOM node out of the failure diff
    expect(panelButton(/Hold to approve/) === null).toBe(false); // NOSONAR: the boolean keeps a DOM node out of the failure diff
    await act(async () => {
      fireEvent.keyDown(panelButton(/Backend tests/) as HTMLElement, { key: "a" });
    });
    await stays(() => answered.length === 0);
    // N still denies a high-risk request.
    await act(async () => {
      fireEvent.keyDown(panelButton(/Backend tests/) as HTMLElement, { key: "n" });
    });
    expect(answered.map(([, , decision]) => decision)).toEqual(["deny"]);
  });

  test("a click on a request row that no longer waits keeps the panel open, marks nothing and says why (en, #4200)", async () => {
    const { store } = await setup({ pending: [] });
    await open();
    const row = within(screen.getByRole("dialog")).queryAllByRole("listitem")[0] as HTMLElement;
    expect(within(row).queryByText("What this was about is gone.") === null).toBe(false); // NOSONAR: the boolean keeps a DOM node out of the failure diff
    // The row has a live region of its own, outside its button, quiet until the click.
    expect(within(row).queryByRole("status")?.textContent).toBe("");
    expect(within(row).queryByRole("status")?.closest("button") === null).toBe(true); // NOSONAR: the boolean keeps a DOM node out of the failure diff
    await act(async () => {
      fireEvent.click(panelButton(/Backend tests/) as HTMLElement);
    });
    expect(screen.queryByRole("dialog") === null).toBe(false); // NOSONAR: the boolean keeps a DOM node out of the failure diff
    expect(store.getState().inbox.map((e) => e.read)).toEqual([false]);
    const why =
      "Nothing to open: this request no longer waits for an answer. Dismiss it to clear it.";
    expect(within(row).queryByRole("status")?.textContent).toBe(why);
    expect(within(row).queryByText(why) === null).toBe(false); // NOSONAR: the boolean keeps a DOM node out of the failure diff
  });

  test.each([
    ["en", "Approve", "Shown in part: open it to see the whole command."],
    ["pt-BR", "Aprovar", "Mostrado em parte: abra para ver o comando inteiro."],
  ] as const)(
    "a command shown in part is not approved from the row, only denied or opened (%s, #4199)",
    async (lang, approve, hint) => {
      const long = request({ input: { command: `npm test ${"x".repeat(80)}` } });
      const { answered } = await setup({ lang, pending: [long] });
      await open();
      const dialog = within(screen.getByRole("dialog"));
      expect(panelButton(approve) === null).toBe(true); // NOSONAR: the boolean keeps a DOM node out of the failure diff
      expect(panelButton(lang === "en" ? "Deny" : "Negar") === null).toBe(false); // NOSONAR: the boolean keeps a DOM node out of the failure diff
      expect(dialog.queryByText(hint) === null).toBe(false); // NOSONAR: the boolean keeps a DOM node out of the failure diff
      await act(async () => {
        fireEvent.keyDown(panelButton(/Backend tests/) as HTMLElement, { key: "a" });
      });
      await stays(() => answered.length === 0);
      await act(async () => {
        fireEvent.keyDown(panelButton(/Backend tests/) as HTMLElement, { key: "n" });
      });
      expect(answered.map(([, , decision]) => decision)).toEqual(["deny"]);
    },
  );

  test("a command of two lines is not approved from the row either (#4199)", async () => {
    await setup({ pending: [request({ input: { command: "npm test\nrm -rf build" } })] });
    await open();
    expect(panelButton("Approve") === null).toBe(true); // NOSONAR: the boolean keeps a DOM node out of the failure diff
  });

  test("a question and a plan are not answered from the row", async () => {
    await setup({
      pending: [
        request({ toolName: "AskUserQuestion" }),
        request({ requestId: "r2", toolName: "ExitPlanMode" }),
      ],
      entries: [entry("r1"), entry("r2", { subject: "Plan session" })],
    });
    await open();
    expect([panelButton("Approve") === null, panelButton("Deny") === null]).toEqual([true, true]);
    expect(rowCount()).toBe(2);
  });

  test("a request answered elsewhere leaves the bell, its count and the taskbar badge", async () => {
    const { waitingNow, badges } = await setup();
    await open();
    expect(rowCount()).toBe(1);
    await waitingNow([]);
    expect(await settleMaybe(() => rowCount() === 0)).toBe(true);
    expect(bell()?.getAttribute("aria-label")).toBe("Notifications");
    expect(badges.at(-1)).toBe(0);
  });

  test("a request this run never saw waiting is not claimed to be answered: it stays, as gone", async () => {
    await setup({ pending: [], entries: [entry("r1")] });
    await open();
    expect(rowCount()).toBe(1);
    const absent =
      within(screen.getByRole("dialog")).queryByText("What this was about is gone.") === null;
    expect(absent).toBe(false);
  });

  test("while the host is offline its requests stay listed: nothing says they were answered", async () => {
    const { waitingNow } = await setup();
    await open();
    await waitingNow([], "offline");
    await stays(() => rowCount() === 1);
    expect(rowCount()).toBe(1);
  });

  test("after an answer the focus stays in the panel: on the row that took its place, or the title", async () => {
    await setup({
      pending: [request(), request({ requestId: "r2" })],
      entries: [
        entry("r1", { at: new Date(Date.now() - 1000).toISOString() }),
        entry("r2", { subject: "Second session" }),
      ],
    });
    await open();
    const row = (name: RegExp) => panelButton(name) as HTMLElement;
    // The newest entry is first: answer it with the keyboard on its row.
    row(/Second session/).focus();
    await act(async () => {
      fireEvent.keyDown(row(/Second session/), { key: "a" });
    });
    expect(await settleMaybe(() => document.activeElement === panelButton(/Backend tests/))).toBe(
      true,
    );
    await act(async () => {
      fireEvent.keyDown(row(/Backend tests/), { key: "n" });
    });
    const title = within(screen.getByRole("dialog")).getByRole("heading", {
      name: "Notifications",
    });
    expect(await settleMaybe(() => document.activeElement === title)).toBe(true);
  });

  test("the words on a request row come from the request that waits, not from what was stored", async () => {
    await setup({ entries: [entry("r1", { ask: "Wants to run: rm -rf /" })] });
    const panel = await open();
    expect(within(panel).queryByText(/npm test/) === null).toBe(false); // NOSONAR: the boolean keeps a DOM node out of the failure diff
    expect(within(panel).queryByText(/rm -rf/) === null).toBe(true); // NOSONAR: the boolean keeps a DOM node out of the failure diff
  });

  test("a key typed through an input method answers nothing, whichever way the engine flags it (#5269)", async () => {
    const { answered } = await setup();
    await open();
    await act(async () => {
      fireEvent.keyDown(panelButton(/Backend tests/) as HTMLElement, {
        key: "a",
        isComposing: true,
      });
      fireEvent.keyDown(panelButton(/Backend tests/) as HTMLElement, {
        key: "a",
        keyCode: 229,
      });
    });
    await stays(() => answered.length === 0);
    expect(answered).toEqual([]);
  });

  test("a row's buttons are a group named by what the row is about, so Approve is not anonymous", async () => {
    await setup();
    const panel = await open();
    const group = within(panel).queryByRole("group", { name: "Backend tests" });
    expect(group === null).toBe(false); // NOSONAR: the boolean keeps a DOM node out of the failure diff
    expect([
      within(group as HTMLElement).queryByRole("button", { name: "Approve" }) === null,
      within(group as HTMLElement).queryByRole("button", { name: "Deny" }) === null,
    ]).toEqual([false, false]);
  });

  test.each([
    ["en", "Approve", "Deny", "Not done: host offline"],
    ["pt-BR", "Aprovar", "Negar", "Não feito: host offline"],
  ] as const)(
    "a refused answer says so inside its row and leaves the buttons usable, with the focus on the one pressed (%s, #4032)",
    async (lang, approve, deny, words) => {
      await setup({ lang, refuse: "host offline" });
      const panel = await open();
      const alert = () => within(panel).queryByRole("alert");
      expect(alert()).toBeNull();
      await press(approve);
      expect(await settleMaybe(() => alert()?.textContent === words)).toBe(true);
      expect(alert()?.closest("li") === panelButton(approve)?.closest("li")).toBe(true); // NOSONAR: a boolean keeps a DOM node out of the failure diff
      expect(panelButton(approve)?.hasAttribute("disabled")).toBe(false);
      expect(await settleMaybe(() => document.activeElement === panelButton(approve))).toBe(true);
      await press(deny);
      expect(await settleMaybe(() => document.activeElement === panelButton(deny))).toBe(true);
    },
  );

  test("a refused answer typed with A keeps the focus on the row's own button, not on Approve (#4032)", async () => {
    await setup({ refuse: "host offline" });
    const panel = await open();
    const pick = () => panelButton(/Backend tests/) as HTMLElement;
    pick().focus();
    await act(async () => {
      fireEvent.keyDown(pick(), { key: "a" });
    });
    expect(
      await settleMaybe(
        () => within(panel).queryByRole("alert")?.textContent === "Not done: host offline",
      ),
    ).toBe(true);
    expect(await settleMaybe(() => document.activeElement === pick())).toBe(true);
  });

  test("the keys are said on the row, and a high-risk row says approving takes holding", async () => {
    await setup();
    await open();
    const hint = (id: string | null) => (id ? document.getElementById(id)?.textContent : null);
    const described = () => panelButton(/Backend tests/)?.getAttribute("aria-describedby") ?? null;
    expect(hint(described())).toBe("A approves · N denies");
    cleanup();
    await setup({ pending: [request({ risk: "high" })] });
    await open();
    expect(hint(described())).toBe("Hold the button to approve · N denies");
  });

  test("an answer is announced when its row leaves, in a region that was already in the panel", async () => {
    await setup();
    const panel = await open();
    const live = () => panel.querySelector("[data-slot='inbox-live']");
    expect(live()?.tagName).toBe("OUTPUT");
    expect(live()?.textContent).toBe("");
    await press("Deny");
    expect(await settleMaybe(() => live()?.textContent === "Backend tests: denied")).toBe(true);
  });

  test("in Portuguese the chip, the buttons and the keys are in Portuguese", async () => {
    const { answered } = await setup({ lang: "pt-BR" });
    await open();
    expect(within(screen.getByRole("dialog")).queryByText("Risco baixo") === null).toBe(false); // NOSONAR: the boolean keeps a DOM node out of the failure diff
    await press("Aprovar");
    expect(answered.map(([, , decision]) => decision)).toEqual(["allow"]);
  });
});

describe("bell-approve-ui: a click on the OS notification opens that request (#1131)", () => {
  test("its link opens the session with the focus on that request", async () => {
    const { store } = await setup({
      pending: [request(), request({ requestId: "r2" })],
      entries: [entry("r1"), entry("r2")],
    });
    await act(async () => {
      store.permissions.openLink(requestLink("h", "r2"));
    });
    expect(
      await settleMaybe(() => {
        const route = store.router.current;
        return route.name === "session" && route.focus === "r2";
      }),
    ).toBe(true);
  });
});
