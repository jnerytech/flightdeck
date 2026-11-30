import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { liveScreen, registerDom } from "../dom.ts";
import { memoryPlatform, seedHosts } from "../fixtures.ts";
import { waiter } from "../wait.ts";

registerDom();
const { cleanup, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { AppStore } = await import("../../src/lib/app-store.ts");
const { TContext } = await import("../../src/i18n/context.tsx");
const { SnippetsPage } = await import("../../src/features/snippets/page.tsx");
const { SnippetPicker } = await import("../../src/features/snippets/snippet-picker.tsx");

setDefaultTimeout(20_000);
afterEach(cleanup);
const settle = waiter(1500);

/**
 * A name, a path or an error with no space in it (a path, a URL) has nowhere to break: on a 360 px
 * window it would run past its box. happy-dom has no layout, so the tests read the classes that let
 * the text break.
 */
const LONG = `https://example.com/${"very-long-path-segment-".repeat(5)}end`;
const BREAKS = /\b(?:break-words|wrap-anywhere|break-all)\b|overflow-wrap:anywhere/;
const breaks = (el: Element | null | undefined) => BREAKS.test(el?.getAttribute("class") ?? "");

const longOne = {
  id: "s1",
  name: LONG,
  type: "command",
  run: "echo hi",
  scope: "host",
  source: "daemon",
  favorite: false,
  tags: [LONG],
  vars: {},
};

function mount(
  language: "en" | "pt-BR",
  ui: (store: InstanceType<typeof AppStore>) => React.ReactNode,
) {
  const store = new AppStore(memoryPlatform(false, language).platform, { baseDelayMs: 600_000 });
  store.i18n.start();
  seedHosts(store, [{ id: "h1", name: "alfa", online: true, features: ["snippets"] }]);
  const listed = {
    snippets: [longOne],
    file: { path: LONG, trusted: false, hash: "h", errors: [LONG] },
  };
  store.hostCommand = (async () => listed) as never;
  // The picker reads the list quietly, through the request that returns the host's answer (#5187).
  store.hostRequest = (async () => ({ ok: true, data: listed })) as never;
  render(<TContext.Provider value={store.i18n.t}>{ui(store)}</TContext.Provider>);
}

describe.each(["en", "pt-BR"] as const)("snippets-long-text (%s)", (lang) => {
  test("a snippet row lets a long name break and shrink below its longest word", async () => {
    mount(lang, (store) => <SnippetsPage store={store} go={() => {}} />);
    await settle(() => document.querySelector("[data-name]") !== null);
    const name = document.querySelector("[data-name]");
    const tag = Array.from(name?.parentElement?.querySelectorAll("span") ?? []).find(
      (s) => s !== name && s.textContent === LONG,
    );
    // A flex item's minimum width is its longest word: only `min-w-0` lets it shrink below it.
    const shrinks = (el: Element | null | undefined) =>
      breaks(el) && el?.classList.contains("min-w-0") === true;
    expect({
      shown: name?.textContent === LONG && tag !== undefined,
      nameBreaks: shrinks(name),
      tagBreaks: shrinks(tag),
    }).toEqual({ shown: true, nameBreaks: true, tagBreaks: true });
  });

  test("the snippets file's path and its errors break inside the box", async () => {
    mount(lang, (store) => <SnippetsPage store={store} go={() => {}} />);
    await settle(() => document.querySelector("[data-name]") !== null);
    const path = Array.from(document.querySelectorAll("p")).find(
      (p) => p.textContent?.includes(LONG) && p.className.includes("font-mono"),
    );
    const error = Array.from(document.querySelectorAll("li")).find(
      (li) => li.textContent === LONG && li.closest("ul")?.className.includes("text-destructive"),
    );
    expect({ path: breaks(path), error: breaks(error) }).toEqual({ path: true, error: true });
  });

  test("the picker lets a long snippet name break inside its option", async () => {
    mount(lang, (store) => (
      <SnippetPicker store={store} hostId="h1" onPick={() => {}} onClose={() => {}} />
    ));
    await settle(() => screen.queryAllByRole("option").length > 0);
    const option = screen.queryAllByRole("option")[0];
    // The dialog is a grid: its item's minimum width is the longest word unless the wrap is `anywhere`.
    expect({
      shown: option?.textContent === LONG,
      breaks: /\bwrap-anywhere\b|\bbreak-all\b|overflow-wrap:anywhere/.test(
        option?.getAttribute("class") ?? "",
      ),
    }).toEqual({ shown: true, breaks: true });
  });
});
