import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { liveScreen, registerDom } from "../dom.ts";
import { memoryPlatform } from "../fixtures.ts";

registerDom();
// Loaded after the DOM exists: react-dom and Testing Library read it on import.
const { act, cleanup, fireEvent, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { AppStore } = await import("../../src/lib/app-store.ts");
const { GlobalSearch } = await import("../../src/features/palette/ui.ts");

setDefaultTimeout(30_000);
afterEach(cleanup);

type Lang = "en" | "pt-BR";
const WORDS = {
  en: { input: "Search the history", theme: "Toggle theme", settings: "Go to Settings" },
  "pt-BR": {
    input: "Buscar no histórico",
    theme: "Alternar tema",
    settings: "Ir para Configurações",
  },
} as const;

/**
 * The palette opened from a button, over a page. Like the app, a choice closes the palette (it is
 * gone from the tree) before the target runs; `went` lists the targets the palette handed over.
 */
function mount(lang: Lang) {
  const store = new AppStore(memoryPlatform(false, lang).platform, { baseDelayMs: 600_000 });
  store.i18n.start();
  store.palette.load = (async () => {}) as never;
  store.palette.loadAndReport = (async () => ({ unread: [] })) as never;
  store.palette.recents = () => [];
  const state = store.getState();
  const went: string[] = [];
  const closed: string[] = [];
  const page = (palette: boolean) => (
    <div>
      <button type="button">Opener</button>
      {palette ? (
        <GlobalSearch
          state={state}
          store={store}
          costs={false}
          onSearch={() => {}}
          onClose={() => void closed.push("close")}
          onOpenHit={() => {}}
          onGo={(target) => {
            went.push(target.kind);
            view.rerender(page(false));
          }}
        />
      ) : null}
    </div>
  );
  const view = render(page(false));
  const opener = screen.queryByRole("button", { name: "Opener" }) as HTMLButtonElement;
  opener.focus();
  view.rerender(page(true));
  return { opener, went, closed };
}

/** Types the name of a row in the field, arrows down onto that row and presses Enter. */
async function choose(lang: Lang, name: string) {
  const field = screen.queryByLabelText(WORDS[lang].input) as HTMLInputElement;
  expect(field).not.toBeNull();
  await act(async () => {
    fireEvent.change(field, { target: { value: name } });
  });
  const row = () =>
    screen.queryAllByRole("option").find((o) => o.getAttribute("aria-selected") === "true");
  for (let i = 0; i < 12 && !(row()?.textContent ?? "").includes(name); i++) {
    await act(async () => {
      fireEvent.keyDown(field, { key: "ArrowDown" });
    });
  }
  expect((row()?.textContent ?? "").includes(name)).toBe(true);
  await act(async () => {
    fireEvent.keyDown(field, { key: "Enter" });
  });
}

describe.each(["en", "pt-BR"] as const)("the focus after a palette choice (%s)", (lang) => {
  test("a choice that acts in place gives the focus back to what opened the palette", async () => {
    const { opener, went } = mount(lang);
    await choose(lang, WORDS[lang].theme);
    expect({
      went,
      onOpener: document.activeElement === opener, // NOSONAR: the boolean keeps a DOM node out of the failure diff
    }).toEqual({ went: ["toggle-theme"], onOpener: true });
  });

  test("a choice that opens a screen leaves the focus lost, so the new page takes it", async () => {
    const { opener, went } = mount(lang);
    await choose(lang, WORDS[lang].settings);
    expect({
      went,
      onOpener: document.activeElement === opener, // NOSONAR: the boolean keeps a DOM node out of the failure diff
    }).toEqual({ went: ["settings"], onOpener: false });
  });
});

describe.each(["en", "pt-BR"] as const)("leaving the palette without a choice (%s)", (lang) => {
  test("Escape in the field closes it and the focus goes back to what opened it", async () => {
    const { opener, closed } = mount(lang);
    const field = screen.queryByLabelText(WORDS[lang].input) as HTMLInputElement;
    await act(async () => {
      fireEvent.keyDown(field, { key: "Escape" });
    });
    expect({
      closed,
      onOpener: document.activeElement === opener, // NOSONAR: the boolean keeps a DOM node out of the failure diff
    }).toEqual({ closed: ["close"], onOpener: true });
  });

  test.each([
    ["isComposing", { isComposing: true }],
    ["keyCode 229", { keyCode: 229 }],
  ])(
    "Escape during a composition (%s) goes to the composition: the palette stays open with its query (#5264)",
    async (_name, composing) => {
      const { closed } = mount(lang);
      const field = screen.queryByLabelText(WORDS[lang].input) as HTMLInputElement;
      await act(async () => {
        fireEvent.change(field, { target: { value: "ca" } });
      });
      await act(async () => {
        fireEvent.keyDown(field, { key: "Escape", ...composing });
      });
      expect({
        closed,
        open: screen.queryByLabelText(WORDS[lang].input) !== null,
        query: (screen.queryByLabelText(WORDS[lang].input) as HTMLInputElement | null)?.value,
      }).toEqual({ closed: [], open: true, query: "ca" });
    },
  );

  test("the arrows and Enter during a composition choose nothing, and Escape closes after it ends (#5264)", async () => {
    const { closed, went } = mount(lang);
    const field = screen.queryByLabelText(WORDS[lang].input) as HTMLInputElement;
    await act(async () => {
      fireEvent.change(field, { target: { value: WORDS[lang].theme } });
    });
    await act(async () => {
      fireEvent.keyDown(field, { key: "ArrowDown", isComposing: true });
    });
    const picked = () =>
      screen.queryAllByRole("option").some((o) => o.getAttribute("aria-selected") === "true");
    expect(picked()).toBe(false);
    await act(async () => {
      fireEvent.keyDown(field, { key: "ArrowDown" });
    });
    expect(picked()).toBe(true);
    await act(async () => {
      fireEvent.keyDown(field, { key: "Enter", isComposing: true });
    });
    expect({ went, closed }).toEqual({ went: [], closed: [] });
    await act(async () => {
      fireEvent.keyDown(field, { key: "Escape" });
    });
    expect(closed).toEqual(["close"]);
  });

  test("Enter that commits a composition does not submit the history search (#5264)", async () => {
    mount(lang);
    const field = screen.queryByLabelText(WORDS[lang].input) as HTMLInputElement;
    let kept = true;
    await act(async () => {
      kept = fireEvent.keyDown(field, { key: "Enter", isComposing: true });
    });
    expect(kept).toBe(false);
  });

  test("Escape from a composition in a field behind the palette does not close it either (#5264)", async () => {
    const { closed } = mount(lang);
    await act(async () => {
      fireEvent.keyDown(document.body, { key: "Escape", isComposing: true });
    });
    expect(closed).toEqual([]);
    await act(async () => {
      fireEvent.keyDown(document.body, { key: "Escape" });
    });
    expect(closed).toEqual(["close"]);
  });

  test("a click on the page behind closes it and the focus goes back to what opened it", async () => {
    const { opener, closed } = mount(lang);
    await act(async () => {
      fireEvent.pointerDown(document.body);
    });
    expect({
      closed,
      onOpener: document.activeElement === opener, // NOSONAR: the boolean keeps a DOM node out of the failure diff
    }).toEqual({ closed: ["close"], onOpener: true });
  });

  test("a click inside the palette does not close it", async () => {
    const { closed } = mount(lang);
    const field = screen.queryByLabelText(WORDS[lang].input) as HTMLInputElement;
    await act(async () => {
      fireEvent.pointerDown(field);
    });
    expect(closed).toEqual([]);
  });
});
