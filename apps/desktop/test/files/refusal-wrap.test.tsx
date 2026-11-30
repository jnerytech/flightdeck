import { afterEach, describe, expect, test } from "bun:test";
import { liveScreen, registerDom } from "../dom.ts";
import { settle, uiIdle } from "../wait.ts";

registerDom();
const { act, cleanup, fireEvent, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { FileExplorer } = await import("../../src/features/files/file-explorer.tsx");
const { FileSearch } = await import("../../src/features/files/file-search.tsx");
const { TContext } = await import("../../src/i18n/context.tsx");
const { translator } = await import("../../src/i18n/index.ts");

import type { AppStore } from "../../src/lib/app-store.ts";

afterEach(cleanup);

/** One name with no break point, longer than a 360 px panel: the host's refusal names it. */
const LONG = "a".repeat(90);
const MESSAGE = `${LONG} does not exist`;

/** A host that refuses every `file.list` below the root and every `file.search` with the long text. */
function host() {
  return {
    hostRequest: async (_host: string, type: string, payload: { dir?: string }) => {
      if (type === "file.list") {
        if (payload.dir === "src") return { ok: false, code: "not_found", message: MESSAGE };
        return {
          ok: true,
          data: { dir: "", entries: [{ name: "src", kind: "dir" }], truncated: false },
        };
      }
      if (type === "file.search") return { ok: false, code: "not_found", message: MESSAGE };
      return { ok: true, data: { target: "session:abc", root: "/r", base: null, files: [] } };
    },
    system: { canOpenPaths: () => false },
    watchChanges: () => () => {},
    scan: { values: () => [], subscribe: () => () => {}, version: 0 },
  } as unknown as AppStore;
}

const alertWith = () =>
  screen.queryAllByRole("alert").find((el) => el.textContent?.includes(LONG)) ?? null;

/** The element of the refusal that holds the text, wherever the screen puts the class. */
const holder = (alert: HTMLElement) => {
  const own = [alert, ...alert.querySelectorAll("*")].filter((el) =>
    [...el.childNodes].some((node) => node.nodeType === 3 && node.textContent?.includes(LONG)),
  );
  return own[0] ?? alert;
};

// #5141: a refusal that names a long path broke inside its words only in the viewer.
describe("a refused folder or search whose text holds a long word breaks inside it (#5141)", () => {
  for (const lang of ["en", "pt-BR"] as const) {
    test(`${lang}: a refused folder`, async () => {
      render(
        <TContext.Provider value={translator(lang)}>
          <FileExplorer store={host()} hostId="h" target="session:abc" />
        </TContext.Provider>,
      );
      await uiIdle();
      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: "src" }));
      });
      await uiIdle();
      const alert = alertWith();
      expect(alert).not.toBeNull();
      expect(holder(alert as HTMLElement).className.includes("wrap-anywhere")).toBe(true);
    });

    test(`${lang}: a refused search`, async () => {
      render(
        <TContext.Provider value={translator(lang)}>
          <FileSearch store={host()} hostId="h" target="session:abc" onOpen={() => {}}>
            <p>the tree</p>
          </FileSearch>
        </TContext.Provider>,
      );
      const field = screen.queryByRole("searchbox", {
        name: lang === "en" ? "Search names" : "Buscar nomes",
      });
      expect(field).not.toBeNull();
      await act(async () => {
        if (field) fireEvent.change(field, { target: { value: "main" } });
      });
      await settle(() => alertWith() !== null);
      const alert = alertWith();
      expect(alert).not.toBeNull();
      expect(holder(alert as HTMLElement).className.includes("wrap-anywhere")).toBe(true);
    });
  }
});
