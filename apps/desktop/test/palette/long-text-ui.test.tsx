import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { liveScreen, registerDom } from "../dom.ts";
import { memoryPlatform } from "../fixtures.ts";
import { waiter } from "../wait.ts";

registerDom();
const { act, cleanup, fireEvent, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { AppStore } = await import("../../src/lib/app-store.ts");
const { GlobalSearch } = await import("../../src/features/palette/ui.ts");

setDefaultTimeout(30_000);
afterEach(cleanup);

// Issue #4749 audit: the palette is 92vw wide and clips what runs past it (overflow-x-hidden), so a
// word with no space in it was cut off silently. happy-dom has no layout: the tests read the classes.
const BREAKS = /(?:^|\s)(?:wrap-anywhere|break-words|break-all|truncate)(?:\s|$)/;
const WORD = `${"very-long-unbroken-name-".repeat(5)}end`;
const breaks = (el: Element | null) => BREAKS.test(el?.getAttribute("class") ?? "");

function open(
  search: { query: string; silent?: string[]; refused?: string[] } | null,
  route?: object,
  unread: string[] = [],
) {
  const store = new AppStore(memoryPlatform(false, "en").platform, { baseDelayMs: 600_000 });
  store.i18n.start();
  store.palette.load = (async () => {}) as never;
  store.palette.loadAndReport = (async () => ({ unread })) as never;
  store.palette.recents = () => [];
  if (route) store.router.push(route as never);
  const state = {
    ...store.getState(),
    hosts: [
      {
        id: "h1",
        name: WORD,
        url: "ws://x",
        token: "",
        status: "online",
        info: null,
        hostInfo: { daemonVersion: "x", features: [] },
        incompatibility: null,
        daemonUpdate: null,
        sessions: [],
      },
    ],
    projects: { h1: [{ id: "p1", name: WORD }] },
    search: search && {
      query: search.query,
      hits: [],
      waiting: [],
      silent: search.silent ?? [],
      refused: search.refused ?? [],
    },
  } as never as ReturnType<typeof store.getState>;
  render(
    <GlobalSearch
      state={state}
      store={store}
      costs={false}
      onSearch={() => {}}
      onClose={() => {}}
      onOpenHit={() => {}}
      onGo={() => {}}
    />,
  );
}

describe("palette-long-text: a long unbroken word in the palette's own lines stays inside the window", () => {
  test("the status line that names the searched text breaks", () => {
    open({ query: `${WORD}-searched` });
    const status = document.querySelector('[data-slot="palette-status"]');
    expect({ names: status?.textContent?.includes("-searched"), breaks: breaks(status) }).toEqual({
      names: true,
      breaks: true,
    });
  });

  test("the line of a host that stayed silent breaks", () => {
    open({ query: "q", silent: ["h1"] });
    const lines = [...document.querySelectorAll("output:not([data-slot])")].filter((el) =>
      el.textContent?.includes(WORD),
    );
    expect({ shown: lines.length, breaks: lines.every(breaks) }).toEqual({
      shown: 1,
      breaks: true,
    });
  });

  test("a filter chip keeps inside the window and cuts its name", () => {
    open(null, { name: "board", host: "h1", projectId: "p1" });
    const chip = screen.getAllByRole("button", { name: /Remove filter/ })[0] as HTMLElement;
    const name = within(chip).getByText(WORD);
    expect({
      chipFits: chip.hasAttribute("data-name-button"),
      nameCut: breaks(name),
    }).toEqual({ chipFits: true, nameCut: true });
  });

  test("the line of the hosts the palette could not read breaks", async () => {
    open({ query: "q" }, undefined, ["h1"]);
    const settle = waiter(5000);
    const unreadLines = () =>
      [...document.querySelectorAll("output:not([data-slot])")].filter((el) =>
        el.textContent?.includes(WORD),
      );
    await settle(() => unreadLines().length === 1);
    const line = unreadLines();
    expect(line.every(breaks)).toBe(true);
  });

  test("a chip whose name is cut shows the whole name in its tooltip", () => {
    open(null, { name: "board", host: "h1", projectId: "p1" });
    const chip = screen.getAllByRole("button", { name: /Remove filter/ })[0] as HTMLElement;
    expect(chip.getAttribute("title") ?? "").toContain(WORD);
  });

  test("the heading of an entry's actions breaks when its name is one long word (#5340)", async () => {
    open(null);
    const field = screen.queryByLabelText("Search the history") as HTMLInputElement;
    await act(async () => {
      fireEvent.change(field, { target: { value: "very-long" } });
    });
    for (const key of ["ArrowDown", "Tab"]) {
      await act(async () => {
        fireEvent.keyDown(field, { key });
      });
    }
    const heading = [...document.querySelectorAll("h3")].find((h) =>
      h.textContent?.startsWith("Actions of"),
    );
    expect({
      shown: heading?.textContent?.includes(WORD),
      breaks: breaks(heading ?? null),
    }).toEqual({ shown: true, breaks: true });
  });
});
