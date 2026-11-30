import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { useRef } from "react";
import { liveScreen, registerDom } from "../dom.ts";
import { memoryPlatform, seedHosts } from "../fixtures.ts";
import { waiter } from "../wait.ts";

registerDom();
const { act, cleanup, fireEvent, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { AppStore } = await import("../../src/lib/app-store.ts");
const { TContext } = await import("../../src/i18n/context.tsx");
const { FileImport } = await import("../../src/features/snippets/file-import.tsx");
const { HistoryImport } = await import("../../src/features/snippets/history-import.tsx");
const { SnippetUse } = await import("../../src/features/snippets/snippet-use.tsx");
const { PromptMenu } = await import("../../src/features/snippets/prompt-menu.tsx");

setDefaultTimeout(20_000);
afterEach(cleanup);
const settle = waiter(1500);

/**
 * A name, a command or a description with no space in it (a path, a URL) has nowhere to break: on a
 * 360 px window it would run past its box. happy-dom has no layout, so the tests read the classes
 * that let the text break.
 */
const LONG = `https://example.com/${"very-long-path-segment-".repeat(5)}end`;
const BREAKS = /\b(?:break-words|wrap-anywhere|break-all)\b|overflow-wrap:anywhere/;
const breaks = (el: Element | null | undefined) => BREAKS.test(el?.getAttribute("class") ?? "");
// A flex item's minimum width is its longest word: only `min-w-0` lets it shrink below it.
const shrinks = (el: Element | null | undefined) =>
  breaks(el) && el?.classList.contains("min-w-0") === true;

const longSnippet = {
  id: "s1",
  name: LONG,
  type: "command",
  run: "echo hi",
  scope: "host",
  source: "daemon",
  favorite: false,
  tags: [],
  vars: {},
  fields: [],
};

function makeStore(language: "en" | "pt-BR") {
  const store = new AppStore(memoryPlatform(false, language).platform, { baseDelayMs: 600_000 });
  store.i18n.start();
  seedHosts(store, [{ id: "h1", name: "alfa", online: true, features: ["snippets"] }]);
  return store;
}
const withT = (store: InstanceType<typeof AppStore>, ui: React.ReactNode) => (
  <TContext.Provider value={store.i18n.t}>{ui}</TContext.Provider>
);

function MenuHarness() {
  const input = useRef<HTMLTextAreaElement>(null);
  return (
    <>
      <textarea ref={input} aria-label="box" defaultValue="/" />
      <PromptMenu
        prompts={{
          list: async () => [{ key: "s1", name: "revisar", description: LONG }],
          fill: async () => "",
        }}
        text="/"
        label="Snippets"
        onFill={() => {}}
        input={input}
      />
    </>
  );
}

describe.each(["en", "pt-BR"] as const)("prompt library long text (%s)", (lang) => {
  test("the file import lets a long snippet name, a long left-out entry and a long refusal break", async () => {
    const store = makeStore(lang);
    store.hostRequest = (async (_host: string, command: string) =>
      command === "snippets.parse"
        ? {
            ok: true,
            data: { snippets: [{ name: LONG, type: "command", run: "x" }], errors: [LONG] },
          }
        : { ok: false, code: "invalid", message: LONG }) as never;
    render(withT(store, <FileImport store={store} hostId="h1" onImported={() => {}} />));
    const input = document.querySelector("input[type=file]") as HTMLInputElement;
    await act(async () => {
      fireEvent.change(input, { target: { files: [new File(["x"], "s.yaml")] } });
    });
    await settle(() => document.querySelectorAll("li").length >= 2);
    const t = store.i18n.t;
    const name = within(screen.getByRole("list", { name: t("snippets.file.found") })).getByRole(
      "listitem",
    );
    const left = within(screen.getByRole("list", { name: t("snippets.file.errors") })).getByRole(
      "listitem",
    );
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: t("snippets.file.import") }));
    });
    await settle(() => document.querySelector("[role=status] p") !== null);
    const lines = Array.from(document.querySelectorAll("[role=status] p"));
    expect({
      shown: name?.textContent === LONG && left?.textContent === LONG,
      name: breaks(name),
      left: breaks(left),
      refusals: lines.length > 1 && lines.every(breaks),
    }).toEqual({ shown: true, name: true, left: true, refusals: true });
  });

  test("the history import lets a long command break, ticked or locked", async () => {
    const store = makeStore(lang);
    // The panel reads the history quietly, through the request that returns the host's answer (#5193).
    store.hostRequest = (async () => ({
      ok: true,
      data: {
        candidates: [
          { id: "1", command: LONG, count: 2, flagged: [] },
          { id: "2", command: LONG, count: 1, flagged: ["aws_access_key"] },
        ],
        created: [],
      },
    })) as never;
    render(withT(store, <HistoryImport store={store} hostId="h1" onImported={() => {}} />));
    await settle(() => document.querySelectorAll("li").length === 2);
    const [free, locked] = Array.from(document.querySelectorAll("li"));
    const label = free?.querySelector("label");
    const hidden = Array.from(locked?.querySelectorAll("span") ?? []).find(
      (s) => s.textContent === LONG,
    );
    expect({
      shown: label?.textContent === LONG && hidden !== undefined,
      label: shrinks(label),
      locked: shrinks(hidden),
    }).toEqual({ shown: true, label: true, locked: true });
  });

  test("the use dialog's title lets a long snippet name break anywhere", async () => {
    const store = makeStore(lang);
    render(
      withT(
        store,
        <SnippetUse
          store={store}
          choice={{ hostId: "h1", snippetId: "s1", snippet: longSnippet as never }}
          onClose={() => {}}
        />,
      ),
    );
    await settle(() => document.querySelector("[role=dialog] h2") !== null);
    const title = document.querySelector("[role=dialog] h2");
    // The dialog is a grid: its item's minimum width is the longest word unless the wrap is `anywhere`.
    expect({
      shown: title?.textContent?.includes(LONG) === true,
      breaks: /\bwrap-anywhere\b|\bbreak-all\b|overflow-wrap:anywhere/.test(
        title?.getAttribute("class") ?? "",
      ),
    }).toEqual({ shown: true, breaks: true });
  });

  // #5271: the text of a prompt reads as the library row reads it: line breaks and spaces kept,
  // ordinary words whole, only a word longer than the box broken.
  const keepsText = (el: Element | null | undefined) => {
    const classes = el?.getAttribute("class") ?? "";
    return {
      keepsBreaks: /\bwhitespace-pre-wrap\b/.test(classes),
      wrapsLongWord: /\bwrap-anywhere\b/.test(classes),
      noWordCut: !/\bbreak-all\b/.test(classes),
    };
  };
  const KEPT = { keepsBreaks: true, wrapsLongWord: true, noWordCut: true };
  const MULTI = `first line\n  indented line\n${LONG}`;

  test("the use dialog shows a prompt's text with its line breaks and whole words (#5271)", async () => {
    const store = makeStore(lang);
    const prompt = { ...longSnippet, name: "revisar", type: "prompt", run: undefined, text: MULTI };
    render(
      withT(
        store,
        <SnippetUse
          store={store}
          choice={{ hostId: "h1", snippetId: "s1", snippet: prompt as never }}
          onClose={() => {}}
        />,
      ),
    );
    await settle(() => document.querySelector("[role=dialog] h2") !== null);
    const text = Array.from(document.querySelectorAll("[role=dialog] p")).find(
      (p) => p.textContent === MULTI,
    );
    expect({ shown: text !== undefined, ...keepsText(text) }).toEqual({ shown: true, ...KEPT });
  });

  test("the history import shows a multi-line command with its line breaks and whole words (#5271)", async () => {
    const store = makeStore(lang);
    store.hostRequest = (async () => ({
      ok: true,
      data: {
        candidates: [
          { id: "1", command: MULTI, count: 2, flagged: [] },
          { id: "2", command: MULTI, count: 1, flagged: ["aws_access_key"] },
        ],
        created: [],
      },
    })) as never;
    render(withT(store, <HistoryImport store={store} hostId="h1" onImported={() => {}} />));
    await settle(() => document.querySelectorAll("li").length === 2);
    const [free, locked] = Array.from(document.querySelectorAll("li"));
    const label = free?.querySelector("label");
    const hidden = Array.from(locked?.querySelectorAll("span") ?? []).find(
      (s) => s.textContent === MULTI,
    );
    expect({
      shown: label?.textContent === MULTI && hidden !== undefined,
      label: keepsText(label),
      locked: keepsText(hidden),
    }).toEqual({ shown: true, label: KEPT, locked: KEPT });
  });

  test("the / menu lets a long description of the selected item break", async () => {
    const store = makeStore(lang);
    await act(async () => {
      render(withT(store, <MenuHarness />));
    });
    await settle(() => screen.queryByTestId("prompt-menu-description") !== null);
    const description = screen.queryByTestId("prompt-menu-description");
    expect({ shown: description?.textContent === LONG, breaks: breaks(description) }).toEqual({
      shown: true,
      breaks: true,
    });
  });
});
