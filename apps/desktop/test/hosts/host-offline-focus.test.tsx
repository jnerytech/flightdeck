import { afterEach, describe, expect, test } from "bun:test";
import { liveScreen, registerDom } from "../dom.ts";
import { memoryPlatform } from "../fixtures.ts";

registerDom();
// Loaded after the DOM exists: react-dom and Testing Library read it on import.
const { cleanup, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { AppStore } = await import("../../src/lib/app-store.ts");
const { HostOfflineBanner } = await import("../../src/features/hosts/host-offline-banner.tsx");
const { TContext } = await import("../../src/i18n/context.tsx");
const { translator } = await import("../../src/i18n/index.ts");

const stores: Array<{ dispose(): unknown }> = [];
afterEach(async () => {
  cleanup();
  for (const store of stores.splice(0)) await store.dispose();
});

const LAST_TRY = Date.parse("2026-10-30T18:04:05.000Z");
const HOST = {
  id: "h1",
  name: "pc",
  hostInfo: null,
  url: "ws://127.0.0.1:7420/v1/ws",
  status: "offline",
  retry: { kind: "refused", lastTryAt: LAST_TRY, nextRetryAt: LAST_TRY + 60_000 },
};

const TITLE = { en: "Host offline", "pt-BR": "Host desconectado" };

/** The board before the host drops: a card with the focus, and a control beside it that stays. */
function Screen(props: Readonly<{ language: "en" | "pt-BR"; dropped: boolean; store: never }>) {
  return (
    <TContext.Provider value={translator(props.language)}>
      <button type="button">Stays</button>
      {props.dropped ? (
        <HostOfflineBanner
          host={HOST as never}
          onReconnect={() => {}}
          formatTime={(iso) => (props.store as { formatTime(iso: string): string }).formatTime(iso)}
          onCopy={async () => true}
        />
      ) : (
        <button type="button">Card</button>
      )}
    </TContext.Provider>
  );
}

function mount(language: "en" | "pt-BR") {
  const store = new AppStore(memoryPlatform(false, language).platform, {
    timeZone: "America/Sao_Paulo",
  });
  store.i18n.start();
  stores.push(store);
  const view = render(<Screen language={language} dropped={false} store={store as never} />);
  const drop = () => view.rerender(<Screen language={language} dropped store={store as never} />);
  return { drop };
}

describe("host-offline-focus: where the focus goes when the host drops (#4965)", () => {
  for (const language of ["en", "pt-BR"] as const) {
    const title = TITLE[language];

    test(`the focus was on a control that leaves: the banner's heading takes it (${language})`, () => {
      const { drop } = mount(language);
      screen.getByRole("button", { name: "Card" }).focus();
      drop();
      const heading = screen.queryByRole("heading", { name: title });
      expect(heading !== null && document.activeElement === heading).toBe(true);
    });

    test(`the focus was on a control that stays: it is not moved (${language})`, () => {
      const { drop } = mount(language);
      const stays = screen.getByRole("button", { name: "Stays" });
      stays.focus();
      drop();
      expect(document.activeElement === stays).toBe(true);
    });
  }
});
