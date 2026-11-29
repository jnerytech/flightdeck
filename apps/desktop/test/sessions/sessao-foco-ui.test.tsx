import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { useState } from "react";
import { liveScreen, registerDom } from "../dom.ts";
import { settle, settleMaybe, uiIdle } from "../wait.ts";

registerDom();
const { act, cleanup, fireEvent, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { AppShell } = await import("../../src/features/shell/app-shell.tsx");
const { SessionHeader } = await import("../../src/features/sessions/parts.tsx");

setDefaultTimeout(30_000);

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
afterEach(() => {
  cleanup();
  globalThis.ResizeObserver = real;
});

const LABELS = { sidebar: "Side", collapse: "Collapse", expand: "Expand", skip: "Skip" };
const TITLE = "Revisão do PR 128";

/**
 * A 360 px window shows the opened session on its own, with no list page and so no page title
 * (#4899): the step that opens it (a row of the palette) goes away and the focus stayed on the page
 * body. The session's title is the stop that takes it, like the title of any other page (#1546).
 */
function Harness() {
  const [route, setRoute] = useState<"list" | "session">("list");
  return (
    <AppShell
      header={<button type="button">Menu</button>}
      sidebar={() => <p>sidebar</p>}
      labels={LABELS}
      navKey={route}
    >
      {route === "list" ? (
        <button type="button" onClick={() => setRoute("session")}>
          Open the session
        </button>
      ) : (
        <SessionHeader title={TITLE} titleText={TITLE} subtitle={<span>/tmp/alfa</span>} />
      )}
    </AppShell>
  );
}

const heading = () => screen.queryByRole("heading", { name: TITLE });

async function openSession() {
  render(<Harness />);
  const step = screen.queryByRole("button", { name: "Open the session" });
  step?.focus();
  await act(async () => {
    if (step) fireEvent.click(step);
  });
  await settle(() => heading() !== null, 5000, "the session title");
}

describe("sessao-foco: opening a session takes the focus to its title (#4899)", () => {
  test("a wide header: the title holds the focus and is not a Tab stop", async () => {
    await openSession();
    await settleMaybe(() => document.activeElement === heading(), 1500);
    expect([document.activeElement === heading(), heading()?.getAttribute("tabindex")]).toEqual([
      true,
      "-1",
    ]);
  });

  test("a narrow header (the folded one): the title holds the focus too", async () => {
    layoutWidth(300);
    await openSession();
    await settleMaybe(() => document.activeElement === heading(), 1500);
    expect(document.activeElement === heading()).toBe(true); // NOSONAR: the boolean keeps a DOM node out of the failure diff
  });

  test("a person who moves the focus off the title keeps it, whatever the page does next", async () => {
    await openSession();
    await settleMaybe(() => document.activeElement === heading(), 1500);
    (document.activeElement as HTMLElement | null)?.blur();
    await act(async () => {
      document.body.append(document.createElement("p"));
    });
    await uiIdle();
    expect(document.activeElement === heading()).toBe(false); // NOSONAR: the boolean keeps a DOM node out of the failure diff
  });
});
