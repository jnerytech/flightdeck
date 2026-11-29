import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { useState } from "react";
import { registerDom } from "../dom.ts";
import { memoryPlatform } from "../fixtures.ts";
import { settleMaybe } from "../wait.ts";

registerDom();
const { act, cleanup, fireEvent, render, screen } = await import("@testing-library/react");
const { AppStore } = await import("../../src/lib/app-store.ts");
const { Sidebar } = await import("../../src/features/shell/sidebar.tsx");

setDefaultTimeout(30_000);
afterEach(cleanup);

const HOSTS = [
  { id: "h1", name: "alfa", status: "online", hostInfo: null, sessions: [] },
  { id: "h2", name: "beta", status: "online", hostInfo: null, sessions: [] },
];

/** A sidebar over a store whose host list shrinks when a host is removed, as the app's does. */
function Harness(props: Readonly<{ store: InstanceType<typeof AppStore> }>) {
  const [hosts, setHosts] = useState(HOSTS);
  return (
    <Sidebar
      store={props.store}
      state={{ ...props.store.getState(), hosts } as never}
      collapsed={false}
      t={props.store.i18n.t}
      go={() => {}}
      onOpenProjectScreen={() => {}}
      onNewSession={() => {}}
      onRemoveHost={(id) => setHosts((all) => all.filter((h) => h.id !== id))}
      onRenameHost={() => null}
      onOpenSearch={() => {}}
      onNewTab={() => {}}
      onToggleTheme={() => {}}
    />
  );
}

describe("removing a host from the sidebar keeps the keyboard's place (#4765)", () => {
  test("cancelling the confirmation puts the focus back on the host's menu button", async () => {
    const store = new AppStore(memoryPlatform(false, "en").platform, { baseDelayMs: 600_000 });
    store.i18n.start();
    render(<Harness store={store} />);
    const trigger = screen.getByRole("button", { name: "Menu of alfa" });
    await act(async () => {
      fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false });
      fireEvent.click(trigger);
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("menuitem", { name: "Remove host" }));
    });
    await screen.findByRole("alertdialog");
    await act(async () => {
      fireEvent.click(await screen.findByRole("button", { name: "Cancelar" }));
    });
    const placed = await settleMaybe(
      () =>
        screen.queryByRole("alertdialog") === null &&
        document.activeElement === screen.queryByRole("button", { name: "Menu of alfa" }),
      1500,
    );
    expect({
      placed,
      kept: screen.queryByRole("button", { name: "Open host alfa" }) !== null,
    }).toEqual({
      placed: true,
      kept: true,
    });
  });

  test("after the confirmation the focus is on Add host, not on the page body", async () => {
    const store = new AppStore(memoryPlatform(false, "en").platform, { baseDelayMs: 600_000 });
    store.i18n.start();
    render(<Harness store={store} />);
    const trigger = screen.getByRole("button", { name: "Menu of alfa" });
    await act(async () => {
      fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false });
      fireEvent.click(trigger);
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("menuitem", { name: "Remove host" }));
    });
    const confirm = await screen.findByRole("button", { name: "Remove host" });
    await act(async () => {
      fireEvent.click(confirm);
    });
    const add = screen.getByRole("button", { name: "Add another host" });
    const placed = await settleMaybe(
      () => screen.queryByRole("alertdialog") === null && document.activeElement === add,
      1500,
    );
    expect({
      placed,
      gone: screen.queryByRole("button", { name: "Open host alfa" }) === null,
    }).toEqual({ placed: true, gone: true });
  });
});
