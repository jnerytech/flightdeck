import { afterEach, expect, test } from "bun:test";
import type { FileListing } from "@flightdeck/protocol";
import { liveScreen, registerDom } from "../dom.ts";
import { uiIdle } from "../wait.ts";

registerDom();
const { act, cleanup, fireEvent, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { FileExplorer } = await import("../../src/features/files/file-explorer.tsx");
const { TContext } = await import("../../src/i18n/context.tsx");
const { translator } = await import("../../src/i18n/index.ts");

import type { AppStore } from "../../src/lib/app-store.ts";

afterEach(cleanup);

const TREE: Record<string, FileListing> = {
  "": {
    dir: "",
    entries: [
      { name: "alpha", kind: "dir" },
      { name: "beta.txt", kind: "file" },
      { name: "gamma.txt", kind: "file" },
    ],
    truncated: false,
  },
  alpha: { dir: "alpha", entries: [{ name: "child.txt", kind: "file" }], truncated: false },
};

const store = {
  hostRequest: async (_host: string, type: string, payload: { dir?: string }) =>
    type === "file.list"
      ? { ok: true, data: TREE[payload.dir ?? ""] }
      : { ok: true, data: { target: "session:abc", root: "/r", base: null, files: [] } },
  system: { canOpenPaths: () => false },
  watchChanges: () => () => {},
} as unknown as AppStore;

/** The name on the button that has the focus, or what else has it. */
const focused = () => document.activeElement?.textContent ?? "";

const key = async (name: string) => {
  await act(async () => {
    fireEvent.keyDown(document.activeElement as HTMLElement, { key: name });
  });
};

const focusName = (name: string) => {
  const button = screen.queryByRole("button", { name });
  expect(button).not.toBeNull();
  (button as HTMLElement).focus();
};

test.each(["en", "pt-BR"] as const)(
  "the arrow, Home and End keys move across the names of the tree (#5350, %s)",
  async (lang) => {
    render(
      <TContext.Provider value={translator(lang)}>
        <FileExplorer store={store} hostId="h" target="session:abc" />
      </TContext.Provider>,
    );
    await uiIdle();
    focusName("alpha");
    await act(async () => {
      fireEvent.click(document.activeElement as HTMLElement);
    });
    await uiIdle();
    const trail: string[] = [];
    await key("ArrowDown");
    trail.push(focused());
    await key("ArrowDown");
    trail.push(focused());
    await key("End");
    trail.push(focused());
    await key("ArrowDown");
    trail.push(focused());
    await key("Home");
    trail.push(focused());
    await key("ArrowUp");
    trail.push(focused());
    await key("ArrowDown");
    await key("ArrowDown");
    await key("ArrowUp");
    trail.push(focused());
    expect(trail).toEqual([
      "child.txt",
      "beta.txt",
      "gamma.txt",
      "gamma.txt",
      "alpha",
      "alpha",
      "child.txt",
    ]);
  },
);
