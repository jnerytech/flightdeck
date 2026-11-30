import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { liveScreen, registerDom } from "../dom.ts";
import { memoryPlatform, seedHosts } from "../fixtures.ts";
import { settleMaybe, stays, waiter } from "../wait.ts";

registerDom();
const { act, cleanup, fireEvent, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { AppStore } = await import("../../src/lib/app-store.ts");
const { TContext } = await import("../../src/i18n/context.tsx");
const { SnippetsPage } = await import("../../src/features/snippets/page.tsx");

setDefaultTimeout(20_000);
afterEach(cleanup);
const settle = waiter(1500);

const WORDS = {
  en: {
    search: "Search snippet",
    two: "2 snippets",
    one: "1 snippet",
    none: "No snippets found",
  },
  "pt-BR": {
    search: "Buscar snippet",
    two: "2 snippets",
    one: "1 snippet",
    none: "Nenhum snippet encontrado",
  },
} as const;

const make = (name: string) => ({
  id: name,
  name,
  type: "command",
  run: `echo ${name}`,
  scope: "host",
  source: "daemon",
  favorite: false,
  tags: [],
  vars: {},
});

/** The Snippets page over a fake host with `eco` and `status`; its list follows the search. `refuse` makes the read fail. */
function mount(language: "en" | "pt-BR", refuse = false, withHost = true) {
  const store = new AppStore(memoryPlatform(false, language).platform, { baseDelayMs: 600_000 });
  store.i18n.start();
  if (withHost)
    seedHosts(store, [{ id: "h1", name: "alfa", online: true, features: ["snippets"] }]);
  store.hostCommand = (async (_host: string, _type: string, payload: { query?: string }) => {
    if (refuse) return null;
    const all = [make("eco"), make("status")];
    return {
      snippets: payload.query ? all.filter((s) => s.name.includes(payload.query as string)) : all,
      file: null,
    };
  }) as never;
  render(
    <TContext.Provider value={store.i18n.t}>
      <SnippetsPage store={store} go={() => {}} />
    </TContext.Provider>,
  );
}

/** What the page's always-present status line says. */
const said = () => document.querySelector('[data-slot="snippets-live"]')?.textContent ?? null;
const search = async (label: string, value: string) => {
  await act(async () => {
    fireEvent.change(screen.queryByLabelText(label) as HTMLElement, { target: { value } });
  });
};

// Issue #5426: a screen reader hears how many snippets a read found, or that none matches.
describe.each(["en", "pt-BR"] as const)("snippets-ui: the result is announced (%s)", (language) => {
  const w = WORDS[language];

  test("the page says how many snippets the list holds, then how many the search left", async () => {
    mount(language);
    await settleMaybe(() => said() === w.two, 1500);
    expect(said()).toBe(w.two);
    await search(w.search, "eco");
    await settleMaybe(() => said() === w.one, 1500);
    expect(said()).toBe(w.one);
  });

  test("a search that matches none says so", async () => {
    mount(language);
    await settleMaybe(() => said() === w.two, 1500);
    expect(said()).toBe(w.two);
    await search(w.search, "zzz");
    await settleMaybe(() => said() === w.none, 1500);
    expect(said()).toBe(w.none);
  });

  test("a refused read says nothing: the error speaks for itself", async () => {
    mount(language, true);
    await settle(() => screen.queryByRole("alert") !== null);
    expect(said()).toBe("");
  });

  test("with no host nothing was searched: the status line stays empty beside the no-host state", async () => {
    mount(language, false, false);
    await stays(() => said() === "", 400, "the status line stayed empty");
  });
});
