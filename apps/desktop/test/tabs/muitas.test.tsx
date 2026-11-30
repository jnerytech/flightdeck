import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import type { AppState } from "../../src/lib/app-store.ts";
import { liveScreen, registerDom } from "../dom.ts";
import { memoryPlatform } from "../fixtures.ts";

registerDom();
const { act, cleanup, fireEvent, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { AppStore } = await import("../../src/lib/app-store.ts");
const { App } = await import("../../src/app/App.tsx");

setDefaultTimeout(30_000);
afterEach(cleanup);

const N = 25;
async function many(lang: "pt-BR" | "en" = "pt-BR") {
  const store = new AppStore(memoryPlatform(false, lang).platform);
  render(<App store={store} />);
  await act(async () => {
    for (let i = 0; i < N - 1; i++) store.tabs.open({ name: "session", host: "h", id: `s${i}` });
    (store as unknown as { update(patch: Partial<AppState>): void }).update({
      hosts: [
        {
          id: "h",
          name: "pc",
          status: "offline",
          sessions: [
            {
              id: "s0",
              cwd: "/p",
              status: "running",
              pendingPermissions: [
                { requestId: "r", toolName: "Bash", createdAt: "2026-11-03T10:00:00Z" },
              ],
            },
          ],
        },
      ] as never,
    });
  });
  const scroller = document.querySelector(".tab-scroller") as HTMLElement;
  return { store, scroller };
}

/** Many tabs, one with a long title, and the list of all of them open. */
async function openList(lang: "pt-BR" | "en" = "pt-BR") {
  const { store } = await many(lang);
  await act(async () => {
    store.tabs.open(
      {
        name: "preview",
        url: "https://example.com/a/very/long/path/of/a/deploy/report",
        title: "Relatório do deploy de ontem à noite, com todos os passos e a saída inteira",
      },
      { background: true },
    );
  });
  const button = screen.queryByRole("button", {
    name: lang === "en" ? "All tabs" : "Todas as abas",
  }) as HTMLElement;
  expect(button).not.toBeNull();
  await act(async () => {
    fireEvent.pointerDown(button, { button: 0, ctrlKey: false, pointerType: "mouse" });
    fireEvent.click(button);
  });
  return { store };
}

describe("abas-muitas: with many tabs the strip stays readable", () => {
  test("the tabs sit in a scroller and keep their width; a badge is a glyph, still named", async () => {
    const { scroller } = await many();
    expect(scroller).not.toBeNull();
    expect(scroller.querySelectorAll(".tab-item")).toHaveLength(N);
    const badge = scroller.querySelector("[data-badge]") as HTMLElement;
    expect(badge.getAttribute("role")).toBe("img");
    expect(badge.getAttribute("aria-label")).toBe("Precisa de você");
    expect(badge.getAttribute("title")).toBe("Precisa de você");
    expect(badge.textContent).toBe("");
  });

  test("the wheel scrolls the strip sideways", async () => {
    const { scroller } = await many();
    await act(async () => {
      fireEvent.wheel(scroller, { deltaY: 120 });
    });
    expect(scroller.scrollLeft).toBe(120);
  });

  test("arrows appear when the strip overflows and scroll it", async () => {
    const { scroller } = await many();
    expect(screen.queryByRole("button", { name: "Rolar as abas para a direita" })).toBeNull();
    Object.defineProperty(scroller, "scrollWidth", { value: 2000, configurable: true });
    Object.defineProperty(scroller, "clientWidth", { value: 600, configurable: true });
    await act(async () => {
      fireEvent.scroll(scroller);
    });
    const right = screen.queryByRole("button", { name: "Rolar as abas para a direita" });
    expect(right).not.toBeNull();
    expect(screen.queryByRole("button", { name: "Rolar as abas para a esquerda" })).toBeNull();
    await act(async () => {
      fireEvent.click(right as HTMLElement);
    });
    expect(scroller.scrollLeft).toBeGreaterThan(0);
    // Once scrolled right, the left arrow shows and takes the strip back.
    const away = scroller.scrollLeft;
    const left = screen.queryByRole("button", { name: "Rolar as abas para a esquerda" });
    expect(left).not.toBeNull();
    await act(async () => {
      fireEvent.click(left as HTMLElement);
    });
    expect(scroller.scrollLeft).toBeLessThan(away);
  });

  test("the active tab scrolls into view: the strip moves until the tab is inside it (#1430)", async () => {
    // The strip is 500 px wide; the active tab sits past its right edge, at 800 to 900 px.
    const rect = HTMLElement.prototype.getBoundingClientRect;
    HTMLElement.prototype.getBoundingClientRect = function (this: HTMLElement) {
      const at = (left: number, right: number) => ({ left, right }) as DOMRect;
      if (this.classList.contains("tab-scroller")) return at(0, 500);
      if (this.getAttribute("role") === "tab" && this.getAttribute("aria-selected") === "true")
        return at(800, 900);
      return at(0, 0);
    };
    try {
      const { store, scroller } = await many();
      scroller.scrollLeft = 0;
      await act(async () => {
        store.tabs.activate(store.tabs.tabs[3]?.id as string);
      });
      expect(scroller.scrollLeft).toBe(400);
    } finally {
      HTMLElement.prototype.getBoundingClientRect = rect;
    }
  });

  test("the active tab stays in view once the scroll arrows take their room from the strip (#2728)", async () => {
    // The strip is 500 px wide and each arrow takes 24 px of it; the active tab is 60 px wide and ends
    // at 500 before any scroll. The right arrow narrows the strip to 476 px, so the tab has to move 24 px in.
    const rect = HTMLElement.prototype.getBoundingClientRect;
    const arrow = (side: "direita" | "esquerda") =>
      document.querySelector(`[aria-label="Rolar as abas para a ${side}"]`) ? 24 : 0;
    HTMLElement.prototype.getBoundingClientRect = function (this: HTMLElement) {
      const at = (left: number, right: number) => ({ left, right }) as DOMRect;
      const scrolled = (document.querySelector(".tab-scroller") as HTMLElement).scrollLeft;
      if (this.classList.contains("tab-scroller"))
        return at(arrow("esquerda"), 500 - arrow("direita"));
      if (this.getAttribute("role") === "tab" && this.getAttribute("aria-selected") === "true")
        return at(440 - scrolled, 500 - scrolled);
      return at(0, 0);
    };
    try {
      const { scroller } = await many();
      scroller.scrollLeft = 0;
      Object.defineProperty(scroller, "scrollWidth", { value: 2000, configurable: true });
      Object.defineProperty(scroller, "clientWidth", { value: 500, configurable: true });
      await act(async () => {
        fireEvent.scroll(scroller);
      });
      expect(screen.queryByRole("button", { name: "Rolar as abas para a direita" })).not.toBeNull();
      expect(scroller.scrollLeft).toBe(24);
    } finally {
      HTMLElement.prototype.getBoundingClientRect = rect;
    }
  });

  test("a scroll by hand to the end of the strip stays there: no snap back to the active tab (#2728)", async () => {
    // The active tab is at the far left. Wheeling the strip to its end drops the right arrow, which
    // widens the strip; that is not a reason to bring the active tab back.
    const rect = HTMLElement.prototype.getBoundingClientRect;
    HTMLElement.prototype.getBoundingClientRect = function (this: HTMLElement) {
      const at = (left: number, right: number) => ({ left, right }) as DOMRect;
      const scrolled = (document.querySelector(".tab-scroller") as HTMLElement).scrollLeft;
      if (this.classList.contains("tab-scroller")) return at(0, 500);
      if (this.getAttribute("role") === "tab" && this.getAttribute("aria-selected") === "true")
        return at(0 - scrolled, 60 - scrolled);
      return at(0, 0);
    };
    try {
      const { scroller } = await many();
      scroller.scrollLeft = 0;
      Object.defineProperty(scroller, "scrollWidth", { value: 2000, configurable: true });
      Object.defineProperty(scroller, "clientWidth", { value: 500, configurable: true });
      await act(async () => {
        fireEvent.scroll(scroller);
      });
      await act(async () => {
        fireEvent.wheel(scroller, { deltaY: 1500 });
      });
      expect(scroller.scrollLeft).toBe(1500);
    } finally {
      HTMLElement.prototype.getBoundingClientRect = rect;
    }
  });

  test("a sideways swipe to the end of the strip stays there too: it moves the strip by itself, with no deltaY (#2728)", async () => {
    const rect = HTMLElement.prototype.getBoundingClientRect;
    HTMLElement.prototype.getBoundingClientRect = function (this: HTMLElement) {
      const at = (left: number, right: number) => ({ left, right }) as DOMRect;
      const scrolled = (document.querySelector(".tab-scroller") as HTMLElement).scrollLeft;
      if (this.classList.contains("tab-scroller")) return at(0, 500);
      if (this.getAttribute("role") === "tab" && this.getAttribute("aria-selected") === "true")
        return at(0 - scrolled, 60 - scrolled);
      return at(0, 0);
    };
    try {
      const { scroller } = await many();
      scroller.scrollLeft = 0;
      Object.defineProperty(scroller, "scrollWidth", { value: 2000, configurable: true });
      Object.defineProperty(scroller, "clientWidth", { value: 500, configurable: true });
      await act(async () => {
        fireEvent.scroll(scroller);
      });
      // A trackpad swipe: the wheel carries deltaX only and the browser scrolls the strip itself.
      await act(async () => {
        fireEvent.wheel(scroller, { deltaX: 1500, deltaY: 0 });
        scroller.scrollLeft = 1500;
        fireEvent.scroll(scroller);
      });
      expect(scroller.scrollLeft).toBe(1500);
    } finally {
      HTMLElement.prototype.getBoundingClientRect = rect;
    }
  });

  test("the list of all tabs is a filterable list, not a menu: icon, title, host, the active one marked (#576)", async () => {
    const { store } = await openList();
    expect(screen.queryAllByRole("menuitem")).toHaveLength(0);
    const field = screen.queryByRole("combobox", { name: "Filtrar abas" });
    expect(field).not.toBeNull();
    const rows = screen.queryAllByRole("option");
    expect(rows).toHaveLength(N + 1);
    expect(rows.every((row) => row.querySelector("svg[data-icon]") !== null)).toBe(true);
    // No control inside an option (axe's nested-interactive): the close button sits beside it.
    expect(rows.every((row) => row.querySelector("button") === null)).toBe(true);
    // The popover is a dialog named after the list.
    expect(screen.queryByRole("dialog", { name: "Todas as abas" })).not.toBeNull();
    // The tab on screen is marked for a screen reader, and only it.
    const current = rows.filter((row) => row.getAttribute("aria-current") === "true");
    expect(current).toHaveLength(1);
    expect(current[0]?.id).toContain(store.tabs.activeId);
    // A session row names its host in muted text; the full title is the row's tooltip.
    const first = rows[1] as HTMLElement;
    expect(first.querySelector("[data-slot='tab-host']")?.textContent).toBe("pc");
    const label = first.querySelector("[data-slot='tab-title']");
    expect(label?.getAttribute("title")).toBe(label?.textContent ?? "");
  });

  test("typing filters the tabs and Enter goes to the first one left (#576)", async () => {
    const { store } = await openList();
    const field = screen.queryByRole("combobox", { name: "Filtrar abas" }) as HTMLElement;
    expect(field).not.toBeNull();
    await act(async () => {
      fireEvent.change(field, { target: { value: "deploy" } });
    });
    const rows = screen.queryAllByRole("option");
    expect(rows).toHaveLength(1);
    await act(async () => {
      fireEvent.keyDown(field, { key: "Enter" });
    });
    expect(store.tabs.active.router.current.name).toBe("preview");
    expect(screen.queryByRole("listbox")).toBeNull();
  });

  test("Enter and the arrows of an input-method composition pick and move nothing (#5304)", async () => {
    const { store } = await openList();
    const field = screen.queryByRole("combobox", { name: "Filtrar abas" }) as HTMLElement;
    const before = store.tabs.active.router.current.name;
    await act(async () => {
      fireEvent.change(field, { target: { value: "deploy" } });
    });
    await act(async () => {
      for (const flag of [{ isComposing: true }, { keyCode: 229 }]) {
        fireEvent.keyDown(field, { key: "Enter", ...flag });
        fireEvent.keyDown(field, { key: "ArrowDown", ...flag });
      }
    });
    expect({
      route: store.tabs.active.router.current.name,
      open: screen.queryByRole("listbox") !== null,
    }).toEqual({ route: before, open: true });
  });

  test("a row's close button and Delete on the highlighted row close that tab; the list stays (#576)", async () => {
    const { store } = await openList();
    const rows = screen.queryAllByRole("option");
    const close =
      rows[2]?.parentElement?.querySelector<HTMLElement>("button[data-slot='tab-close']") ?? null;
    expect(close).not.toBeNull();
    await act(async () => {
      fireEvent.click(close as HTMLElement);
    });
    expect(store.tabs.tabs).toHaveLength(N);
    expect(screen.queryAllByRole("option")).toHaveLength(N);
    const field = screen.queryByRole("combobox", { name: "Filtrar abas" }) as HTMLElement;
    expect(field).not.toBeNull();
    const before = store.tabs.tabs.length;
    await act(async () => {
      fireEvent.keyDown(field, { key: "Home" });
    });
    await act(async () => {
      fireEvent.keyDown(field, { key: "ArrowDown" });
    });
    await act(async () => {
      fireEvent.keyDown(field, { key: "Delete" });
    });
    expect(store.tabs.tabs).toHaveLength(before - 1);
    expect(screen.queryByRole("listbox")).not.toBeNull();
  });

  test("a filter that matches no tab says so (#576)", async () => {
    await openList();
    const field = screen.queryByRole("combobox", { name: "Filtrar abas" }) as HTMLElement;
    expect(field).not.toBeNull();
    await act(async () => {
      fireEvent.change(field, { target: { value: "zzzz" } });
    });
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(
      screen
        .queryAllByRole("status")
        .some((el) => (el.textContent ?? "").includes("Nenhuma aba corresponde")),
    ).toBe(true);
  });

  test("the arrows wrap, End goes to the last row, the pointer moves the highlight and a click goes to the tab (#576)", async () => {
    const { store } = await openList();
    const field = screen.queryByRole("combobox", { name: "Filtrar abas" }) as HTMLElement;
    expect(field).not.toBeNull();
    const highlighted = () =>
      screen
        .queryAllByRole("option")
        .findIndex((row) => row.getAttribute("aria-selected") === "true");
    const last = store.tabs.tabs.length - 1;
    await act(async () => {
      fireEvent.keyDown(field, { key: "Home" });
    });
    await act(async () => {
      fireEvent.keyDown(field, { key: "ArrowUp" });
    });
    expect(highlighted()).toBe(last);
    await act(async () => {
      fireEvent.keyDown(field, { key: "ArrowDown" });
    });
    expect(highlighted()).toBe(0);
    await act(async () => {
      fireEvent.keyDown(field, { key: "End" });
    });
    expect(highlighted()).toBe(last);
    const third = screen.queryAllByRole("option")[3] as HTMLElement;
    await act(async () => {
      fireEvent.mouseMove(third);
    });
    expect(highlighted()).toBe(3);
    await act(async () => {
      fireEvent.click(third);
    });
    expect(store.tabs.activeId).toBe(store.tabs.tabs[3]?.id as string);
    expect(screen.queryByRole("listbox")).toBeNull();
  });

  test("in English too, and Enter on a row goes to its tab (#576)", async () => {
    const { store } = await openList("en");
    expect(screen.queryByRole("combobox", { name: "Filter tabs" })).not.toBeNull();
    const row = screen.queryAllByRole("option")[2] as HTMLElement;
    await act(async () => {
      fireEvent.keyDown(row, { key: "Enter" });
    });
    expect(store.tabs.activeId).toBe(store.tabs.tabs[2]?.id as string);
  });

  test("Esc closes the list (#576)", async () => {
    await openList();
    const field = screen.queryByRole("combobox", { name: "Filtrar abas" }) as HTMLElement;
    expect(field).not.toBeNull();
    await act(async () => {
      fireEvent.keyDown(field, { key: "Escape" });
    });
    expect(screen.queryByRole("listbox")).toBeNull();
  });

  test("a working session's badge is named and spins (only where motion is allowed)", async () => {
    const store = new AppStore(memoryPlatform(false, "pt-BR").platform);
    render(<App store={store} />);
    await act(async () => {
      store.tabs.open({ name: "session", host: "h", id: "s0" });
      (store as unknown as { update(patch: Partial<AppState>): void }).update({
        hosts: [
          {
            id: "h",
            name: "pc",
            status: "offline",
            sessions: [{ id: "s0", cwd: "/p", status: "running", pendingPermissions: [] }],
          },
        ] as never,
      });
    });
    const badge = document.querySelector("[data-badge='running']") as HTMLElement;
    expect(badge.getAttribute("aria-label")).toBe("Rodando");
  });
});
