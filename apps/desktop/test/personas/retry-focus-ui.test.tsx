import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { liveScreen, registerDom } from "../dom.ts";
import { memoryPlatform, seedHosts } from "../fixtures.ts";
import { settle, uiIdle } from "../wait.ts";

registerDom();
const { act, cleanup, fireEvent, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { AppStore } = await import("../../src/lib/app-store.ts");
const { TContext } = await import("../../src/i18n/context.tsx");
const { PersonasPage } = await import("../../src/features/personas/page.tsx");

setDefaultTimeout(20_000);
afterEach(cleanup);

// Issue #5257: Try again takes the button that was pressed; the focus stays in the page.
const WORDS = {
  en: { failed: "Could not read this host's personas.", retry: "Try again", edit: "Edit QA" },
  "pt-BR": {
    failed: "Não foi possível ler as personas deste host.",
    retry: "Tentar de novo",
    edit: "Editar QA",
  },
} as const;

const qa = {
  id: "qa",
  name: "QA",
  description: "Writes the failing test first",
  scope: "host",
  trusted: true,
  modified: false,
};

/** The Personas page of a host that refuses the first `refusals` lists, then answers with one persona. */
function mount(language: "en" | "pt-BR", refusals: number) {
  const store = new AppStore(memoryPlatform(false, language).platform, { baseDelayMs: 600_000 });
  store.i18n.start();
  seedHosts(store, [{ id: "h1", name: "alfa", online: true, features: ["personas"] }]);
  let asked = 0;
  store.hostCommand = (async (_host: string, type: string) => {
    if (type !== "personas.list") return null;
    asked += 1;
    return asked <= refusals ? null : { personas: [qa] };
  }) as never;
  render(
    <TContext.Provider value={store.i18n.t}>
      <PersonasPage store={store} go={() => {}} />
    </TContext.Provider>,
  );
}

const where = () =>
  `the focus is on ${document.activeElement?.tagName}: ${document.activeElement?.textContent?.slice(0, 30)}`;

/** Focuses the button and presses it, as the keyboard does. */
const pressRetry = async (name: string) => {
  const button = screen.queryByRole("button", { name }) as HTMLElement;
  expect(button).not.toBeNull();
  button.focus();
  await act(async () => {
    fireEvent.click(button);
  });
};

describe.each(["en", "pt-BR"] as const)("personas: focus after Try again (%s)", (language) => {
  const w = WORDS[language];

  test("a read refused again leaves the focus on the new Try again button", async () => {
    mount(language, 2);
    await settle(() => screen.queryByText(w.failed) !== null);
    await pressRetry(w.retry);
    await uiIdle();
    await settle(() => screen.queryByText(w.failed) !== null);
    const now = document.activeElement;
    expect(now?.tagName === "BUTTON" && now.textContent === w.retry, where()).toBe(true);
  });

  test("a read that answers moves the focus into the list", async () => {
    mount(language, 1);
    await settle(() => screen.queryByText(w.failed) !== null);
    await pressRetry(w.retry);
    await settle(() => screen.queryByRole("button", { name: w.edit }) !== null);
    await uiIdle();
    const list = screen.queryByRole("list", { name: "Personas" });
    expect(list?.contains(document.activeElement), where()).toBe(true);
  });

  test("a focus the person moved to the Project select meanwhile stays there", async () => {
    mount(language, 1);
    await settle(() => screen.queryByText(w.failed) !== null);
    const select = screen.getByLabelText(language === "en" ? "Project" : "Projeto");
    await pressRetry(w.retry);
    await act(async () => {
      select.focus();
    });
    await settle(() => screen.queryByRole("button", { name: w.edit }) !== null);
    await uiIdle();
    expect(document.activeElement === select, where()).toBe(true);
  });
});
