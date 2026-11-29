import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { useState } from "react";
import { liveScreen, registerDom } from "../dom.ts";
import { memoryPlatform } from "../fixtures.ts";
import { settle } from "../wait.ts";

registerDom();
const { act, cleanup, fireEvent, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { AppStore } = await import("../../src/lib/app-store.ts");
const { TContext } = await import("../../src/i18n/context.tsx");
const { DeleteCardDialog } = await import("../../src/features/board/delete-card-dialog.tsx");

setDefaultTimeout(30_000);
afterEach(cleanup);

const CARD = {
  id: "c1",
  projectId: "p1",
  title: "Cart screen",
  description: "",
  column: "backlog",
  sessionId: null,
  worktreePath: null,
  branch: null,
} as never;

const WORDS = {
  en: { cancel: "Cancel", confirm: "Delete card" },
  "pt-BR": { cancel: "Cancelar", confirm: "Excluir card" },
} as const;

type Store = InstanceType<typeof AppStore>;

/** The dialog the way the board mounts it: it goes away when it closes, and says where the focus is owed. */
function Board(props: Readonly<{ store: Store; returned: Array<string | null> }>) {
  const [open, setOpen] = useState(true);
  return open ? (
    <DeleteCardDialog
      t={props.store.i18n.t}
      store={props.store}
      hostId="h1"
      card={CARD}
      onClose={() => setOpen(false)}
      onRestoreFocus={(cardId) => props.returned.push(cardId)}
      onRefused={() => {}}
    />
  ) : null;
}

function setup(language: "en" | "pt-BR") {
  const store = new AppStore(memoryPlatform(false, language).platform, { baseDelayMs: 600_000 });
  store.i18n.start();
  store.hostCommand = (async () => ({})) as never;
  const returned: Array<string | null> = [];
  render(
    <TContext.Provider value={store.i18n.t}>
      <Board store={store} returned={returned} />
    </TContext.Provider>,
  );
  return returned;
}

async function press(name: string) {
  await settle(() => screen.queryByRole("button", { name }) !== null);
  const button = screen.queryByRole("button", { name });
  expect(button).not.toBeNull();
  await act(async () => {
    if (button) fireEvent.click(button);
  });
  await settle(() => screen.queryByRole("alertdialog") === null);
}

describe("delete-card-dialog-ui: where the focus goes when the Delete dialog closes (#4950)", () => {
  for (const language of ["en", "pt-BR"] as const) {
    const words = WORDS[language];

    test(`Cancel asks for the focus on the card, which is still there (${language})`, async () => {
      const returned = setup(language);
      await press(words.cancel);
      await settle(() => returned.length > 0);
      expect(returned).toEqual(["c1"]);
    });

    test(`Escape asks for the focus on the card too (${language})`, async () => {
      const returned = setup(language);
      await settle(() => screen.queryByRole("alertdialog") !== null);
      const open = screen.queryByRole("alertdialog");
      expect(open).not.toBeNull();
      await act(async () => {
        if (open) fireEvent.keyDown(open, { key: "Escape" });
      });
      await settle(() => returned.length > 0);
      expect(returned).toEqual(["c1"]);
    });

    test(`Delete card asks for no card: it is gone (${language})`, async () => {
      const returned = setup(language);
      await press(words.confirm);
      await settle(() => returned.length > 0);
      expect(returned).toEqual([null]);
    });
  }
});
