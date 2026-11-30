import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { registerDom } from "../dom.ts";
import { daemon as makeDaemon, memoryPlatform, TOKEN, waitFor } from "../fixtures.ts";

registerDom();
const { act, cleanup, fireEvent, render, screen, within } = await import("@testing-library/react");
const { AppStore, sessionKey } = await import("../../src/lib/app-store.ts");
const { hubRows } = await import("../../src/features/sessions/domain/hub.ts");
const { useStoreState } = await import("../../src/lib/use-store.ts");
const { SessionTiles } = await import("../../src/features/projects/session-tiles.tsx");
const { TContext } = await import("../../src/i18n/context.tsx");
const { useWindowKeys } = await import("../../src/app/window-keys.ts");

setDefaultTimeout(30_000);
const cleanups: Array<() => unknown> = [];
afterEach(async () => {
  cleanup();
  for (const fn of cleanups.splice(0).reverse()) await fn();
});

/** The tiles on the app's live state, as the project page has them. */
function Live(props: {
  store: InstanceType<typeof AppStore>;
  hostId: string;
  projectKey: string;
  onOpen(row: { sessionId: string | null }): void;
}) {
  const state = useStoreState(props.store);
  // The app's language, as App provides it to every screen.
  return (
    <TContext.Provider value={props.store.i18n.t}>
      <SessionTiles
        store={props.store}
        state={state}
        hostId={props.hostId}
        projectKey={props.projectKey}
        onOpen={props.onOpen as never}
      />
    </TContext.Provider>
  );
}

const noHelp = () => undefined;

/** The window's own keys (Alt+←/→ walk the history), mounted beside the tiles as App mounts them. */
function WindowKeys(props: { store: InstanceType<typeof AppStore> }) {
  useWindowKeys(props.store, noHelp);
  return null;
}

/** A host with `names.length` sessions of one folder, the first one asking for a permission. */
async function setup(names: string[]) {
  const d = makeDaemon(cleanups);
  const server = d.listen();
  const mem = memoryPlatform(false, "en");
  const store = new AppStore(mem.platform, { baseDelayMs: 10, maxDelayMs: 20 });
  cleanups.push(() => store.dispose());
  store.i18n.start();
  const hostId = await store.roster.add({ name: "pc", url: server.url, token: TOKEN });
  await waitFor(() => store.getState().hosts.find((h) => h.id === hostId)?.status === "online");
  const ids: string[] = [];
  for (const [at, name] of names.entries()) {
    const id = (await store.commands.create(hostId, {
      cwd: d.project,
      prompt: at === 0 ? "[tool]" : `oi ${name}`,
      name,
    })) as string;
    ids.push(id);
    await waitFor(() => store.getState().sessions[sessionKey(hostId, id)]?.status !== undefined);
  }
  store.subscriptions.select(hostId, null);
  await store.sessionLists.refresh();
  const projectKey = hubRows(store.getState())[0]?.projectKey as string;
  const opened: string[] = [];
  render(
    <Live
      store={store}
      hostId={hostId}
      projectKey={projectKey}
      onOpen={(row) => void opened.push(row.sessionId as string)}
    />,
  );
  return { store, hostId, ids, opened, d };
}

const tiles = () =>
  Array.from(document.querySelectorAll<HTMLElement>("[data-slot='session-tile']"));

/**
 * The session that needs you sorts first only once its request has reached the screen, so the
 * first tile is the quiet one until then: a test that grabs `tiles()[0]` too early holds the wrong tile.
 */
async function needsYouFirst() {
  await waitFor(() => tiles().length === 2 && tiles()[0]?.getAttribute("aria-label") === "pede");
}

