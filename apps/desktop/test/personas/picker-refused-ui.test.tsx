import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { liveScreen, registerDom } from "../dom.ts";
import { memoryPlatform, seedHosts } from "../fixtures.ts";
import { settleMaybe } from "../wait.ts";

registerDom();
const { act, cleanup, fireEvent, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { AppStore } = await import("../../src/lib/app-store.ts");
const { TContext } = await import("../../src/i18n/context.tsx");
const { PersonaPicker } = await import("../../src/features/personas/ui.ts");

setDefaultTimeout(20_000);
afterEach(cleanup);

/**
 * Issue #5131: a host that refuses its persona list left the picker with only "None" and a toast
 * that goes away, so a person could not tell a host without personas from one that could not be
 * read. The picker now says so beside the select, with Try again.
 */
const WORDS = {
  en: { label: "Persona", failed: "Could not read this host's personas.", retry: "Try again" },
  "pt-BR": {
    label: "Persona",
    failed: "Não foi possível ler as personas deste host.",
    retry: "Tentar de novo",
  },
} as const;

/** A host that refuses the first `refusals` persona lists, then answers with one persona. */
function mount(lang: "en" | "pt-BR", refusals: number) {
  const store = new AppStore(memoryPlatform(false, lang).platform, { baseDelayMs: 600_000 });
  store.i18n.start();
  seedHosts(store, [{ id: "h1", name: "alfa", online: true, features: ["personas"] }]);
  let asked = 0;
  store.hostCommand = (async () => {
    asked += 1;
    if (asked <= refusals) return null;
    return {
      personas: [
        { id: "dev", name: "Developer", description: "d", scope: "host", trusted: true, hash: "h" },
      ],
    };
  }) as never;
  render(
    <TContext.Provider value={store.i18n.t}>
      <PersonaPicker store={store} hostId="h1" label="Persona" value="" onChange={() => {}} />
    </TContext.Provider>,
  );
  const select = () =>
    screen.queryByRole("combobox", { name: "Persona" }) as HTMLSelectElement | null;
  const retry = (name: string) =>
    screen.queryByRole("button", { name }) as HTMLButtonElement | null;
  return { select, retry, asked: () => asked };
}

describe.each(["en", "pt-BR"] as const)("persona-picker-refused (%s)", (lang) => {
  const w = WORDS[lang];

  test("a refused list says so and offers Try again", async () => {
    const { retry } = mount(lang, 1);
    await settleMaybe(() => screen.queryByText(w.failed) !== null, 1500);
    expect(screen.queryByText(w.failed)).not.toBeNull();
    expect(retry(w.retry)).not.toBeNull();
  });

  test("Try again reads the list again, fills the picker and gives it the focus", async () => {
    const { select, retry } = mount(lang, 1);
    await settleMaybe(() => retry(w.retry) !== null, 1500);
    expect(retry(w.retry)).not.toBeNull();
    const button = retry(w.retry) as HTMLButtonElement;
    button.focus();
    await act(async () => {
      fireEvent.click(button);
    });
    await settleMaybe(() => screen.queryByText(w.failed) === null, 1500);
    expect({
      options: [...(select()?.options ?? [])].map((o) => o.textContent),
      focusOnSelect: document.activeElement === select(),
    }).toEqual({ options: [lang === "en" ? "None" : "Nenhuma", "Developer"], focusOnSelect: true });
  });

  test("a second refusal keeps the line and the focus on Try again", async () => {
    const { retry, asked } = mount(lang, 2);
    await settleMaybe(() => retry(w.retry) !== null, 1500);
    expect(retry(w.retry)).not.toBeNull();
    const button = retry(w.retry) as HTMLButtonElement;
    button.focus();
    await act(async () => {
      fireEvent.click(button);
    });
    await settleMaybe(() => asked() === 2 && retry(w.retry)?.disabled === false, 1500);
    expect({
      line: screen.queryByText(w.failed) !== null,
      focusOnRetry: document.activeElement === retry(w.retry),
    }).toEqual({ line: true, focusOnRetry: true });
  });

  test("a host that answers the first time shows no line", async () => {
    const { select } = mount(lang, 0);
    await settleMaybe(() => (select()?.options.length ?? 0) === 2, 1500);
    expect(screen.queryByText(w.failed)).toBeNull();
  });
});

describe.each(["en", "pt-BR"] as const)("persona-picker-refused: another host (%s)", (lang) => {
  const w = WORDS[lang];

  test("a refusal of one host is not shown for the next one while its list is on the way", async () => {
    const store = new AppStore(memoryPlatform(false, lang).platform, { baseDelayMs: 600_000 });
    store.i18n.start();
    seedHosts(store, [
      { id: "h1", name: "alfa", online: true, features: ["personas"] },
      { id: "h2", name: "beta", online: true, features: ["personas"] },
    ]);
    store.hostCommand = ((host: string) =>
      host === "h1" ? Promise.resolve(null) : new Promise(() => {})) as never;
    const picker = (hostId: string) => (
      <TContext.Provider value={store.i18n.t}>
        <PersonaPicker store={store} hostId={hostId} label="Persona" value="" onChange={() => {}} />
      </TContext.Provider>
    );
    const view = render(picker("h1"));
    await settleMaybe(() => screen.queryByText(w.failed) !== null, 1500);
    expect(screen.queryByText(w.failed)).not.toBeNull();
    view.rerender(picker("h2"));
    await act(async () => {});
    expect(screen.queryByText(w.failed)).toBeNull();
  });
});
