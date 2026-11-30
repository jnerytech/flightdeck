import { afterEach, describe, expect, test } from "bun:test";
import type { DepResult } from "@flightdeck/protocol";
import { liveScreen, registerDom } from "../dom.ts";

registerDom();
const { act, cleanup, fireEvent, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { TContext } = await import("../../src/i18n/context.tsx");
const { translator } = await import("../../src/i18n/index.ts");
const { MissingToolsCards } = await import("../../src/features/deps/missing-tools-cards.tsx");
const { SetupSettings } = await import("../../src/features/setup/index.ts");

afterEach(cleanup);

// One word, no space: a hostname with dashes, the only way to fit a narrow window is to break inside it.
const HOST = `desktop-${"with-a-very-long-name-".repeat(4)}that-never-ends`;
const BREAKS = /\b(?:wrap-anywhere|break-all)\b/;

function mount(lang: "en" | "pt-BR") {
  const data = new Map<string, string>();
  const storage = {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
  } as never;
  const store = { setup: new SetupSettings(storage), openLink: () => {} } as never;
  const missing = {
    id: "gh",
    group: "required",
    state: "missing",
    breaks: [],
    fix: [{ label: "Install", url: "https://cli.github.com" }],
  } as unknown as DepResult;
  render(
    <TContext.Provider value={translator(lang)}>
      <MissingToolsCards
        store={store}
        hosts={[{ id: "h1", name: HOST, status: "online" } as never]}
        deps={{ h1: { items: [missing] } } as never}
      />
    </TContext.Provider>,
  );
}

const breaks = (el: Element | null | undefined) => BREAKS.test(el?.getAttribute("class") ?? "");
const hostLine = (like: RegExp) =>
  [...document.querySelectorAll("p, a")].find((el) => like.test(el.textContent ?? ""));

describe.each(["en", "pt-BR"] as const)(
  "missing-tools-wrap-ui: a long host name breaks inside the card (#5296, %s)",
  (language) => {
    test("the card's title and its install link break a long host name", () => {
      mount(language);
      const title = hostLine(new RegExp(`^[^.]*${HOST}$`));
      const link = document.querySelector("a[href]");
      expect({
        titleShown: title !== undefined,
        titleBreaks: breaks(title),
        linkNamesHost: (link?.textContent ?? "").includes(HOST),
        linkBreaks: breaks(link),
      }).toEqual({ titleShown: true, titleBreaks: true, linkNamesHost: true, linkBreaks: true });
    });

    test("the Undo line of a dismissed card breaks it too", async () => {
      mount(language);
      const dismiss = document.querySelector<HTMLElement>("aside button");
      await act(async () => {
        if (dismiss) fireEvent.click(dismiss);
      });
      const undo = screen.queryByRole("button", { name: /^(Undo|Desfazer)/ });
      const line = undo?.previousElementSibling;
      expect({
        undoShown: undo !== null,
        namesHost: (line?.textContent ?? "").includes(HOST),
        breaks: breaks(line),
      }).toEqual({ undoShown: true, namesHost: true, breaks: true });
    });
  },
);
