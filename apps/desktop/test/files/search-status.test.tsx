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

const PATHS = ["a.ts", "b.ts", "c.ts"];

/** A host that answers a search with the first `count` of three files, after `hold` resolves. */
function host(count: number, hold?: Promise<void>, truncated = false) {
  const answer: FileSearchResult = {
    mode: "name",
    query: "ts",
    matches: PATHS.slice(0, count).map((path) => ({ path })),
    truncated,
  };
  return {
    hostRequest: async () => {
      await hold;
      return { ok: true, data: answer };
    },
    scan: { values: () => [], subscribe: () => () => {}, version: 0 },
  } as unknown as AppStore;
}

const search = async (store: AppStore, language: "en" | "pt-BR") => {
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
    if (field) fireEvent.change(field, { target: { value: "ts" } });
  });
};

/** What the status regions on screen say, joined. */
const status = () =>
  screen
    .queryAllByRole("status")
    .map((region) => region.textContent ?? "")
    .join("|");

describe("file-search-status: the search says what it found aloud (#5050)", () => {
  test("Searching… is a status while the host has not answered", async () => {
    let release = () => {};
    const store = host(
      1,
      new Promise<void>((resolve) => {
        release = resolve;
      }),
    );
    await search(store, "en");
    await settle(() => screen.queryByText("Searching…") !== null);
    expect(status()).toBe("Searching…");
    release();
    await settle(() => screen.queryByRole("button", { name: "a.ts" }) !== null);
  });

  test("no match reads Nothing found. as a status, in both languages", async () => {
    await search(host(0), "en");
    await settle(() => screen.queryByText("Nothing found.") !== null);
    expect(status()).toBe("Nothing found.");
    cleanup();
    await search(host(0), "pt-BR");
    await settle(() => screen.queryByText("Nada encontrado.") !== null);
    expect(status()).toBe("Nada encontrado.");
  });

  test("the status counts the matches, and says when the list is cut", async () => {
    const counted = async (count: number, language: "en" | "pt-BR", truncated = false) => {
      cleanup();
      await search(host(count, undefined, truncated), language);
      await settle(() => screen.queryByRole("button", { name: "a.ts" }) !== null);
      return status();
    };
    expect(await counted(1, "en")).toBe("1 match");
    expect(await counted(3, "en", true)).toBe(
      "3 matches More matches than shown here. Narrow the search.",
    );
    expect(await counted(1, "pt-BR")).toBe("1 resultado");
    expect(await counted(3, "pt-BR")).toBe("3 resultados");
  });
});
