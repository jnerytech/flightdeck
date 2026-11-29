import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { liveScreen, registerDom } from "../dom.ts";
import { memoryPlatform, seedHosts } from "../fixtures.ts";
import { waiter } from "../wait.ts";

registerDom();
const { act, cleanup, fireEvent, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { AppStore } = await import("../../src/lib/app-store.ts");
const { TContext } = await import("../../src/i18n/context.tsx");
const { PersonasPage } = await import("../../src/features/personas/page.tsx");

setDefaultTimeout(20_000);
afterEach(cleanup);
const settle = waiter(1500);

/**
 * A name, a description or an instruction with no space in it (a path, a URL) has nowhere to break:
 * on a 360 px window it would run past the card. happy-dom has no layout, so the tests read the
 * classes that let the text break.
 */
const LONG = `https://example.com/${"very-long-path-segment-".repeat(5)}end`;
const BREAKS = /\b(?:break-words|wrap-anywhere|break-all)\b|overflow-wrap:anywhere/;
const breaks = (el: Element | null | undefined) => BREAKS.test(el?.getAttribute("class") ?? "");

const longOne = {
  id: "long",
  name: LONG,
  description: LONG,
  scope: "host",
  trusted: true,
  modified: false,
  hash: "h1",
};

function mount(language: "en" | "pt-BR") {
  const store = new AppStore(memoryPlatform(false, language).platform, { baseDelayMs: 600_000 });
  store.i18n.start();
  seedHosts(store, [{ id: "h1", name: "alfa", online: true, features: ["personas"] }]);
  store.hostCommand = (async () => ({ personas: [longOne] })) as never;
  render(
    <TContext.Provider value={store.i18n.t}>
      <PersonasPage store={store} go={() => {}} />
    </TContext.Provider>,
  );
}

describe.each([
  ["en", "New persona", "Instructions"],
  ["pt-BR", "Nova persona", "Instruções"],
] as const)("personas-long-text (%s)", (lang, newLabel, bodyLabel) => {
  test("a persona row lets a long name and a long description break", async () => {
    mount(lang);
    await settle(() => document.querySelector("[data-name]") !== null);
    const name = document.querySelector("[data-name]");
    const description = document.querySelector("[data-slot='persona-row'] p");
    expect({
      shown: name?.textContent === LONG && description?.textContent === LONG,
      // A flex item's minimum width is its longest word: only `min-w-0` lets the name shrink below it.
      nameBreaks: breaks(name) && name?.classList.contains("min-w-0") === true,
      descriptionBreaks: breaks(description),
    }).toEqual({ shown: true, nameBreaks: true, descriptionBreaks: true });
  });

  test("the editor's preview of the instructions lets a long word break", async () => {
    mount(lang);
    await settle(() => document.querySelector("[data-name]") !== null);
    await act(async () => fireEvent.click(screen.getByRole("button", { name: newLabel })));
    const field = screen.getByLabelText(bodyLabel) as HTMLTextAreaElement;
    await act(async () => fireEvent.change(field, { target: { value: LONG } }));
    const shown = [...document.querySelectorAll("section p.font-mono")].find(
      (p) => p.textContent === LONG,
    );
    expect({ shown: shown !== undefined, breaks: breaks(shown) }).toEqual({
      shown: true,
      breaks: true,
    });
  });
});
