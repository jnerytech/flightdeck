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
const { RequestError } = await import("../../src/features/hosts/host-connection.ts");

setDefaultTimeout(30_000);
const cleanups: Array<() => unknown> = [];
afterEach(async () => {
  cleanup();
  for (const fn of cleanups.splice(0).reverse()) await fn();
});

// Issue #4903: a message the host refuses, or sent to a host that is offline, left the tile's box empty.
// It comes back to the box with the line the session's own box shows (#4466).
const WORDS = {
  en: {
    line: "Not sent: the message is back in the box.",
    box: "Message to solo",
    send: "Send",
  },
  "pt-BR": {
    line: "Não enviada: a mensagem voltou para a caixa.",
    box: "Mensagem para solo",
    send: "Enviar",
  },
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

type Connections = Map<string, { request(type: string, payload: unknown): Promise<unknown> }>;

/** One tile of a live session; `how` says what the host does with the next message. */
async function open(lang: "en" | "pt-BR", how: "refuse" | "offline" | "take") {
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
  await waitFor(() => store.getState().sessions[sessionKey(hostId, id)]?.status !== undefined);
  store.subscriptions.select(hostId, null);
  await store.sessionLists.refresh();
  const projectKey = hubRows(store.getState())[0]?.projectKey as string;
  render(<Live store={store} hostId={hostId} projectKey={projectKey} />);
  await waitFor(() => document.querySelector("[data-slot='session-tile']") !== null);
  const connections = (store as unknown as { link: { connections: Connections } }).link.connections;
  const real = connections.get(hostId);
  if (how === "offline") connections.delete(hostId);
  else if (real) {
    // The wire is the only thing faked: everything else of the connection stays the real one.
    connections.set(
      hostId,
      new Proxy(real, {
        get: (target, key) =>
          key === "request"
            ? (type: string, payload: unknown) =>
                type === "session.send"
                  ? Promise.reject(new RequestError("internal", "host is busy"))
                  : target.request(type, payload)
            : Reflect.get(target, key, target),
      }),
    );
  }
  return store;
}

describe("a tile's message the host did not take comes back (#4903)", () => {
  for (const lang of ["en", "pt-BR"] as const) {
    for (const how of ["refuse", "offline"] as const) {
      test(`${lang}: ${how}: the text is in the box again, with the line that says so`, async () => {
        await open(lang, how);
        const w = WORDS[lang];
        const tile = screen.getByRole("region", { name: "solo" });
        const box = within(tile).getByLabelText(w.box) as HTMLTextAreaElement;
        await act(async () => {
          fireEvent.change(box, { target: { value: "a long message" } });
        });
        await act(async () => {
          fireEvent.keyDown(box, { key: "Enter" });
        });
        expect(await settleMaybe(() => within(tile).queryByText(w.line) !== null, 2000)).toBe(true);
        expect((within(tile).getByLabelText(w.box) as HTMLTextAreaElement).value).toBe(
          "a long message",
        );
      });
    }
  }
});

// Issue #4908: the send icon exists only while the box holds text; pressed from the keyboard it unmounts
// with the text and the focus fell to the page. It goes to the box.
describe("the focus after Send on a tile (#4908)", () => {
  for (const lang of ["en", "pt-BR"] as const) {
    test(`${lang}: the send icon pressed from the keyboard leaves the focus in the box`, async () => {
      await open(lang, "take");
      const w = WORDS[lang];
      const tile = screen.getByRole("region", { name: "solo" });
      const box = within(tile).getByLabelText(w.box) as HTMLTextAreaElement;
      await act(async () => {
        fireEvent.change(box, { target: { value: "a message" } });
      });
      const send = within(tile).getByRole("button", { name: w.send });
      send.focus();
      await act(async () => {
        fireEvent.click(send);
      });
      expect(await settleMaybe(() => document.activeElement === box, 2000)).toBe(true);
    });
  }
});
