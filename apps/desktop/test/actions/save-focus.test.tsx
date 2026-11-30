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
 * #5196: Save from the empty state's button replaces that button with the list, so the dialog had nothing to
 * give the focus back to. The focus goes to the saved action's row.
 */
const saved = {
  name: "deploy",
  description: "Ship it",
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
  trusted: true,
};

describe.each(["en", "pt-BR"] as const)("the action form: focus after Save (%s)", (language) => {
  test("Save from the empty state hands the focus to the saved action's row", async () => {
    const host = await fakeHostStore(
      {
        "actions.list": () => ({ actions: [], errors: [] }),
        "actions.save": () => saved,
      },
      { hostId: "h1", language, fallback: {} },
    );
    host.store.i18n.start();
    const t = translator(language);
    render(<ActionsPage store={host.store} hostId="h1" projectId="p1" projectName="api" />);
    const empty = () => screen.queryByRole("button", { name: t("actionsUi.emptyAction") });
    await settleMaybe(() => empty() !== null, 3000);
    empty()?.focus();
    await act(async () => {
      fireEvent.click(empty() as HTMLElement);
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: t("actionsUi.form.save") }));
    });
    const row = () =>
      screen.queryByRole("listitem", { name: t("actionsUi.row", { name: "deploy" }) });
    const landed = () => row() !== null && row()?.contains(document.activeElement) === true;
    await settleMaybe(landed, 1500);
    expect(landed()).toBe(true);
  });

  test("Save after Edit leaves the focus on the Edit button that opened the form", async () => {
    const host = await fakeHostStore(
      {
        "actions.list": () => ({ actions: [saved], errors: [] }),
        "actions.save": () => saved,
      },
      { hostId: "h1", language, fallback: {} },
    );
    host.store.i18n.start();
    const t = translator(language);
    render(<ActionsPage store={host.store} hostId="h1" projectId="p1" projectName="api" />);
    const edit = () =>
      screen.queryByRole("button", { name: t("actionsUi.edit", { name: "deploy" }) });
    await settleMaybe(() => edit() !== null, 3000);
    edit()?.focus();
    await act(async () => {
      fireEvent.click(edit() as HTMLElement);
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: t("actionsUi.form.save") }));
    });
    // The dialog gives the focus back from a timer once it is gone.
    await settleMaybe(() => document.activeElement === edit(), 1500);
    expect(document.activeElement === edit()).toBe(true);
  });
});
