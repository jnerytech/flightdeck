import { afterEach, describe, expect, test } from "bun:test";
import type { FileSearchResult } from "@flightdeck/protocol";
import { liveScreen, registerDom } from "../dom.ts";
import { settle } from "../wait.ts";

registerDom();
const { act, cleanup, fireEvent, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { FileSearch } = await import("../../src/features/files/file-search.tsx");
const { TContext } = await import("../../src/i18n/context.tsx");
const { translator } = await import("../../src/i18n/index.ts");

import type { AppStore } from "../../src/lib/app-store.ts";

afterEach(cleanup);

const FOUND: FileSearchResult = {
  mode: "name",
  query: "main",
  matches: [{ path: "src/main.ts" }],
  truncated: false,
};

/** A host that refuses `file.search` while `down` holds, and counts the asks. */
function host() {
  const state = { down: true, asked: 0 };
  const store = {
    hostRequest: async () => {
      state.asked += 1;
      if (state.down) return { ok: false, code: "unavailable", message: "host is busy" };
      return { ok: true, data: FOUND };
    },
    scan: { values: () => [], subscribe: () => () => {}, version: 0 },
  } as unknown as AppStore;
  return { store, state };
}

const show = async (store: AppStore, language: "en" | "pt-BR" = "en") => {
  render(
    <TContext.Provider value={translator(language)}>
      <FileSearch store={store} hostId="h" target="session:abc" onOpen={() => {}}>
        <p>the tree</p>
      </FileSearch>
    </TContext.Provider>,
  );
  const field = screen.queryByRole("searchbox", {
    name: language === "en" ? "Search names" : "Buscar nomes",
  });
  expect(field).not.toBeNull();
  await act(async () => {
    if (field) fireEvent.change(field, { target: { value: "main" } });
  });
  await settle(() => screen.queryByRole("alert") !== null);
};

const retryName = (language: "en" | "pt-BR") =>
  language === "en" ? "Try again" : "Tentar de novo";

describe("file-search-refused: a refused search can be asked again (#5049)", () => {
  for (const language of ["en", "pt-BR"] as const) {
    test(`a refused search has Try again (${language})`, async () => {
      const { store } = host();
      await show(store, language);
      expect(screen.queryByRole("alert")?.textContent?.includes("host is busy")).toBe(true);
      expect(screen.queryByRole("button", { name: retryName(language) })).not.toBeNull();
    });
  }

  test("Try again asks the host again and the focus lands in the matches", async () => {
    const { store, state } = host();
    await show(store);
    const retry = screen.queryByRole("button", { name: "Try again" });
    expect(retry).not.toBeNull();
    state.down = false;
    await act(async () => {
      if (retry) fireEvent.click(retry);
    });
    await settle(() => screen.queryByRole("button", { name: "src/main.ts" }) !== null);
    expect(state.asked).toBe(2);
    expect(screen.queryByRole("alert") === null).toBe(true); // NOSONAR: a boolean keeps a DOM node out of the failure diff
    const hit = screen.queryByRole("button", { name: "src/main.ts" });
    await settle(() => document.activeElement === hit);
  });

  test("a second refusal keeps the alert and the focus on Try again", async () => {
    const { store, state } = host();
    await show(store);
    const retry = screen.queryByRole("button", { name: "Try again" });
    expect(retry).not.toBeNull();
    await act(async () => {
      if (retry) {
        retry.focus();
        fireEvent.click(retry);
      }
    });
    await settle(() => state.asked === 2 && screen.queryByRole("alert") !== null);
    const again = screen.queryByRole("button", { name: "Try again" });
    expect(again).not.toBeNull();
    await settle(() => document.activeElement === again);
  });
});