describe("lado-a-lado-ui: the tiles of a project", () => {
  test("a section names them, and each session of the project is a tile with its status and last lines", async () => {
    await setup(["um", "dois", "tres"]);
    expect(screen.getByRole("heading", { name: "Sessions side by side" })).toBeTruthy();
    await waitFor(() => tiles().length === 3, "three tiles");
    const names = tiles().map((t) => t.getAttribute("aria-label"));
    expect(names.sort()).toEqual(["dois", "tres", "um"]);
    const dois = screen.getByRole("region", { name: "dois" });
    await waitFor(() =>
      (within(dois).queryByLabelText("Last lines")?.textContent ?? "").includes("Echo: oi dois"),
    );
    expect(within(dois).getByText("idle")).toBeTruthy();
  });

  test("the layout is a row of icons, Auto to start, each with a name and, on focus, a tooltip, and the choice is kept", async () => {
    const { store } = await setup(["a", "b", "c", "d", "e"]);
    const group = screen.getByRole("group", { name: "Layout" });
    const radios = within(group).getAllByRole("radio");
    expect(radios.map((r) => r.getAttribute("aria-label"))).toEqual([
      "2 side by side",
      "3 columns",
      "2×2 grid",
      "2×3 grid",
      "Auto",
    ]);
    expect(radios.map((r) => r.closest("label")?.getAttribute("title") ?? null)).toEqual([
      null,
      null,
      null,
      null,
      null,
    ]);
    await waitFor(() => tiles().length === 5, "all five tiles in Auto");
    expect((within(group).getByRole("radio", { name: "Auto" }) as HTMLInputElement).checked).toBe(
      true,
    );
    expect(screen.queryByText(/not shown/)).toBeNull();
    await act(async () => {
      fireEvent.click(within(group).getByRole("radio", { name: "2 side by side" }));
    });
    expect(tiles()).toHaveLength(2);
    expect(screen.getByText("+3 not shown")).toBeTruthy();
    expect(store.viewPrefs.tileLayout()).toBe("2");
    await act(async () => {
      fireEvent.click(within(group).getByRole("radio", { name: "2×3 grid" }));
    });
    expect(tiles()).toHaveLength(5);
    expect(screen.queryByText(/not shown/)).toBeNull();
  });

  test("the session that needs you comes first, shows its request, and Approve answers it (issue #182: the same verb as everywhere)", async () => {
    const { store, hostId, ids } = await setup(["pede", "quieta"]);
    await needsYouFirst();
    const tile = tiles()[0] as HTMLElement;
    const ask = await waitFor(
      () => within(tile).queryByRole("group", { name: "Request" }),
      "request",
    );
    expect(ask?.textContent).toContain("Write");
    // Issue #245 (M5): what it would do is in sight, not just the tool's name.
    expect(ask?.textContent).toContain("fake.txt");
    const approve = within(tile).queryByRole("button", { name: "Approve" });
    expect(approve).not.toBeNull();
    await act(async () => {
      fireEvent.click(approve as HTMLElement);
    });
    await waitFor(
      () => within(tile).queryByRole("group", { name: "Request" }) === null,
      "answered",
    );
    expect(store.getState().sessions[sessionKey(hostId, ids[0] as string)]?.pending).toEqual([]);
  });

  // Issue #244 (M4): the tile must pass the request's risk on; without it a high-risk request is
  // approved there with one click.
  test("a high-risk request on a tile is approved only by holding: no Approve, and a click answers nothing", async () => {
    const { store, hostId, ids } = await setup(["pede", "quieta"]);
    await needsYouFirst();
    const tile = tiles()[0] as HTMLElement;
    await waitFor(() => within(tile).queryByRole("group", { name: "Request" }), "request");
    const key = sessionKey(hostId, ids[0] as string);
    await act(async () => {
      const state = store.getState();
      const session = state.sessions[key];
      if (!session) return;
      (store as unknown as { update(patch: object): void }).update({
        sessions: {
          ...state.sessions,
          [key]: {
            ...session,
            items: session.items.map((item) =>
              item.kind === "permission"
                ? { ...item, risk: "high", riskReason: "Writes outside the project" }
                : item,
            ),
          },
        },
      });
    });
    // Issue #245 (M5): the tile holds over what it shows: the reason of the risk is there.
    expect(tile.textContent).toContain("Writes outside the project");
    expect(within(tile).queryByRole("button", { name: "Approve" })).toBeNull();
    const hold = within(tile).queryByRole("button", { name: "Hold to approve" });
    expect(hold).not.toBeNull();
    await act(async () => {
      fireEvent.click(hold as HTMLElement);
    });
    expect(store.getState().sessions[key]?.pending.length).toBe(1);
  });

  /** Turns the first tile's request into another tool, as the daemon would have sent it. */
  async function asTool(
    store: InstanceType<typeof AppStore>,
    key: string,
    toolName: string,
    input: Record<string, unknown>,
  ) {
    await act(async () => {
      const state = store.getState();
      const session = state.sessions[key];
      if (!session) return;
      (store as unknown as { update(patch: object): void }).update({
        sessions: {
          ...state.sessions,
          [key]: {
            ...session,
            items: session.items.map((item) =>
              item.kind === "permission" ? { ...item, toolName, input } : item,
            ),
          },
        },
      });
    });
  }

  // Issue #245 (M5): a question or a plan cannot be answered on a tile, which shows neither.
  test("a question or a plan on a tile only offers to open the session: no Approve, no Deny", async () => {
    const { store, hostId, ids, opened } = await setup(["pede", "quieta"]);
    await needsYouFirst();
    const tile = tiles()[0] as HTMLElement;
    await waitFor(() => within(tile).queryByRole("group", { name: "Request" }), "request");
    const key = sessionKey(hostId, ids[0] as string);
    for (const [tool, input] of [
      ["AskUserQuestion", { questions: [{ question: "Which?", header: "", options: [] }] }],
      ["ExitPlanMode", { plan: "1. do it" }],
    ] as const) {
      await asTool(store, key, tool, input);
      const request = within(tile).queryByRole("group", { name: "Request" }) as HTMLElement;
      // Booleans, not elements: a failed toEqual on a DOM node prints the whole tree.
      const has = (name: string) => within(request).queryByRole("button", { name }) !== null;
      expect([tool, has("Approve"), has("Hold to approve"), has("Deny")]).toEqual([
        tool,
        false,
        false,
        false,
      ]);
      expect([tool, has("Open to answer")]).toEqual([tool, true]);
    }
    await act(async () => {
      fireEvent.click(within(tile).getByRole("button", { name: "Open to answer" }));
    });
    expect(opened).toEqual([ids[0] as string]);
    expect(store.getState().sessions[key]?.pending.length).toBe(1);
  });

  // Issue #245 (L5): an answer on its way keeps both buttons off, so no second answer is sent.
  test("while an answer is on its way, Approve and Deny of the tile are off", async () => {
    const { store } = await setup(["pede", "quieta"]);
    await needsYouFirst();
    const tile = tiles()[0] as HTMLElement;
    await waitFor(() => within(tile).queryByRole("group", { name: "Request" }), "request");
    const sent: string[] = [];
    (store as unknown as { respondTo(...args: unknown[]): Promise<void> }).respondTo = (
      ...args: unknown[]
    ) => {
      sent.push(String(args[2]));
      return new Promise<void>(() => {});
    };
    await act(async () => {
      fireEvent.click(within(tile).getByRole("button", { name: "Approve" }));
    });
    const deny = within(tile).queryByRole("button", { name: "Deny" }) as HTMLButtonElement | null;
    expect(deny?.disabled).toBe(true);
    await act(async () => {
      fireEvent.click(deny as HTMLElement);
    });
    expect(sent).toEqual(["allow"]);
  });

  test("Deny answers the request of that tile too, and the request goes away", async () => {
    const { store, hostId, ids } = await setup(["pede", "quieta"]);
    await needsYouFirst();
    const tile = tiles()[0] as HTMLElement;
    await waitFor(() => within(tile).queryByRole("group", { name: "Request" }), "request");
    await act(async () => {
      fireEvent.click(within(tile).getByRole("button", { name: "Deny" }));
    });
    await waitFor(
      () => within(tile).queryByRole("group", { name: "Request" }) === null,
      "answered",
    );
    expect(store.getState().sessions[sessionKey(hostId, ids[0] as string)]?.pending).toEqual([]);
  });

  test("the small composer: Enter sends to that session only, Ctrl+Enter breaks the line, the send icon needs text", async () => {
    await setup(["um", "dois"]);
    await waitFor(() => tiles().length === 2, "two tiles");
    const dois = screen.getByRole("region", { name: "dois" });
    const um = screen.getByRole("region", { name: "um" });
    const box = within(dois).getByRole("textbox", {
      name: "Message to dois",
    }) as HTMLTextAreaElement;
    expect(within(dois).queryByRole("button", { name: "Send" })).toBeNull();
    fireEvent.change(box, { target: { value: "ola" } });
    expect(within(dois).getByRole("button", { name: "Send" })).toBeTruthy();
    box.setSelectionRange(1, 1);
    await act(async () => {
      fireEvent.keyDown(box, { key: "Enter", ctrlKey: true });
    });
    expect(box.value).toBe("o\nla");
    fireEvent.change(box, { target: { value: "segunda" } });
    await act(async () => {
      fireEvent.keyDown(box, { key: "Enter", keyCode: 229 });
    });
    expect(box.value).toBe("segunda");
    await act(async () => {
      fireEvent.keyDown(box, { key: "Enter" });
    });
    expect(box.value).toBe("");
    await waitFor(
      () =>
        (within(dois).queryByLabelText("Last lines")?.textContent ?? "").includes("Echo: segunda"),
      "answer in its tile",
    );
    expect(within(um).queryByLabelText("Last lines")?.textContent ?? "").not.toContain("segunda");
  });

  test("Open takes you to the session", async () => {
    const { opened, ids } = await setup(["um", "dois"]);
    await waitFor(() => tiles().length === 2, "two tiles");
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Open dois" }));
    });
    expect(opened).toHaveLength(1);
    expect(ids).toContain(opened[0] as string);
  });

  test("Alt+arrows move between tiles: left and right by one, up and down by a row", async () => {
    await setup(["a", "b", "c", "d"]);
    await waitFor(() => tiles().length === 4, "four tiles");
    const all = tiles();
    (all[0] as HTMLElement).focus();
    await act(async () => {
      fireEvent.keyDown(all[0] as HTMLElement, { key: "ArrowRight", altKey: true });
    });
    expect(document.activeElement).toBe(all[1] as HTMLElement);
    await act(async () => {
      fireEvent.keyDown(all[1] as HTMLElement, { key: "ArrowDown", altKey: true });
    });
    expect(document.activeElement).toBe(all[3] as HTMLElement);
    await act(async () => {
      fireEvent.keyDown(all[3] as HTMLElement, { key: "ArrowLeft", altKey: true });
    });
    expect(document.activeElement).toBe(all[2] as HTMLElement);
    await act(async () => {
      fireEvent.keyDown(all[2] as HTMLElement, { key: "ArrowUp", altKey: true });
    });
    expect(document.activeElement).toBe(all[0] as HTMLElement);
    expect(all[0]?.getAttribute("tabindex")).toBe("0");
    expect(all[0]?.getAttribute("aria-keyshortcuts")).toContain("Alt+ArrowRight");
  });

  test("Alt+arrows that move between tiles do not also walk the history, even at the edge of the grid", async () => {
    const { store } = await setup(["a", "b"]);
    render(<WindowKeys store={store} />);
    await waitFor(() => tiles().length === 2, "two tiles");
    store.router.push({ name: "hub" });
    store.router.push({ name: "settings" });
    const all = tiles();
    const press = async (tile: HTMLElement, key: string) => {
      tile.focus();
      await act(async () => {
        fireEvent.keyDown(tile, { key, altKey: true });
      });
    };
    await press(all[1] as HTMLElement, "ArrowLeft");
    const moved = { focus: document.activeElement === all[0], screen: store.router.current.name };
    await press(all[0] as HTMLElement, "ArrowLeft");
    const edge = { focus: document.activeElement === all[0], screen: store.router.current.name };
    await press(all[0] as HTMLElement, "ArrowRight");
    await press(all[1] as HTMLElement, "ArrowRight");
    const right = { focus: document.activeElement === all[1], screen: store.router.current.name };
    expect({ moved, edge, right }).toEqual({
      moved: { focus: true, screen: "settings" },
      edge: { focus: true, screen: "settings" },
      right: { focus: true, screen: "settings" },
    });
  });

  test("a project without sessions shows nothing", async () => {
    await setup([]);
    expect(screen.queryByRole("heading", { name: "Sessions side by side" })).toBeNull();
  });
});
