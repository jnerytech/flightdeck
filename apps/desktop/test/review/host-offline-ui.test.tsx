import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import type { ChangesResult } from "@flightdeck/protocol";
import { translator } from "../../src/i18n/index.ts";
import { liveScreen, registerDom } from "../dom.ts";
import { fakeHostStore } from "../fake-host.ts";
import { seedHosts } from "../fixtures.ts";
import { settleMaybe } from "../wait.ts";

registerDom();
// Loaded after the DOM exists: react-dom and Testing Library read it on import.
const { act, cleanup, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { TContext } = await import("../../src/i18n/context.tsx");
const { ChangesPanel } = await import("../../src/features/review/changes-panel.tsx");

setDefaultTimeout(30_000);
afterEach(cleanup);

type Lang = "en" | "pt-BR";
const WORDS = {
  en: {
    files: "Changed files",
    said: "alfa is offline. The diff below is the last one read. Press Refresh once it is back.",
  },
  "pt-BR": {
    files: "Arquivos alterados",
    said: "alfa está offline. O diff abaixo é o último lido. Use Atualizar quando ele voltar.",
  },
} as const;

const CHANGES = {
  target: "session:c1",
  root: "/work/api",
  base: null,
  position: null,
  files: [
    {
      path: "src/a.ts",
      oldPath: null,
      status: "modified",
      additions: 1,
      deletions: 0,
      uncommitted: false,
      binary: false,
      hunks: [
        { header: "@@ -1 +1 @@", oldStart: 1, newStart: 1, lines: [{ op: "+", text: "new" }] },
      ],
    },
  ],
} as unknown as ChangesResult;

/** The Changes panel of the host "alfa", loaded, over a store that can drop and bring back that host. */
async function opened(lang: Lang) {
  const { store } = await fakeHostStore(
    { "changes.get": async () => CHANGES, "review.list": async () => ({ comments: [] }) },
    { hostId: "h1", language: lang },
  );
  // The fake host has no disk to watch: the watcher the panel asks for is a no-op.
  store.watchChanges = () => () => {};
  render(
    <TContext.Provider value={translator(lang)}>
      <ChangesPanel store={store} hostId="h1" target="session:c1" />
    </TContext.Provider>,
  );
  expect(
    await settleMaybe(() => screen.queryByRole("list", { name: WORDS[lang].files }) !== null),
  ).toBe(true);
  return store;
}

/** The host drops or comes back: the store says so to every screen, as its link does. */
async function hostIs(
  store: Awaited<ReturnType<typeof opened>>,
  online: boolean,
  status?: "connecting" | "unauthorized" | "incompatible",
) {
  await act(async () => {
    seedHosts(store, [{ id: "h1", name: "alfa", online }]);
    if (status) {
      const hosts = store.getState().hosts;
      (hosts[0] as { status: string }).status = status;
    }
    (store as unknown as { update(patch: object): void }).update({ hosts: store.getState().hosts });
  });
}

describe("a Changes tab whose host is offline says the diff is the last one read (#4771)", () => {
  for (const lang of ["en", "pt-BR"] as const) {
    test(`${lang}: the line appears when the host drops and goes when it is back`, async () => {
      const store = await opened(lang);
      expect(screen.queryByText(WORDS[lang].said) === null).toBe(true);
      await hostIs(store, false);
      expect(screen.queryByText(WORDS[lang].said) !== null).toBe(true);
      await hostIs(store, true);
      expect(screen.queryByText(WORDS[lang].said) === null).toBe(true);
    });
  }

  for (const status of ["connecting", "unauthorized", "incompatible"] as const) {
    test(`a host that is ${status} is not said to be offline`, async () => {
      const store = await opened("en");
      await hostIs(store, false, status);
      expect(screen.queryByText(WORDS.en.said) === null).toBe(true);
    });
  }
});
