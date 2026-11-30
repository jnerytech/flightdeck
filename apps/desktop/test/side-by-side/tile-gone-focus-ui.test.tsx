import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { registerDom } from "../dom.ts";
import { daemon as makeDaemon, memoryPlatform, TOKEN, waitFor } from "../fixtures.ts";
import { settle } from "../wait.ts";

registerDom();
const { act, cleanup, render } = await import("@testing-library/react");
const { AppStore } = await import("../../src/lib/app-store.ts");
const { hubRows } = await import("../../src/features/sessions/domain/hub.ts");
const { useStoreState } = await import("../../src/lib/use-store.ts");
const { SessionTiles } = await import("../../src/features/projects/session-tiles.tsx");
const { TContext } = await import("../../src/i18n/context.tsx");

setDefaultTimeout(30_000);
const cleanups: Array<() => unknown> = [];
afterEach(async () => {
  cleanup();
  for (const fn of cleanups.splice(0).reverse()) await fn();
});

// Issue #5158: a tile whose session leaves the grid (archived, here) takes the focus it held with it,
// and the focus falls to the page. It goes to the tile now in its place, else to the page title.

function Live(props: { store: InstanceType<typeof AppStore>; hostId: string; projectKey: string }) {
  const state = useStoreState(props.store);
  return (
    <TContext.Provider value={props.store.i18n.t}>
      <h1 data-slot="page-title" tabIndex={-1}>
        Sessions
      </h1>
      <SessionTiles
        store={props.store}
        state={state}
        hostId={props.hostId}
        projectKey={props.projectKey}
        onOpen={() => {}}
      />
    </TContext.Provider>
  );
}

/** Live sessions named `names`, one tile each, in the order the tiles list them. */
async function open(lang: "en" | "pt-BR", names: string[]) {
  const d = makeDaemon(cleanups);
  const server = d.listen();
  const store = new AppStore(memoryPlatform(false, lang).platform, {
    baseDelayMs: 10,
    maxDelayMs: 20,
  });
  cleanups.push(() => store.dispose());
  store.i18n.start();
  const hostId = await store.roster.add({ name: "pc", url: server.url, token: TOKEN });
  await waitFor(() => store.getState().hosts.find((h) => h.id === hostId)?.status === "online");
  for (const name of names) {
    await store.commands.create(hostId, { cwd: d.project, prompt: "oi", name });
  }
  store.subscriptions.select(hostId, null);
  await store.sessionLists.refresh();
  const rows = hubRows(store.getState());
  const projectKey = rows[0]?.projectKey as string;
  render(<Live store={store} hostId={hostId} projectKey={projectKey} />);
  await waitFor(
    () => document.querySelectorAll("[data-slot='session-tile']").length === names.length,
  );
  return { store, hostId };
}

const tiles = () =>
  Array.from(document.querySelectorAll<HTMLElement>("[data-slot='session-tile']"));
const archive = async (store: InstanceType<typeof AppStore>, hostId: string, title: string) => {
  const row = hubRows(store.getState()).find((r) => r.title === title);
  await act(async () => {
    await store.sessionLists.setMeta(hostId, row?.claudeSessionId as string, { archived: true });
  });
};

describe("the focus when the tile that held it leaves the grid (#5158)", () => {
  for (const lang of ["en", "pt-BR"] as const) {
    test(`${lang}: a tile with a neighbour hands the focus to the tile now in its place`, async () => {
      const { store, hostId } = await open(lang, ["alfa", "beta", "gama"]);
      const gone = tiles()[1] as HTMLElement;
      const title = gone.getAttribute("aria-label") as string;
      const box = gone.querySelector("textarea") as HTMLTextAreaElement;
      act(() => box.focus());
      expect(document.activeElement === box).toBe(true);
      await archive(store, hostId, title);
      await settle(() => !tiles().some((tile) => tile.getAttribute("aria-label") === title));
      expect(tiles().length).toBe(2);
      expect(tiles().some((tile) => tile.contains(document.activeElement))).toBe(true);
    });

    test(`${lang}: the last tile leaves: the focus goes to the page title`, async () => {
      const { store, hostId } = await open(lang, ["solo"]);
      const only = tiles()[0] as HTMLElement;
      const box = only.querySelector("textarea") as HTMLTextAreaElement;
      act(() => box.focus());
      await archive(store, hostId, "solo");
      await settle(() => tiles().length === 0);
      expect(document.activeElement?.getAttribute("data-slot")).toBe("page-title");
    });

    test(`${lang}: a person who left the tile for the page background keeps the page when it goes`, async () => {
      const { store, hostId } = await open(lang, ["alfa", "beta"]);
      const gone = tiles()[0] as HTMLElement;
      const box = gone.querySelector("textarea") as HTMLTextAreaElement;
      act(() => box.focus());
      // A click on blank space: the focus falls to the body with no element to go to.
      act(() => box.blur());
      expect(document.activeElement === document.body).toBe(true);
      await archive(store, hostId, gone.getAttribute("aria-label") as string);
      await settle(() => tiles().length === 1);
      expect(document.activeElement === document.body).toBe(true);
    });

    test(`${lang}: a focus elsewhere on the page does not move`, async () => {
      const { store, hostId } = await open(lang, ["alfa", "beta"]);
      const other = document.querySelector("h1") as HTMLElement;
      act(() => other.focus());
      const title = (tiles()[0] as HTMLElement).getAttribute("aria-label") as string;
      await archive(store, hostId, title);
      await settle(() => tiles().length === 1);
      expect(document.activeElement === other).toBe(true);
    });
  }
});
