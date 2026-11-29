import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { liveScreen, registerDom } from "../dom.ts";
import { memoryPlatform } from "../fixtures.ts";
import { settleMaybe } from "../wait.ts";

registerDom();
// Loaded after the DOM exists: react-dom and Testing Library read it on import.
const { act, cleanup, fireEvent, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { AppStore } = await import("../../src/lib/app-store.ts");
const { GlobalSearch } = await import("../../src/features/palette/ui.ts");

setDefaultTimeout(30_000);
afterEach(cleanup);

// Issue #4952: a scope chip, and Clear filters, leave the page when they are pressed, so the focus
// fell to the page body. It goes to the search box, where the person goes on typing.
type Lang = "en" | "pt-BR";
const WORDS = {
  en: { chip: /^Remove filter/, clear: "Clear all filters" },
  "pt-BR": { chip: /^Remover filtro/, clear: "Limpar todos os filtros" },
} as const;

/** The palette opened on a project's board, so the host and the project are its two chips. */
function openOnBoard(lang: Lang) {
  const store = new AppStore(memoryPlatform(false, lang).platform, { baseDelayMs: 600_000 });
  store.i18n.start();
  store.palette.load = (async () => {}) as never;
  store.palette.loadAndReport = (async () => ({ unread: [] })) as never;
  store.router.push({ name: "board", host: "h1", projectId: "p-api" } as never);
  const state = {
    ...store.getState(),
    hosts: [
      {
        id: "h1",
        name: "alfa",
        url: "ws://x",
        token: "",
        status: "online",
        info: null,
        hostInfo: { daemonVersion: "x", features: [] },
        incompatibility: null,
        daemonUpdate: null,
        sessions: [],
      },
    ],
    projects: {
      h1: [{ id: "p-api", name: "api", path: "/work/api", baseBranch: "main", issues: null }],
    },
  } as never as ReturnType<typeof store.getState>;
  render(
    <GlobalSearch
      state={state}
      store={store}
      costs={false}
      onSearch={() => {}}
      onClose={() => {}}
      onOpenHit={() => {}}
      onGo={() => {}}
    />,
  );
}

const field = () => within(screen.getByRole("dialog")).getByRole("combobox") as HTMLInputElement;

/** Whether the search box holds the focus (a boolean, so a failed diff never prints a DOM node). */
const onField = () => document.activeElement === field(); // NOSONAR: the boolean keeps a DOM node out of the failure diff

/** Presses a button the way a person at the keyboard does: it takes the focus, then it is clicked. */
async function press(button: HTMLElement) {
  button.focus();
  await act(async () => void fireEvent.click(button));
}

describe.each(["en", "pt-BR"] as const)("the focus after a palette filter chip (%s)", (lang) => {
  const w = WORDS[lang];
  const chips = () => screen.queryAllByRole("button", { name: w.chip });

  test("removing a chip leaves the focus in the search box", async () => {
    openOnBoard(lang);
    expect(chips()).toHaveLength(2);
    await press(chips()[1] as HTMLElement);
    expect(await settleMaybe(() => chips().length === 1)).toBe(true);
    expect(onField()).toBe(true);
  });

  test("Clear filters leaves the focus in the search box", async () => {
    openOnBoard(lang);
    await press(screen.getByRole("button", { name: w.clear }));
    expect(await settleMaybe(() => chips().length === 0)).toBe(true);
    expect(onField()).toBe(true);
  });
});
