import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { translator } from "../../src/i18n/index.ts";
import { liveScreen, registerDom } from "../dom.ts";
import { fakeHostStore } from "../fake-host.ts";
import { settle, uiIdle } from "../wait.ts";

registerDom();
const { act, cleanup, fireEvent, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { TContext } = await import("../../src/i18n/context.tsx");
const { TerminalButton } = await import("../../src/features/terminal/terminal-button.tsx");

setDefaultTimeout(30_000);
afterEach(cleanup);

const WORDS = {
  en: { here: "Open Claude here (terminal)" },
  "pt-BR": { here: "Abrir Claude aqui (terminal)" },
} as const;

/** Issue #5123: the popover that asks for a persona has an anchor, not a trigger, so Esc dropped the focus on the page. */
describe("terminal-button: the focus after the persona popover closes", () => {
  for (const lang of ["en", "pt-BR"] as const) {
    test(`${lang}: Esc gives the focus back to the button that opened it`, async () => {
      const { store, hostId } = await fakeHostStore(
        { "personas.list": async () => ({ personas: [] }) },
        { features: ["terminal", "personas"], language: lang },
      );
      render(
        <TContext.Provider value={translator(lang)}>
          <TerminalButton
            store={store}
            hostId={hostId}
            target={{ cwd: "/repo", claudeSessionId: null }}
          />
        </TContext.Provider>,
      );
      const opener = screen.queryByRole("button", { name: WORDS[lang].here }) as HTMLElement | null;
      expect(opener).not.toBeNull();
      opener?.focus();
      await act(async () => {
        fireEvent.click(opener as HTMLElement);
      });
      await settle(() => screen.queryByRole("dialog") !== null);
      await act(async () => {
        fireEvent.keyDown(screen.queryByRole("dialog") as HTMLElement, { key: "Escape" });
      });
      await settle(() => screen.queryByRole("dialog") === null);
      await uiIdle();
      expect(document.activeElement === opener).toBe(true);
    });
  }
});
