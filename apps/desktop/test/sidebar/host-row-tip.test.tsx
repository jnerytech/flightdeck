import { afterEach, describe, expect, test } from "bun:test";
import { translator } from "../../src/i18n/index.ts";
import { registerDom } from "../dom.ts";

registerDom();
// Loaded after the DOM exists: react-dom and Testing Library read it on import.
const { act, cleanup, fireEvent, render } = await import("@testing-library/react");
const { HostsList } = await import("../../src/features/shell/sidebar-hosts.tsx");

afterEach(cleanup);

const LONG = "build-farm-orange-pi-5-plus-under-the-stairs-rack-b";

/** The expanded list with one host: `version` is what its daemon reported, or null before it has. */
function list(lang: "en" | "pt-BR", version: string | null) {
  const host = {
    id: "h1",
    name: LONG,
    status: "online",
    hostInfo: version === null ? null : { daemonVersion: version },
    sessions: [],
  };
  return render(
    <HostsList
      hosts={[host] as never}
      deps={{}}
      collapsed={false}
      hereHost={null}
      t={translator(lang)}
      go={() => {}}
      onNewTab={() => {}}
      onNewSession={() => {}}
      onRename={() => {}}
      onRemove={() => {}}
    />,
  );
}

const tip = () => document.querySelector("[role='tooltip']")?.textContent ?? "";

for (const lang of ["en", "pt-BR"] as const) {
  describe(`sidebar host row (${lang}): the tooltip says the name the row cuts (#4548)`, () => {
    test("a host with a version: its name, then its version", () => {
      list(lang, "0.1.0");
      const row = document.querySelector(".host-row button") as HTMLElement;
      act(() => {
        fireEvent.focus(row);
      });
      expect([tip().startsWith(`${LONG} · `), tip().includes("0.1.0")]).toEqual([true, true]);
    });

    test("a host with no version yet: its name alone, not no tooltip", () => {
      list(lang, null);
      const row = document.querySelector(".host-row button") as HTMLElement;
      act(() => {
        fireEvent.focus(row);
      });
      expect(tip()).toBe(LONG);
    });
  });
}
