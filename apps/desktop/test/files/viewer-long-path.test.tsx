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

const NAME = `${"a-very-long-folder-name-".repeat(4)}file.txt`;
const ROOT: FileListing = { dir: "", entries: [{ name: NAME, kind: "file" }], truncated: false };

const host = () =>
  ({
    hostRequest: async (_host: string, type: string, payload: { path?: string }) => {
      if (type === "file.list") return { ok: true, data: ROOT };
      if (type === "file.read") {
        return { ok: true, data: { path: payload.path, text: "hi\n", hash: "h", size: 3 } };
      }
      return { ok: true, data: { target: "session:abc", root: "/r", base: null, files: [] } };
    },
    watchChanges: () => () => {},
    scan: { values: () => [], subscribe: () => () => {}, version: 0 },
    system: { canOpenPaths: () => false, openPath: async () => true, revealPath: async () => true },
  }) as unknown as AppStore;

describe("file viewer: a long path with no spaces (#5033)", () => {
  for (const lang of ["en", "pt-BR"] as const) {
    test(`${lang}: the path in the header breaks inside its words`, async () => {
      render(
        <TContext.Provider value={translator(lang)}>
          <FileExplorer store={host()} hostId="h" target="session:abc" />
        </TContext.Provider>,
      );
      await uiIdle();
      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: NAME }));
      });
      await uiIdle();
      const viewer = screen.queryByRole("region", { name: new RegExp(NAME) });
      expect(viewer).not.toBeNull();
      const path = [...(viewer?.querySelectorAll("span") ?? [])].find(
        (span) => span.textContent === NAME,
      );
      expect(path?.className.includes("wrap-anywhere")).toBe(true);
    });
  }
});
