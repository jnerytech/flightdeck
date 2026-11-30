import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { translator } from "../../src/i18n/index.ts";
import { liveScreen, registerDom } from "../dom.ts";
import { memoryPlatform, TOKEN } from "../fixtures.ts";
import { settleMaybe, uiIdle, waiter } from "../wait.ts";
import { sshDaemon, sshTarget } from "./daemon.ts";

registerDom();
const { act, cleanup, fireEvent, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { AppStore } = await import("../../src/lib/app-store.ts");
const { App } = await import("../../src/app/App.tsx");
const { TContext } = await import("../../src/i18n/context.tsx");
const { ImportPanel } = await import("../../src/features/ssh/import-panel.tsx");

setDefaultTimeout(20_000);

const cleanups: Array<() => unknown> = [];
afterEach(async () => {
  cleanup();
  for (const fn of cleanups.splice(0).reverse()) await fn();
});

const settle = waiter(4000);

/**
 * A name, a host or a tag with no space in it has nowhere to break: on a 360 px window it would run
 * past its row. happy-dom has no layout, so the tests read the classes that let the text break, and
 * `min-w-0` where the text is a flex item (its minimum width is its longest word).
 */
const LONG_NAME = "production-database-".repeat(5);
const LONG_HOST = `${"very-long-host-label-".repeat(3)}end.example.com`;
const LONG_TAG = "customer-environment-".repeat(4);
const BREAKS = /\b(?:break-words|wrap-anywhere|break-all)\b|overflow-wrap:anywhere/;
const shrinks = (el: Element | null | undefined) =>
  BREAKS.test(el?.getAttribute("class") ?? "") && el?.classList.contains("min-w-0") === true;
const spanWith = (root: Element | null, text: string) =>
  Array.from(root?.querySelectorAll("span") ?? []).find(
    (s) => s.children.length === 0 && s.textContent?.includes(text),
  );

const WORDS = {
  en: { nav: "SSH", list: "Destinations" },
  "pt-BR": { nav: "SSH", list: "Destinos" },
} as const;

for (const lang of ["en", "pt-BR"] as const) {
  describe(`Settings > SSH destinations: a long unbroken text breaks inside its box (${lang})`, () => {
    test("a destination's name, user@host and tag break and shrink in its row (#4718)", async () => {
      const words = WORDS[lang];
      const d = sshDaemon(cleanups, {
        targets: [sshTarget({ id: "t1", name: LONG_NAME, host: LONG_HOST, tags: [LONG_TAG] })],
      });
      const store = new AppStore(memoryPlatform(false, lang).platform, { baseDelayMs: 60_000 });
      cleanups.push(() => store.dispose());
      await store.roster.add({ name: "pc", url: d.url, token: TOKEN });
      render(<App store={store} />);
      await settle(() => screen.queryByRole("button", { name: words.nav }) !== null);
      await act(async () => {
        fireEvent.click(screen.queryByRole("button", { name: words.nav }) as HTMLElement);
      });
      await settle(() => d.commands.some((c) => c.type === "ssh.list"));
      await uiIdle();
      const row = screen.queryByRole("list", { name: words.list })?.querySelector("li") ?? null;
      const name = spanWith(row, LONG_NAME);
      const host = spanWith(row, LONG_HOST);
      const tag = spanWith(row, LONG_TAG);
      expect({
        shown: [name, host, tag].map((el) => el !== undefined),
        shrinks: [name, host, tag].map(shrinks),
      }).toEqual({ shown: [true, true, true], shrinks: [true, true, true] });
    });

    test("the via host in a row's detail line breaks and shrinks (#5221)", async () => {
      const words = WORDS[lang];
      // A via host the roster does not know is shown by its id, which has no space either.
      const d = sshDaemon(cleanups, {
        targets: [sshTarget({ id: "t1", name: "vps", viaHost: LONG_NAME })],
      });
      const store = new AppStore(memoryPlatform(false, lang).platform, { baseDelayMs: 60_000 });
      cleanups.push(() => store.dispose());
      await store.roster.add({ name: "pc", url: d.url, token: TOKEN });
      render(<App store={store} />);
      await settle(() => screen.queryByRole("button", { name: words.nav }) !== null);
      await act(async () => {
        fireEvent.click(screen.queryByRole("button", { name: words.nav }) as HTMLElement);
      });
      await settle(() => d.commands.some((c) => c.type === "ssh.list"));
      await uiIdle();
      const row = screen.queryByRole("list", { name: words.list })?.querySelector("li") ?? null;
      const via = Array.from(row?.querySelectorAll("li") ?? []).find((item) =>
        item.textContent?.includes(LONG_NAME),
      );
      expect({ shown: via !== undefined, shrinks: shrinks(via) }).toEqual({
        shown: true,
        shrinks: true,
      });
    });

    test("an alias and its user@host break and shrink in the import list (#4718)", async () => {
      const t = translator(lang);
      render(
        <TContext.Provider value={t}>
          <ImportPanel
            entries={[
              {
                alias: LONG_NAME,
                host: LONG_HOST,
                port: 22,
                user: "deploy",
                exists: false,
                identityFile: null,
                proxyJump: null,
              },
            ]}
            applying={false}
            onApply={async () => {}}
            onClose={() => {}}
          />
        </TContext.Provider>,
      );
      expect(await settleMaybe(() => document.querySelector("label") !== null)).toBe(true);
      const alias = Array.from(document.querySelectorAll("label")).find((l) =>
        l.textContent?.includes(LONG_NAME),
      );
      const host = spanWith(document.body, LONG_HOST);
      expect({
        shown: [alias !== undefined, host !== undefined],
        shrinks: [shrinks(alias), shrinks(host)],
      }).toEqual({ shown: [true, true], shrinks: [true, true] });
    });
  });
}
