import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { RequestError } from "../../src/features/hosts/host-connection.ts";
import { liveScreen, registerDom } from "../dom.ts";
import { fakeHostStore } from "../fake-host.ts";
import { settleMaybe } from "../wait.ts";

registerDom();
const { act, cleanup, fireEvent, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { ActionsPage } = await import("../../src/features/actions/page.tsx");

setDefaultTimeout(30_000);
afterEach(cleanup);

/**
 * #5466: Trust, Save and Remove succeeded with no word, so a screen reader heard only the focus
 * target. The page keeps one `output` that is in it empty and says each success.
 */
const base = {
  source: "app",
  projectId: "p1",
  host: null,
  ssh: null,
  run: ["./go.sh"],
  cwd: null,
  env: {},
  params: {},
  timeoutS: 60,
  approval: "ask",
  tags: [],
  secrets: { values: [], files: [] },
  changed: [],
  hash: "h",
};
const alpha = { ...base, name: "alpha", description: "First", trusted: true };
const beta = { ...base, name: "beta", description: "Second", trusted: false, source: "versioned" };

const WORDS = {
  en: {
    trust: "Trust beta",
    confirmTrust: "Trust",
    edit: "Edit alpha",
    save: "Save",
    remove: "Remove alpha",
    confirmRemove: "Remove",
    trusted: "beta trusted",
    saved: "Saved alpha",
    removed: "Removed alpha",
  },
  "pt-BR": {
    trust: "Confiar em beta",
    confirmTrust: "Confiar",
    edit: "Editar alpha",
    save: "Salvar",
    remove: "Remover alpha",
    confirmRemove: "Remover",
    trusted: "Ação beta confiada",
    saved: "Ação alpha salva",
    removed: "Ação alpha removida",
  },
} as const;

async function openActions(language: "en" | "pt-BR", refuseTrust = false) {
  const host = await fakeHostStore(
    {
      "actions.list": () => ({ actions: [alpha, beta], errors: [] }),
      "actions.trust": () => {
        if (refuseTrust) throw new RequestError("internal", "the host said no");
        return { ...beta, trusted: true };
      },
      "actions.save": () => alpha,
      "actions.remove": () => ({ actions: [beta], errors: [] }),
    },
    { hostId: "h1", language, fallback: {} },
  );
  host.store.i18n.start();
  render(<ActionsPage store={host.store} hostId="h1" projectId="p1" projectName="api" />);
  await settleMaybe(() => screen.queryByRole("listitem", { name: /alpha/ }) !== null, 3000);
  const press = (name: string, scope?: HTMLElement) =>
    act(async () => {
      const button = (scope ? within(scope) : screen).queryByRole("button", { name });
      expect(button).not.toBeNull();
      fireEvent.click(button as HTMLElement);
    });
  return { press, words: WORDS[language] };
}

const result = () => document.querySelector("[data-slot='actions-result']");
const said = () => result()?.textContent ?? null;
const dialog = () =>
  (screen.queryByRole("alertdialog") ?? screen.queryByRole("dialog")) as HTMLElement;

describe.each(["en", "pt-BR"] as const)("actions result status (%s)", (language) => {
  test("an empty output is in the page before any press", async () => {
    await openActions(language);
    expect([result()?.tagName, said()]).toEqual(["OUTPUT", ""]);
  });

  test("a trust the host accepts is said", async () => {
    const { press, words } = await openActions(language);
    await press(words.trust);
    await press(words.confirmTrust, dialog());
    await settleMaybe(() => said() === words.trusted, 3000);
    expect(said()).toBe(words.trusted);
  });

  test("a save the host accepts is said", async () => {
    const { press, words } = await openActions(language);
    await press(words.edit);
    await press(words.save, dialog());
    await settleMaybe(() => said() === words.saved, 3000);
    expect(said()).toBe(words.saved);
  });

  test("a second save of the same action is said again", async () => {
    const { press, words } = await openActions(language);
    await press(words.edit);
    await press(words.save, dialog());
    await settleMaybe(() => said() === words.saved, 3000);
    await press(words.edit);
    const between = said();
    await press(words.save, dialog());
    await settleMaybe(() => said() === words.saved, 3000);
    expect({ between, again: said() }).toEqual({ between: "", again: words.saved });
  });

  test("a remove the host accepts is said", async () => {
    const { press, words } = await openActions(language);
    await press(words.remove);
    await press(words.confirmRemove, dialog());
    await settleMaybe(() => said() === words.removed, 3000);
    expect(said()).toBe(words.removed);
  });

  test("a refused trust says nothing there and shows the alert", async () => {
    const { press, words } = await openActions(language, true);
    await press(words.trust);
    await press(words.confirmTrust, dialog());
    await settleMaybe(() => screen.queryAllByRole("alert").length > 0, 3000);
    expect({ said: said(), alert: screen.queryAllByRole("alert").length > 0 }).toEqual({
      said: "",
      alert: true,
    });
  });
});
