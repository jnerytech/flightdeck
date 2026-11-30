import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { translator } from "../../src/i18n/index.ts";
import { liveScreen, registerDom } from "../dom.ts";
import { fakeHostStore } from "../fake-host.ts";

registerDom();
// Loaded after the DOM exists: react-dom and Testing Library read it on import.
const { act, cleanup, fireEvent, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { TContext } = await import("../../src/i18n/context.tsx");
const { RulesEditor } = await import("../../src/features/vault/rules-editor.tsx");

setDefaultTimeout(30_000);
afterEach(cleanup);

/**
 * #5189: Remove rule deletes the fieldset of the button that was pressed, and Move up / Move down turn
 * themselves off at the ends of the list. The focus fell to the page body both times.
 */
async function open(language: "pt-BR" | "en", rules: number) {
  const { store, secretIds } = await fakeHostStore(
    { "vault.rules.get": () => ({ rules: [] }) },
    { features: ["actions"], secrets: ["deploy"], language },
  );
  const t = translator(language);
  render(
    <TContext.Provider value={t}>
      <RulesEditor
        store={store}
        secret={store.getState().secrets.find((one) => one.id === secretIds[0]) as never}
        onClose={() => {}}
      />
    </TContext.Provider>,
  );
  for (let i = 0; i < rules; i += 1) {
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: t("vaultRulesUi.add") }));
    });
  }
  const button = (key: "up" | "down" | "remove" | "add", n = 1) =>
    screen.queryByRole("button", {
      name: key === "add" ? t("vaultRulesUi.add") : t(`vaultRulesUi.${key}`, { n }),
    }) as HTMLButtonElement | null;
  /** Presses a button with the focus on it, as a keyboard user does. */
  const press = async (target: HTMLButtonElement | null) => {
    expect(target).not.toBeNull();
    target?.focus();
    await act(async () => {
      fireEvent.click(target as HTMLElement);
    });
  };
  return { button, press };
}

describe.each(["en", "pt-BR"] as const)(
  "vault rules editor: focus after a rule changes (%s)",
  (language) => {
    test("Remove rule hands the focus to the Remove button of the rule that took its place", async () => {
      const { button, press } = await open(language, 3);
      await press(button("remove", 2));
      expect(document.activeElement === button("remove", 2)).toBe(true);
    });

    test("removing the last rule hands the focus to the Remove button of the one before it", async () => {
      const { button, press } = await open(language, 3);
      await press(button("remove", 3));
      expect(document.activeElement === button("remove", 2)).toBe(true);
    });

    test("removing the only rule hands the focus to Add rule", async () => {
      const { button, press } = await open(language, 1);
      await press(button("remove", 1));
      expect(document.activeElement === button("add")).toBe(true);
    });

    test("Move up that puts the rule first hands the focus to its Move down", async () => {
      const { button, press } = await open(language, 3);
      await press(button("up", 2));
      expect(document.activeElement === button("down", 1)).toBe(true);
    });

    test("Move down that puts the rule last hands the focus to its Move up", async () => {
      const { button, press } = await open(language, 3);
      await press(button("down", 2));
      expect(document.activeElement === button("up", 3)).toBe(true);
    });

    test("a move in the middle of the list keeps the focus on the pressed button", async () => {
      const { button, press } = await open(language, 4);
      await press(button("down", 2));
      expect(document.activeElement === button("down", 3)).toBe(true);
    });

    test("a press that never took the focus (Safari does not focus a clicked button) still hands it on", async () => {
      const { button } = await open(language, 3);
      expect(document.activeElement === document.body).toBe(true);
      await act(async () => {
        fireEvent.click(button("remove", 2) as HTMLElement);
      });
      expect(document.activeElement === button("remove", 2)).toBe(true);
    });

    test("a press that did not hold the focus leaves the focus where the person put it", async () => {
      const { button } = await open(language, 3);
      button("add")?.focus();
      await act(async () => {
        fireEvent.click(button("remove", 2) as HTMLElement);
      });
      expect(document.activeElement === button("add")).toBe(true);
    });
  },
);
