import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { liveScreen, registerDom } from "../dom.ts";
import { memoryPlatform, seedHosts } from "../fixtures.ts";
import { waiter } from "../wait.ts";

registerDom();
const { act, cleanup, fireEvent, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { AppStore } = await import("../../src/lib/app-store.ts");
const { TContext } = await import("../../src/i18n/context.tsx");
const { PersonaPicker } = await import("../../src/features/personas/ui.ts");

setDefaultTimeout(20_000);
afterEach(cleanup);
const settle = waiter(1500);

/**
 * Issue #4775: a value the picker holds that no host lists (a persona removed since the value was
 * stored: a column's default, a client's default) shows as a blank select while it is still the
 * value that gets sent. The picker offers it by its id, as the board's pin list does for a document
 * the library no longer holds.
 */
const WORDS = {
  en: { label: "Persona", none: "None", gone: "gone-qa (not listed)" },
  "pt-BR": { label: "Persona", none: "Nenhuma", gone: "gone-qa (fora da lista)" },
} as const;

function mount(lang: "en" | "pt-BR", value: string, idsOnly = false) {
  const store = new AppStore(memoryPlatform(false, lang).platform, { baseDelayMs: 600_000 });
  store.i18n.start();
  seedHosts(store, [{ id: "h1", name: "alfa", online: true, features: ["personas"] }]);
  store.hostCommand = (async () => ({
    personas: [
      { id: "dev", name: "Developer", description: "d", scope: "host", trusted: true, hash: "h" },
    ],
  })) as never;
  const changes: string[] = [];
  render(
    <TContext.Provider value={store.i18n.t}>
      <PersonaPicker
        store={store}
        hostId="h1"
        label="Persona"
        value={value}
        idsOnly={idsOnly}
        onChange={(v) => changes.push(v)}
      />
    </TContext.Provider>,
  );
  const select = () => screen.getByRole("combobox", { name: "Persona" }) as HTMLSelectElement;
  const optionTexts = () => [...select().options].map((o) => o.textContent);
  return { select, optionTexts, changes };
}

describe.each(["en", "pt-BR"] as const)("persona-picker-unlisted (%s)", (lang) => {
  const w = WORDS[lang];

  test("a value no host lists is offered by its id and stays the chosen one", async () => {
    const { select, optionTexts } = mount(lang, "host:gone-qa");
    await settle(() => optionTexts().includes("Developer"));
    expect({ chosen: select().value, options: optionTexts() }).toEqual({
      chosen: "host:gone-qa",
      options: [w.none, "Developer", w.gone],
    });
  });

  test("a plain id no host lists is offered the same way", async () => {
    const { select, optionTexts } = mount(lang, "gone-qa", true);
    await settle(() => optionTexts().includes("Developer"));
    expect({ chosen: select().value, options: optionTexts() }).toEqual({
      chosen: "gone-qa",
      options: [w.none, "Developer", w.gone],
    });
  });

  test("an app persona the app no longer keeps is offered the same way", async () => {
    const { select, optionTexts } = mount(lang, "app:gone-qa");
    await settle(() => optionTexts().includes("Developer"));
    expect({ chosen: select().value, options: optionTexts() }).toEqual({
      chosen: "app:gone-qa",
      options: [w.none, "Developer", w.gone],
    });
  });

  test("a value the host lists adds no extra option", async () => {
    const { optionTexts } = mount(lang, "host:dev");
    await settle(() => optionTexts().includes("Developer"));
    expect(optionTexts()).toEqual([w.none, "Developer"]);
  });

  test("before the host answers nothing is invented for a value it may still list", () => {
    const { optionTexts } = mount(lang, "host:gone-qa");
    expect(optionTexts()).toEqual([w.none]);
  });

  test("choosing None leaves the value unlisted behind", async () => {
    const { select, optionTexts, changes } = mount(lang, "host:gone-qa");
    await settle(() => optionTexts().includes("Developer"));
    await act(async () => {
      fireEvent.change(select(), { target: { value: "" } });
    });
    expect(changes).toEqual([""]);
  });
});
