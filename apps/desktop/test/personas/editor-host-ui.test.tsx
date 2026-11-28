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

/** The Personas page with its editor open on host "alfa"; a second host "beta" can stay online. */
async function openEditor(
  language: "en" | "pt-BR",
  words: (typeof WORDS)[keyof typeof WORDS],
  second = true,
) {
  const store = new AppStore(memoryPlatform(false, language).platform, { baseDelayMs: 600_000 });
  store.i18n.start();
  const features = ["personas"];
  seedHosts(store, [
    { id: "h1", name: "alfa", features },
    ...(second ? [{ id: "h2", name: "beta", features }] : []),
  ]);
  store.hostCommand = (async (_host: string, type: string) =>
    type === "personas.list" ? { personas: [] } : null) as never;
  const saves: string[] = [];
  store.hostRequest = (async (host: string) => {
    saves.push(host);
    return { ok: false, code: "offline", message: "unknown host" };
  }) as never;
  render(
    <TContext.Provider value={store.i18n.t}>
      <PersonasPage store={store} go={() => {}} />
    </TContext.Provider>,
  );
  const press = async (name: string) => {
    const button = screen.queryByRole("button", { name });
    expect(button).not.toBeNull();
    await act(async () => {
      fireEvent.click(button as HTMLElement);
    });
  };
  const type = async (label: string, value: string) => {
    const box = screen.queryByLabelText(label);
    expect(box).not.toBeNull();
    await act(async () => {
      fireEvent.change(box as HTMLElement, { target: { value } });
    });
  };
  await settle(() => screen.queryByRole("button", { name: words.add }) !== null);
  await press(words.add);
  await type(words.id, "qa");
  await type(words.name, "Meu QA");
  await type(words.description, "Escreve o teste antes");
  await type(words.body, "Escreva o teste antes.");
  const goOffline = async (id: string) => {
    await act(async () => {
      (store as unknown as { update(p: object): void }).update({
        hosts: store.getState().hosts.map((h) => (h.id === id ? { ...h, status: "offline" } : h)),
      });
    });
  };
  return { press, goOffline, saves, typed: () => nameBox()?.value };
}

const nameBox = () => screen.queryByLabelText(/^(Name|Nome)$/) as HTMLInputElement | null;

const WORDS = {
  en: {
    add: "New persona",
    id: "Id",
    name: "Name",
    description: "Description",
    body: "Instructions",
    save: "Save persona",
    noHost: "No connected host with personas",
    kept: "alfa is offline. What you typed is kept; Save works once it is back.",
    offline: "The host is offline",
  },
  "pt-BR": {
    add: "Nova persona",
    id: "Id",
    name: "Nome",
    description: "Descrição",
    body: "Instruções",
    save: "Salvar persona",
    noHost: "Nenhum host conectado com personas",
    kept: "alfa está offline. O que você escreveu fica guardado; Salvar volta a funcionar quando ele reconectar.",
    offline: "O host está offline",
  },
} as const;

// Issue #4614: an open editor keeps its host, and its text, when the host goes offline.
// Issue #4615: a refused Save with no reason says what happened in the app's language.
describe.each(["en", "pt-BR"] as const)("persona editor and its host (%s)", (language) => {
  const words = WORDS[language];

  test("the only host goes offline: the form and its text stay, and a line says so", async () => {
    const page = await openEditor(language, words, false);
    await page.goOffline("h1");
    expect([
      page.typed(),
      screen.queryByText(words.noHost) === null,
      screen.queryByText(words.kept) !== null,
    ]).toEqual(["Meu QA", true, true]);
  });

  test("another online host does not take the editor's Save", async () => {
    const page = await openEditor(language, words);
    await page.goOffline("h1");
    await page.press(words.save);
    await settle(() => page.saves.length > 0);
    expect(page.saves).toEqual(["h1"]);
  });

  test("a Save refused as offline says the host is offline, not the raw message", async () => {
    const page = await openEditor(language, words);
    await page.press(words.save);
    await settle(() => screen.queryByRole("alert") !== null);
    const said = screen.queryByRole("alert")?.textContent ?? "";
    expect([said.includes(words.offline), said.startsWith("unknown host")]).toEqual([true, false]);
  });
});
