import { afterEach, describe, expect, test } from "bun:test";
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

const ROOT: FileListing = {
  dir: "",
  entries: [{ name: "README.md", kind: "file" }],
  truncated: false,
};

/** A host whose first `file.read` is refused and whose next ones answer. */
function host() {
  let reads = 0;
  return {
    hostRequest: async (_host: string, type: string, payload: { path?: string }) => {
      if (type === "file.list") return { ok: true, data: ROOT };
      if (type === "file.read") {
        reads += 1;
        if (reads === 1) return { ok: false, code: "unavailable", message: "host is busy" };
        return { ok: true, data: { path: payload.path, text: "hello\n", hash: "h", size: 6 } };
      }
      return { ok: true, data: { target: "session:abc", root: "/r", base: null, files: [] } };
    },
    watchChanges: () => () => {},
    scan: { values: () => [], subscribe: () => () => {}, version: 0 },
    system: { canOpenPaths: () => false, openPath: async () => true, revealPath: async () => true },
  } as unknown as AppStore;
}

const WORDS = {
  en: { retry: "Try again", viewer: "File README.md" },
  "pt-BR": { retry: "Tentar de novo", viewer: "Arquivo README.md" },
} as const;

describe("file viewer: a refused read (#5032)", () => {
  for (const lang of ["en", "pt-BR"] as const) {
    test(`${lang}: the refusal is an alert and Try again keeps the focus in the viewer`, async () => {
      render(
        <TContext.Provider value={translator(lang)}>
          <FileExplorer store={host()} hostId="h" target="session:abc" />
        </TContext.Provider>,
      );
      await uiIdle();
      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: "README.md" }));
      });
      await uiIdle();
      const alert = screen.queryByRole("alert");
      expect(alert?.textContent?.includes("host is busy")).toBe(true);
      const retry = screen.queryByRole("button", { name: WORDS[lang].retry });
      expect(retry).not.toBeNull();
      await act(async () => {
        // A keyboard user presses it with the focus on it.
        retry?.focus();
        if (retry) fireEvent.click(retry);
      });
      await uiIdle();
      const viewer = screen.queryByRole("region", { name: WORDS[lang].viewer });
      expect(viewer).not.toBeNull();
      expect(document.activeElement === viewer).toBe(true);
    });
  }
});
