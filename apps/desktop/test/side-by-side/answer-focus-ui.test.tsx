import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { registerDom } from "../dom.ts";
import { daemon as makeDaemon, memoryPlatform, TOKEN, waitFor } from "../fixtures.ts";
import { settleMaybe } from "../wait.ts";

registerDom();
const { act, cleanup, fireEvent, render, screen, within } = await import("@testing-library/react");
const { AppStore, sessionKey } = await import("../../src/lib/app-store.ts");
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

// Issue #5139: Approve and Deny sit in the request box of a tile. The box leaves once the host resolves
// the request, and a refused answer turns the buttons off while it travels: the focus fell to the page
// either way. A taken answer leaves it on the tile, the tab stop that Alt+arrows move between; a refused,
// failed or declined one gives it back to the button that was pressed, so Enter tries again.
const WORDS = {
  en: { approve: "Approve", deny: "Deny" },
  "pt-BR": { approve: "Aprovar", deny: "Negar" },
} as const;

function Live(props: { store: InstanceType<typeof AppStore>; hostId: string; projectKey: string }) {
  const state = useStoreState(props.store);
  return (
    <TContext.Provider value={props.store.i18n.t}>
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

type Patch = { update(patch: object): void };

/** One tile of a live session that waits on a plain request; the answer is what `answer` says. */
async function open(lang: "en" | "pt-BR", answer: "taken" | "refused" | "failed" | "declined") {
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
  const id = (await store.commands.create(hostId, {
    cwd: d.project,
    prompt: "oi",
    name: "solo",
  })) as string;
  const key = sessionKey(hostId, id);
  await waitFor(() => store.getState().sessions[key]?.status !== undefined);
  store.subscriptions.select(hostId, null);
  await store.sessionLists.refresh();
  const projectKey = hubRows(store.getState())[0]?.projectKey as string;
  const waiting = store.getState().sessions[key];
  const waits = {
    ...waiting,
    pending: ["r1"],
    items: [
      {
        kind: "permission" as const,
        seq: 1,
        requestId: "r1",
        toolName: "Bash",
        input: { command: "npm test" },
      },
    ],
  };
  const set = (session: object) =>
    (store as unknown as Patch).update({
      sessions: { ...store.getState().sessions, [key]: session },
    });
  // The host's answer is the only thing faked: a taken one lets the request go, as the host's event does.
  store.respondTo = async () => {
    if (answer !== "taken") {
      // A browser drops the focus of a button that turns off while the answer travels.
      const held = document.activeElement as HTMLButtonElement | null;
      held?.blur();
      await settleMaybe(() => held?.disabled === true, 2000);
      if (answer === "failed") throw new Error("socket closed");
      // The person cancelled the system proof: nothing was sent, and the request stays.
      if (answer === "declined") return { ok: true };
      return { ok: false, reason: "host is busy" };
    }
    set({ ...waits, pending: [], items: [{ ...waits.items[0], resolution: "allow" }] });
    return { ok: true };
  };
  render(<Live store={store} hostId={hostId} projectKey={projectKey} />);
  await waitFor(() => document.querySelector("[data-slot='session-tile']") !== null);
  await act(async () => set(waits));
  return store;
}

describe("the focus after a tile's request is answered (#5139)", () => {
  for (const lang of ["en", "pt-BR"] as const) {
    for (const [button, answer] of [
      ["approve", "taken"],
      ["deny", "taken"],
      ["approve", "refused"],
      ["deny", "refused"],
      ["approve", "failed"],
      ["deny", "failed"],
      ["deny", "declined"],
    ] as const) {
      const where = answer === "taken" ? "the tile" : "the button again";
      test(`${lang}: ${button} (${answer}): the focus is on ${where}, not the page`, async () => {
        await open(lang, answer);
        const tile = screen.getByRole("region", { name: "solo" });
        const press = within(tile).getByRole("button", { name: WORDS[lang][button] });
        press.focus();
        await act(async () => {
          fireEvent.click(press);
        });
        const target = answer === "taken" ? tile : press;
        expect(await settleMaybe(() => document.activeElement === target, 2000)).toBe(true);
      });
    }
  }
});
