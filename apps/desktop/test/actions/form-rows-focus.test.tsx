import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { translator } from "../../src/i18n/index.ts";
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
 * #5195: the X of a variable row or a parameter row removes the row it sits in, and the focus went with it.
 * The focus goes to the X of the row that took its place, else the one before it, else the Add button.
 */
async function openForm(language: "en" | "pt-BR", group: "env" | "param", rows: number) {
  const host = await fakeHostStore(
    { "actions.list": () => ({ actions: [], errors: [] }) },
    { hostId: "h1", language, fallback: {} },
  );
  host.store.i18n.start();
  const t = translator(language);
  render(<ActionsPage store={host.store} hostId="h1" projectId="p1" projectName="api" />);
  await settleMaybe(
    () => screen.queryByRole("button", { name: t("actionsUi.new") }) !== null,
    3000,
  );
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: t("actionsUi.new") }));
  });
  const addName = group === "env" ? "actionsUi.form.envAdd" : "actionsUi.form.paramAdd";
  const removeName = group === "env" ? "actionsUi.form.envRemove" : "actionsUi.form.paramRemove";
  const add = () => screen.queryByRole("button", { name: t(addName) }) as HTMLButtonElement | null;
  for (let i = 0; i < rows; i += 1) {
    await act(async () => {
      fireEvent.click(add() as HTMLElement);
    });
  }
  const remove = (n: number) =>
    screen.queryByRole("button", { name: t(removeName, { n }) }) as HTMLButtonElement | null;
  /** Presses a button with the focus on it, as a keyboard user does. */
  const press = async (target: HTMLButtonElement | null) => {
    expect(target).not.toBeNull();
    target?.focus();
    await act(async () => {
      fireEvent.click(target as HTMLElement);
    });
  };
  return { add, remove, press };
}

describe.each(["en", "pt-BR"] as const)("action form rows: focus after Remove (%s)", (language) => {
  describe.each(["env", "param"] as const)("%s rows", (group) => {
    test("Remove hands the focus to the Remove button of the row that took its place", async () => {
      const { remove, press } = await openForm(language, group, 3);
      await press(remove(2));
      expect(document.activeElement === remove(2)).toBe(true);
    });

    test("removing the last row hands the focus to the Remove button of the one before it", async () => {
      const { remove, press } = await openForm(language, group, 3);
      await press(remove(3));
      expect(document.activeElement === remove(2)).toBe(true);
    });

    test("removing the only row hands the focus to its Add button", async () => {
      const { add, remove, press } = await openForm(language, group, 1);
      await press(remove(1));
      expect(document.activeElement === add()).toBe(true);
    });

    test("a press that did not hold the focus leaves the focus where the person put it", async () => {
      const { add, remove } = await openForm(language, group, 3);
      add()?.focus();
      await act(async () => {
        fireEvent.click(remove(2) as HTMLElement);
      });
      expect(document.activeElement === add()).toBe(true);
    });
  });
});
