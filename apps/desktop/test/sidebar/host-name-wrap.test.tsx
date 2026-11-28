import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { registerDom } from "../dom.ts";
import { memoryPlatform } from "../fixtures.ts";

registerDom();
const { cleanup, render, screen } = await import("@testing-library/react");
const { AppStore } = await import("../../src/lib/app-store.ts");
const { Sidebar } = await import("../../src/features/shell/sidebar.tsx");

setDefaultTimeout(30_000);
afterEach(cleanup);

const NAME = `${"build-server-".repeat(8)}eu-west`;

function sidebar() {
  const store = new AppStore(memoryPlatform(false, "en").platform, { baseDelayMs: 600_000 });
  store.i18n.start();
  const host = {
    id: "h",
    name: NAME,
    url: "ws://127.0.0.1:1/v1/ws",
    status: "online",
    sessions: [],
  };
  render(
    <Sidebar
      store={store}
      state={{ ...store.getState(), hosts: [host] } as never}
      collapsed={false}
      t={store.i18n.t}
      go={() => {}}
      onOpenProjectScreen={() => {}}
      onNewSession={() => {}}
      onRemoveHost={() => {}}
      onRenameHost={() => null}
      onOpenSearch={() => {}}
      onNewTab={() => {}}
      onToggleTheme={() => {}}
    />,
  );
}

describe("a host's name in the sidebar list is read whole (#4548)", () => {
  // happy-dom has no layout: the rule is read from the classes (as the other wrap tests do).
  test("a long host name wraps in its row instead of being cut with an ellipsis", () => {
    sidebar();
    const row = screen.getByRole("button", { name: `Open host ${NAME}` });
    const name = Array.from(row.querySelectorAll("span")).find((span) => span.textContent === NAME);
    const classes = (el: Element | null | undefined) => el?.className ?? "";
    expect({
      nameWraps: classes(name).includes("wrap-anywhere"),
      nameNotCut: !classes(name).includes("truncate"),
      rowGrows: classes(row).includes("host-row-button") && !/(^| )h-8( |$)/.test(classes(row)),
    }).toEqual({ nameWraps: true, nameNotCut: true, rowGrows: true });
  });

  // The class alone proves nothing: the stylesheet is what lets the row grow past one line.
  test("the row's utility lets it grow: a minimum height and vertical padding, no fixed height", () => {
    const css = readFileSync(join(import.meta.dir, "../../src/styles/hosts.css"), "utf8");
    const rule = /@utility host-row-button \{([\s\S]*?)\n\}/.exec(css)?.[1] ?? "";
    expect({
      minHeight: /min-height:\s*2rem/.test(rule),
      padding: /padding-block:\s*0\.25rem/.test(rule),
      fixedHeight: /(^|[^-])height:/.test(rule),
    }).toEqual({ minHeight: true, padding: true, fixedHeight: false });
  });
});
