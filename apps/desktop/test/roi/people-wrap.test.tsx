import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { liveScreen, registerDom } from "../dom.ts";
import { fakeHostStore } from "../fake-host.ts";

registerDom();
const { cleanup, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { RoiSettingsPanel } = await import("../../src/features/roi/roi-settings-panel.tsx");
const { TContext } = await import("../../src/i18n/context.tsx");

setDefaultTimeout(30_000);
afterEach(cleanup);

/** One unbroken word, as a handle or an e-mail address a person types as a name (#5115). */
const LONG = `${"maria-of-the-long-handle-".repeat(6)}example.com`;

const WORDS = {
  en: { remove: "Remove", named: `Remove ${LONG}` },
  "pt-BR": { remove: "Remover", named: `Remover ${LONG}` },
} as const;

describe.each(["en", "pt-BR"] as const)(
  "the ROI settings, a long person name (%s, #5115)",
  (lang) => {
    async function open() {
      const host = await fakeHostStore({}, { language: lang, fallback: null });
      host.store.i18n.start();
      host.store.roi.addPerson({ name: LONG, hostIds: [] });
      render(
        <TContext.Provider value={host.store.i18n.t}>
          <RoiSettingsPanel store={host.store} />
        </TContext.Provider>,
      );
      return host;
    }

    test("the name breaks inside its row instead of running past the panel", async () => {
      await open();
      const name = screen.queryByText(LONG);
      expect(name).not.toBeNull();
      // happy-dom has no layout: the break rule is read from the class names, on the name or the box around it.
      expect(name?.closest(".wrap-anywhere") != null).toBe(true);
    });

    test("the Remove button says the word and keeps the person's name as its accessible name", async () => {
      await open();
      const button = screen.queryByRole("button", { name: WORDS[lang].named });
      expect(button).not.toBeNull();
      expect(button?.textContent).toBe(WORDS[lang].remove);
    });
  },
);
