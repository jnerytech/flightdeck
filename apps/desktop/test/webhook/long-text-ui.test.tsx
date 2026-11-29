import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { registerDom } from "../dom.ts";
import { memoryPlatform } from "../fixtures.ts";
import { settleMaybe } from "../wait.ts";

registerDom();
const { act, cleanup, fireEvent, render, screen } = await import("@testing-library/react");
const { AppStore } = await import("../../src/lib/app-store.ts");
const { WebhooksSection } = await import("../../src/features/webhook/webhooks-section.tsx");
const { TContext } = await import("../../src/i18n/context.tsx");

setDefaultTimeout(20_000);
afterEach(cleanup);

/**
 * A name or a host with no space in it has nowhere to break: on a 360 px window it would run past
 * its box. happy-dom has no layout, so the tests read the classes that let the text break, and
 * `min-w-0` where the text is a flex item (its minimum width is its longest word).
 */
const LONG_NAME = "team-channel-alerts-".repeat(5);
const LONG_HOST = `${"very-long-host-label-".repeat(3)}end.example.com`;
const BREAKS = /\b(?:break-words|wrap-anywhere|break-all)\b|overflow-wrap:anywhere/;
const breaks = (el: Element | null | undefined) => BREAKS.test(el?.getAttribute("class") ?? "");
const shrinks = (el: Element | null | undefined) =>
  breaks(el) && el?.classList.contains("min-w-0") === true;

const WORDS = {
  en: { name: "Name", url: "Webhook URL", needs: "Needs you", save: "Save webhook" },
  "pt-BR": {
    name: "Nome",
    url: "URL do webhook",
    needs: "Precisa de você",
    save: "Salvar webhook",
  },
} as const;

for (const lang of ["en", "pt-BR"] as const) {
  describe(`Settings > Webhooks: a long unbroken name or host breaks inside its box (${lang})`, () => {
    test("the row's host detail and the form's heading break and shrink (#4700)", async () => {
      const words = WORDS[lang];
      const store = new AppStore(memoryPlatform(false, lang).platform, { baseDelayMs: 60_000 });
      store.i18n.start();
      render(
        <TContext.Provider value={store.i18n.t}>
          <WebhooksSection store={store} />
        </TContext.Provider>,
      );
      const type = async (label: string, value: string) => {
        await act(async () => {
          fireEvent.change(screen.getByLabelText(label), { target: { value } });
        });
      };
      await type(words.name, LONG_NAME);
      await type(words.url, `https://${LONG_HOST}/hook`);
      await act(async () => {
        fireEvent.click(screen.getByRole("checkbox", { name: words.needs }));
      });
      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: words.save }));
      });
      const row = () => document.querySelector("[data-webhook]");
      await settleMaybe(() => row() !== null);
      // The innermost span: the row's meta wrapper above it already breaks.
      const host = Array.from(row()?.querySelectorAll("span") ?? []).find(
        (s) => s.children.length === 0 && s.textContent?.includes(LONG_HOST),
      );
      await act(async () => {
        fireEvent.click(row()?.querySelector('[data-action="edit"]') as Element);
      });
      const heading = Array.from(document.querySelectorAll("h4")).find((h) =>
        h.textContent?.includes(LONG_NAME),
      );
      expect({
        hostShown: host !== undefined,
        hostShrinks: shrinks(host),
        headingShown: heading !== undefined,
        headingShrinks: shrinks(heading),
      }).toEqual({ hostShown: true, hostShrinks: true, headingShown: true, headingShrinks: true });
    });
  });
}
