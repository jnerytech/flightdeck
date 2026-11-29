import { afterEach, describe, expect, test } from "bun:test";
import { liveScreen, registerDom } from "../dom.ts";

registerDom();
const { act, cleanup, fireEvent, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { ComposerDock, RecapSlot, SessionHeader, SessionPane } = await import(
  "../../src/features/sessions/parts.tsx"
);

/** Reports a width to every box that is observed, as a real layout would. */
const real = globalThis.ResizeObserver;
function layoutWidth(width: number) {
  globalThis.ResizeObserver = class {
    constructor(private readonly callback: (entries: unknown[]) => void) {}
    observe() {
      this.callback([{ contentRect: { width } }]);
    }
    disconnect() {}
    unobserve() {}
  } as unknown as typeof ResizeObserver;
}
/** Reports a width and a height to every box that is observed (the header and its area). */
function layoutBox(width: number, height: number) {
  globalThis.ResizeObserver = class {
    constructor(private readonly callback: (entries: unknown[]) => void) {}
    observe() {
      this.callback([{ contentRect: { width, height } }]);
    }
    disconnect() {}
    unobserve() {}
  } as unknown as typeof ResizeObserver;
}
afterEach(() => {
  cleanup();
  globalThis.ResizeObserver = real;
});

const header = () => (
  <SessionHeader
    title="Revisão do PR 128"
    subtitle={<span>/tmp/alfa/projects/flightdeck-web</span>}
    hint="/tmp/alfa/projects/flightdeck-web · US$ 0.00"
    controls={<span>idle</span>}
    actions={<button type="button">End</button>}
    dialogs={<p>confirm dialog</p>}
    extra={<p>persona controls</p>}
  />
);
const more = () => screen.queryByRole("button", { name: "Mais ações" });

describe("sessao-cabecalho: the session header at narrow widths", () => {
  test("wide: the path, the buttons and the persona row are all in the header", async () => {
    render(header());
    expect(more()).toBeNull();
    expect(screen.queryByText("/tmp/alfa/projects/flightdeck-web")).not.toBeNull();
    expect(screen.queryByRole("button", { name: "End" })).not.toBeNull();
    expect(screen.queryByText("persona controls")).not.toBeNull();
    expect(screen.queryByText("confirm dialog")).not.toBeNull();
  });

  test("narrow: one line with the title and the status, the path in the tooltip, the rest in a menu", async () => {
    layoutWidth(360);
    render(header());
    await act(async () => {});
    expect(screen.getByRole("heading", { name: "Revisão do PR 128" }).getAttribute("title")).toBe(
      "/tmp/alfa/projects/flightdeck-web · US$ 0.00",
    );
    expect(screen.queryByText("/tmp/alfa/projects/flightdeck-web")).toBeNull();
    expect(screen.queryByText("idle")).not.toBeNull();
    expect(screen.queryByRole("button", { name: "End" })).toBeNull();
    expect(screen.queryByText("persona controls")).toBeNull();
    // A dialog of an action lives on whether the menu is open or not.
    expect(screen.queryByText("confirm dialog")).not.toBeNull();
  });

  test("narrow: the menu holds the buttons and the persona row", async () => {
    layoutWidth(360);
    render(header());
    await act(async () => {});
    await act(async () => void fireEvent.click(more() as HTMLElement));
    expect(screen.queryByRole("button", { name: "End" })).not.toBeNull();
    expect(screen.queryByText("persona controls")).not.toBeNull();
  });

  // #4763: the tooltip of a heading is out of reach of the keyboard and of a touch screen.
  test("narrow: the menu names the path as text, ahead of the buttons", async () => {
    layoutWidth(360);
    render(header());
    await act(async () => {});
    await act(async () => void fireEvent.click(more() as HTMLElement));
    const menu = screen.getByRole("dialog", { name: "Mais ações" });
    const path = within(menu).queryByText("/tmp/alfa/projects/flightdeck-web");
    expect(path).not.toBeNull();
    const end = within(menu).getByRole("button", { name: "End" });
    // The path is read first: it comes before the End button in the menu.
    expect(
      ((path as HTMLElement).compareDocumentPosition(end) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0,
    ).toBe(true);
  });

  test("wide: no menu carries the path a second time", async () => {
    render(header());
    await act(async () => {});
    expect(screen.queryAllByText("/tmp/alfa/projects/flightdeck-web")).toHaveLength(1);
  });

  test("narrow: the menu is a named dialog, so a screen reader and axe know what it is", async () => {
    layoutWidth(360);
    render(header());
    await act(async () => {});
    await act(async () => void fireEvent.click(more() as HTMLElement));
    expect(screen.queryByRole("dialog", { name: "Mais ações" }) !== null).toBe(true);
  });
});

// Issue #232: at 720x480 the header was wide enough for its full layout, and it left the
// conversation 116 px. A short area takes the one-line header, whatever its width.
describe("sessao-cabecalho: the session header in a short area", () => {
  test("in an area under 600 px high the header is one line even when it is wide", async () => {
    layoutBox(664, 480);
    render(<SessionPane>{header()}</SessionPane>);
    await act(async () => {});
    expect(more()).not.toBeNull();
    expect(screen.queryByText("/tmp/alfa/projects/flightdeck-web")).toBeNull();
  });

  test("a tall area keeps the full header at the same width", async () => {
    layoutBox(664, 800);
    render(<SessionPane>{header()}</SessionPane>);
    await act(async () => {});
    expect(more()).toBeNull();
    expect(screen.queryByText("/tmp/alfa/projects/flightdeck-web")).not.toBeNull();
  });
});

// Issue #422: at 720x480 the summary's band (the not-trusted notice, then the summary) took 142 px.
describe("sessao-cabecalho: the summary's band in a short area", () => {
  const slot = () => document.querySelector(".recap-slot");
  test("in an area under 600 px high the band is marked short, so it keeps tight", async () => {
    layoutBox(664, 480);
    render(
      <SessionPane>
        <RecapSlot>summary</RecapSlot>
      </SessionPane>,
    );
    await act(async () => {});
    expect(slot()?.getAttribute("data-short")).toBe("true");
  });

  test("a tall area keeps the roomy band", async () => {
    layoutBox(664, 800);
    render(
      <SessionPane>
        <RecapSlot>summary</RecapSlot>
      </SessionPane>,
    );
    await act(async () => {});
    expect(slot()?.getAttribute("data-short")).toBeNull();
  });
});

// Issue #232: at 720x480 the composer took 111 px; in a short area its dock is compact.
describe("sessao-cabecalho: the composer in a short area", () => {
  const dock = () => document.querySelector(".composer-dock");
  test("in an area under 600 px high the composer's dock is compact", async () => {
    layoutBox(664, 480);
    render(
      <SessionPane>
        <ComposerDock>box</ComposerDock>
      </SessionPane>,
    );
    await act(async () => {});
    expect(dock()?.getAttribute("data-short")).toBe("true");
  });

  test("a tall area keeps the roomy dock", async () => {
    layoutBox(664, 800);
    render(
      <SessionPane>
        <ComposerDock>box</ComposerDock>
      </SessionPane>,
    );
    await act(async () => {});
    expect(dock()?.getAttribute("data-short")).toBeNull();
  });
});
