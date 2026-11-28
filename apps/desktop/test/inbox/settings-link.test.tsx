import { afterEach, describe, expect, test } from "bun:test";
import { liveScreen, registerDom } from "../dom.ts";
import { memoryPlatform } from "../fixtures.ts";

registerDom();
const { act, cleanup, fireEvent, render, within, waitFor } = await import("@testing-library/react");
const screen = liveScreen(within);
const { AppStore } = await import("../../src/lib/app-store.ts");
const { App } = await import("../../src/app/App.tsx");

const stores: Array<{ dispose(): void }> = [];
afterEach(() => {
  cleanup();
  for (const s of stores.splice(0)) s.dispose();
});

const entry = {
  id: "1",
  at: new Date().toISOString(),
  title: "Precisa de você",
  body: "wsl · AskUserQuestion",
  subject: "Sessão A",
  host: "wsl",
  read: false,
};

async function openBell(entries: unknown[]) {
  const phone = memoryPlatform();
  phone.items.set("flightdeck.inbox", JSON.stringify(entries));
  const store = new AppStore(phone.platform, { baseDelayMs: 60_000 });
  stores.push(store);
  render(<App store={store} />);
  await waitFor(() => expect(store.getState().inbox).toHaveLength(entries.length));
  await waitFor(() =>
    expect(screen.queryByRole("button", { name: /^Notificações/ })).not.toBeNull(),
  );
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: /^Notificações/ }));
  });
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeNull());
  return screen.getByRole("dialog");
}

// The link to choose what lands in the panel was only on the empty panel (#4595).
describe("the notification panel's link to its settings", () => {
  test("a panel with rows offers it too, and it opens Settings and closes the panel", async () => {
    const panel = await openBell([entry]);
    const link = within(panel).queryByRole("button", { name: "Configurar notificações" });
    expect(link === null).toBe(false);
    await act(async () => {
      fireEvent.click(link as HTMLElement);
    });
    await waitFor(() =>
      expect(screen.queryByRole("heading", { name: "Configurações" })).not.toBeNull(),
    );
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  test("an empty panel keeps it", async () => {
    const panel = await openBell([]);
    expect(within(panel).queryByRole("button", { name: "Configurar notificações" }) === null).toBe(
      false,
    );
  });
});
