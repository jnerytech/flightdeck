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

const unsigned = {
  id: "u",
  name: "Unsigned",
  description: "Not trusted yet",
  scope: "project",
  trusted: false,
  modified: false,
  hash: "h1",
};
const other = { ...unsigned, id: "o", name: "Other", hash: "h2" };
/** A pack persona the host edited: it can be restored. */
const edited = {
  ...unsigned,
  id: "e",
  name: "Edited",
  scope: "host",
  trusted: true,
  modified: true,
};

/** The Personas page of a host whose daemon is a fake that never answers an action. */
function mount(language: "en" | "pt-BR") {
  const store = new AppStore(memoryPlatform(false, language).platform, { baseDelayMs: 600_000 });
  store.i18n.start();
  (store as unknown as { update(p: object): void }).update({
    projects: { h1: [{ id: "p1", name: "api", path: "/work/api", baseBranch: "main" }] },
  });
  seedHosts(store, [{ id: "h1", name: "alfa", online: true, features: ["personas"] }]);
  store.hostCommand = (async () => ({ personas: [unsigned, other, edited] })) as never;
  store.hostRequest = (() => new Promise(() => {})) as never;
  // The shell's content region: where the focus falls back when its opener is gone.
  render(
    <main id="app-content" tabIndex={-1}>
      <TContext.Provider value={store.i18n.t}>
        <PersonasPage store={store} go={() => {}} />
      </TContext.Provider>
    </main>,
  );
}

const button = (name: string) => screen.queryByRole("button", { name }) as HTMLButtonElement | null;
const has = (role: string, name: string) => screen.queryByRole(role, { name }) !== null;
const press = async (name: string) => {
  const target = button(name);
  expect(target).not.toBeNull();
  await act(async () => {
    fireEvent.click(target as HTMLElement);
  });
};
/** Whether the control is the one with the focus: a boolean, so a failed check never prints a DOM node. */
const focused = (el: Element | null) => el !== null && document.activeElement === el;
/** The focus sits on the page's title, the stop a screen reader reads from: not lost on the body, not left on another control. */
const onTitle = () => focused(document.querySelector("[data-slot=page-title]"));

describe.each([
  [
    "en",
    {
      project: "Project",
      removeFor: "Remove Unsigned",
      resetFor: "Restore the original of Edited",
      publishFor: "Publish Unsigned as a project agent",
      remove: "Remove",
      reset: "Restore original",
      publish: "Publish",
      cancel: "Cancel",
      editFor: "Edit Other",
    },
  ],
  [
    "pt-BR",
    {
      project: "Projeto",
      removeFor: "Remover Unsigned",
      resetFor: "Restaurar original de Edited",
      publishFor: "Publicar Unsigned como agente do projeto",
      remove: "Remover",
      reset: "Restaurar original",
      publish: "Publicar",
      cancel: "Cancelar",
      editFor: "Editar Other",
    },
  ],
] as const)("personas confirm dialogs: the focus after Cancel (%s)", (language, words) => {
  test("Cancel of Remove gives the focus back to the Remove button", async () => {
    mount(language);
    await settle(() => button(words.removeFor) !== null);
    await press(words.removeFor);
    await press(words.cancel);
    await settle(() => !has("alertdialog", words.remove));
    await settle(() => focused(button(words.removeFor)));
  });

  test("Cancel of Restore gives the focus back to the Restore button", async () => {
    mount(language);
    await settle(() => button(words.resetFor) !== null);
    await press(words.resetFor);
    await press(words.cancel);
    await settle(() => !has("alertdialog", words.reset));
    await settle(() => focused(button(words.resetFor)));
  });

  test("Cancel of Publish gives the focus back to the Publish button", async () => {
    mount(language);
    await act(async () => {
      fireEvent.change(screen.getByLabelText(words.project), { target: { value: "/work/api" } });
    });
    await settle(() => button(words.publishFor) !== null);
    await press(words.publishFor);
    await press(words.cancel);
    await settle(() => !has("alertdialog", words.publish));
    await settle(() => focused(button(words.publishFor)));
  });

  test("a confirmed Remove while another card's editor is open puts the focus on the page title", async () => {
    mount(language);
    await settle(() => button(words.editFor) !== null);
    await press(words.editFor);
    await press(words.removeFor);
    await press(words.remove);
    await settle(() => !has("alertdialog", words.remove));
    await settle(onTitle);
    expect(onTitle()).toBe(true);
  });
});
